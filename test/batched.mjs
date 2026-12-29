// PRD-014 part d: BatchedMesh, TextureUtils, Controls, ImageUtils and BufferGeometry.dispose against r188.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three'
import { browser } from './reference/browser.mjs'
import { difference } from './reference/capture.mjs'
import { hook, ready } from './reference/gpu.mjs'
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

// --- Pictures of BatchedMesh against r188 in the browser and in the native host ---
{
  const STEPS = 16
  const NATIVE_STEPS = [0, 5, 6, 8, 10, 12, 14]
  const cwd = mkdtempSync(join(tmpdir(), 'batched-pics-'))
  try {
    const app = join(cwd, 'app')
    mkdirSync(app)
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.root"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    writeFileSync(join(app, 'main.blood'), readFileSync('test/batched/picture.blood', 'utf8'))
    execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })

    const queue = () => {
      const request = GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); window.queue = device.queue; return device }
    }
    const tones = () => {
      window.__triangles = 0
      const indexed = GPURenderPassEncoder.prototype.drawIndexed
      GPURenderPassEncoder.prototype.drawIndexed = function (...args) { window.__triangles += args[0] / 3 * (args[1] ?? 1); return indexed.apply(this, args) }
      const plain = GPURenderPassEncoder.prototype.draw
      GPURenderPassEncoder.prototype.draw = function (...args) { window.__triangles += args[0] / 3 * (args[1] ?? 1); return plain.apply(this, args) }
    }
    const blood = []
    await browser(cwd + '/dist', async page => {
      await ready(page)
      await page.evaluate(tones)
      for (let i = 0; i < STEPS; i++) {
        const before = await page.evaluate(() => ({ draws: window.stats.draws, triangles: window.__triangles }))
        await page.evaluate(time => window.tick(time), i * 1000)
        await page.evaluate(() => window.queue.onSubmittedWorkDone())
        const after = await page.evaluate(() => ({ draws: window.stats.draws, triangles: window.__triangles }))
        assert.equal(await page.locator('p').textContent(), '', `the Blood picture step ${i} reported no error`)
        blood.push({ shot: (await page.locator('canvas').screenshot()).toString('base64'), draws: after.draws - before.draws, triangles: after.triangles - before.triangles })
      }
    }, page => { hook(page); return page.addInitScript(queue) })
    // 6 batches, 25 visible instances: 7 draw calls because the single-geometry batch merges its 6 instances into one.
    assert.equal(blood[0].draws, 7, 'one draw call for each run of a batch, not one for each instance')
    assert(blood[0].triangles === 234, 'the whole scene draws every instance')

    const reference = []
    await browser('node_modules/three/build', async page => {
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.evaluate(async () => { window.T = await import('/three.webgpu.js') })
      await page.evaluate(setupBatchedMirror)
      for (let i = 0; i < STEPS; i++) {
        const stats = await page.evaluate(time => window.show(time), i * 1000)
        const shot = (await page.locator('canvas').screenshot()).toString('base64')
        const result = await page.evaluate(difference, [blood[i].shot, shot])
        assert(result.within >= 0.999 && result.covered > 0.02, `BatchedMesh picture step ${i} differs from r188: ${JSON.stringify(result)}`)
        assert.equal(blood[i].draws, stats.draws, `step ${i} draws as r188`)
        assert.equal(blood[i].triangles, stats.triangles, `step ${i} draws the triangles of r188`)
        reference.push(shot)
      }
      // Each step changes the picture (or at least the culling counts of the off-screen instance).
      for (const [a, b] of [[0, 1], [1, 2], [5, 6], [7, 8], [9, 10], [11, 12], [13, 14]]) {
        const moved = await page.evaluate(difference, [blood[a].shot, blood[b].shot])
        assert(moved.within < 0.999, `steps ${a} and ${b} have different pictures`)
      }
      assert.equal(blood[8].draws, 6, 'a batch out of the frustum is not drawn')
      assert.equal(blood[10].triangles + 12, blood[11].triangles, 'perObjectFrustumCulled false draws the off-screen instance')

      if (!process.env.WEB) {
        const native = join(cwd, 'native')
        execFileSync('tools/native/build', [app, native], { stdio: 'inherit', timeout: 600000 })
        for (const step of NATIVE_STEPS) {
          const out = join(native, `step${step}.png`)
          const run = spawnSync(join(native, 'threeblood-host'), [join(native, 'app.so')], { encoding: 'utf8', timeout: 120000,
            env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(step), STRESS_FRAMES: '1', STRESS_OUT: out } })
          assert(run.status === 0 && !/error/i.test(run.stderr), `native step ${step}: ${run.stderr.slice(0, 1500) || run.signal}`)
          const share = await page.evaluate(matchPicture, [readFileSync(out).toString('base64'), 'data:image/png;base64,' + reference[step]])
          console.log('BatchedMesh native step', step, `matches r188: ${(share * 100).toFixed(2)}%`)
          assert(share >= 0.995, `native picture step ${step} differs from r188: ${share}`)
        }
      }
      console.log('BatchedMesh pictures match r188 in the browser' + (process.env.WEB ? '' : ' and natively') + `: ${STEPS} steps`)
    })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// --- Shadows of a BatchedMesh against r188 in the browser and the native host ---
{
  const STEPS = 8
  const cwd = mkdtempSync(join(tmpdir(), 'batched-shadows-'))
  try {
    const app = join(cwd, 'app')
    mkdirSync(app)
    writeFileSync(join(app, 'package.blood'), `Package {
    name: "batched_shadows"
    src: "."
    entry: "batched_shadows.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
    writeFileSync(join(app, 'main.blood'), readFileSync('test/batched/shadows.blood', 'utf8'))
    execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })
    const queue = () => {
      const request = GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); window.queue = device.queue; return device }
    }
    const count = () => {
      window.__draws = 0
      window.__triangles = 0
      const indexed = GPURenderPassEncoder.prototype.drawIndexed
      GPURenderPassEncoder.prototype.drawIndexed = function (count, instances, ...rest) {
        window.__draws++
        window.__triangles += count / 3 * (instances ?? 1)
        return indexed.call(this, count, instances, ...rest)
      }
      const plain = GPURenderPassEncoder.prototype.draw
      GPURenderPassEncoder.prototype.draw = function (count, instances, ...rest) {
        window.__draws++
        window.__triangles += count / 3 * (instances ?? 1)
        return plain.call(this, count, instances, ...rest)
      }
    }
    const blood = []
    await browser(cwd + '/dist', async page => {
      await ready(page)
      await page.evaluate(count)
      for (let i = 0; i < STEPS; i++) {
        await page.evaluate(() => { window.__draws = 0; window.__triangles = 0 })
        await page.evaluate(time => window.tick(time), i * 1000)
        await page.evaluate(() => window.queue.onSubmittedWorkDone())
        assert.equal(await page.locator('p').textContent(), '', `the shadow picture step ${i} reported no error`)
        const stats = await page.evaluate(() => ({ draws: window.__draws, triangles: window.__triangles }))
        blood.push({ shot: (await page.locator('canvas').screenshot()).toString('base64'), ...stats })
      }
    }, page => { hook(page); return page.addInitScript(queue) })
    assert(blood[0].triangles > 0, 'the directional shadow frame draws')

    const reference = []
    await browser('node_modules/three/build', async page => {
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.evaluate(async () => { window.T = await import('/three.webgpu.js') })
      await page.evaluate(setupBatchedShadowMirror)
      for (let i = 0; i < STEPS; i++) {
        await page.evaluate(time => window.show(time), i * 1000)
        const shot = (await page.locator('canvas').screenshot()).toString('base64')
        const result = await page.evaluate(difference, [blood[i].shot, shot])
        assert(result.within >= 0.999 && result.covered > 0.02, `BatchedMesh shadow picture step ${i} differs from r188: ${JSON.stringify(result)}`)
        reference.push(shot)
      }
      // The light kinds, the hidden instance, the deleted instance and the receiving batch change the picture.
      for (let i = 1; i <= 6; i++) {
        const moved = await page.evaluate(difference, [blood[i - 1].shot, blood[i].shot])
        assert(moved.within < 0.999, `shadow steps ${i - 1} and ${i} have different pictures`)
      }
      const still = await page.evaluate(difference, [blood[6].shot, blood[7].shot])
      assert(still.within >= 0.999, 'perObjectFrustumCulled changes no picture')
      // perObjectFrustumCulled against the shadow camera: step 7 draws the instance that the ortho box cuts off.
      assert.equal(blood[7].triangles - blood[6].triangles, 12, 'perObjectFrustumCulled culls an instance of the shadow camera')

      if (!process.env.WEB) {
        const native = join(cwd, 'native')
        execFileSync('tools/native/build', [app, native], { stdio: 'inherit', timeout: 600000 })
        for (let i = 0; i < STEPS; i++) {
          const out = join(native, `step${i}.png`)
          const run = spawnSync(join(native, 'threeblood-host'), [join(native, 'app.so')], { encoding: 'utf8', timeout: 120000,
            env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(i), STRESS_FRAMES: '1', STRESS_OUT: out } })
          assert(run.status === 0 && !/error/i.test(run.stderr), `native shadow step ${i}: ${run.stderr.slice(0, 1500) || run.signal}`)
          const share = await page.evaluate(matchPicture, [readFileSync(out).toString('base64'), 'data:image/png;base64,' + reference[i]])
          console.log('BatchedMesh shadow native step', i, `matches r188: ${(share * 100).toFixed(2)}%`)
          assert(share >= 0.999, `native shadow picture step ${i} differs from r188: ${share}`)
        }
      }
      console.log('BatchedMesh shadow pictures match r188 in the browser' + (process.env.WEB ? '' : ' and natively') + `: ${STEPS} steps`)
    })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// Runs in the r188 page: the share of the pixels of the native picture that are within four levels.
async function matchPicture([png, url]) {
  const pixels = async source => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, canvas.width, canvas.height).data
  }
  const a = await pixels('data:image/png;base64,' + png), b = await pixels(url)
  let same = 0
  for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].every(k => Math.abs(a[i + k] - b[i + k] * b[i + 3] / 255) <= 4)) same++
  return same * 4 / a.length
}

// Runs in the r188 page: the scene of test/batched/picture.blood with the same steps.
async function setupBatchedMirror() {
  const T = window.T
  document.body.style.margin = 0
  const renderer = new T.WebGPURenderer({ antialias: false })
  renderer.setSize(innerWidth, innerHeight)
  renderer.setClearColor(0x101820, 1)
  renderer.outputColorSpace = T.LinearSRGBColorSpace
  await renderer.init()
  renderer.domElement.style.display = 'block'
  document.body.append(renderer.domElement)
  const camera = new T.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 50)
  camera.position.set(0, 0, 8)
  camera.lookAt(0, 0, 0)
  const scene = new T.Scene()
  const place = (x, y, z, rotZ, rotY) => {
    const m = new T.Matrix4().makeRotationZ(rotZ)
    if (rotY !== 0) m.multiply(new T.Matrix4().makeRotationY(rotY))
    m.elements[12] = x; m.elements[13] = y; m.elements[14] = z
    return m
  }
  const triangle = indexed => {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([-0.45, -0.4, 0, 0.45, -0.4, 0, 0, 0.45, 0], 3))
    g.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2))
    if (indexed) g.setIndex([0, 1, 2])
    return g
  }
  const byIndexAsc = list => list.sort((a, b) => a.index - b.index)

  const batch = new T.BatchedMesh(12, 240, 480)
  batch.material = new T.MeshBasicMaterial({ color: 0xffffff })
  batch.addGeometry(new T.BoxGeometry(0.9, 0.9, 0.9))
  batch.addGeometry(triangle(true), 6, 6)
  batch.addInstance(0); batch.addInstance(0); batch.addInstance(1); batch.addInstance(0)
  batch.setMatrixAt(0, place(-4.6, 1.8, 0.0, 0.3, 0.0))
  batch.setMatrixAt(1, place(-3.2, 0.9, 0.5, -0.2, 0.0))
  batch.setMatrixAt(2, place(-2.0, 2.0, -0.4, 0.2, 0.0))
  batch.setMatrixAt(3, place(-1.2, 0.3, 0.2, 0.5, 0.0))
  batch.setColorAt(0, new T.Color(1.0, 0.12, 0.08))
  batch.setColorAt(1, new T.Color(0.1, 0.9, 0.2))
  batch.setColorAt(3, new T.Color(0.12, 0.25, 1.0))
  batch.addInstance(1); batch.setMatrixAt(4, place(0.0, 1.3, 0.0, -0.4, 0.0))
  batch.addInstance(0); batch.setMatrixAt(5, place(-4.4, -0.9, 0.4, 0.0, 0.0)); batch.setColorAt(5, new T.Color(1.0, 0.5, 0.08))
  batch.addInstance(0); batch.setMatrixAt(6, place(-3.0, -1.6, 0.0, 0.0, 0.0)); batch.setVisibleAt(6, false)
  batch.addInstance(1); batch.setMatrixAt(7, place(-2.2, -0.6, -0.3, 0.7, 0.0)); batch.setColorAt(7, new T.Color(0.1, 0.8, 0.9))
  scene.add(batch)

  const clear = new T.BatchedMesh(6, 30, 40)
  clear.material = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })
  clear.addGeometry(new T.BoxGeometry(1.2, 1.2, 0.15))
  clear.addInstance(0); clear.addInstance(0); clear.addInstance(0)
  clear.setMatrixAt(0, place(-1.6, -2.2, 0.35, 0.0, 0.0))
  clear.setMatrixAt(1, place(-1.9, -2.2, -0.35, 0.3, 0.0))
  clear.setMatrixAt(2, place(-1.6, -2.2, 0.05, 0.0, 0.0))
  clear.setColorAt(0, new T.Color(1.0, 0.1, 0.1))
  clear.setColorAt(1, new T.Color(0.1, 1.0, 0.1))
  clear.setColorAt(2, new T.Color(0.1, 0.1, 1.0))
  scene.add(clear)

  const custom = new T.BatchedMesh(6, 30, 40)
  custom.material = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })
  custom.addGeometry(new T.BoxGeometry(1.2, 1.2, 0.15))
  custom.addInstance(0); custom.addInstance(0); custom.addInstance(0)
  custom.setMatrixAt(0, place(0.6, -2.2, 0.35, 0.0, 0.0))
  custom.setMatrixAt(1, place(0.9, -2.2, -0.35, -0.3, 0.0))
  custom.setMatrixAt(2, place(0.6, -2.2, 0.05, 0.0, 0.0))
  custom.setColorAt(0, new T.Color(1.0, 0.1, 0.1))
  custom.setColorAt(1, new T.Color(0.1, 1.0, 0.1))
  custom.setColorAt(2, new T.Color(0.1, 0.1, 1.0))
  custom.setCustomSort(byIndexAsc)
  scene.add(custom)

  const single = new T.BatchedMesh(8, 60, 80)
  single.material = new T.MeshBasicMaterial({ color: 0xffdd55 })
  single.addGeometry(new T.BoxGeometry(0.5, 0.5, 0.5))
  const spots = [[2.1, 2.4, 0.4, 0.2], [2.9, 2.1, -0.3, -0.4], [3.4, 2.6, 0.1, 0.6], [2.3, 1.7, -0.5, 0.1], [3.1, 1.5, 0.5, 0.3], [2.6, 1.2, -0.1, -0.2]]
  for (let i = 0; i < 6; i++) { single.addInstance(0); single.setMatrixAt(i, place(spots[i][0], spots[i][1], spots[i][2], spots[i][3], 0)) }
  scene.add(single)

  const lines = new T.BatchedMesh(6, 30, 0)
  lines.material = new T.MeshBasicMaterial({ color: 0xffffff })
  lines.addGeometry(triangle(false))
  lines.addInstance(0); lines.addInstance(0); lines.addInstance(0)
  lines.setMatrixAt(0, place(1.8, -0.6, 0.0, 0.4, 0.0))
  lines.setMatrixAt(1, place(2.7, -0.2, 0.5, -0.3, 0.0))
  lines.setMatrixAt(2, place(3.4, -0.8, -0.2, 0.8, 0.0))
  lines.setColorAt(0, new T.Color(0.15, 0.3, 1.0))
  lines.setColorAt(1, new T.Color(1.0, 0.9, 0.2))
  lines.setColorAt(2, new T.Color(1.0, 0.2, 0.8))
  scene.add(lines)

  const ghost = new T.BatchedMesh(6, 60, 80)
  ghost.material = new T.MeshBasicMaterial({ color: 0xffffff })
  ghost.addGeometry(new T.BoxGeometry(0.8, 0.8, 0.8))
  ghost.addInstance(0); ghost.addInstance(0); ghost.addInstance(0)
  ghost.setMatrixAt(0, place(-5.6, 2.8, 0.2, 0.0, 0.0))
  ghost.setMatrixAt(1, place(-5.6, 1.8, -0.2, 0.0, 0.0))
  ghost.setMatrixAt(2, place(4.6, 2.8, 0.3, 0.0, 0.0))
  ghost.setColorAt(0, new T.Color(1.0, 0.85, 0.1))
  ghost.setColorAt(1, new T.Color(0.2, 0.7, 1.0))
  ghost.setColorAt(2, new T.Color(0.7, 0.2, 1.0))
  scene.add(ghost)
  const replacement = new T.BoxGeometry(0.45, 1.4, 0.45)

  const mutate = step => {
    if (step === 1) ghost.setMatrixAt(0, place(4.7, 1.5, 0.0, 0.0, 0.7))
    else if (step === 2) ghost.setVisibleAt(1, false)
    else if (step === 3) { ghost.setVisibleAt(1, true); ghost.deleteInstance(2) }
    else if (step === 4) { const id = ghost.addInstance(0); ghost.setMatrixAt(id, place(-4.5, 0.2, 0.4, 0.0, 0.0)); ghost.setColorAt(id, new T.Color(0.8, 0.25, 1.0)) }
    else if (step === 5) ghost.setGeometryAt(0, replacement)
    // r188 recreates its two DataTextures in setInstanceCount without needsUpdate; a set call marks them.
    else if (step === 6) { ghost.deleteInstance(2); ghost.setInstanceCount(2); ghost.setMatrixAt(0, place(4.7, 1.5, 0.0, 0.0, 0.7)); ghost.setColorAt(0, new T.Color(1.0, 0.85, 0.1)) }
    else if (step === 7) { ghost.setInstanceCount(5); const id = ghost.addInstance(0); ghost.setMatrixAt(id, place(4.2, 0.4, -0.3, 0.3, 0.0)); ghost.setColorAt(id, new T.Color(0.2, 1.0, 0.8)) }
    else if (step === 8) ghost.position.x = 30.0
    else if (step === 9) { ghost.position.x = 0.0; ghost.setColorAt(0, new T.Color(1.0, 0.3, 0.2)) }
    else if (step === 10) ghost.setMatrixAt(0, place(0.0, 25.0, 0.0, 0.0, 0.0))
    else if (step === 11) ghost.perObjectFrustumCulled = false
    else if (step === 12) clear.sortObjects = false
    else if (step === 13) clear.sortObjects = true
    else if (step === 14) custom.customSort = null
    else if (step === 15) custom.customSort = byIndexAsc
  }
  window.__draws = 0
  window.__triangles = 0
  const indexed = GPURenderPassEncoder.prototype.drawIndexed
  GPURenderPassEncoder.prototype.drawIndexed = function (count, instances, ...rest) {
    window.__draws++
    window.__triangles += count / 3 * (instances ?? 1)
    return indexed.call(this, count, instances, ...rest)
  }
  const plain = GPURenderPassEncoder.prototype.draw
  GPURenderPassEncoder.prototype.draw = function (count, instances, ...rest) {
    window.__draws++
    window.__triangles += count / 3 * (instances ?? 1)
    return plain.call(this, count, instances, ...rest)
  }
  let applied = 0
  window.show = async time => {
    const step = Math.floor(time / 1000)
    while (applied < step) { applied++; mutate(applied) }
    const before = { draws: window.__draws, triangles: window.__triangles }
    renderer.render(scene, camera)
    const stats = { draws: window.__draws - before.draws, triangles: window.__triangles - before.triangles }
    await renderer.backend.device.queue.onSubmittedWorkDone()
    return stats
  }
}

// Runs in the r188 page: the shadow scene of test/batched/shadows.blood with the same steps.
async function setupBatchedShadowMirror() {
  const T = window.T
  document.body.style.margin = 0
  const renderer = new T.WebGPURenderer({ antialias: false })
  renderer.setSize(innerWidth, innerHeight)
  renderer.setClearColor(0x101820, 1)
  renderer.outputColorSpace = T.LinearSRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  await renderer.init()
  renderer.domElement.style.display = 'block'
  document.body.append(renderer.domElement)
  const camera = new T.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 60)
  camera.position.set(4, 4, 7)
  camera.lookAt(0, 0.5, 0)
  const scene = new T.Scene()

  const floor = new T.Mesh(new T.BoxGeometry(14, 0.2, 14), new T.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.8 }))
  floor.position.set(0, -0.1, 0)
  floor.receiveShadow = true
  scene.add(floor)

  const place = (x, y, z, rotY) => {
    const m = new T.Matrix4().makeRotationY(rotY)
    m.elements[12] = x; m.elements[13] = y; m.elements[14] = z
    return m
  }
  const batch = new T.BatchedMesh(8, 48, 72)
  batch.material = new T.MeshStandardMaterial({ color: 0xdd6a44, roughness: 0.7 })
  batch.addGeometry(new T.BoxGeometry(0.8, 0.8, 0.8))
  batch.addGeometry(new T.BoxGeometry(0.45, 1.6, 0.45))
  for (let i = 0; i < 5; i++) batch.addInstance(i === 2 || i === 4 ? 1 : 0)
  batch.setMatrixAt(0, place(-1.7, 0.42, -0.4, 0))
  batch.setMatrixAt(1, place(-0.4, 0.42, 0.5, 0.4))
  batch.setMatrixAt(2, place(0.7, 0.82, -0.5, 0.2))
  batch.setMatrixAt(3, place(1.8, 0.42, 0.6, 0.7))
  batch.setMatrixAt(4, place(-0.9, 0.82, 1.0, -0.3))
  batch.castShadow = true
  scene.add(batch)

  const lit = new T.BatchedMesh(4, 24, 36)
  lit.material = new T.MeshStandardMaterial({ color: 0x88aacc, roughness: 0.8 })
  lit.addGeometry(new T.BoxGeometry(2.4, 0.02, 3.0))
  lit.addInstance(0); lit.addInstance(0)
  lit.setMatrixAt(0, place(-0.6, 0.01, -0.1, 0))
  lit.setMatrixAt(1, place(1.4, 0.01, -0.1, 0))
  lit.receiveShadow = true
  lit.visible = false
  scene.add(lit)

  scene.add(new T.AmbientLight(0xffffff, 0.3))
  const cast = (light, size) => { light.castShadow = true; light.shadow.mapSize.set(size, size); light.shadow.bias = -0.002; return light }
  const box = (light, size) => {
    const c = light.shadow.camera
    c.left = -size; c.right = size; c.top = size; c.bottom = -size; c.near = 1; c.far = 30
    c.updateProjectionMatrix()
    return light
  }
  const at = (light, x, y, z) => { light.position.set(x, y, z); return light }
  const directional = cast(box(at(new T.DirectionalLight(0xffeedd, 3), 4, 7, 3), 8), 512)
  scene.add(directional)
  const spot = cast(box(at(new T.SpotLight(0xddeeff, 120, 20, 0.5, 0.3), -3, 6, 3), 8), 512)
  spot.visible = false
  scene.add(spot)
  const point = cast(at(new T.PointLight(0xffddaa, 40, 12), 1, 3.5, 1.5), 256)
  point.visible = false
  scene.add(point)

  window.__draws = 0
  window.__triangles = 0
  const indexed = GPURenderPassEncoder.prototype.drawIndexed
  GPURenderPassEncoder.prototype.drawIndexed = function (count, instances, ...rest) {
    window.__draws++
    window.__triangles += count / 3 * (instances ?? 1)
    return indexed.call(this, count, instances, ...rest)
  }
  const plain = GPURenderPassEncoder.prototype.draw
  GPURenderPassEncoder.prototype.draw = function (count, instances, ...rest) {
    window.__draws++
    window.__triangles += count / 3 * (instances ?? 1)
    return plain.call(this, count, instances, ...rest)
  }

  let applied = 0
  const mutate = step => {
    if (step === 1) { directional.visible = false; spot.visible = true }
    else if (step === 2) { spot.visible = false; point.visible = true }
    else if (step === 3) { point.visible = false; directional.visible = true; batch.setVisibleAt(2, false) }
    else if (step === 4) batch.deleteInstance(1)
    else if (step === 5) lit.visible = true
    else if (step === 6) {
      lit.visible = false
      directional.position.set(0.5, 8, 1)
      const c = directional.shadow.camera
      c.left = -4; c.right = 0.2; c.top = 3; c.bottom = -3; c.near = 1; c.far = 30
      c.updateProjectionMatrix()
    } else if (step === 7) batch.perObjectFrustumCulled = false
  }
  window.show = async time => {
    const step = Math.floor(time / 1000)
    while (applied < step) { applied++; mutate(applied) }
    window.__draws = 0
    window.__triangles = 0
    renderer.render(scene, camera)
    const stats = { draws: window.__draws, triangles: window.__triangles }
    await renderer.backend.device.queue.onSubmittedWorkDone()
    return stats
  }
}

// --- 10,000 instances of one batch against r188 (BENCH=1) ---
if (process.env.BENCH === '1') await measureBatched()
async function measureBatched() {
  const MODES = ['still', 'camera', '1% of the instances', 'all instances', 'no sort or cull']
  const APP = `namespace batchedspeed
pub fn root() {}
pub struct App { scene: three.Object3D, camera: three.Object3D, renderer: three.WebGPURenderer, batch: three.Object3D }
const SIDE: u32 = 100
fn matFor(i: u32, t: f64) -> three.Matrix4 {
    let m = three.Matrix4.new()
    let _ = three.Matrix4.makeTranslation(m, (i % SIDE).to_f64() * 1.4 - 70.0, (i / SIDE).to_f64() * 1.4 - 70.0, (i % 7).to_f64() * 0.01 * t)
    m
}
pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new(.{ antialias: false })
    renderer.setSize(width, height)
    renderer.setClearColor(0x101820, 1.0)
    renderer.outputColorSpace = three.LinearSRGBColorSpace
    let camera = three.PerspectiveCamera.new(60.0, width / height, 1.0, 1000.0)
    camera.position.z = 130.0
    let scene = three.Scene.new()
    let batch = three.BatchedMesh.new(10000.0, 24.0, 36.0)
    batch.setMaterial(three.MeshBasicMaterial.new(.{ color: 0x8ad5c1 }))
    let _ = three.BatchedMesh.addGeometry(batch, three.BoxGeometry.new(0.6, 0.8, 1.0))
    for i: u32 in 0..10000u32 {
        let _ = three.BatchedMesh.addInstance(batch, 0.0)
        let _ = three.BatchedMesh.setMatrixAt(batch, i.to_f64(), matFor(i, 0.0))
    }
    scene.add(batch)
    App { scene, camera, renderer, batch }
}
pub fn animate(mut app: App, time: f64) {
    let mode = std.f64.floor(time)
    let clock = (time - mode) * 1000.0
    if mode == 1.0 { app.camera.position.x = clock * 0.01 }
    if mode == 2.0 { for i: u32 in 0..100u32 {
        let k = (i * 7919u32 + clock.to_u32()) % 10000u32
        let _ = three.BatchedMesh.setMatrixAt(app.batch, k.to_f64(), matFor(k, clock * 0.001))
    } }
    if mode == 3.0 { for i: u32 in 0..10000u32 { let _ = three.BatchedMesh.setMatrixAt(app.batch, i.to_f64(), matFor(i, clock * 0.001)) } }
    if mode == 4.0 { app.batch.sortObjects = false; app.batch.perObjectFrustumCulled = false }
    app.renderer.render(app.scene, app.camera)
}
pub fn resize(mut app: App, width: f64, height: f64) {}
`
  async function reference() {
    const T = window.T
    document.body.style.margin = 0
    const renderer = new T.WebGPURenderer({ antialias: false })
    renderer.setSize(innerWidth, innerHeight)
    renderer.setClearColor(0x101820, 1)
    renderer.outputColorSpace = T.LinearSRGBColorSpace
    await renderer.init()
    renderer.domElement.style.display = 'block'
    document.body.append(renderer.domElement)
    const camera = new T.PerspectiveCamera(60, innerWidth / innerHeight, 1, 1000)
    camera.position.z = 130
    const scene = new T.Scene()
    const batch = new T.BatchedMesh(10000, 24, 36)
    batch.material = new T.MeshBasicMaterial({ color: 0x8ad5c1 })
    batch.addGeometry(new T.BoxGeometry(0.6, 0.8, 1.0))
    const SIDE = 100
    const matFor = (i, t) => new T.Matrix4().makeTranslation(i % SIDE * 1.4 - 70, Math.floor(i / SIDE) * 1.4 - 70, i % 7 * 0.01 * t)
    for (let i = 0; i < 10000; i++) { batch.addInstance(0); batch.setMatrixAt(i, matFor(i, 0)) }
    scene.add(batch)
    window.__counts = () => {
      window.__draws = 0
      window.__triangles = 0
      const indexed = GPURenderPassEncoder.prototype.drawIndexed
      GPURenderPassEncoder.prototype.drawIndexed = function (count, instances, ...rest) {
        window.__draws++
        window.__triangles += count / 3 * (instances ?? 1)
        return indexed.call(this, count, instances, ...rest)
      }
      const plain = GPURenderPassEncoder.prototype.draw
      GPURenderPassEncoder.prototype.draw = function (count, instances, ...rest) {
        window.__draws++
        window.__triangles += count / 3 * (instances ?? 1)
        return plain.call(this, count, instances, ...rest)
      }
    }
    window.tick = async time => {
      const mode = Math.floor(time), clock = (time - mode) * 1000
      if (mode === 1) camera.position.x = clock * 0.01
      if (mode === 2) for (let i = 0; i < 100; i++) { const k = (i * 7919 + Math.floor(clock)) % 10000; batch.setMatrixAt(k, matFor(k, clock * 0.001)) }
      if (mode === 3) for (let i = 0; i < 10000; i++) batch.setMatrixAt(i, matFor(i, clock * 0.001))
      if (mode === 4) { batch.sortObjects = false; batch.perObjectFrustumCulled = false }
      window.__draws = 0
      window.__triangles = 0
      renderer.render(scene, camera)
      window.lastDraws = window.__draws
      window.lastTriangles = window.__triangles
      await renderer.backend.device.queue.onSubmittedWorkDone()
    }
  }
  const cpu = (page, mode, frames) => page.evaluate(async ([mode, frames]) => {
    const times = []
    for (let i = 0; i < frames; i++) {
      const start = performance.now()
      const done = window.tick(mode + (i % 900 + 1) / 1000)
      times.push(performance.now() - start)
      await done
      await window.queue.onSubmittedWorkDone()
    }
    return times.sort((a, b) => a - b)[frames >> 1]
  }, [mode, frames])
  const median = list => [...list].sort((a, b) => a - b)[list.length >> 1]
  const queue = () => {
    const request = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); window.queue = device.queue; return device }
  }
  const cwd = mkdtempSync(join(tmpdir(), 'batched-speed-'))
  try {
    mkdirSync(join(cwd, 'speed'))
    writeFileSync(join(cwd, 'speed', 'main.blood'), APP)
    writeFileSync(join(cwd, 'speed', 'package.blood'), `Package {
    name: "batchedspeed"
    src: "."
    entry: "batchedspeed.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
    execFileSync(resolve('tools/web/build'), ['speed'], { cwd, stdio: 'inherit' })
    await browser(cwd + '/dist', async page => {
      await ready(page)
      const shots = []
      for (let m = 0; m < MODES.length; m++) {
        await cpu(page, m, 20)
        shots.push((await page.locator('canvas').screenshot()).toString('base64'))
      }
      await browser('node_modules/three/build', async three => {
        await three.setViewportSize({ width: 1280, height: 720 })
        await three.evaluate(queue)
        await three.evaluate(async () => { window.T = await import('/three.webgpu.js') })
        await three.evaluate(reference)
        await three.evaluate(() => window.__counts())
        for (let m = 0; m < MODES.length; m++) {
          await cpu(three, m, 20)
          const shot = (await three.locator('canvas').screenshot()).toString('base64')
          const result = await three.evaluate(difference, [shots[m], shot])
          assert(result.within >= 0.999 && result.covered > 0.02, `10,000 instances differ from r188 in mode ${m}: ${JSON.stringify(result)}`)
          const counts = await three.evaluate(() => ({ draws: window.lastDraws, triangles: window.lastTriangles }))
          assert.equal(counts.draws, 1, `one draw call for 10,000 instances in mode ${m}`)
          assert.equal(counts.triangles, 120000, `10,000 boxes draw 120,000 triangles in mode ${m}`)
        }
        const load = loadavg().map(x => x.toFixed(1)).join(' ')
        console.log('load', load, 'machine', process.env.HOSTNAME || '')
        for (let m = 0; m < MODES.length; m++) {
          const pairs = []
          for (let i = 0; i < 7; i++) {
            const run = {}
            for (const [arm, p] of i % 2 ? [['blood', page], ['r188', three]] : [['r188', three], ['blood', page]]) {
              await p.bringToFront()
              run[arm] = await cpu(p, m, 200)
            }
            pairs.push([run.r188, run.blood])
          }
          const ratio = median(pairs.map(([a, b]) => a / b))
          console.log(`10,000 instances ${MODES[m].padEnd(18)} CPU p50 r188 ${median(pairs.map(p => p[0])).toFixed(3)} ms, Blood ${median(pairs.map(p => p[1])).toFixed(3)} ms, paired ratio ${ratio.toFixed(2)} (load ${load})`)
        }
      })
    }, page => { hook(page); return page.addInitScript(queue) })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
