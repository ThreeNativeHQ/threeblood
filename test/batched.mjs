// PRD-014 part d: BatchedMesh, TextureUtils, Controls, ImageUtils and BufferGeometry.dispose against r188.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import * as THREE from 'three'
import { named } from '../host/web/gpu/trap.js'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/batched', 'batched_test.root', 'dist/batched.wasm'], { stdio: 'inherit' })
const wasmBytes = readFileSync('dist/batched.wasm')
const { instance: { exports: rawExports } } = await WebAssembly.instantiate(wasmBytes)
const e = named(rawExports)
e.__wasm_call_ctors()

async function freshEngine() {
  const { instance: { exports: fresh } } = await WebAssembly.instantiate(wasmBytes)
  const engine = named(fresh)
  engine.__wasm_call_ctors()
  return engine
}

const CAPACITY = 200000
let outPtr = e.blood_alloc(CAPACITY * 8, 16)
assert(outPtr, 'output allocation failed')

class Trace {
  constructor(view) { this.view = view; this.i = 0 }
  num() { return this.view[this.i++] }
  bool() { return this.num() === 1 }
  str() {
    const n = this.num()
    const bytes = new Uint8Array(n)
    for (let i = 0; i < n; i++) bytes[i] = this.num()
    return new TextDecoder().decode(bytes)
  }
  json() { return JSON.parse(this.str()) }
}

function run(name, ...args) {
  const count = e[name](...args, outPtr, CAPACITY)
  const view = new Float64Array(e.memory.buffer, outPtr, count)
  return new Trace(view)
}

function runEngine(engine, name, ...args) {
  const ptr = engine.blood_alloc(CAPACITY * 8, 16)
  const count = engine[name](...args, ptr, CAPACITY)
  return { trace: new Trace(new Float64Array(engine.memory.buffer, ptr, count)), ptr }
}

function compareTrace(name, expected, trace) {
  for (let i = 0; i < expected.length; i++) {
    const ref = expected[i]
    Cancel: {
      if (Array.isArray(ref)) {
        const n = trace.num()
        assert.equal(n, ref.length, `${name}: array at item ${i} has length ${ref.length}`)
        for (let k = 0; k < ref.length; k++) {
          const got = trace.num(), want = ref[k]
          const ok = Object.is(got, want) || (Number.isNaN(got) && Number.isNaN(want)) || Math.abs(got - want) <= 1e-5 + 1e-5 * Math.abs(want)
          assert(ok, `${name}: item ${i}[${k}]: ${got} != ${want}`)
        }
        break Cancel
      }
      if (typeof ref === 'boolean') {
        const got = trace.num()
        assert.equal(got === 1 ? true : got === 0 ? false : got, ref, `${name}: item ${i}`)
        break Cancel
      }
      const got = trace.num()
      const ok = Object.is(got, ref) || (Number.isNaN(got) && Number.isNaN(ref)) || Math.abs(got - ref) <= 1e-5 + 1e-5 * Math.abs(ref)
      assert(ok, `${name}: item ${i}: ${got} != ${ref}`)
    }
  }
  assert.equal(trace.i, trace.view.length, `${name}: unconsumed trace`)
}

// --- TextureUtils, ImageUtils, Controls and BufferGeometry.dispose against r188 ---
{
  const E = []
  const num = v => E.push(v)
  const bool = v => E.push(v ? 1 : 0)
  const str = v => E.push([...new TextEncoder().encode(v)])
  const option = v => E.push(v === null || v === undefined ? -1 : v)
  const transform = t => { num(t.repeat.x); num(t.repeat.y); num(t.offset.x); num(t.offset.y) }

  num(1) // TextureUtils.new
  const image = { width: 4, height: 2, data: new Uint8Array(8) }
  const tex = new THREE.Texture(image)
  transform(tex)
  let r = THREE.TextureUtils.contain(tex, 1.5); bool(r === tex); transform(tex)
  r = THREE.TextureUtils.contain(tex, 0.75); bool(r === tex); transform(tex)
  r = THREE.TextureUtils.cover(tex, 1.5); bool(r === tex); transform(tex)
  r = THREE.TextureUtils.cover(tex, 0.75); bool(r === tex); transform(tex)
  tex.repeat.set(2, 3)
  tex.offset.set(-0.25, 0.5)
  tex.center.set(0.2, 0.3)
  r = THREE.TextureUtils.fill(tex); bool(r === tex); transform(tex)
  num(tex.center.x * 10); num(tex.center.y * 10)
  const flat = new THREE.Texture({ width: 0, height: 0 })
  THREE.TextureUtils.contain(flat, 2.0); transform(flat)
  const empty = new THREE.Texture()
  THREE.TextureUtils.cover(empty, 2.0); transform(empty)
  const square = new THREE.Texture({ width: 3, height: 3 })
  THREE.TextureUtils.contain(square, 1.5); transform(square)
  THREE.TextureUtils.cover(square, 1.5); transform(square)

  const formats = [THREE.AlphaFormat, THREE.RedFormat, THREE.RedIntegerFormat, THREE.RGFormat, THREE.RGIntegerFormat,
    THREE.RGBFormat, THREE.RGBAFormat, THREE.RGBAIntegerFormat, THREE.RGB_S3TC_DXT1_Format, THREE.RGBA_S3TC_DXT1_Format,
    THREE.RGBA_S3TC_DXT3_Format, THREE.RGBA_S3TC_DXT5_Format, THREE.RGB_PVRTC_2BPPV1_Format, THREE.RGBA_PVRTC_2BPPV1_Format,
    THREE.RGB_PVRTC_4BPPV1_Format, THREE.RGBA_PVRTC_4BPPV1_Format, THREE.RGB_ETC1_Format, THREE.RGB_ETC2_Format,
    THREE.R11_EAC_Format, THREE.SIGNED_R11_EAC_Format, THREE.RGBA_ETC2_EAC_Format, THREE.RG11_EAC_Format,
    THREE.SIGNED_RG11_EAC_Format, THREE.RGBA_ASTC_4x4_Format, THREE.RGBA_ASTC_5x4_Format, THREE.RGBA_ASTC_5x5_Format,
    THREE.RGBA_ASTC_6x5_Format, THREE.RGBA_ASTC_6x6_Format, THREE.RGBA_ASTC_8x5_Format, THREE.RGBA_ASTC_8x6_Format,
    THREE.RGBA_ASTC_8x8_Format, THREE.RGBA_ASTC_10x5_Format, THREE.RGBA_ASTC_10x6_Format, THREE.RGBA_ASTC_10x8_Format,
    THREE.RGBA_ASTC_10x10_Format, THREE.RGBA_ASTC_12x10_Format, THREE.RGBA_ASTC_12x12_Format, THREE.RGBA_BPTC_Format,
    THREE.RGB_BPTC_SIGNED_Format, THREE.RGB_BPTC_UNSIGNED_Format, THREE.RED_RGTC1_Format, THREE.SIGNED_RED_RGTC1_Format,
    THREE.RED_GREEN_RGTC2_Format, THREE.SIGNED_RED_GREEN_RGTC2_Format]
  const types = [THREE.UnsignedByteType, THREE.ByteType, THREE.ShortType, THREE.UnsignedShortType, THREE.IntType,
    THREE.UnsignedIntType, THREE.FloatType, THREE.HalfFloatType, THREE.UnsignedShort4444Type, THREE.UnsignedShort5551Type,
    THREE.UnsignedInt5999Type, THREE.UnsignedInt101111Type]
  for (const w of [1, 4, 5, 13]) for (const h of [3, 8]) for (const f of formats) for (const t of types) num(THREE.TextureUtils.getByteLength(w, h, f, t))

  num(1) // ImageUtils.new
  const pixels = [0, 1, 2, 10, 11, 12, 64, 128, 200, 254, 255, 128]
  const linear = THREE.ImageUtils.sRGBToLinear({ data: new Uint8Array(pixels), width: 3, height: 4 })
  num(linear.width); num(linear.height)
  for (const b of linear.data) num(b)
  const linear2 = THREE.ImageUtils.sRGBToLinear({ data: new Uint8Array(pixels), width: 2, height: 2 })
  num(linear2.width); num(linear2.height)
  for (const b of linear2.data) num(b)

  const obj = new THREE.Object3D()
  const controls = new THREE.Controls(obj)
  bool(controls.object === obj)
  bool(controls.domElement === null)
  bool(controls.enabled)
  num(controls.state)
  str(controls.keys.LEFT ?? ''); str(controls.keys.UP ?? ''); str(controls.keys.RIGHT ?? ''); str(controls.keys.BOTTOM ?? '')
  option(controls.mouseButtons.LEFT); option(controls.mouseButtons.MIDDLE); option(controls.mouseButtons.RIGHT)
  option(controls.touches.ONE); option(controls.touches.TWO)
  controls.enabled = false
  controls.state = 7
  controls.keys = { LEFT: 'KeyA', UP: 'KeyW', RIGHT: 'KeyD', BOTTOM: 'KeyS' }
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
  bool(controls.enabled)
  num(controls.state)
  str(controls.keys.LEFT); str(controls.keys.UP); str(controls.keys.RIGHT); str(controls.keys.BOTTOM)
  option(controls.mouseButtons.LEFT); option(controls.mouseButtons.MIDDLE); option(controls.mouseButtons.RIGHT)
  option(controls.touches.ONE); option(controls.touches.TWO)
  const other = new THREE.Object3D()
  controls.object = other
  bool(controls.object === other)
  bool(controls.object === obj)
  const element = {}
  controls.connect(element)
  bool(controls.domElement !== null)
  controls.disconnect()
  bool(controls.domElement !== null)
  controls.dispose()
  controls.update()
  controls.update(0.016)
  controls.domElement = null
  bool(controls.domElement === null)
  num(9)
  const second = new THREE.Controls(obj, element)
  bool(second.domElement !== null)
  bool(second.object === obj)
  bool(second.enabled)
  num(second.state)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([1, 2, 3], 3))
  bool(geometry.hasAttribute('position'))
  geometry.dispose()
  bool(geometry.isBufferGeometry)
  num(10)

  const t = run('extras')
  compareTrace('extras', E, t)
  console.log('TextureUtils, ImageUtils, Controls and BufferGeometry.dispose match r188:', t.view.length, 'values')
}

// --- BufferGeometry.dispose frees the CPU data in Blood; r188 keeps it ---
{
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([1, 2, 3], 3))
  geometry.dispose()
  assert.equal(geometry.getAttribute('position').array[0], 1, 'r188 keeps the data after dispose')
  const engine = await freshEngine()
  assert.throws(() => runEngine(engine, 'disposed_geometry'), /ThreeBlood: the app used a disposed object/, 'a disposed geometry traps in Blood')
  console.log('BufferGeometry.dispose: r188 keeps the data, Blood stops with use_after_free, as the differs entry says')
}

// --- TextureUtils stops for an unknown format or type ---
{
  assert.throws(() => THREE.TextureUtils.getByteLength(4, 4, 9999, THREE.UnsignedByteType), /Unable to determine texture byte length/)
  assert.throws(() => THREE.TextureUtils.getByteLength(4, 4, THREE.RGBAFormat, 9999), /Unknown texture type/)
  for (const kind of [0, 1]) {
    const engine = await freshEngine()
    assert.throws(() => runEngine(engine, 'extras_trap', kind), /ThreeBlood: the app used a disposed object/, `TextureUtils trap ${kind}`)
  }
  console.log('TextureUtils rejects an unknown format and type like r188')
}

// --- BatchedMesh against r188 ---
{
  const E = []
  const num = v => E.push(v)
  const bool = v => E.push(v ? 1 : 0)
  const str = v => E.push([...new TextEncoder().encode(v)])
  const emitGeometry = g => {
    for (const name of ['position', 'normal', 'uv']) {
      const a = g.getAttribute(name)
      if (a) { bool(true); str(a.array.constructor.name); num(a.array.length); for (let i = 0; i < a.array.length; i++) num(a.array[i]) }
      else bool(false)
    }
    const idx = g.getIndex()
    if (idx) { bool(true); str(idx.array.constructor.name); num(idx.array.length); for (let i = 0; i < idx.array.length; i++) num(idx.array[i]) }
    else bool(false)
  }
  const emitRange = r => { num(r.vertexStart); num(r.vertexCount); num(r.reservedVertexCount); num(r.indexStart); num(r.indexCount); num(r.reservedIndexCount); num(r.start); num(r.count) }
  const emitBox = b => { num(b.min.x); num(b.min.y); num(b.min.z); num(b.max.x); num(b.max.y); num(b.max.z) }
  const emitSphere = s => { num(s.center.x); num(s.center.y); num(s.center.z); num(s.radius) }
  const emitMatrix = m => { for (let i = 0; i < 16; i++) num(m.elements[i]) }
  const emitColor = c => { num(c.r); num(c.g); num(c.b) }
  const shapeGeometry = (seed, count, indexed) => {
    const g = new THREE.BufferGeometry()
    const pos = [], nor = [], uv = []
    for (let i = 0; i < count; i++) {
      pos.push(seed + i, seed * 2 + i * 0.5, i - seed)
      nor.push(0, 1, 0)
      uv.push(i, seed)
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    if (indexed) {
      const idx = new Uint16Array(count)
      for (let i = 0; i < count; i++) idx[i] = i
      g.setIndex(new THREE.BufferAttribute(idx, 1))
    }
    return g
  }

  const batch = new THREE.BatchedMesh(4, 12, 24)
  bool(batch.isBatchedMesh)
  num(batch.maxInstanceCount); num(batch.instanceCount); num(batch.unusedVertexCount); num(batch.unusedIndexCount)
  bool(batch.boundingBox === null); bool(batch.boundingSphere === null)
  bool(batch.sortObjects); bool(batch.perObjectFrustumCulled); bool(batch.customSort === null)
  emitGeometry(batch.geometry)

  const g1 = shapeGeometry(1, 3, true)
  const g2 = shapeGeometry(4, 4, true)
  num(batch.addGeometry(g1))
  num(batch.addGeometry(g2, 8, 10))
  num(batch.unusedVertexCount); num(batch.unusedIndexCount)
  emitGeometry(batch.geometry)

  num(batch.addInstance(0)); num(batch.addInstance(0)); num(batch.addInstance(1)); num(batch.addInstance(1))
  num(batch.instanceCount)
  const m = new THREE.Matrix4()
  batch.getMatrixAt(0, m); emitMatrix(m)
  const tr = new THREE.Matrix4().makeTranslation(2, 3, 4)
  batch.setMatrixAt(1, tr); batch.getMatrixAt(1, m); emitMatrix(m)
  const sc = new THREE.Matrix4().makeScale(2, 0.5, 1.5)
  sc.elements[12] = -3; sc.elements[13] = 1; sc.elements[14] = 0.5
  batch.setMatrixAt(2, sc); batch.getMatrixAt(2, m); emitMatrix(m)

  bool(batch.getVisibleAt(0)); batch.setVisibleAt(0, false); bool(batch.getVisibleAt(0))
  batch.setVisibleAt(0, true); bool(batch.getVisibleAt(0))
  num(batch.getGeometryIdAt(0)); batch.setGeometryIdAt(0, 1); num(batch.getGeometryIdAt(0)); batch.setGeometryIdAt(0, 0)

  const c = new THREE.Color()
  batch.getColorAt(0, c); emitColor(c)
  batch.getColorAt(3, c); emitColor(c)
  batch.setColorAt(0, new THREE.Color(0.2, 0.4, 0.6)); batch.getColorAt(0, c); emitColor(c)
  batch.getColorAt(1, c); emitColor(c)
  batch.setColorAt(3, new THREE.Color(1, 0.5, 0.25)); batch.getColorAt(3, c); emitColor(c)
  batch.getColorAt(2, c); emitColor(c)

  batch.deleteInstance(1); num(batch.instanceCount)
  num(batch.addInstance(1)); num(batch.instanceCount)
  batch.getMatrixAt(1, m); emitMatrix(m)
  batch.getColorAt(1, c); emitColor(c)
  batch.deleteInstance(2); batch.deleteInstance(0)
  num(batch.addInstance(0)); num(batch.addInstance(0))
  bool(batch.getVisibleAt(0))
  batch.deleteInstance(3); num(batch.addInstance(1)); num(batch.instanceCount)

  emitRange(batch.getGeometryRangeAt(0)); emitRange(batch.getGeometryRangeAt(1))

  const box = new THREE.Box3()
  const sphere = new THREE.Sphere()
  bool(batch.getBoundingBoxAt(0, box) !== null); emitBox(box)
  batch.getBoundingBoxAt(0, box); emitBox(box)
  bool(batch.getBoundingSphereAt(0, sphere) !== null); emitSphere(sphere)
  batch.getBoundingBoxAt(1, box); emitBox(box)
  batch.getBoundingSphereAt(1, sphere); emitSphere(sphere)
  bool(batch.getBoundingBoxAt(7, box) === null)
  bool(batch.getBoundingSphereAt(7, sphere) === null)

  bool(batch.boundingBox === null)
  batch.computeBoundingBox()
  bool(batch.boundingBox !== null); emitBox(batch.boundingBox)
  bool(batch.boundingSphere === null)
  batch.computeBoundingSphere()
  bool(batch.boundingSphere !== null); emitSphere(batch.boundingSphere)
  const mv = new THREE.Matrix4().makeTranslation(-5, 2, 1)
  batch.setMatrixAt(0, mv)
  batch.computeBoundingBox(); emitBox(batch.boundingBox)
  batch.computeBoundingSphere(); emitSphere(batch.boundingSphere)

  const g1b = shapeGeometry(9, 3, true)
  num(batch.setGeometryAt(0, g1b))
  emitRange(batch.getGeometryRangeAt(0))
  emitGeometry(batch.geometry)
  batch.getBoundingBoxAt(0, box); emitBox(box)

  const gb = shapeGeometry(3, 3, true)
  gb.computeBoundingBox(); bool(gb.boundingBox !== null)
  const batch2 = new THREE.BatchedMesh(2, 6, 6)
  num(batch2.addGeometry(gb))
  batch2.getBoundingBoxAt(0, box); emitBox(box)
  batch2.getBoundingSphereAt(0, sphere); emitSphere(sphere)

  const batch3 = new THREE.BatchedMesh(2, 6, 6)
  num(batch3.addGeometry(shapeGeometry(5, 3, false)))
  num(batch3.addGeometry(shapeGeometry(7, 3, false)))
  num(batch3.addInstance(0))
  num(batch3.unusedVertexCount)
  emitRange(batch3.getGeometryRangeAt(1))
  emitGeometry(batch3.geometry)
  bool(batch3.getBoundingBoxAt(1, box) !== null); emitBox(box)

  const b4 = new THREE.BatchedMesh(4, 16, 32)
  const ga = shapeGeometry(1, 3, true), gb4 = shapeGeometry(5, 4, true), gc = shapeGeometry(9, 3, true), ga2 = shapeGeometry(13, 4, true)
  num(b4.addGeometry(ga)); num(b4.addGeometry(gb4)); num(b4.addGeometry(gc))
  num(b4.addInstance(0)); num(b4.addInstance(2)); num(b4.addInstance(1))
  num(b4.unusedVertexCount); num(b4.unusedIndexCount)
  b4.deleteGeometry(1); num(b4.instanceCount)
  num(b4.addGeometry(ga2, 4, 4))
  num(b4.unusedVertexCount); num(b4.unusedIndexCount)
  emitGeometry(b4.geometry)
  emitRange(b4.getGeometryRangeAt(1))
  b4.optimize()
  emitRange(b4.getGeometryRangeAt(0)); emitRange(b4.getGeometryRangeAt(1)); emitRange(b4.getGeometryRangeAt(2))
  num(b4.unusedVertexCount); num(b4.unusedIndexCount)
  emitGeometry(b4.geometry)
  b4.deleteGeometry(2); num(b4.instanceCount)
  b4.deleteGeometry(2); b4.deleteGeometry(99); num(b4.instanceCount)

  const b5 = new THREE.BatchedMesh(1, 3, 3)
  b5.addGeometry(shapeGeometry(2, 3, true))
  emitGeometry(b5.geometry)
  b5.setGeometrySize(70000, 140000)
  num(b5.unusedVertexCount); num(b5.unusedIndexCount)
  const wide = b5.geometry.getAttribute('position').array
  str(wide.constructor.name); num(wide.length); num(wide[0]); num(wide[3]); num(wide[8])
  const wideIdx = b5.geometry.getIndex().array
  str(wideIdx.constructor.name); num(wideIdx.length); num(wideIdx[0]); num(wideIdx[2])
  b5.setGeometrySize(65535, 131070)
  num(b5.unusedVertexCount); num(b5.unusedIndexCount)
  const narrowIdx = b5.geometry.getIndex().array
  str(narrowIdx.constructor.name); num(narrowIdx.length); num(narrowIdx[0]); num(narrowIdx[2])
  emitRange(b5.getGeometryRangeAt(0))

  const b6 = new THREE.BatchedMesh(4, 3, 3)
  b6.addGeometry(shapeGeometry(1, 3, true))
  b6.addInstance(0); b6.addInstance(0); b6.addInstance(0); b6.addInstance(0)
  const cm = new THREE.Matrix4().makeTranslation(7, 8, 9)
  b6.setMatrixAt(1, cm)
  b6.setColorAt(1, new THREE.Color(0.1, 0.2, 0.3))
  b6.deleteInstance(3); b6.setInstanceCount(3)
  num(b6.maxInstanceCount); num(b6.instanceCount)
  b6.getMatrixAt(1, m); emitMatrix(m)
  b6.getColorAt(1, c); emitColor(c)
  b6.setInstanceCount(6)
  num(b6.maxInstanceCount); num(b6.instanceCount)
  const added = b6.addInstance(0); num(added); num(b6.instanceCount)
  b6.getMatrixAt(1, m); emitMatrix(m)
  b6.getMatrixAt(added, m); emitMatrix(m)
  b6.getColorAt(1, c); emitColor(c)
  const b7 = new THREE.BatchedMesh(5, 3, 3)
  b7.addGeometry(shapeGeometry(1, 3, true))
  for (let i = 0; i < 5; i++) b7.addInstance(0)
  b7.deleteInstance(2); b7.deleteInstance(4); b7.setInstanceCount(4)
  num(b7.maxInstanceCount); num(b7.instanceCount)
  num(b7.addInstance(0))

  batch.sortObjects = false; bool(batch.sortObjects)
  batch.perObjectFrustumCulled = false; bool(batch.perObjectFrustumCulled)
  batch.sortObjects = true; batch.perObjectFrustumCulled = true
  bool(batch.sortObjects); bool(batch.perObjectFrustumCulled)
  const sortFn = () => {}
  bool(batch.setCustomSort(sortFn) === batch)
  bool(batch.customSort !== null)
  batch.customSort = null
  bool(batch.customSort === null)
  batch.validateInstanceId(0); batch.validateGeometryId(0)
  num(11)

  const t = run('batched')
  compareTrace('batched', E, t)
  console.log('BatchedMesh CPU behavior matches r188:', t.view.length, 'values')
}

// --- BatchedMesh errors: r188 throws, Blood stops the app with use_after_free ---
{
  const make = (maxI, maxV, maxIdx = maxV * 2) => new THREE.BatchedMesh(maxI, maxV, maxIdx)
  const tri = (seed, count = 3, indexed = true) => {
    const g = new THREE.BufferGeometry()
    const pos = [], nor = [], uv = []
    for (let i = 0; i < count; i++) {
      pos.push(seed + i, seed * 2 + i * 0.5, i - seed)
      nor.push(0, 1, 0)
      uv.push(i, seed)
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    if (indexed) {
      const idx = new Uint16Array(count)
      for (let i = 0; i < count; i++) idx[i] = i
      g.setIndex(new THREE.BufferAttribute(idx, 1))
    }
    return g
  }
  const cases = {
    0: () => { const b = make(1, 3, 3); b.addGeometry(tri(1)); b.addInstance(0); b.addInstance(0) },
    1: () => { make(1, 3, 3).validateInstanceId(0) },
    2: () => { const b = make(1, 3, 3); b.addGeometry(tri(1)); b.addInstance(0); b.deleteInstance(0); b.validateInstanceId(0) },
    3: () => { make(1, 3, 3).validateGeometryId(0) },
    4: () => { const b = make(1, 3, 3); b.addGeometry(tri(1)); b.deleteGeometry(0); b.validateGeometryId(0) },
    5: () => { const b = make(1, 3, 3); b.addGeometry(tri(1), 4, 3) },
    6: () => { const b = make(1, 3, 3); b.addGeometry(tri(1), 3, 4) },
    7: () => {
      const b = make(2, 6, 6); b.addGeometry(tri(1))
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3))
      g.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 0, 0]), 1))
      b.addGeometry(g)
    },
    8: () => { const b = make(2, 6, 6); b.addGeometry(tri(1)); b.addGeometry(tri(2, 3, false)) },
    9: () => { const b = make(2, 6, 6); b.addGeometry(tri(1)); const g = tri(2); g.setAttribute('uv', new THREE.Float32BufferAttribute([0,0,0,0,0,0,0,0,0], 3)); b.addGeometry(g) },
    10: () => { const b = make(1, 3, 3); b.addGeometry(tri(1)); b.setGeometryAt(1, tri(1)) },
    11: () => { const b = make(1, 3, 3); b.addGeometry(tri(1)); b.setGeometryAt(0, tri(2, 4, true)) },
    12: () => { make(1, 3, 3).deleteInstance(0) },
    13: () => { make(1, 3, 3).getGeometryRangeAt(0) },
    14: () => { make(1, 3, 3).getMatrixAt(0, new THREE.Matrix4()) },
    15: () => { const b = make(1, 3, 3); b.addGeometry(tri(1)); b.addInstance(0); b.setGeometryIdAt(0, 1) },
    16: () => { const b = make(2, 3, 3); b.addGeometry(tri(1)); b.addInstance(0); b.addInstance(0); b.setInstanceCount(1) },
    17: () => { const b = make(3, 3, 3); b.addGeometry(tri(1)); b.addInstance(0); b.addInstance(0); b.addInstance(0); b.deleteInstance(1); b.setInstanceCount(2) },
    18: () => { const b = make(1, 3, 3); b.addGeometry(tri(1)); b.setGeometrySize(2, 3) },
    19: () => { const b = make(1, 3, 3); b.addGeometry(tri(1)); b.setGeometrySize(3, 2) },
    21: () => { make(1, 3, 3).getVisibleAt(0) },
    22: () => { make(1, 3, 3).setColorAt(0, new THREE.Color()) },
    23: () => { const b = make(2, 3, 3); b.addGeometry(tri(1)); b.addInstance(0); b.addInstance(0); b.deleteInstance(1); b.setInstanceCount(1); b.addInstance(0) },
    25: () => { const b = make(2, 6, 6); b.addGeometry(tri(1)); const g = tri(2); g.deleteAttribute('uv'); b.setGeometryAt(0, g) }
  }
  for (const [kind, run188] of Object.entries(cases)) {
    assert.throws(run188, /BatchedMesh/, `r188 BatchedMesh throws for case ${kind}`)
    const engine = await freshEngine()
    assert.throws(() => runEngine(engine, 'trap_case', Number(kind)), /ThreeBlood: the app used a disposed object/, `Blood stops for case ${kind}`)
  }
  // Out of range getBoundingBoxAt is null, not an error.
  assert.equal(make(1, 3, 3).getBoundingBoxAt(5, new THREE.Box3()), null)
  {
    const engine = await freshEngine()
    const { trace } = runEngine(engine, 'trap_case', 24)
    assert.equal(trace.num(), 1, 'Blood getBoundingBoxAt returns None out of range')
  }
  // A disposed batch keeps answering in r188; Blood stops with use_after_free.
  {
    const b = make(1, 3, 3); b.addGeometry(tri(1)); b.addInstance(0)
    b.dispose()
    assert.equal(b.instanceCount, 1, 'r188 keeps the batch data after dispose')
    const engine = await freshEngine()
    assert.throws(() => runEngine(engine, 'trap_case', 20), /ThreeBlood: the app used a disposed object/, 'Blood stops on a disposed batch')
  }
  console.log(`BatchedMesh rejects invalid calls like r188 (${Object.keys(cases).length} cases)`)
}
