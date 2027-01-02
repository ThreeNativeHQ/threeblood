// Add-ons of PRD-006 phase 1, first half, compared with three r188.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { TeapotGeometry } from 'three/addons/geometries/TeapotGeometry.js'
import { FontLoader, Font } from 'three/addons/loaders/FontLoader.js'
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js'
import { LUTCubeLoader } from 'three/addons/loaders/LUTCubeLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { TGALoader } from 'three/addons/loaders/TGALoader.js'
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js'
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js'
import {
  FloatType, IntType, BufferAttribute, Float32BufferAttribute, Float16BufferAttribute,
  InstancedBufferAttribute, Uint16BufferAttribute, Uint8BufferAttribute, InterleavedBuffer,
  InterleavedBufferAttribute, InstancedInterleavedBuffer, DynamicDrawUsage, StaticDrawUsage,
  TriangleFanDrawMode, TriangleStripDrawMode, BoxGeometry, BufferGeometry, Mesh, MeshBasicMaterial,
  Bone, Skeleton, SkinnedMesh, Matrix4, MeshPhongMaterial,
} from 'three'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-addons-'))
process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
const wasmPath = join(temp, 'addons.wasm')
execFileSync('tools/runtime/build', ['test/addons', 'addons_test.root', wasmPath], { stdio: 'inherit' })
const module = await WebAssembly.compile(readFileSync(wasmPath))
async function engine() {
  const { exports } = await WebAssembly.instantiate(module)
  exports.__wasm_call_ctors()
  return exports
}
const e = await engine()

// One export call: input is an array of numbers, the answer is the trace the Blood function wrote.
const OUT_CAPACITY = 4000000
const outPtr = e.blood_alloc(OUT_CAPACITY * 8, 16)
const inPtr = e.blood_alloc(1000000 * 8, 16)
function run(name, input = []) {
  new Float64Array(e.memory.buffer, inPtr, input.length).set(input)
  const count = e[name](inPtr, input.length, outPtr, OUT_CAPACITY)
  return Array.from(new Float64Array(e.memory.buffer, outPtr, count))
}

function close(actual, ref, label, tol = 1e-6) {
  if (Object.is(actual, ref)) return
  if (Number.isNaN(actual) && Number.isNaN(ref)) return
  assert(Number.isFinite(actual) && Number.isFinite(ref) && Math.abs(actual - ref) <= tol + tol * Math.abs(ref),
    `${label}: ${actual} != ${ref}`)
}
function sameTrace(got, want, label, tol = 1e-6) {
  assert.equal(got.length, want.length, `${label}: trace length ${got.length} != ${want.length}`)
  for (let i = 0; i < got.length; i++) close(got[i], want[i], `${label}[${i}]`, tol)
}

// The same trace that test/addons/helpers.blood putGeometry writes, made from an r188 geometry.
class Trace {
  constructor() { this.v = [] }
  num(x) { this.v.push(x) }
  bool(x) { this.num(x ? 1 : 0) }
  str(s) { const b = new TextEncoder().encode(s); this.num(b.length); for (const c of b) this.num(c) }
}
const enc = new TextEncoder()
function putArray(t, array) { t.num(array.length); for (const x of array) t.num(x) }
function putAttr(t, a) {
  t.str(a.array.constructor.name)
  putArray(t, a.array)
  t.num(a.count)
  t.num(a.itemSize)
  t.bool(a.normalized)
  t.str(a.name)
  t.num(a.usage)
  t.num(a.gpuType)
}
function putOptionalAttr(t, a) { t.bool(a !== null && a !== undefined); if (a) putAttr(t, a) }
function putBguAttr(t, a) {
  t.str(a.array.constructor.name)
  putArray(t, a.array)
  t.num(a.count); t.num(a.itemSize); t.bool(a.normalized); t.str(a.name)
  const inter = a.isInterleavedBufferAttribute === true
  t.bool(inter)
  if (inter) {
    t.num(a.offset)
    const d = a.data
    t.num(d.stride); t.num(d.usage)
    const inst = d.isInstancedInterleavedBuffer === true
    t.bool(inst); if (inst) t.num(d.meshPerAttribute)
    t.bool(d.isInterleavedBuffer === true)
  } else {
    t.num(a.usage); t.num(a.gpuType)
    const inst = a.isInstancedBufferAttribute === true
    t.bool(inst); if (inst) t.num(a.meshPerAttribute)
    t.bool(a.isFloat16BufferAttribute === true)
  }
}
function putBguGeometry(t, g) {
  t.str(g.type)
  const names = Object.keys(g.attributes).sort()
  t.num(names.length)
  for (const name of names) { t.str(name); const a = g.getAttribute(name); t.bool(a !== undefined); if (a) putBguAttr(t, a) }
  t.bool(g.index !== null && g.index !== undefined)
  if (g.index) putBguAttr(t, g.index)
  t.num(g.groups.length)
  for (const grp of g.groups) { t.num(grp.start); t.num(grp.count); t.num(grp.materialIndex) }
  const morphNames = Object.keys(g.morphAttributes).sort()
  t.num(morphNames.length)
  for (const name of morphNames) { t.str(name); t.num(g.morphAttributes[name].length); for (const a of g.morphAttributes[name]) putBguAttr(t, a) }
  t.bool(g.morphTargetsRelative)
}
function putGeometry(t, g) {
  t.str(g.type)
  const names = Object.keys(g.attributes).sort()
  t.num(names.length)
  for (const name of names) { t.str(name); const a = g.getAttribute(name); t.bool(a !== undefined); if (a) putAttr(t, a) }
  putOptionalAttr(t, g.getIndex())
  t.num(g.groups.length)
  for (const grp of g.groups) { t.num(grp.start); t.num(grp.count); t.num(grp.materialIndex) }
  const morphNames = Object.keys(g.morphAttributes).sort()
  t.num(morphNames.length)
  for (const name of morphNames) { t.str(name); t.num(g.morphAttributes[name].length); for (const a of g.morphAttributes[name]) putAttr(t, a) }
  t.bool(g.morphTargetsRelative)
  const bs = g.boundingSphere
  t.bool(bs !== null && bs !== undefined)
  if (bs) { t.num(bs.center.x); t.num(bs.center.y); t.num(bs.center.z); t.num(bs.radius) }
  return t.v
}

// ---------- ImprovedNoise ----------
{
  const points = [
    0.1, 0.2, 0.3, 0, 0, 0, 1, 2, 3, -0.5, -1.5, -2.5, -1.25, 7.75, 100.5,
    255.5, 256.5, 511.5, -256.5, -257.25, -0.0001, 3.999999, 4.000001, 4.5,
    12.345, 67.89, -0.123, 1000.25, -1000.75, 0.5, 0.4999, 0.5001, 0.9999,
  ]
  const noise = new ImprovedNoise()
  const want = []
  for (let i = 0; i < points.length; i += 3) want.push(noise.noise(points[i], points[i + 1], points[i + 2]))
  sameTrace(run('noise', [points.length / 3, ...points]), want, 'ImprovedNoise.noise', 1e-12)
}

console.log('addons: ImprovedNoise matched r188')

// ---------- RoundedBoxGeometry ----------
{
  const cases = [
    [1, 1, 1, 2, 0.1], [2, 3, 4, 1, 0.25], [2, 3, 4, 3, 0.5], [1, 1, 1, 0, 0.1],
    [1, 1, 1, 2, 2], [5, 2, 0.5, 4, 0.2], [0.5, 0.5, 0.5, 5, 0.05],
  ]
  for (const c of cases) {
    const [width, height, depth, segments, radius] = c
    const g = new RoundedBoxGeometry(width, height, depth, segments, radius)
    sameTrace(run('rounded_box', c), putGeometry(new Trace(), g), `RoundedBoxGeometry${JSON.stringify(c)}`)
  }
  const g = new RoundedBoxGeometry()
  sameTrace(run('rounded_box', [1, 1, 1, 2, 0.1]), putGeometry(new Trace(), g), 'RoundedBoxGeometry default')
}
console.log('addons: RoundedBoxGeometry matched r188')

// ---------- TeapotGeometry ----------
{
  const cases = [
    [50, 10, 1, 1, 1, 1, 1], [1, 3, 1, 1, 1, 1, 1], [1, 3, 0, 1, 1, 1, 1], [1, 3, 1, 0, 1, 1, 1],
    [1, 3, 1, 1, 0, 1, 1], [1, 2, 1, 1, 1, 0, 0], [2.5, 4, 1, 1, 1, 1, 0], [1, 1.9, 1, 1, 1, 1, 1],
    [-3, 5, 1, 1, 1, 0, 0], [7, 2, 0, 0, 1, 1, 1],
  ]
  for (const c of cases) {
    const [size, segments, bottom, lid, body, fitLid, blinn] = c
    const g = new TeapotGeometry(size, segments, !!bottom, !!lid, !!body, !!fitLid, !!blinn)
    sameTrace(run('teapot', c), putGeometry(new Trace(), g), `TeapotGeometry${JSON.stringify(c)}`, 1e-5)
  }
  const g = new TeapotGeometry()
  sameTrace(run('teapot', [50, 10, 1, 1, 1, 1, 1]), putGeometry(new Trace(), g), 'TeapotGeometry default', 1e-5)
}
console.log('addons: TeapotGeometry matched r188')

// ---------- Font, FontLoader and TextGeometry ----------
const fontData = {
  familyName: 'Test',
  ascender: 800, descender: -200, underlinePosition: -100, underlineThickness: 50,
  boundingBox: { yMin: -200, xMin: 0, yMax: 900, xMax: 1000 },
  resolution: 1000,
  original_font_information: { family: 'Test' },
  glyphs: {
    H: { ha: 700, x_min: 0, x_max: 700, o: 'm 100 0 l 100 800 l 200 800 l 200 450 l 500 450 l 500 800 l 600 800 l 600 0 l 500 0 l 500 350 l 200 350 l 200 0 l 100 0' },
    i: { ha: 200, x_min: 0, x_max: 200, o: 'm 100 0 l 100 600 l 200 600 l 200 0 l 100 0' },
    O: { ha: 800, x_min: 0, x_max: 800, o: 'm 0 0 l 0 700 l 700 700 l 700 0 l 0 0 m 100 100 l 100 600 l 600 600 l 600 100 l 100 100' },
    q: { ha: 600, x_min: 0, x_max: 600, o: 'm 100 0 q 100 800 300 800 b 400 800 500 700 500 500 l 500 0' },
    ' ': { ha: 300, x_min: 0, x_max: 0 },
    '?': { ha: 500, x_min: 0, x_max: 500, o: 'm 100 0 l 100 600 l 400 600 l 400 0 l 100 0' },
  },
}
const fontJson = JSON.stringify(fontData)
const fontBytes = [...new TextEncoder().encode(fontJson)]
const strInput = s => { const b = [...new TextEncoder().encode(s)]; return [b.length, ...b] }
const dirCode = d => d === 'rtl' ? 1 : d === 'tb' ? 2 : 0

{
  // Font.props through FontLoader.parse
  const loader = new FontLoader()
  const font = loader.parse(JSON.parse(fontJson))
  const want = new Trace()
  want.bool(font.isFont)
  want.str(font.type)
  want.num(font.data.resolution)
  want.str(font.data.familyName)
  want.num(font.data.ascender)
  want.num(font.data.descender)
  want.num(font.data.underlineThickness)
  want.num(Object.keys(font.data.glyphs).length)
  want.num(font.data.glyphs.H.ha)
  want.str(font.data.glyphs.H.o)
  sameTrace(run('font_props', strInput(fontJson)), want.v, 'Font properties')

  const cases = [['Hi', 100, 'ltr'], ['Hi', 50, 'rtl'], ['Hi\nO', 80, 'tb'], ['O', 100, 'ltr'], ['q?x', 30, 'ltr'], ['O', 100, 'rtl']]
  for (const [text, size, direction] of cases) {
    const shapes = new Font(fontData).generateShapes(text, size, direction)
    const t = new Trace()
    t.num(shapes.length)
    for (const s of shapes) {
      const pts = s.getPoints()
      t.num(pts.length); for (const p of pts) { t.num(p.x); t.num(p.y) }
      t.num(s.holes.length)
      for (const h of s.holes) { const hp = h.getPoints(); t.num(hp.length); for (const p of hp) { t.num(p.x); t.num(p.y) } }
    }
    const input = [...strInput(fontJson), ...strInput(text), size, dirCode(direction)]
    sameTrace(run('font_shapes', input), t.v, `Font.generateShapes(${JSON.stringify([text, size, direction])})`, 1e-5)
  }

  // TextGeometry
  const textCases = [
    ['Hi', 100, 'ltr', undefined, undefined, undefined],
    ['Hi', 50, 'ltr', 20, true, 3],
    ['O', 80, 'ltr', 10, false, 2],
    ['q\nO', 60, 'rtl', 5, true, 4],
    ['i', 30, 'tb', 10, false, 1],
  ]
  for (const [text, size, direction, depth, bevelEnabled, curveSegments] of textCases) {
    const p = { font: new Font(fontData), size, direction }
    if (depth !== undefined) p.depth = depth
    if (bevelEnabled !== undefined) p.bevelEnabled = bevelEnabled
    if (curveSegments !== undefined) p.curveSegments = curveSegments
    const g = new TextGeometry(text, p)
    const input = [...strInput(fontJson), ...strInput(text), size, dirCode(direction), depth ?? -1, bevelEnabled === undefined ? -1 : (bevelEnabled ? 1 : 0), curveSegments ?? -1]
    sameTrace(run('text_geometry', input), putGeometry(new Trace(), g), `TextGeometry ${JSON.stringify([text, size, direction, depth, bevelEnabled, curveSegments])}`, 1e-5)
  }
}
console.log('addons: Font, FontLoader and TextGeometry matched r188')

// ---------- LUTCubeLoader ----------
{
  const lutTrace = (float, text) => {
    const t = new Trace()
    const loader = new LUTCubeLoader()
    t.num(loader.type)
    if (float) loader.setType(FloatType)
    t.num(loader.type)
    let result = null, code = 0
    try { result = loader.parse(text) } catch (e) {
      code = /Missing LUT_3D_SIZE/.test(e.message) ? 1 : 2
    }
    if (result === null) { t.num(code) } else {
      t.num(10)
      t.bool(result.title !== null); t.str(result.title ?? '')
      t.num(result.size)
      t.num(result.domainMin.x); t.num(result.domainMin.y); t.num(result.domainMin.z)
      t.num(result.domainMax.x); t.num(result.domainMax.y); t.num(result.domainMax.z)
      const tex = result.texture3D
      t.bool(tex.isData3DTexture === true)
      t.num(tex.type); t.num(tex.magFilter); t.num(tex.minFilter)
      t.num(tex.wrapS); t.num(tex.wrapT); t.num(tex.wrapR)
      t.bool(tex.generateMipmaps); t.num(tex.version)
      t.num(tex.image.width); t.num(tex.image.height); t.num(tex.image.depth)
      const data = tex.image.data
      const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      t.num(bytes.length)
      for (const b of bytes) t.num(b)
    }
    return t.v
  }
  const rows = ['0 0 0', '1 0 0', '0 1 0', '0 0 1', '1 1 0', '1 0 1', '0 1 1', '1 1 1']
  const cube = [
    '# a cube LUT',
    'TITLE "Sample 3D"',
    'LUT_3D_SIZE 2',
    'DOMAIN_MIN 0.0 -0.1 0.0',
    'DOMAIN_MAX 1.0 1.5 2.0',
    ...rows,
  ].join('\n')
  const cases = [
    [0, cube], [1, cube],
    [0, 'LUT_3D_SIZE 3\n0 0 0\n-.5 1e-3 0.25\n0.125 0.5 0.875\n1.0 1 1\n2 3 4\n'],
    [1, 'LUT_3D_SIZE 1\n0.25 -0.5 2.5\n1 1 1\n'],
    [0, 'TITLE "No size"\n0 0 0\n'],
    [0, 'LUT_3D_SIZE 2\nDOMAIN_MIN 1 0 0\nDOMAIN_MAX 0 1 1\n0 0 0\n'],
    [1, 'LUT_3D_SIZE 2\nDOMAIN_MAX 1 0.5 1\n0.1 0.2 0.3    \nmissing\n  0 0 0\n1 1 1\n'],
  ]
  for (const [float, text] of cases) {
    const input = [float, ...strInput(text)]
    sameTrace(run('lut_cube', input), lutTrace(float, text), `LUTCubeLoader ${JSON.stringify([float, text.slice(0, 30)])}`)
  }
}
console.log('addons: LUTCubeLoader matched r188')


// ---------- BufferGeometryUtils ----------
{
  const F32 = (vals, itemSize, normalized = false) => new Float32BufferAttribute(new Float32Array(vals), itemSize, normalized)
  const F64 = (vals, itemSize) => new BufferAttribute(new Float64Array(vals), itemSize, false)
  const U16 = (vals, itemSize) => new Uint16BufferAttribute(new Uint16Array(vals), itemSize)
  const U8 = (vals, itemSize, normalized) => new Uint8BufferAttribute(new Uint8Array(vals), itemSize, normalized)
  const F16 = (vals, itemSize) => new Float16BufferAttribute(new Float32Array(vals), itemSize)
  const interleave = (a, itemSize, offset, normalized = false) => new InterleavedBufferAttribute(a, itemSize, offset, normalized)
  const bguTrace = (op, build) => { const t = new Trace(); build(t); return run('bgu', [op]) }
  let op = 0
  const check = (label, build) => sameTrace(bguTrace(++op, build), (() => { const t = new Trace(); build(t); return t.v })(), `BufferGeometryUtils ${label}`)

  // 1: deepCloneAttribute
  sameTrace(run('bgu', [1]), (() => {
    const t = new Trace()
    const plain = F32([1, 2, 3, 4, 5, 6], 3); plain.name = 'pos'; plain.setUsage(35048)
    putBguAttr(t, BufferGeometryUtils.deepCloneAttribute(plain))
    const inst = new InstancedBufferAttribute(new Float32Array([1, 2, 3, 4]), 2, false, 3); inst.name = 'inst'
    putBguAttr(t, BufferGeometryUtils.deepCloneAttribute(inst))
    const inter = BufferGeometryUtils.interleaveAttributes([F32([1, 2, 3, 4, 5, 6], 3), Object.assign(F32([0.25, 0.5, 0.75, 1], 2), { name: 'uv' })])
    t.num(inter.length)
    if (inter.length === 2) {
      putBguAttr(t, BufferGeometryUtils.deepCloneAttribute(inter[0]))
      putBguAttr(t, BufferGeometryUtils.deepCloneAttribute(inter[1]))
    }
    return t.v
  })(), 'deepCloneAttribute')

  // 2: interleaveAttributes
  sameTrace(run('bgu', [2]), (() => {
    const t = new Trace()
    const res = BufferGeometryUtils.interleaveAttributes([F32([1, 2, 3, 4, 5, 6], 3), F32([0.25, 0.5, 0.75, 1], 2, true)])
    if (res === null) t.bool(false); else {
      t.bool(true); t.num(res.length)
      for (const a of res) putBguAttr(t, a)
      t.bool(res[0].data === res[1].data)
    }
    const bad = BufferGeometryUtils.interleaveAttributes([F32([1, 2], 2), F64([1, 2], 2)])
    t.bool(bad !== null); if (bad) t.num(bad.length)
    return t.v
  })(), 'interleaveAttributes')

  // 3: deinterleaveGeometry / deinterleaveAttribute
  sameTrace(run('bgu', [3]), (() => {
    const t = new Trace()
    const ib = new InterleavedBuffer(new Float32Array([1, 2, 3, 0.25, 0.5, 4, 5, 6, 0.75, 1]), 5)
    const pos = interleave(ib, 3, 0)
    const uv = interleave(ib, 2, 3)
    const g = new BufferGeometry()
    g.setAttribute('position', pos); g.setAttribute('uv', uv); g.setAttribute('dup', uv)
    g.morphAttributes = { position: [interleave(ib, 3, 0), interleave(ib, 2, 3)] }
    BufferGeometryUtils.deinterleaveGeometry(g)
    putBguGeometry(t, g)
    t.bool(g.getAttribute('uv') === g.getAttribute('dup'))
    const iib = new InstancedInterleavedBuffer(new Float32Array([1, 2, 3, 4, 5, 6]), 3, 2)
    putBguAttr(t, BufferGeometryUtils.deinterleaveAttribute(interleave(iib, 3, 0)))
    return t.v
  })(), 'deinterleave')

  // 4: estimateBytesUsed
  sameTrace(run('bgu', [4]), (() => {
    const t = new Trace()
    const g = new BufferGeometry()
    g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 3))
    g.setAttribute('color', U8([1, 2, 3, 4], 4, true))
    g.setIndex(U16([0, 1, 2, 2, 1, 3], 1))
    t.num(BufferGeometryUtils.estimateBytesUsed(g))
    const ib = new InterleavedBuffer(new Float32Array([1, 2, 3, 0.25, 0.5, 4, 5, 6, 0.75, 1]), 5)
    const g2 = new BufferGeometry()
    g2.setAttribute('position', interleave(ib, 3, 0)); g2.setAttribute('uv', interleave(ib, 2, 3))
    g2.setIndex(U16([0, 1, 0], 1))
    t.num(BufferGeometryUtils.estimateBytesUsed(g2))
    t.num(BufferGeometryUtils.estimateBytesUsed(new BufferGeometry()))
    return t.v
  })(), 'estimateBytesUsed')

  // 5: mergeAttributes
  sameTrace(run('bgu', [5]), (() => {
    const t = new Trace()
    const ok = (list) => { const r = BufferGeometryUtils.mergeAttributes(list); t.bool(r !== null); if (r) putBguAttr(t, r) }
    ok([F32([1, 2, 3, 4, 5, 6, 7, 8, 9], 3), F32([10, 11, 12, 13, 14, 15], 3)])
    t.bool(BufferGeometryUtils.mergeAttributes([F32([1, 2, 3], 3), F32([1, 2, 3], 3, true)]) === null)
    t.bool(BufferGeometryUtils.mergeAttributes([F32([1, 2, 3, 4], 2), F32([1, 2, 3], 3)]) === null)
    t.bool(BufferGeometryUtils.mergeAttributes([F32([1, 2], 2), F64([1, 2], 2)]) === null)
    const gpuB = F32([3, 4], 1); gpuB.gpuType = IntType
    t.bool(BufferGeometryUtils.mergeAttributes([F32([1, 2], 1), gpuB]) === null)
    const ib = new InterleavedBuffer(new Float32Array([1, 2, 3, 0.25, 0.5, 4, 5, 6, 0.75, 1]), 5)
    ok([interleave(ib, 3, 0), F32([7, 8, 9, 10, 11, 12], 3)])
    return t.v
  })(), 'mergeAttributes')

  // 6: remapAttribute
  sameTrace(run('bgu', [6]), (() => {
    const t = new Trace()
    const plain = F32([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 3); plain.name = 'pos'; plain.setUsage(35048); plain.gpuType = IntType
    putBguAttr(t, BufferGeometryUtils.remapAttribute(plain, [2, 0, 1, 2]))
    const inst = new InstancedBufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6]), 2, false, 3); inst.name = 'inst'; inst.setUsage(35048)
    putBguAttr(t, BufferGeometryUtils.remapAttribute(inst, [1, 0]))
    const ib = new InterleavedBuffer(new Float32Array([1, 2, 3, 0.25, 0.5, 4, 5, 6, 0.75, 1, 7, 8, 9, 1.25, 1.5]), 5)
    ib.setUsage(35048)
    const ipos = interleave(ib, 3, 0); ipos.name = 'position'
    const iuv = interleave(ib, 2, 3, true); iuv.name = 'uv'
    const buffers = new Map()
    const r1 = BufferGeometryUtils.remapAttribute(ipos, [2, 0, 0], buffers)
    const r2 = BufferGeometryUtils.remapAttribute(iuv, [2, 0, 0], buffers)
    putBguAttr(t, r1); putBguAttr(t, r2); t.bool(r1.data === r2.data)
    const r3 = BufferGeometryUtils.remapAttribute(ipos, [2, 0, 0])
    const r4 = BufferGeometryUtils.remapAttribute(iuv, [2, 0, 0])
    putBguAttr(t, r3); t.bool(r3.data === r4.data); t.bool(r3.data === r1.data)
    const iib = new InstancedInterleavedBuffer(new Float32Array([1, 2, 3, 4, 5, 6]), 3, 2)
    iib.setUsage(35048)
    putBguAttr(t, BufferGeometryUtils.remapAttribute(interleave(iib, 3, 0), [1, 0]))
    return t.v
  })(), 'remapAttribute')

  // 7: mergeGeometries
  sameTrace(run('bgu', [7]), (() => {
    const t = new Trace()
    const makeGeo = (pos, uv, idx, uvFirst = false) => {
      const g = new BufferGeometry()
      const p = F32(pos, 3)
      if (uv.length > 0) {
        const u = F32(uv, 2)
        if (uvFirst) { g.setAttribute('uv', u); g.setAttribute('position', p) } else { g.setAttribute('position', p); g.setAttribute('uv', u) }
      } else g.setAttribute('position', p)
      if (idx.length > 0) g.setIndex(idx)
      return g
    }
    const merge = (list, useGroups) => { const r = BufferGeometryUtils.mergeGeometries(list, useGroups); t.bool(r !== null); if (r) putBguGeometry(t, r) }
    const morphGeo = (relative, targetCount, offset) => {
      const g = new BufferGeometry()
      g.setAttribute('position', F32([offset, 0, 0, 1 + offset, 0, 0, offset, 1, 0], 3))
      g.setAttribute('normal', F32([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
      g.morphTargetsRelative = relative
      g.morphAttributes = { position: [], normal: [] }
      for (let ti = 0; ti < targetCount; ti++) {
        const d = (ti + 1) * 0.1 + offset
        g.morphAttributes.position.push(F32([d, 0, 0, 0, d, 0, 0, 0, d], 3))
        g.morphAttributes.normal.push(F32([0, d, 0, 0, 0, d, d, 0, 0], 3))
      }
      g.setIndex([0, 1, 2])
      return g
    }
    const g1 = makeGeo([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 0, 1, 0, 0, 1], [0, 1, 2])
    const g2 = makeGeo([2, 0, 0, 3, 0, 0, 2, 1, 0], [0, 0, 1, 0, 0, 1], [0, 2, 1], true)
    const g3 = makeGeo([0, 0, 0, 1, 0, 0, 0, 1, 0], [], [])
    const g4 = makeGeo([2, 0, 0, 3, 0, 0, 2, 1, 0, 3, 1, 0], [], [])
    merge([g1, g2], true)
    merge([g1, g2], false)
    merge([g3, g4], true)
    merge([g3, g4], false)
    merge([g1, g3], false)
    merge([g1, makeGeo([2, 0, 0, 3, 0, 0, 2, 1, 0], [], [0, 2, 1])], false)
    const extra = makeGeo([2, 0, 0, 3, 0, 0, 2, 1, 0], [0, 0, 1, 0, 0, 1], [0, 2, 1])
    extra.setAttribute('normal', F32([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    merge([g1, extra], false)
    const gF64 = new BufferGeometry()
    gF64.setAttribute('position', F64([2, 0, 0, 3, 0, 0, 2, 1, 0], 3))
    gF64.setAttribute('uv', F32([0, 0, 1, 0, 0, 1], 2))
    gF64.setIndex([0, 2, 1])
    merge([g1, gF64], false)
    const m1 = morphGeo(false, 2, 0)
    merge([m1, morphGeo(false, 2, 5)], false)
    const mr2 = morphGeo(true, 1, 3)
    merge([morphGeo(true, 1, 0), mr2], false)
    merge([morphGeo(false, 1, 0), mr2], false)
    merge([m1, morphGeo(false, 1, 0)], false)
    merge([m1, g1], false)
    const gUv = new BufferGeometry()
    gUv.setAttribute('uv', F32([0, 0, 1, 0, 0, 1], 2))
    merge([gUv], true)
    merge([gUv], false)
    merge([g1, g2, g1], true)
    return t.v
  })(), 'mergeGeometries')

  // 8: toTrianglesDrawMode
  sameTrace(run('bgu', [8]), (() => {
    const t = new Trace()
    const fanGeo = (indexed) => {
      const pos = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 2, 0.5, 0]
      const idx = indexed ? [0, 1, 2, 3, 4] : []
      const g = new BufferGeometry()
      g.setAttribute('position', F32(pos, 3))
      if (idx.length > 0) g.setIndex(idx)
      return g
    }
    const g = fanGeo(true); g.setIndex([0, 1, 2, 3, 4]); g.addGroup(0, 5, 0)
    const conv = BufferGeometryUtils.toTrianglesDrawMode(g, TriangleFanDrawMode)
    putBguGeometry(t, conv); putBguGeometry(t, g)
    const g2 = fanGeo(false); g2.addGroup(0, 5, 1)
    putBguGeometry(t, BufferGeometryUtils.toTrianglesDrawMode(g2, TriangleFanDrawMode))
    const stripPos = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 2, 1, 0, 2, 0, 0]
    const g3 = new BufferGeometry(); g3.setAttribute('position', F32(stripPos, 3)); g3.setIndex([0, 1, 2, 3, 4, 5]); g3.addGroup(0, 6, 0)
    putBguGeometry(t, BufferGeometryUtils.toTrianglesDrawMode(g3, TriangleStripDrawMode))
    const g4 = new BufferGeometry(); g4.setAttribute('position', F32(stripPos, 3))
    putBguGeometry(t, BufferGeometryUtils.toTrianglesDrawMode(g4, TriangleStripDrawMode))
    const g5 = new BufferGeometry(); g5.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0], 3)); g5.setIndex([0, 1, 2])
    putBguGeometry(t, BufferGeometryUtils.toTrianglesDrawMode(g5, 0))
    putBguGeometry(t, BufferGeometryUtils.toTrianglesDrawMode(g5, 5))
    const g6 = new BufferGeometry(); g6.setAttribute('uv', F32([0, 0, 1, 0, 0, 1], 2))
    putBguGeometry(t, BufferGeometryUtils.toTrianglesDrawMode(g6, TriangleFanDrawMode))
    const g7 = new BufferGeometry(); g7.setAttribute('position', F32([0, 0, 0, 1, 0, 0], 3)); g7.setIndex([0, 1])
    putBguGeometry(t, BufferGeometryUtils.toTrianglesDrawMode(g7, TriangleFanDrawMode))
    return t.v
  })(), 'toTrianglesDrawMode')

  // 9: mergeGroups
  sameTrace(run('bgu', [9]), (() => {
    const t = new Trace()
    const countGeo = (count) => {
      const pos = []
      for (let i = 0; i < count; i++) pos.push(i, i % 2, i % 3)
      const g = new BufferGeometry(); g.setAttribute('position', F32(pos, 3)); return g
    }
    let g = countGeo(6); g.setIndex([0, 1, 2, 3, 4, 5]); g.addGroup(3, 3, 2); g.addGroup(0, 3, 1); g.addGroup(0, 3, 2)
    putBguGeometry(t, BufferGeometryUtils.mergeGroups(g))
    g = countGeo(9); g.addGroup(6, 3, 0); g.addGroup(0, 6, 1)
    putBguGeometry(t, BufferGeometryUtils.mergeGroups(g))
    g = countGeo(6); g.setIndex([0, 1, 2, 3, 4, 5]); g.addGroup(3, Infinity, 0); g.addGroup(0, 3, 1)
    putBguGeometry(t, BufferGeometryUtils.mergeGroups(g))
    g = countGeo(6); g.setIndex([0, 1, 2, 3, 4, 5])
    putBguGeometry(t, BufferGeometryUtils.mergeGroups(g))
    g = countGeo(9); g.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]); g.addGroup(0, 3, 1); g.addGroup(3, 3, 0); g.addGroup(6, 3, 1)
    putBguGeometry(t, BufferGeometryUtils.mergeGroups(g))
    g = countGeo(6); g.setIndex([0, 1, 2, 3, 4, 5]); g.addGroup(0, 2, 0); g.addGroup(2, 3, 0)
    putBguGeometry(t, BufferGeometryUtils.mergeGroups(g))
    g = countGeo(6); g.addGroup(0, 3, 0)
    putBguGeometry(t, BufferGeometryUtils.mergeGroups(g))
    return t.v
  })(), 'mergeGroups')

  // 10: mergeVertices
  sameTrace(run('bgu', [10]), (() => {
    const t = new Trace()
    const dupGeo = () => {
      const g = new BufferGeometry()
      g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.00001, 0, 0, 1, 0, 0, 0, 1, 0], 3))
      return g
    }
    putBguGeometry(t, BufferGeometryUtils.mergeVertices(dupGeo()))
    putBguGeometry(t, BufferGeometryUtils.mergeVertices(dupGeo(), 1e-6))
    let g = new BufferGeometry(); g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.00001, 0, 0], 3)); g.setIndex([0, 1, 2, 3, 2, 1])
    putBguGeometry(t, BufferGeometryUtils.mergeVertices(g))
    g = new BufferGeometry()
    g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.00001, 0, 0, 1, 0, 0, 0, 1, 0], 3))
    g.setAttribute('uv', F32([0, 0, 1, 0, 0, 1, 0.5, 0.5, 1, 0, 0, 1], 2))
    putBguGeometry(t, BufferGeometryUtils.mergeVertices(g))
    g = new BufferGeometry()
    g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.00001, 0, 0], 3))
    g.setAttribute('normal', F32([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    g.setIndex([0, 1, 2, 3, 2, 1])
    g.morphAttributes = {
      position: [F32([0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4], 3)],
      normal: [F32([0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 1, 1], 3)],
    }
    putBguGeometry(t, BufferGeometryUtils.mergeVertices(g))
    const ib = new InterleavedBuffer(new Float32Array([
      0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0.00001, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 5)
    g = new BufferGeometry()
    g.setAttribute('position', interleave(ib, 3, 0)); g.setAttribute('uv', interleave(ib, 2, 3))
    const res = BufferGeometryUtils.mergeVertices(g)
    putBguGeometry(t, res)
    const pa = res.getAttribute('position'), ua = res.getAttribute('uv')
    t.bool(pa.isInterleavedBufferAttribute === true && ua.isInterleavedBufferAttribute === true && pa.data === ua.data)
    g = new BufferGeometry()
    g.setAttribute('position', F64([0, 0, 0, 1, 0, 0, 0, 0, 0], 3))
    g.setAttribute('color', U8([0, 0, 0, 255, 128, 64, 0, 0, 0], 3, true))
    putBguGeometry(t, BufferGeometryUtils.mergeVertices(g))
    g = new BufferGeometry(); g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0.00001, 0, 0, 2, 0, 0], 3))
    putBguGeometry(t, BufferGeometryUtils.mergeVertices(g))
    return t.v
  })(), 'mergeVertices')

  // 11: computeMorphedAttributes
  sameTrace(run('bgu', [11]), (() => {
    const t = new Trace()
    const putOpt = (a) => { t.bool(a !== undefined && a !== null); if (a) putBguAttr(t, a) }
    const putMorphed = (m) => { putBguAttr(t, m.positionAttribute); putOpt(m.normalAttribute); putBguAttr(t, m.morphedPositionAttribute); putOpt(m.morphedNormalAttribute) }
    const morphTargetsGeo = (relative, targets) => {
      const g = new BufferGeometry()
      g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 3))
      g.setAttribute('normal', F32([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
      g.setIndex([0, 1, 2, 2, 1, 3])
      g.morphTargetsRelative = relative
      g.morphAttributes = { position: [], normal: [] }
      for (let ti = 0; ti < targets; ti++) {
        const d = (ti + 1) * 0.5
        g.morphAttributes.position.push(F32([d, 0, 0, 0, d, 0, 0, 0, d, d, d, 0], 3))
        g.morphAttributes.normal.push(F32([0, d, 0, 0, 0, d, d, 0, 0, 0, d, d], 3))
      }
      return g
    }
    const morphed = (influences, g) => {
      const mesh = new Mesh(g, new MeshBasicMaterial())
      if (influences !== null) mesh.morphTargetInfluences = influences
      putMorphed(BufferGeometryUtils.computeMorphedAttributes(mesh))
    }
    morphed([0.5], morphTargetsGeo(false, 1))
    morphed([0.25, 0.75], morphTargetsGeo(true, 2))
    let g = new BufferGeometry()
    g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1], 3))
    g.morphAttributes = { position: [F32([0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4, 0, 0, 5, 0, 0, 6], 3)] }
    morphed([0.5], g)
    const gd = morphTargetsGeo(false, 1); gd.setDrawRange(3, 3)
    morphed([0.5], gd)
    morphed(null, morphTargetsGeo(false, 1))
    morphed([0, 1], morphTargetsGeo(false, 2))
    morphed([0.5], morphTargetsGeo(false, 2))
    const skinned = (g) => {
      const bone = new Bone(); bone.position.set(2, 0.5, 0.25)
      const skeleton = new Skeleton([bone], [new Matrix4()])
      const sm = new SkinnedMesh(g, new MeshBasicMaterial())
      sm.bind(skeleton, new Matrix4())
      bone.updateMatrixWorld(true)
      return sm
    }
    const skinnedGeo = () => {
      const g = new BufferGeometry()
      g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
      g.setAttribute('normal', F32([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
      g.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(12), 4))
      g.setAttribute('skinWeight', F32([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
      g.setIndex([0, 1, 2])
      return g
    }
    putMorphed(BufferGeometryUtils.computeMorphedAttributes(skinned(skinnedGeo())))
    const sg = skinnedGeo()
    sg.morphAttributes = { position: [F32([0, 0, 1, 0, 0, 2, 0, 0, 3], 3)] }
    const sm2 = skinned(sg)
    sm2.morphTargetInfluences = [0.5]
    putMorphed(BufferGeometryUtils.computeMorphedAttributes(sm2))
    return t.v
  })(), 'computeMorphedAttributes')

  // 12: toCreasedNormals
  sameTrace(run('bgu', [12]), (() => {
    const t = new Trace()
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(new BoxGeometry(1, 1, 1)))
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(new BoxGeometry(1, 1, 1), 2.0))
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(new BoxGeometry(1, 1, 1), 2.0, 1e-9))
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(new BoxGeometry(1, 1, 1).toNonIndexed()))
    const foldGeo = () => {
      const g = new BufferGeometry()
      g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 3))
      g.setIndex([0, 1, 2, 0, 3, 1])
      return g
    }
    const splitFoldGeo = () => {
      const g = new BufferGeometry()
      g.setAttribute('position', F32([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.000001, 0, 0, 0, 0, 1, 1.000001, 0, 0], 3))
      g.setIndex([0, 1, 2, 3, 4, 5])
      return g
    }
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(foldGeo()))
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(foldGeo(), 2.0))
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(splitFoldGeo(), 2.0))
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(splitFoldGeo(), 2.0, 1e-9))
    const ib = new InterleavedBuffer(new Float32Array([
      0, 0, 0, 0.25, 0.5, 1, 0, 0, 0.75, 0.5, 0, 1, 0, 0.25, 0.25, 0, 0, 1, 0.5, 0.75]), 5)
    const gint = new BufferGeometry()
    gint.setAttribute('position', interleave(ib, 3, 0)); gint.setAttribute('uv', interleave(ib, 2, 3))
    gint.setIndex([0, 1, 2, 0, 3, 1])
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(gint, 2.0))
    const deg = new BufferGeometry()
    deg.setAttribute('position', F32([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
    putBguGeometry(t, BufferGeometryUtils.toCreasedNormals(deg))
    return t.v
  })(), 'toCreasedNormals')
}
console.log('addons: BufferGeometryUtils matched r188')

// ---------- PLYLoader ----------
{
  const bytesInput = arr => { const b = Array.from(arr); return [b.length, ...b] }
  const utf8 = s => new TextEncoder().encode(s)
  const putPlyMappings = (t, loader) => {
    const pm = loader.propertyNameMapping, pk = Object.keys(pm).sort()
    t.num(pk.length); for (const k of pk) { t.str(k); t.str(pm[k]) }
    const cm = loader.customPropertyMapping, ck = Object.keys(cm).sort()
    t.num(ck.length); for (const k of ck) { t.str(k); t.num(cm[k].length); for (const x of cm[k]) t.str(x) }
  }
  const plyCheck = (label, mode, data) => {
    const text = typeof data === 'string'
    const raw = text ? utf8(data) : (data instanceof Uint8Array ? data : new Uint8Array(data))
    const loader = new PLYLoader()
    const t = new Trace()
    if (mode >= 2) {
      loader.setPropertyNameMapping({ color_x: 'red', color_y: 'green', color_z: 'blue' })
      loader.setCustomPropertyNameMapping({ customAttribute: ['custom_property_a', 'custom_property_b'] })
      putPlyMappings(t, loader)
    }
    const g = (mode === 0 || mode === 2) ? loader.parse(new TextDecoder().decode(raw)) : loader.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
    putGeometry(t, g)
    const input = [mode, ...bytesInput(raw)]
    sameTrace(run('ply', input), t.v, `PLYLoader ${label}`, 1e-5)
  }
  const lines = (...a) => a.join('\n') + '\n'

  const asciiA = lines(
    'ply', 'format ascii 1.0', 'comment made by test',
    'element vertex 3',
    'property float x', 'property float y', 'property float z',
    'property float nx', 'property float ny', 'property float nz',
    'property float s', 'property float t',
    'property uchar red', 'property uchar green', 'property uchar blue',
    'element face 1',
    'property list uchar int vertex_indices',
    'end_header',
    '0 0 0 0 0 1 0 0 255 0 0',
    '1 0 0 0 0 1 1 0 0 255 0',
    '0 1 0 0 0 1 0 1 0 0 255',
    '3 0 1 2',
  )
  plyCheck('ascii text', 0, asciiA)
  plyCheck('ascii bytes', 1, asciiA)
  const asciiCRLF = asciiA.replace(/\n/g, '\r\n')
  plyCheck('ascii crlf text', 0, asciiCRLF)
  plyCheck('ascii crlf bytes', 1, asciiCRLF)

  const asciiAlias = lines(
    'ply', 'format ascii 1.0', 'obj_info some info', 'comment another comment', '',
    'element vertex 2',
    'property double px', 'property float py', 'property float pz',
    'property float normalx', 'property float normaly', 'property float normalz',
    'property float u', 'property float v',
    'property uchar red', 'property uchar green', 'property uchar blue',
    'element face 1',
    'property list uchar uint vertex_index',
    'property list uchar float texcoord',
    'end_header',
    '0.125 0.5 1.5 0 1 0 0.25 0.75 10 20 30',
    '2.5 -1.25 0.5 0 0 1 1 0.5 200 100 50',
    '4 0 1 0 1 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8',
  )
  plyCheck('ascii aliases and quad texcoord', 0, asciiAlias)
  plyCheck('ascii aliases bytes', 1, asciiAlias)

  const asciiFaceColor = lines(
    'ply', 'format ascii 1.0',
    'element vertex 3',
    'property float x', 'property float y', 'property float z',
    'element face 1',
    'property list uchar int vertex_indices',
    'property uchar red', 'property uchar green', 'property uchar blue',
    'end_header',
    '0 0 0', '1 0 0', '0 1 0',
    '3 0 1 2',
  )
  plyCheck('ascii face color', 0, asciiFaceColor)

  const asciiMapped = lines(
    'ply', 'format ascii 1.0', 'weird_header_line 1 2 3',
    'element vertex 3',
    'property float x', 'property float y', 'property float z',
    'property float color_x', 'property float color_y', 'property float color_z',
    'property int custom_property_a', 'property int custom_property_b',
    'element face 1',
    'property list uchar int vertex_indices',
    'end_header',
    '0 0 0 0.25 0.5 1.0 -5 200000',
    '1 0 0 0.1 0.2 0.3 7 -3',
    '0 1 0 0.5 0.75 0.125 0 1',
    '3 0 1 2',
  )
  plyCheck('ascii mapped float colors custom int32', 2, asciiMapped)
  plyCheck('ascii mapped bytes', 3, asciiMapped)

  const asciiMappedMixed = lines(
    'ply', 'format ascii 1.0',
    'element vertex 2',
    'property float x', 'property float y', 'property float z',
    'property float color_x', 'property float color_y', 'property float color_z',
    'property short custom_property_a', 'property int custom_property_b',
    'end_header',
    '0 0 0 0.5 0.5 0.5 -7 42',
    '1 2 3 1.0 0.25 0.75 300 -400',
  )
  plyCheck('ascii mapped mixed custom types', 2, asciiMappedMixed)

  const asciiTypes = lines(
    'ply', 'format ascii 1.0',
    'element vertex 2',
    'property float x', 'property float y', 'property float z',
    'property ushort red', 'property ushort green', 'property ushort blue',
    'end_header',
    '0 0 0 65535 32768 0',
    '1 2 3 1000 2000 3000',
  )
  plyCheck('ascii ushort colors', 0, asciiTypes)

  const asciiPointCloud = lines(
    'ply', 'format ascii 1.0',
    'element vertex 4',
    'property float x', 'property float y', 'property float z',
    'end_header',
    '0 0 0', '1.5e1 -2.5 0.125', '0.333333 1 2', '3 4 5',
  )
  plyCheck('ascii point cloud', 0, asciiPointCloud)

  const asciiTruncated = lines(
    'ply', 'format ascii 1.0',
    'element vertex 5',
    'property float x', 'property float y', 'property float z',
    'end_header',
    '0 0 0',
    '1 2 3',
  )
  plyCheck('ascii truncated vertex count', 0, asciiTruncated)

  // binary little endian
  {
    const header = lines(
      'ply', 'format binary_little_endian 1.0',
      'element vertex 2',
      'property float x', 'property float y', 'property float z',
      'property uchar red', 'property uchar green', 'property uchar blue',
      'element face 1',
      'property list uchar int vertex_indices',
      'end_header',
    )
    const hb = utf8(header)
    const body = new ArrayBuffer(2 * 15 + 1 + 12)
    const dv = new DataView(body)
    let at = 0
    for (const [x, y, z, r, g, b] of [[0, 0, 0, 255, 0, 0], [1, 0.5, -2, 0, 128, 64]]) {
      dv.setFloat32(at, x, true); at += 4
      dv.setFloat32(at, y, true); at += 4
      dv.setFloat32(at, z, true); at += 4
      dv.setUint8(at, r); at += 1; dv.setUint8(at, g); at += 1; dv.setUint8(at, b); at += 1
    }
    dv.setUint8(at, 3); at += 1
    dv.setInt32(at, 0, true); at += 4
    dv.setInt32(at, 1, true); at += 4
    dv.setInt32(at, 0, true); at += 4
    const all = new Uint8Array(hb.length + body.byteLength)
    all.set(hb, 0); all.set(new Uint8Array(body), hb.length)
    plyCheck('binary little endian', 1, all)
  }

  // binary big endian with doubles, shorts, ushorts and quad texcoords
  {
    const header = lines(
      'ply', 'format binary_big_endian 1.0',
      'element vertex 4',
      'property double x', 'property double y', 'property double z',
      'property short nx', 'property short ny', 'property short nz',
      'property ushort red', 'property ushort green', 'property ushort blue',
      'property float s', 'property float t',
      'element face 1',
      'property list uchar int vertex_indices',
      'property list uchar float texcoord',
      'end_header',
    )
    const hb = utf8(header)
    const verts = [
      [0, 0, 0, 0, 0, 32767, 65535, 0, 0, 0, 0],
      [1, 0, 0, 0, 0, 32767, 0, 65535, 0, 1, 0],
      [1, 1, 0, 0, 0, 32767, 0, 0, 65535, 1, 1],
      [0, 1, 0, 0, 0, 32767, 32768, 32768, 32768, 0, 1],
    ]
    const body = new ArrayBuffer(4 * (24 + 6 + 6 + 8) + 1 + 16 + 1 + 32)
    const dv = new DataView(body)
    let at = 0
    for (const v of verts) {
      dv.setFloat64(at, v[0], false); at += 8
      dv.setFloat64(at, v[1], false); at += 8
      dv.setFloat64(at, v[2], false); at += 8
      dv.setInt16(at, v[3], false); at += 2
      dv.setInt16(at, v[4], false); at += 2
      dv.setInt16(at, v[5], false); at += 2
      dv.setUint16(at, v[6], false); at += 2
      dv.setUint16(at, v[7], false); at += 2
      dv.setUint16(at, v[8], false); at += 2
      dv.setFloat32(at, v[9], false); at += 4
      dv.setFloat32(at, v[10], false); at += 4
    }
    dv.setUint8(at, 4); at += 1
    for (const i of [0, 1, 2, 3]) { dv.setInt32(at, i, false); at += 4 }
    dv.setUint8(at, 8); at += 1
    for (const u of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]) { dv.setFloat32(at, u, false); at += 4 }
    const all = new Uint8Array(hb.length + body.byteLength)
    all.set(hb, 0); all.set(new Uint8Array(body), hb.length)
    plyCheck('binary big endian doubles', 1, all)
  }
}
console.log('addons: PLYLoader matched r188')

// ---------- OBJLoader ----------
{
  class StubCreator {
    constructor() { this.m = {} }
    create(name) { return this.m[name] }
    set(name, mat) { this.m[name] = mat }
  }
  const putObjMaterial = (t, m) => {
    t.str(m.type); t.str(m.name)
    if (m.type === 'MeshPhongMaterial') t.bool(m.flatShading === true)
    t.bool(m.vertexColors === true)
    t.num(m.color.r); t.num(m.color.g); t.num(m.color.b)
    if (m.type === 'PointsMaterial') { t.num(m.size); t.bool(m.sizeAttenuation === true) }
    t.bool(m.map !== null && m.map !== undefined)
  }
  const putObjGroup = (t, container) => {
    t.str(container.type)
    t.num(container.children.length)
    for (const child of container.children) {
      t.str(child.type); t.str(child.name); putGeometry(t, child.geometry)
      const list = Array.isArray(child.material) ? child.material : []
      t.num(list.length)
      for (const m of list.length ? list : [child.material]) putObjMaterial(t, m)
    }
  }
  const objCheck = (label, mode, text) => {
    const loader = new OBJLoader()
    const t = new Trace()
    if (mode === 1) {
      const creator = new StubCreator()
      const red = new MeshPhongMaterial(); red.name = 'creatorRed'; red.color.setRGB(0.8, 0.1, 0.2)
      creator.set('red', red)
      const blue = new MeshPhongMaterial(); blue.name = 'creatorBlue'; blue.color.setRGB(0.1, 0.2, 0.8)
      creator.set('blue', blue)
      loader.setMaterials(creator)
    }
    t.bool(loader.materials !== null && loader.materials !== undefined)
    putObjGroup(t, loader.parse(text))
    sameTrace(run('obj', [mode, ...strInput(text)]), t.v, `OBJLoader ${label}`, 1e-6)
  }
  const lines = (...a) => a.join('\n') + '\n'

  objCheck('basic text', 0, lines(
    '# a comment',
    'mtllib model.mtl',
    'o first',
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0', 'v 1 1 0',
    'vt 0 0', 'vt 1 0', 'vt 0 1', 'vt 1 1',
    'vn 0 0 1',
    'usemtl red',
    's off',
    'f 1/1/1 2/2/1 3/3/1',
    'f 2/2/1 4/4/1 3/3/1',
    'g second object',
    'v 0 0 1', 'v 1 0 1', 'v 0 1 1',
    'f -3 -2 -1',
  ))

  objCheck('vertex colors', 0, lines(
    'v 0 0 0 1 0 0',
    'v 1 0 0 0 1 0',
    'v 0 1 0 0 0 1',
    'f 1 2 3',
  ))

  objCheck('points', 0, lines(
    'v 0 0 0', 'v 1 2 3', 'v 0 1 0',
    'p 1 2',
    'p -1',
  ))

  objCheck('lines no uv', 0, lines(
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0',
    'l 1 2 3',
  ))

  objCheck('lines with uv', 0, lines(
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0',
    'vt 0 0', 'vt 1 0', 'vt 0.5 0.5',
    'l 1/1 2/2 3/3',
  ))

  objCheck('quads and ngons', 0, lines(
    'v 0 0 0', 'v 1 0 0', 'v 1 1 0', 'v 0 1 0', 'v 0.5 2 0',
    'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1', 'vt 0.5 1',
    'vn 0 0 1',
    'f 1/1/1 2/2/1 3/3/1 4/4/1',
    'f 1//1 3//1 5//1',
    'f 1/1 2/2 3/3 4/4 5/5',
  ))

  objCheck('multi material and inheritance', 0, lines(
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0', 'v 1 1 0',
    'usemtl m1',
    'f 1 2 3',
    'usemtl m2',
    'f 2 4 3',
    'usemtl m3',
    'o next',
    'f 1 2 3',
  ))

  objCheck('smooth off', 0, lines(
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0',
    's off',
    'usemtl soft',
    'f 1 2 3',
  ))

  objCheck('smooth on', 0, lines(
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0',
    's 1',
    'usemtl flat',
    'f 1 2 3',
  ))

  objCheck('point cloud plain', 0, lines(
    'v 0 0 0', 'v 1 2 3',
  ))

  objCheck('point cloud colored', 0, lines(
    'v 0 0 0 1 0 0', 'v 1 2 3 0 1 0',
  ))

  objCheck('empty', 0, lines('# nothing here', ''))

  objCheck('crlf and continuation', 0, lines(
    'v 0 0 \\',
    '0',
    'v 1 0 0',
    'v 0 1 0',
    'f 1 2 \\',
    '3',
  ).replace(/\n/g, '\r\n'))

  objCheck('smooth spacing and unknown lines', 0, lines(
    'mtllib  a.mtl',
    'usemap something',
    's  OFF',
    'usemtl spaced',
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0',
    'f 1 2 3',
    'o empty object',
    's  1',
    'v 9 9 9',
    'o real',
    'f 1 2 3',
  ))

  objCheck('creator mesh', 1, lines(
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0',
    'usemtl red',
    'f 1 2 3',
  ))

  objCheck('creator line', 1, lines(
    'v 0 0 0', 'v 1 0 0',
    'usemtl red',
    'l 1 2',
  ))

  objCheck('creator points', 1, lines(
    'v 0 0 0', 'v 1 2 3',
    'usemtl blue',
    'p 1 2',
  ))

  objCheck('creator missing material', 1, lines(
    'v 0 0 0', 'v 1 0 0', 'v 0 1 0',
    'usemtl green',
    'f 1 2 3',
  ))
}
console.log('addons: OBJLoader matched r188')

// ---------- STLLoader ----------
{
  const bytesIn = arr => { const b = Array.from(arr); return [b.length, ...b] }
  const stlCheck = (label, raw) => {
    const bytes = Uint8Array.from(raw)
    const loader = new STLLoader()
    const t = new Trace()
    let g = null
    try { g = loader.parse(bytes.buffer) } catch (e) { t.num(1) }
    if (g !== null) { t.num(10); putGeometry(t, g) }
    sameTrace(run('stl', bytesIn(bytes)), t.v, 'STLLoader ' + label)
  }
  const lines = (...a) => a.join('\n') + '\n'
  const facet = (normal, vs) => lines('facet normal ' + normal, 'outer loop',
    ...vs.map(v => 'vertex ' + v), 'endloop', 'endfacet')
  const solid = (name, body) => 'solid ' + name + '\n' + body + 'endsolid ' + name + '\n'

  // Text: two solids keep one group each, and a name with a space.
  stlCheck('ascii solids', solid('cube one', facet('0 0 1', ['0 0 0', '1 0 0', '0 1 0']) + facet('0 0 1', ['1 0 0', '1 1 0', '0 1 0'])) +
    solid('second', facet('0.5 -0.5 1e-3', ['-1.5 2 .5', '3 4 5', '6 7 8'])))
  // Text: signs, exponents, trailing dots.
  stlCheck('ascii numbers', solid('numbers', facet('+1 -2.5e+2 .25', ['-0.0 +1.5 2.', '1e2 -1e-2 3', '4 5 6'])))
  // Text: a facet with no normal keeps the normal of the face before it, as r188 does.
  stlCheck('ascii missing normal', solid('a', facet('0 1 0', ['0 0 0', '1 0 0', '0 1 0']) + lines('facet', 'outer loop', 'vertex 2 3 4', 'vertex 5 6 7', 'vertex 8 9 10', 'endloop', 'endfacet')))
  // Text: two normals and four vertices in one facet are kept, with the last normal.
  stlCheck('ascii extra normal and vertex', solid('b', lines('facet normal 0 0 1 normal 9 8 7', 'outer loop',
    'vertex 0 0 0 normal 1 2 3', 'vertex 1 0 0', 'vertex 0 1 0', 'vertex 1 1 0', 'endloop', 'endfacet')))
  // Text: a solid without endfacet, a solid without endsolid, and text outside a solid.
  stlCheck('ascii cut solid', solid('c', 'facet normal 0 0 1\nouter loop\nvertex 0 0 0\n'))
  stlCheck('ascii no endsolid', 'solid d\nfacet normal 0 0 1\n')
  stlCheck('ascii outside facets', 'facet normal 0 0 1\nvertex 1 2 3\nendfacet\n' + solid('e', facet('0 0 1', ['0 0 0', '1 0 0', '0 1 0'])))
  // Text: a file shorter than the 84 bytes that r188 reads first is an error there too.
  stlCheck('ascii short', 'solid x\nendsolid x\n')

  // Binary: 84 bytes of header and face count, then one 50-byte face each.
  const binary = ({ header, color, at, faces, count }) => {
    const bytes = new Uint8Array(84 + faces.length * 50)
    bytes.fill(32, 0, 80)
    for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i)
    if (color) { bytes.set([67, 79, 76, 79, 82, 61], at ?? 5); bytes.set(color, (at ?? 5) + 6) }
    const dv = new DataView(bytes.buffer)
    dv.setUint32(80, count ?? faces.length, true)
    faces.forEach((f, k) => {
      const start = 84 + k * 50
      for (let c = 0; c < 3; c++) dv.setFloat32(start + c * 4, f.normal[c], true)
      for (let v = 0; v < 3; v++) for (let c = 0; c < 3; c++) dv.setFloat32(start + 12 + v * 12 + c * 4, f.vertices[v][c], true)
      dv.setUint16(start + 48, f.attribute ?? 0, true)
    })
    return bytes
  }
  const face = (normal, vertices, attribute) => ({ normal, vertices, attribute })
  const f1 = face([0, 0, 1], [[0, 0, 0], [1, 0, 0], [0, 1, 0]])
  const f2 = face([0.5, 0.5, -0.5], [[1, 2, 3], [-1, -2, -3], [0.25, 1e-3, 7]], 0)
  stlCheck('binary', binary({ header: 'solid binary stl', faces: [f1, f2] }))
  stlCheck('binary empty', binary({ header: 'empty', faces: [] }))
  // Binary with COLOR=rgba in the header: the default color, and the packed color of each face.
  stlCheck('binary color', binary({ header: 'colored', color: [255, 128, 0, 255], faces: [
    face([0, 0, 1], [[0, 0, 0], [1, 0, 0], [0, 1, 0]], 0x8000),
    face([0, 0, 1], [[1, 0, 0], [1, 1, 0], [0, 1, 0]], 0x001f),
    face([0, 0, 1], [[0, 0, 1], [1, 0, 1], [0, 1, 1]], 0x7fff)] }))
  stlCheck('binary color at 70', binary({ header: 'colored', color: [10, 20, 30, 255], at: 70, faces: [face([0, 0, 1], [[0, 0, 0], [1, 0, 0], [0, 1, 0]], 0x8000)] }))
  // A binary file whose header begins with solid is still binary when its length matches its face count.
  stlCheck('binary solid header', binary({ header: 'solid fake ascii', faces: [f1] }))
  // Binary: a face count past the end of the file is an error and no allocation.
  stlCheck('binary short', binary({ header: 'short', faces: [f1], count: 2 }))
  stlCheck('binary huge count', binary({ header: 'huge', faces: [f1], count: 0xffffffff }))
  // The models of the r188 example webgl_loader_stl: an ASCII disk, a binary head and a colored binary file.
  for (const file of ['slotted_disk.stl', 'pr2_head_pan.stl', 'colored.stl']) stlCheck('r188 ' + file, readFileSync('test/addons/assets/' + file))
}
console.log('addons: STLLoader matched r188')

// ---------- TGALoader ----------
{
  const tgaIn = arr => { const b = Array.from(arr); return [b.length, ...b] }
  const tgaCheck = (label, raw) => {
    const bytes = Uint8Array.from(raw)
    const t = new Trace()
    let r = null
    try { r = new TGALoader().parse(bytes.buffer) } catch (e) { t.num(1) }
    if (r !== null) {
      t.num(10)
      t.num(r.width); t.num(r.height); t.bool(r.flipY === true); t.bool(r.generateMipmaps === true)
      t.num(r.minFilter); t.num(r.format ?? 1023); t.num(r.type ?? 1009)
      const data = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)
      t.num(data.length)
      for (const b of data) t.num(b)
    }
    sameTrace(run('tga', tgaIn(bytes)), t.v, 'TGALoader ' + label)
  }
  const tgaFile = o => Uint8Array.from([
    (o.id ?? []).length, o.ctype ?? 0, o.type ?? 2, (o.cindex ?? 0) & 255, (o.cindex ?? 0) >> 8,
    (o.clen ?? 0) & 255, (o.clen ?? 0) >> 8, o.csize ?? 0, 0, 0, 0, 0,
    o.width & 255, o.width >> 8, o.height & 255, o.height >> 8, o.pixel, o.flags ?? 0,
    ...(o.id ?? []), ...(o.palette ?? []), ...(o.pixels ?? []),
  ])
  const ramp = (n, start, step) => Array.from({ length: n }, (_, i) => (start + i * step) & 255)

  // 24-bit RGB in all four corner orders: the first row of the file is the bottom or the top, left or right.
  const rgb24 = ramp(18, 10, 7)
  for (const [name, flags] of [['bottom left', 0], ['bottom right', 0x10], ['top left', 0x20], ['top right', 0x30]]) {
    tgaCheck('rgb24 ' + name, tgaFile({ width: 3, height: 2, pixel: 24, flags, pixels: rgb24 }))
  }
  tgaCheck('rgb32', tgaFile({ width: 2, height: 2, pixel: 32, flags: 0x20, pixels: ramp(16, 1, 3) }))
  tgaCheck('rgb16', tgaFile({ width: 2, height: 2, pixel: 16, flags: 0x20, pixels: [0x00, 0x7c, 0xff, 0x7f, 0x1f, 0x00, 0xe0, 0x03, 0x00, 0x80, 0x34, 0x12, 0xff, 0xff, 0x55, 0xaa] }))
  tgaCheck('grey8', tgaFile({ type: 3, width: 2, height: 2, pixel: 8, flags: 0x20, pixels: [0, 90, 180, 255] }))
  tgaCheck('grey16', tgaFile({ type: 3, width: 2, height: 2, pixel: 16, flags: 0, pixels: [1, 2, 3, 4, 5, 6, 7, 8] }))
  const palette = [1, 2, 3, 10, 20, 30, 100, 150, 200, 250, 251, 252]
  tgaCheck('indexed8', tgaFile({ type: 1, ctype: 1, csize: 24, clen: 4, width: 2, height: 2, pixel: 8, flags: 0x20, palette, pixels: [0, 1, 2, 3] }))
  tgaCheck('indexed8 offset', tgaFile({ type: 1, ctype: 1, csize: 24, clen: 2, cindex: 2, width: 2, height: 1, pixel: 8, flags: 0x20, palette: [9, 8, 7, 6, 5, 4], pixels: [2, 3] }))
  tgaCheck('indexed8 outside palette', tgaFile({ type: 1, ctype: 1, csize: 24, clen: 2, width: 2, height: 1, pixel: 8, flags: 0x20, palette: [9, 8, 7, 6, 5, 4], pixels: [0, 5] }))
  tgaCheck('indexed8 with 16 bits', tgaFile({ type: 1, ctype: 1, csize: 24, clen: 1, width: 1, height: 1, pixel: 16, palette: [1, 2, 3], pixels: [0, 0] }))
  tgaCheck('indexed16 two pixels', tgaFile({ type: 1, ctype: 1, csize: 24, clen: 1, width: 2, height: 1, pixel: 16, palette: [1, 2, 3], pixels: [10, 20, 30, 40] }))
  tgaCheck('id field', tgaFile({ id: [1, 2, 3, 4, 5], width: 1, height: 1, pixel: 24, flags: 0x20, pixels: [1, 2, 3] }))

  // Run-length packing: one repeated pixel, then a run of written pixels.
  tgaCheck('rle rgb24', tgaFile({ type: 10, width: 3, height: 2, pixel: 24, flags: 0x20, pixels: [0x82, 10, 20, 30, 0x02, 40, 50, 60, 70, 80, 90, 100, 110, 120] }))
  tgaCheck('rle rgb32', tgaFile({ type: 10, width: 2, height: 2, pixel: 32, flags: 0x20, pixels: [0x81, 1, 2, 3, 4, 0x01, 5, 6, 7, 8, 9, 10, 11, 12] }))
  tgaCheck('rle grey8', tgaFile({ type: 11, width: 4, height: 1, pixel: 8, flags: 0x20, pixels: [0x83, 77, 0x80, 200] }))
  tgaCheck('rle grey16', tgaFile({ type: 11, width: 3, height: 1, pixel: 16, flags: 0x20, pixels: [0x81, 1, 2, 0x00, 3, 4] }))
  tgaCheck('rle indexed', tgaFile({ type: 9, ctype: 1, csize: 24, clen: 2, width: 4, height: 1, pixel: 8, flags: 0x20, palette: [9, 8, 7, 6, 5, 4], pixels: [0x81, 1, 0x01, 0, 1] }))
  tgaCheck('rle raw past end', tgaFile({ type: 10, width: 1, height: 1, pixel: 24, flags: 0x20, pixels: [0x02, 1, 2, 3, 4, 5, 6, 7, 8, 9] }))

  // A broken header is an error, as r188 throws.
  tgaCheck('no data type', tgaFile({ type: 0, width: 1, height: 1, pixel: 24 }))
  tgaCheck('bad type', tgaFile({ type: 5, width: 1, height: 1, pixel: 24 }))
  tgaCheck('indexed no colormap', tgaFile({ type: 1, width: 1, height: 1, pixel: 8, pixels: [0] }))
  tgaCheck('indexed colormap size 16', tgaFile({ type: 1, ctype: 1, csize: 16, clen: 1, width: 1, height: 1, pixel: 8, palette: [0, 0], pixels: [0] }))
  tgaCheck('rgb with colormap', tgaFile({ type: 2, ctype: 1, csize: 24, clen: 1, width: 1, height: 1, pixel: 24, palette: [1, 2, 3], pixels: [1, 2, 3] }))
  tgaCheck('zero width', tgaFile({ width: 0, height: 1, pixel: 24 }))
  tgaCheck('zero height', tgaFile({ width: 1, height: 0, pixel: 24 }))
  tgaCheck('bad pixel size', tgaFile({ width: 1, height: 1, pixel: 12, pixels: [0, 0] }))
  tgaCheck('rle run past end', tgaFile({ type: 10, width: 2, height: 1, pixel: 24, flags: 0x20, pixels: [0x84, 1, 2, 3] }))
  // r188 allocates width * height * 4 bytes for the picture before it reads a pixel: 17 GB here.
  const tgaRejects = (label, raw) => {
    const got = run('tga', tgaIn(Uint8Array.from(raw)))
    assert.deepEqual(got, [1], 'TGALoader ' + label + ' should be an error')
  }
  tgaRejects('huge', tgaFile({ width: 65535, height: 65535, pixel: 32, pixels: [] }))
  tgaRejects('rgb 8 bits', tgaFile({ type: 2, width: 2, height: 1, pixel: 8, pixels: [1, 2] }))
  // The textures of the r188 example webgl_loader_texture_tga: 256 by 256, grey and indexed.
  for (const file of ['crate_grey8.tga', 'crate_color8.tga']) tgaCheck('r188 ' + file, readFileSync('test/addons/assets/' + file))
  // A cut file gives a result or an error, as r188 does (1 an error, otherwise a picture).
  const tgaEither = (label, raw) => {
    const bytes = Uint8Array.from(raw)
    const got = run('tga', tgaIn(bytes))
    assert(got.length === 1 && got[0] === 1 || got[0] === 10, 'TGALoader ' + label + ': ' + JSON.stringify(got.slice(0, 4)))
  }
  tgaEither('short header', [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 24, 0])
  tgaEither('id past end', [200, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 24, 0, 9, 9])
  tgaEither('cut pixel data', tgaFile({ width: 2, height: 2, pixel: 24, flags: 0x20, pixels: [1, 2, 3] }))
  tgaEither('rle cut', tgaFile({ type: 10, width: 2, height: 1, pixel: 24, flags: 0x20, pixels: [0x81, 1, 2] }))
}
console.log('addons: TGALoader matched r188')

// ---------- MTLLoader ----------
{
  // r188 loads a map with an HTMLImageElement: the stub gives ImageLoader an element without a browser.
  if (globalThis.document === undefined) globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, src: '' }) }
  const mtlIn = arr => { const b = Array.from(arr); return [b.length, ...b] }
  const putMtlTex = (t, trace) => {
    trace.num(t.repeat.x); trace.num(t.repeat.y); trace.num(t.offset.x); trace.num(t.offset.y)
    trace.num(t.wrapS); trace.num(t.wrapT); trace.str(t.colorSpace)
  }
  const putMtlMap = (t, trace) => { trace.bool(t !== null && t !== undefined); if (t) putMtlTex(t, trace) }
  const putMtlMaterial = (trace, m) => {
    trace.str(m.type); trace.str(m.name); trace.num(m.side)
    trace.num(m.color.r); trace.num(m.color.g); trace.num(m.color.b)
    trace.num(m.specular.r); trace.num(m.specular.g); trace.num(m.specular.b)
    trace.num(m.emissive.r); trace.num(m.emissive.g); trace.num(m.emissive.b)
    trace.num(m.shininess); trace.num(m.opacity); trace.bool(m.transparent === true)
    trace.num(m.bumpScale); trace.num(m.displacementBias); trace.num(m.displacementScale)
    for (const key of ['map', 'specularMap', 'emissiveMap', 'normalMap', 'bumpMap', 'displacementMap', 'alphaMap']) putMtlMap(m[key], trace)
  }
  const mtlCheck = (label, { options, resourcePath = '', text, path = '', names = [] }) => {
    const loader = new MTLLoader()
    if (resourcePath) loader.setResourcePath(resourcePath)
    if (options) loader.setMaterialOptions(options)
    const creator = loader.parse(text, path)
    const trace = new Trace()
    if (options) {
      const read = loader.materialOptions
      trace.bool(read !== null && read !== undefined)
      if (read) {
        trace.bool(read.side !== undefined); if (read.side !== undefined) trace.num(read.side)
        trace.bool(read.wrap !== undefined); if (read.wrap !== undefined) trace.num(read.wrap)
        trace.bool(read.normalizeRGB === true); trace.bool(read.ignoreZeroRGBs === true); trace.bool(read.invertTrProperty === true)
      }
    }
    trace.str(creator.baseUrl); trace.num(creator.side); trace.num(creator.wrap)
    creator.preload()
    for (const name of names) {
      const m = creator.create(name)
      trace.bool(m !== undefined && m !== null)
      if (m) putMtlMaterial(trace, m)
    }
    const array = creator.getAsArray()
    trace.num(array.length)
    for (const m of array) { trace.str(m.name); trace.num(creator.getIndex(m.name)) }
    const input = [options ? 1 : 0, options?.side ?? -1, options?.wrap ?? -1, options?.normalizeRGB ? 1 : 0, options?.ignoreZeroRGBs ? 1 : 0, options?.invertTrProperty ? 1 : 0,
      ...strInput(resourcePath), ...strInput(text), ...strInput(path), names.length, ...names.flatMap(n => strInput(n))]
    sameTrace(run('mtl', input), trace.v, 'MTLLoader ' + label, 1e-6)
  }
  const mtl = (...a) => a.join('\n') + '\n'

  const full = mtl(
    '# a comment',
    'newmtl red',
    'Ns 30.0000', 'Ka 0.64 0.64 0.64', 'Kd 1 0 0', 'Ks 0.05 0.05 0.05', 'Ke 0 0.5 1', 'd 0.5', 'illum 2',
    'newmtl plain',
    'Kd 0.25 0.5 0.75', 'Ns 100', 'd 1.0',
    'newmtl empty',
  )
  mtlCheck('colors and scalars', { text: full, path: 'models/obj/', names: ['red', 'plain', 'empty', 'missing'] })
  mtlCheck('with options', { options: { side: 2, wrap: 1000 }, text: full, path: 'models/obj/', names: ['red'] })
  mtlCheck('normalize and ignore zeros', { options: { normalizeRGB: true, ignoreZeroRGBs: true }, text: mtl('newmtl a', 'Kd 255 0 0', 'Ks 0 0 0', 'Ns 10', 'newmtl b', 'Kd 0 0 0', 'Kd 0 255 0'), path: 'x/', names: ['a', 'b'] })
  mtlCheck('resource path first', { resourcePath: 'res/', text: full, path: 'models/', names: ['plain'] })
  // tr is the transparency that inverts with the option, and a value of 0 keeps the material opaque.
  const tr = mtl('newmtl t', 'Kd 1 1 1', 'tr 0.25', 'newmtl u', 'tr 0')
  mtlCheck('tr', { text: tr, path: 'p/', names: ['t', 'u'] })
  mtlCheck('tr inverted', { options: { invertTrProperty: true }, text: tr, path: 'p/', names: ['t', 'u'] })
  // A name that the file gives twice keeps its first place in the array and takes the lines of the second.
  mtlCheck('repeated name', { text: mtl('newmtl a', 'Kd 1 0 0', 'newmtl b', 'Kd 0 1 0', 'newmtl a', 'Kd 0 0 1', 'Ns 7'), path: 'p/', names: ['a', 'b'] })
  // Lines before the first newmtl belong to no material.
  mtlCheck('lines before newmtl', { text: mtl('Kd 1 1 1', 'Ns 3', 'newmtl a', 'Kd 0 0 1'), path: 'p/', names: ['a'] })
  // Map lines: the first map of a kind wins, and -bm, -mm, -s and -o are read out of the line.
  mtlCheck('maps', { text: mtl('newmtl m', 'Kd 1 1 1', 'map_Kd -s 2 3 -o 0.25 0.5 -bm 4 -mm 0.1 2 textures/a.png with space.png', 'map_ks spec.png', 'map_ke glow.png', 'norm nrm.png', 'bump -bm 0.5 bump.png', 'map_bump ignored.png', 'disp -mm 0.5 3 disp.png', 'map_d alpha.png'), path: 'textures/', names: ['m'] })
  // A material with an empty value and a repeated map line.
  mtlCheck('empty value and repeated map', { text: mtl('newmtl e', 'Kd 1 0 0', 'map_Kd', 'map_Kd first.png', 'map_Kd second.png', 'ns'), path: 'p/', names: ['e'] })
  // Properties before the first newmtl of the file and an empty text.
  mtlCheck('empty text', { text: '', path: 'p/', names: ['a'] })
  mtlCheck('crlf', { text: 'newmtl a\r\nKd 1 0 0\r\nNS 12\r\nmap_Kd\r\n', path: 'p/', names: ['a'] })
  // The key ends at a space, not at a tab, as in r188.
  mtlCheck('tab in key', { text: 'newmtl a\nKd\t1 2 3\nNs 12\n', path: 'p/', names: ['a'] })
}
console.log('addons: MTLLoader matched r188')

// The load and loadAsync paths of the three loaders compile, and which 0 starts no request in this hostless test.
assert.equal(run('loads', [0])[0], 1)
console.log('addons: the load paths of STLLoader, TGALoader and MTLLoader compile')

// ---------- OBJLoader with the materials of MTLLoader ----------
{
  const putObjMtl = (trace, container) => {
    trace.str(container.type); trace.num(container.children.length)
    for (const child of container.children) {
      trace.str(child.type); trace.str(child.name); putGeometry(trace, child.geometry)
      const list = Array.isArray(child.material) ? child.material : []
      trace.num(list.length)
      for (const m of list.length ? list : [child.material]) putMtlMaterial(trace, m)
    }
  }
  // putMtlMaterial of the MTLLoader block is not in scope here: the same fields again for one material.
  const putMtlMaterial = (trace, m) => {
    trace.str(m.type); trace.str(m.name); trace.num(m.side)
    trace.num(m.color.r); trace.num(m.color.g); trace.num(m.color.b)
    trace.num(m.specular.r); trace.num(m.specular.g); trace.num(m.specular.b)
    trace.num(m.emissive.r); trace.num(m.emissive.g); trace.num(m.emissive.b)
    trace.num(m.shininess); trace.num(m.opacity); trace.bool(m.transparent === true)
    trace.num(m.bumpScale); trace.num(m.displacementBias); trace.num(m.displacementScale)
    for (const key of ['map', 'specularMap', 'emissiveMap', 'normalMap', 'bumpMap', 'displacementMap', 'alphaMap']) {
      const t = m[key]
      trace.bool(t !== null && t !== undefined)
      if (t) { trace.num(t.repeat.x); trace.num(t.repeat.y); trace.num(t.offset.x); trace.num(t.offset.y); trace.num(t.wrapS); trace.num(t.wrapT); trace.str(t.colorSpace) }
    }
  }
  const objMtlCheck = (label, mtlText, objText, path) => {
    const creator = new MTLLoader().parse(mtlText, path)
    creator.preload()
    const container = new OBJLoader().setMaterials(creator).parse(objText)
    const trace = new Trace()
    putObjMtl(trace, container)
    sameTrace(run('objmtl', [...strInput(mtlText), ...strInput(objText), ...strInput(path)]), trace.v, 'OBJLoader with MTLLoader ' + label, 1e-6)
  }
  const mtlText = ['# two materials', 'newmtl skin', 'Ns 30', 'Kd 0.64 0.5 0.5', 'Ks 0.05 0.05 0.05', 'd 1.0', 'map_Kd -s 2 2 skin.png', 'newmtl cloth', 'Ns 5', 'Kd 0 0 1', 'Ke 0 0 0.25', 'd 0.75', 'map_Kd -o 0.5 0.25 cloth.png', ''].join('\n')
  const objText = ['mtllib model.mtl', 'o head', 'v 0 0 0', 'v 1 0 0', 'v 0 1 0', 'v 1 1 0', 'vt 0 0', 'vt 1 0', 'vt 0 1', 'vt 1 1', 'vn 0 0 1', 'usemtl skin', 'f 1/1/1 2/2/1 3/3/1', 'usemtl cloth', 'f 2/2/1 4/4/1 3/3/1', ''].join('\n')
  objMtlCheck('two materials', mtlText, objText, 'models/')
  objMtlCheck('missing material', mtlText, ['v 0 0 0', 'v 1 0 0', 'v 0 1 0', 'usemtl nothing', 'f 1 2 3', ''].join('\n'), 'models/')
}
console.log('addons: OBJLoader with MTLLoader matched r188')

// ---------- AC-4: 1,000 cut or changed files give a result or an error, and no trap ----------
{
  let seed = 11
  const random = below => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % below }
  const ascii = ['solid a', 'facet normal 0 0 1', 'outer loop', 'vertex 0 0 0', 'vertex 1 0 0', 'vertex 0 1 0', 'endloop', 'endfacet', 'endsolid a', ''].join('\n')
  const binary = (() => {
    const bytes = new Uint8Array(84 + 50)
    bytes.fill(32, 0, 80)
    const dv = new DataView(bytes.buffer)
    dv.setUint32(80, 1, true)
    dv.setFloat32(84 + 8, 1, true)
    for (let v = 0; v < 3; v++) for (let c = 0; c < 3; c++) dv.setFloat32(84 + 12 + v * 12 + c * 4, v + c, true)
    return bytes
  })()
  const tga = (type, pixel, flags, extra, pixels) => Uint8Array.from([0, 0, type, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 2, 0, pixel, flags, ...extra, ...pixels])
  const pixels24 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
  const rle = [0x82, 9, 8, 7, 0x02, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  const palette = [1, 2, 3, 10, 20, 30]
  const fixtures = [
    { kind: 'stl', bytes: Uint8Array.from(new TextEncoder().encode(ascii)) },
    { kind: 'stl', bytes: binary },
    { kind: 'tga', bytes: tga(2, 24, 0x20, [], pixels24) },
    { kind: 'tga', bytes: tga(10, 24, 0x20, [], rle) },
    { kind: 'tga', bytes: tga(1, 8, 0x20, [1, 1, 24, 3, 0, 1, 0, 0, 0, ...palette], [0, 1, 2, 1, 0, 2]) },
    { kind: 'mtl', bytes: Uint8Array.from(new TextEncoder().encode('newmtl a\nKd 1 0 0\nNs 5\nmap_Kd -s 2 2 t.png\n')) },
  ]
  const counts = { stl: 0, tga: 0, mtl: 0, error: 0, result: 0 }
  for (let round = 0; round < 1000; round++) {
    const fixture = fixtures[round % fixtures.length]
    let bytes = Uint8Array.from(fixture.bytes)
    const mode = random(3)
    if (mode === 0) bytes = bytes.subarray(0, random(bytes.length + 1))
    else if (mode === 1) { for (let k = 1 + random(4); k > 0; k--) bytes[random(bytes.length)] ^= 1 + random(255) }
    else { const at = random(bytes.length); for (let k = random(4); k > 0 && at + k < bytes.length; k++) bytes[at + k] = random(2) ? 255 : 0 }
    counts[fixture.kind]++
    if (fixture.kind === 'mtl') {
      const input = [0, -1, -1, 0, 0, 0, ...strInput(''), ...strInput(new TextDecoder().decode(bytes)), ...strInput('p/'), 0]
      const got = run('mtl', input)
      assert(got.length >= 3, 'MTLLoader fuzz ' + round + ' gave no trace')
      counts.result++
    } else {
      const got = run(fixture.kind, [bytes.length, ...bytes])
      assert(got.length >= 1 && (got[0] === 1 || got[0] === 10), fixture.kind + ' fuzz ' + round + ' gave ' + JSON.stringify(got.slice(0, 4)))
      if (got[0] === 1) counts.error++; else counts.result++
    }
  }
  console.log('addons: 1000 cut and changed files, none trapped: ' + counts.stl + ' stl, ' + counts.tga + ' tga, ' + counts.mtl + ' mtl, ' + counts.error + ' errors, ' + counts.result + ' results')
}
