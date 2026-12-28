import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as THREE from 'three'
import { browser } from './reference/browser.mjs'
import { named } from '../host/web/gpu/trap.js'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/geometry', 'geometry_test.root', 'dist/geometry.wasm'], { stdio: 'inherit' })
const wasmBytes = readFileSync('dist/geometry.wasm')
const { instance: { exports: rawExports } } = await WebAssembly.instantiate(wasmBytes)
const e = named(rawExports)
e.__wasm_call_ctors()

async function freshEngine() {
  const { instance: { exports: fresh } } = await WebAssembly.instantiate(wasmBytes)
  const engine = named(fresh)
  engine.__wasm_call_ctors()
  return engine
}

const OUT_CAPACITY = 100000
const outPtr = e.blood_alloc(OUT_CAPACITY * 8, 16)
assert(outPtr, 'output allocation failed')

function run(name) {
  const count = e[name](outPtr, OUT_CAPACITY)
  const view = new Float64Array(e.memory.buffer, outPtr, count)
  return new Trace(view)
}

function runString(name) {
  const count = e[name](outPtr, OUT_CAPACITY)
  const t = new Trace(new Float64Array(e.memory.buffer, outPtr, count))
  const value = t.str()
  assert.equal(t.i, t.view.length, `${name}: unconsumed trace`)
  return value
}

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

class Expected {
  constructor() { this.items = [] }
  num(v) { this.items.push({ n: v }) }
  bool(v) { this.items.push({ n: v ? 1 : 0 }) }
  str(v) { this.items.push({ s: v }) }
  json(v) { this.items.push({ j: v }) }
}

function check(name, expected) {
  const t = run(name)
  const got = []
  expected.items.forEach((item, i) => {
    if ('s' in item) { const v = t.str(); got.push(v); assert.equal(v, item.s, `${name}: string at item ${i}`) }
    else if ('j' in item) { const v = t.json(); got.push(v); compareJson(v, item.j, `${name}: json at item ${i}`) }
    else {
      const actual = t.num(); got.push(actual)
      const ref = item.n
      const ok = Object.is(actual, ref) || Number.isNaN(actual) && Number.isNaN(ref) ||
        Math.abs(actual - ref) <= 1e-5 + 1e-5 * Math.abs(ref)
      assert(ok, `${name}: item ${i}: ${actual} != ${ref}`)
    }
  })
  assert.equal(t.i, t.view.length, `${name}: unconsumed trace`)
}

function emitArray(E, arr) {
  E.num(arr.length)
  for (const v of Array.from(arr)) E.num(v)
}

function emitCommon(E, attr) {
  E.bool(attr.isFloat16BufferAttribute === true)
  E.bool(attr.isBufferAttribute === true)
  E.bool(attr.isInstancedBufferAttribute === true)
  E.bool(attr.isInterleavedBufferAttribute === true)
  E.str(attr.array.constructor.name)
  emitArray(E, attr.array)
  E.num(attr.count)
  E.num(attr.itemSize)
  E.bool(attr.normalized)
  E.str(attr.name)
  E.num(attr.usage)
  E.num(attr.gpuType)
  E.num(attr.version)
  E.num(attr.getX(0)); E.num(attr.getY(0)); E.num(attr.getZ(0)); E.num(attr.getW(0))
  E.num(attr.getComponent(0, 1))
}

function compareJson(actual, expected, label) {
  if (expected === 'UUID') {
    assert.equal(typeof actual, 'string', `${label}: uuid string`)
    assert(actual.length > 0, `${label}: uuid not empty`)
  } else if (typeof expected === 'number' && typeof actual === 'number') {
    assert(Math.abs(actual - expected) <= 1e-5 + 1e-5 * Math.abs(expected), `${label}: ${actual} != ${expected}`)
  } else if (expected && typeof expected === 'object') {
    assert(actual && typeof actual === 'object', `${label}: expected object`)
    const ak = Object.keys(actual), ek = Object.keys(expected)
    assert.deepEqual(ak.sort(), ek.sort(), `${label}: keys`)
    for (const k of ek) compareJson(actual[k], expected[k], `${label}.${k}`)
  } else assert.equal(actual, expected, label)
}

// Canonicalize random UUID table keys/values in r188 geometry JSON so both sides compare.
function normalizeGeometryJson(input) {
  const obj = JSON.parse(JSON.stringify(input))
  if (typeof obj.uuid === 'string') obj.uuid = 'UUID'
  const data = obj.data
  if (!data) return obj
  const ibLabels = new Map(), abLabels = new Map()
  const ibLabel = id => { if (!ibLabels.has(id)) ibLabels.set(id, `IB${ibLabels.size}`); return ibLabels.get(id) }
  const abLabel = id => { if (!abLabels.has(id)) abLabels.set(id, `AB${abLabels.size}`); return abLabels.get(id) }
  const normAttr = a => {
    if (a && a.isInterleavedBufferAttribute) {
      assert.equal(typeof a.data, 'string', 'interleaved attribute data uuid')
      a.data = ibLabel(a.data)
    }
  }
  for (const v of Object.values(data.attributes || {})) normAttr(v)
  if (data.morphAttributes) for (const arr of Object.values(data.morphAttributes)) for (const v of arr) normAttr(v)
  if (data.interleavedBuffers) {
    const out = {}
    for (const [id, entry] of Object.entries(data.interleavedBuffers)) {
      assert.equal(entry.uuid, id, 'interleavedBuffers entry uuid matches its key')
      const e = { ...entry, uuid: ibLabel(id) }
      assert.equal(typeof e.buffer, 'string', 'interleaved buffer key')
      e.buffer = abLabel(e.buffer)
      out[e.uuid] = e
    }
    data.interleavedBuffers = out
  }
  if (data.arrayBuffers) {
    const out = {}
    for (const [id, arr] of Object.entries(data.arrayBuffers)) out[abLabel(id)] = arr
    data.arrayBuffers = out
  }
  return obj
}

const m4arr = [2.0, 0.5, -0.25, 0.0, 0.0, 1.5, 0.25, 0.0, 0.5, -0.5, 3.0, 0.0, 0.3, -0.2, 0.1, 1.0]
const m4 = new THREE.Matrix4().fromArray(m4arr)
const m3arr = [2.0, 0.5, -0.25, 0.0, 1.5, 0.25, 0.5, -0.5, 3.0]
const m3 = new THREE.Matrix3().fromArray(m3arr)

// ---------- BufferAttribute ----------
{
  const E = new Expected()
  const f32Attr = new THREE.Float32BufferAttribute([1.5, -2.25, 3.0, 4.5], 4)
  emitCommon(E, f32Attr)
  const f16Attr = new THREE.Float16BufferAttribute([1.5, -2.25, 3.0, 4.5], 4)
  emitCommon(E, f16Attr)
  emitCommon(E, new THREE.Int8BufferAttribute([-128, -5, 7, 100], 4))
  emitCommon(E, new THREE.Uint8BufferAttribute([0, 5, 200, 255], 4))
  emitCommon(E, new THREE.Uint8ClampedBufferAttribute([0, 5, 200, 255], 4))
  emitCommon(E, new THREE.Int16BufferAttribute([-32768, -100, 200, 32767], 4))
  emitCommon(E, new THREE.Uint16BufferAttribute([0, 100, 50000, 65535], 4))
  emitCommon(E, new THREE.Int32BufferAttribute([-2147483648, -1000, 2000, 2147483647], 4))
  emitCommon(E, new THREE.Uint32BufferAttribute([0, 1000, 4000000000, 4294967295], 4))
  emitCommon(E, new THREE.BufferAttribute(new Float32Array([1.5, -2.25, 3.0, 4.5]), 4))
  emitCommon(E, new THREE.BufferAttribute(new Uint8Array([0, 255, 128, 64]), 1, true))
  E.bool(f32Attr.id >= 0); E.bool(f16Attr.id > f32Attr.id)

  const a = new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]), 4, false)
  a.setX(1, a.getX(1) * -1); a.setY(1, a.getY(1) * -1); a.setZ(0, a.getZ(0) * -1); a.setW(0, a.getW(0) * -1)
  emitArray(E, a.array)
  a.setXY(0, -1, -2); emitArray(E, a.array)
  a.setXYZ(1, -4, -5, -6); emitArray(E, a.array)
  a.setXYZW(0, -1, -2, -3, -4); emitArray(E, a.array)
  a.setComponent(0, 1, 9)
  E.num(a.getComponent(0, 1)); E.num(a.getX(1)); E.num(a.getY(1)); E.num(a.getZ(0)); E.num(a.getW(0))

  const un = new THREE.BufferAttribute(new Uint8Array([0, 255, 128, 64]), 1, true)
  E.num(un.getX(0)); E.num(un.getX(1)); E.num(un.getX(2)); E.num(un.getX(3))
  un.setX(0, 0.5); un.setX(1, -0.5); un.setX(2, 1.0); un.setX(3, 100.0)
  emitArray(E, un.array); E.num(un.getX(0))
  const sn = new THREE.BufferAttribute(new Int8Array([-128, -127, 127, 0]), 1, true)
  E.num(sn.getX(0)); E.num(sn.getX(1)); E.num(sn.getX(2)); E.num(sn.getX(3))
  sn.setX(0, -0.5); E.num(sn.array[0])

  const p = new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6]), 3)
  E.str(p.name); p.name = 'pos'; E.str(p.name)
  p.setUsage(THREE.DynamicDrawUsage); E.num(p.usage)
  p.gpuType = THREE.IntType; E.num(p.gpuType)
  p.itemSize = 2; E.num(p.itemSize); E.num(p.count)
  p.normalized = true; E.bool(p.normalized); p.normalized = false
  p.needsUpdate = true; p.needsUpdate = true; p.needsUpdate = false; E.num(p.version)
  p.addUpdateRange(1, 2); p.addUpdateRange(4, 3)
  E.num(p.updateRanges.length); for (const r of p.updateRanges) { E.num(r.start); E.num(r.count) }
  p.clearUpdateRanges(); E.num(p.updateRanges.length)
  p.onUpload(() => {})
  E.num(1) // bump callback invoked once

  const s = new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4]), 2, false)
  s.set([9]); emitArray(E, s.array)
  s.set([8], 2); emitArray(E, s.array)
  s.copyArray(new Float32Array([5, 6, 7, 8])); emitArray(E, s.array)
  const src3 = new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), 3)
  const dst3 = new THREE.BufferAttribute(new Float32Array(9), 3)
  dst3.copyAt(1, src3, 2); dst3.copyAt(0, src3, 1); dst3.copyAt(2, src3, 0)
  emitArray(E, dst3.array)
  src3.copyAt(0, dst3, 0); emitArray(E, src3.array)

  const original = new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6]), 3)
  original.name = 'source'; original.setUsage(THREE.DynamicDrawUsage); original.needsUpdate = true
  const dest = new THREE.BufferAttribute(new Float32Array([0]), 1)
  dest.copy(original)
  emitArray(E, dest.array); E.str(dest.name); E.num(dest.itemSize); E.num(dest.usage); E.num(dest.count); E.num(dest.version)
  const dup = original.clone(); dup.setX(0, 99)
  emitArray(E, original.array); emitArray(E, dup.array); E.str(dup.name); E.num(dup.usage)

  const mp = new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 3)
  mp.applyMatrix4(m4); emitArray(E, mp.array)
  const m3attr = new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6]), 3)
  m3attr.applyMatrix3(m3); emitArray(E, m3attr.array)
  const m2attr = new THREE.BufferAttribute(new Float32Array([1, 2, 4, 5]), 2)
  m2attr.applyMatrix3(m3); emitArray(E, m2attr.array)
  const nattr = new THREE.BufferAttribute(new Float32Array([0, 0, 1, 1, 0, 0, 0.5, 0.5, 0.5]), 3)
  nattr.applyNormalMatrix(m3); emitArray(E, nattr.array)
  const dattr = new THREE.BufferAttribute(new Float32Array([0, 1, 0, 1, 2, 3]), 3)
  dattr.transformDirection(m4); emitArray(E, dattr.array)

  const originalJson = original.toJSON()
  E.json(originalJson)
  const normJson = new THREE.BufferAttribute(new Uint8Array([0, 255, 128]), 1, true)
  normJson.name = 'attributeName'; normJson.setUsage(THREE.DynamicDrawUsage); normJson.addUpdateRange(1, 2)
  E.json(normJson.toJSON())
  const inst = new THREE.InstancedBufferAttribute(new Float32Array([1, 2, 3, 4]), 2, false, 123)
  emitCommon(E, inst)
  E.json(inst.toJSON())
  const inst2 = new THREE.InstancedBufferAttribute(new Float32Array([9, 8]), 1)
  E.num(inst2.meshPerAttribute)
  inst2.copy(inst)
  E.num(inst2.meshPerAttribute)
  emitArray(E, inst2.array)

  check('attributes', E)
}


function emitBox(E, b) {
  E.num(b.min.x); E.num(b.min.y); E.num(b.min.z)
  E.num(b.max.x); E.num(b.max.y); E.num(b.max.z)
}
function emitBoxOpt(E, b) { E.bool(b !== null); if (b !== null) emitBox(E, b) }
function emitSphere(E, s) { E.num(s.center.x); E.num(s.center.y); E.num(s.center.z); E.num(s.radius) }
function emitSphereOpt(E, s) { E.bool(s !== null); if (s !== null) emitSphere(E, s) }
function emitAttr(E, a) { E.str(a.array.constructor.name); emitArray(E, a.array) }

// ---------- BufferGeometry ----------
{
  const E = new Expected()
  const g = new THREE.BufferGeometry()
  E.str(g.type); E.bool(g.isBufferGeometry); E.bool(g.isInstancedBufferGeometry === true)
  E.str(g.name); E.bool(g.uuid.length > 0); E.bool(g.id >= 0)
  E.num(Object.keys(g.attributes).length)
  E.bool(g.getIndex() === null); E.bool(g.getIndirect() === null); E.num(g.indirectOffset)
  E.num(Object.keys(g.morphAttributes).length); E.bool(g.morphTargetsRelative)
  E.num(g.groups.length); E.num(g.drawRange.start); E.num(g.drawRange.count)
  emitBoxOpt(E, g.boundingBox); emitSphereOpt(E, g.boundingSphere)
  E.num(Object.keys(g.userData).length)

  const g2 = new THREE.BufferGeometry()
  E.bool(g2.id !== g.id); E.bool(g2.id > g.id)
  const ig = new THREE.InstancedBufferGeometry()
  E.str(ig.type); E.bool(ig.isInstancedBufferGeometry); E.bool(ig.isBufferGeometry)
  E.num(ig.instanceCount); ig.instanceCount = 5; E.num(ig.instanceCount)
  const ig2 = new THREE.InstancedBufferGeometry(); ig2.instanceCount = 2; ig2.copy(ig)
  E.str(ig2.type); E.bool(ig2.isInstancedBufferGeometry); E.num(ig2.instanceCount)
  const igdup = ig.clone()
  E.str(igdup.type); E.bool(igdup.isInstancedBufferGeometry); E.num(igdup.instanceCount)

  const position = new THREE.Float32BufferAttribute([0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5], 3)
  const normal = new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], 3)
  g.setAttribute('position', position); g.setAttribute('normal', normal)
  E.num(Object.keys(g.attributes).length)
  E.bool(g.hasAttribute('position')); E.bool(g.hasAttribute('missing'))
  emitAttr(E, g.getAttribute('position')); emitAttr(E, g.getAttribute('normal'))
  E.bool(g.getAttribute('missing') === undefined)
  g.setAttribute('normal', normal); E.num(Object.keys(g.attributes).length)
  g.deleteAttribute('normal'); E.bool(g.hasAttribute('normal')); E.num(Object.keys(g.attributes).length)
  g.deleteAttribute('missing'); E.num(Object.keys(g.attributes).length)

  g.setIndex([0, 2, 1, 2, 3, 1]); emitAttr(E, g.getIndex())
  g.setIndex([65535, 65536, 65537]); emitAttr(E, g.getIndex())
  const idxAttr = new THREE.Uint8BufferAttribute([3, 2, 1, 0], 1)
  g.setIndex(idxAttr); emitAttr(E, g.getIndex()); E.bool(g.index !== null)

  const indirect = new THREE.Float32BufferAttribute([0, 1, 2], 3)
  g.setIndirect(indirect, 4); emitAttr(E, g.getIndirect()); E.bool(g.indirect !== null); E.num(g.indirectOffset)
  g.indirectOffset = 8; E.num(g.indirectOffset)
  g.setIndirect(null); E.bool(g.getIndirect() === null); E.num(g.indirectOffset)

  g.addGroup(0, 1, 0); g.addGroup(1, 2, 2); g.addGroup(5, 6)
  E.num(g.groups.length)
  for (const grp of g.groups) { E.num(grp.start); E.num(grp.count); E.num(grp.materialIndex) }
  g.clearGroups(); E.num(g.groups.length)
  g.setDrawRange(1, 7); E.num(g.drawRange.start); E.num(g.drawRange.count)
  g.name = 'mesh'; E.str(g.name); E.str(g.type)
  g.userData.foo = 'bar'
  E.num(Object.keys(g.userData).length); E.str(g.userData.foo)

  const morphAttr = new THREE.Float32BufferAttribute([1, 2, 3, 4, 5, 6], 3)
  g.morphAttributes.position = [morphAttr]; g.morphTargetsRelative = true
  E.num(Object.keys(g.morphAttributes).length); E.bool(g.morphTargetsRelative)
  E.num(g.morphAttributes.position.length)
  emitAttr(E, g.morphAttributes.position[0])
  g.morphAttributes = {}; g.morphTargetsRelative = false
  E.num(Object.keys(g.morphAttributes).length)

  const gp = new THREE.BufferGeometry()
  const pts = [new THREE.Vector3(1, 2, 3), new THREE.Vector3(4, 5, 0), new THREE.Vector3(7, 8, -0)]
  gp.setFromPoints(pts)
  emitAttr(E, gp.getAttribute('position'))
  const gex = new THREE.BufferGeometry()
  const existing = new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3)
  gex.setAttribute('position', existing); gex.setFromPoints(pts)
  emitAttr(E, gex.getAttribute('position')); E.num(gex.getAttribute('position').version)

  const gb = new THREE.BufferGeometry()
  gb.setAttribute('position', new THREE.Float32BufferAttribute([-1, -2, -3, 13, -2, -3.5, -1, -20, 0, -4, 5, 6], 3))
  emitBoxOpt(E, gb.boundingBox); gb.computeBoundingBox(); emitBoxOpt(E, gb.boundingBox)
  gb.computeBoundingSphere(); emitSphereOpt(E, gb.boundingSphere)
  const gsingle = new THREE.BufferGeometry()
  gsingle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, -1], 3))
  gsingle.computeBoundingBox(); emitBoxOpt(E, gsingle.boundingBox)
  const gempty = new THREE.BufferGeometry()
  gempty.computeBoundingBox(); emitBoxOpt(E, gempty.boundingBox)
  gempty.computeBoundingSphere(); emitSphereOpt(E, gempty.boundingSphere)
  const gsphere = new THREE.BufferGeometry()
  gsphere.setAttribute('position', new THREE.Float32BufferAttribute([-5, 11, -3, 5, -11, 3], 3))
  gsphere.computeBoundingSphere(); emitSphereOpt(E, gsphere.boundingSphere)
  const g16 = new THREE.BufferGeometry()
  g16.setAttribute('position', new THREE.Float16BufferAttribute([-1, -2, -3, 13, -2, -3.5, -1, -20, 0, -4, 5, 6], 3))
  g16.computeBoundingBox(); emitBoxOpt(E, g16.boundingBox)
  g16.computeBoundingSphere(); emitSphereOpt(E, g16.boundingSphere)

  for (let mode = 0; mode < 2; mode++) {
    const gm = new THREE.BufferGeometry()
    gm.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 2, 2, 2], 3))
    gm.morphAttributes.position = [new THREE.Float32BufferAttribute([1, 1, 1, 3, 3, 3], 3)]
    gm.morphTargetsRelative = mode === 1
    gm.computeBoundingBox(); emitBoxOpt(E, gm.boundingBox)
    gm.computeBoundingSphere(); emitSphereOpt(E, gm.boundingSphere)
  }

  const gset = new THREE.BufferGeometry()
  gset.boundingBox = new THREE.Box3(new THREE.Vector3(-1, -2, -3), new THREE.Vector3(4, 5, 6))
  emitBoxOpt(E, gset.boundingBox)
  gset.boundingBox = null; emitBoxOpt(E, gset.boundingBox)
  gset.boundingSphere = new THREE.Sphere(new THREE.Vector3(2, 3, 4), 0.5)
  emitSphereOpt(E, gset.boundingSphere)
  gset.boundingSphere = null; emitSphereOpt(E, gset.boundingSphere)

  check('geometry', E)
}


// ---------- BufferGeometry methods ----------
{
  const E = new Expected()
  const emitTransform = (tr) => {
    const p = tr.getAttribute('position'), n = tr.getAttribute('normal'), t = tr.getAttribute('tangent')
    if (p) { emitArray(E, p.array); E.num(p.version) }
    if (n) { emitArray(E, n.array); E.num(n.version) }
    if (t) { emitArray(E, t.array); E.num(t.version) }
    emitBoxOpt(E, tr.boundingBox); emitSphereOpt(E, tr.boundingSphere)
  }
  const nccw = new THREE.BufferGeometry()
  nccw.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  nccw.computeVertexNormals(); emitAttr(E, nccw.getAttribute('normal'))
  const ncw = new THREE.BufferGeometry()
  ncw.setAttribute('position', new THREE.Float32BufferAttribute([1, 0, 0, -1, 0, 0, 0, 1, 0], 3))
  ncw.computeVertexNormals(); emitAttr(E, ncw.getAttribute('normal'))
  const n45 = new THREE.BufferGeometry()
  n45.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, -1, 1, 1, 0], 3))
  n45.computeVertexNormals(); emitAttr(E, n45.getAttribute('normal'))
  const nline = new THREE.BufferGeometry()
  nline.setAttribute('position', new THREE.Float32BufferAttribute([1, 0, 0, -1, 0, 0], 3))
  nline.computeVertexNormals(); emitAttr(E, nline.getAttribute('normal'))
  const nidx = new THREE.BufferGeometry()
  nidx.setAttribute('position', new THREE.Float32BufferAttribute([0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5], 3))
  nidx.setIndex([0, 2, 1, 3, 5, 4])
  nidx.computeVertexNormals(); emitAttr(E, nidx.getAttribute('normal'))
  nidx.computeVertexNormals(); emitAttr(E, nidx.getAttribute('normal'))
  const nmismatch = new THREE.BufferGeometry()
  nmismatch.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  nmismatch.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0], 3))
  nmismatch.computeVertexNormals(); emitAttr(E, nmismatch.getAttribute('normal'))
  const gnorm = new THREE.BufferGeometry()
  gnorm.setAttribute('normal', new THREE.Float32BufferAttribute([3, 4, 0, 0, 0, 0, 0, 0, -5], 3))
  gnorm.normalizeNormals(); emitAttr(E, gnorm.getAttribute('normal'))

  const gt = new THREE.BufferGeometry()
  gt.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 2, 0, 0, 2, 1, 0], 3))
  gt.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  gt.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1], 2))
  gt.setIndex([0, 2, 1, 0, 3, 2, 1, 2, 4, 2, 5, 4])
  gt.addGroup(0, 6, 0); gt.addGroup(6, 6, 1)
  gt.computeTangents()
  E.bool(gt.hasAttribute('tangent')); emitAttr(E, gt.getAttribute('tangent'))
  const gd = new THREE.BufferGeometry()
  gd.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  gd.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  gd.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 2))
  gd.setIndex([0, 1, 2]); gd.computeTangents()
  emitAttr(E, gd.getAttribute('tangent'))
  const gmissing = new THREE.BufferGeometry(); gmissing.computeTangents()
  E.bool(gmissing.hasAttribute('tangent'))

  const tr = new THREE.BufferGeometry()
  tr.setAttribute('position', new THREE.Float32BufferAttribute([1, 2, 3, -1, 0.5, 2, 0, 3, -1, 2, -2, 1], 3))
  tr.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 1, 0, 0, 0, 1, 0, 1, 2, 3], 3))
  tr.setAttribute('tangent', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 1, 0, -1, 0, 0, 1, 1, 1, 1, 0, -1], 4))
  tr.computeBoundingBox(); tr.computeBoundingSphere()
  tr.applyMatrix4(m4); emitTransform(tr)
  const q = new THREE.Quaternion(0.5, 0.5, 0.5, 0.5)
  tr.applyQuaternion(q); emitTransform(tr)
  tr.rotateX(0.7); emitTransform(tr)
  tr.rotateY(-0.4); tr.rotateZ(1.1); emitTransform(tr)
  tr.translate(1.5, -2.5, 3.5); emitTransform(tr)
  tr.scale(2, -1, 0.5); emitTransform(tr)
  tr.lookAt(new THREE.Vector3(1, 2, 3)); emitTransform(tr)
  const gc = new THREE.BufferGeometry()
  gc.setAttribute('position', new THREE.Float32BufferAttribute([1, 3, 5, 3, 5, 7, 5, 7, 9], 3))
  gc.computeBoundingBox(); gc.computeBoundingSphere(); gc.center(); emitTransform(gc)

  const nsrc = new THREE.BufferGeometry()
  nsrc.setAttribute('position', new THREE.Float32BufferAttribute([0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5], 3))
  nsrc.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], 3))
  const nib = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]), 4)
  nsrc.setAttribute('interleaved', new THREE.InterleavedBufferAttribute(nib, 2, 2))
  nsrc.setIndex([0, 2, 1, 2, 3, 1])
  nsrc.morphAttributes.position = [new THREE.Float32BufferAttribute([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120], 3)]
  nsrc.morphTargetsRelative = true
  nsrc.addGroup(0, 3, 0); nsrc.addGroup(3, 3, 1)
  const nout = nsrc.toNonIndexed()
  E.bool(nout.id !== nsrc.id); E.str(nout.type); E.bool(nout.getIndex() === null)
  const nonames = Object.keys(nout.attributes)
  E.num(nonames.length)
  for (const name of nonames) { E.str(name); emitAttr(E, nout.attributes[name]) }
  E.num(Object.keys(nout.morphAttributes).length)
  const nomorph = nout.morphAttributes.position
  E.num(nomorph.length)
  for (const a of nomorph) emitAttr(E, a)
  E.bool(nout.morphTargetsRelative)
  E.num(nout.groups.length)
  for (const grp of nout.groups) { E.num(grp.start); E.num(grp.count); E.num(grp.materialIndex) }
  E.bool(nsrc.getIndex() !== null)
  E.bool(nout.toNonIndexed() === nout)

  const csrc = new THREE.BufferGeometry()
  csrc.name = 'copied'
  const cpos = new THREE.Float32BufferAttribute([1, 2, 3, 4, 5, 6], 3); cpos.name = 'posName'
  csrc.setAttribute('position', cpos)
  csrc.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 3))
  csrc.setIndex([0, 1, 2])
  csrc.morphAttributes.position = [new THREE.Float32BufferAttribute([9, 8, 7, 6, 5, 4], 3)]
  csrc.morphTargetsRelative = true
  csrc.addGroup(0, 3, 1)
  csrc.computeBoundingBox(); csrc.computeBoundingSphere()
  csrc.setDrawRange(0, 3)
  csrc.userData.k = 'v'
  csrc.translate(1, 2, 3)
  const cp = new THREE.BufferGeometry().copy(csrc)
  E.bool(cp.id !== csrc.id); E.str(cp.name)
  const cpnames = Object.keys(cp.attributes)
  E.num(cpnames.length)
  for (const name of cpnames) { E.str(name); E.str(cp.attributes[name].name); emitAttr(E, cp.attributes[name]) }
  emitAttr(E, cp.getIndex())
  E.num(Object.keys(cp.morphAttributes).length)
  const cplist = cp.morphAttributes.position
  E.num(cplist.length)
  for (const a of cplist) emitAttr(E, a)
  E.bool(cp.morphTargetsRelative)
  E.num(cp.groups.length)
  for (const grp of cp.groups) { E.num(grp.start); E.num(grp.count); E.num(grp.materialIndex) }
  emitBoxOpt(E, cp.boundingBox); emitSphereOpt(E, cp.boundingSphere)
  E.num(cp.drawRange.start); E.num(cp.drawRange.count)
  E.num(Object.keys(cp.userData).length); E.str(cp.userData.k)
  cpos.setX(0, 99)
  E.num(csrc.getAttribute('position').getX(0)); E.num(cp.getAttribute('position').getX(0))
  const cdup = csrc.clone()
  E.bool(cdup.id !== csrc.id); E.str(cdup.name)
  const cdupnames = Object.keys(cdup.attributes)
  E.num(cdupnames.length)
  for (const name of cdupnames) { E.str(name); emitAttr(E, cdup.attributes[name]) }
  E.bool(cdup.getIndex() !== null)
  E.num(cdup.groups.length)
  emitBoxOpt(E, cdup.boundingBox); emitSphereOpt(E, cdup.boundingSphere)
  E.num(cdup.drawRange.start); E.num(cdup.drawRange.count)
  E.num(Object.keys(cdup.userData).length); E.str(cdup.userData.k)
  E.bool(true)

  const gj = new THREE.BufferGeometry()
  gj.name = 'JSONQUnit.test'
  const attr1 = new THREE.Uint16BufferAttribute([1, 3, 5, 7], 1); attr1.name = 'attribute1'
  gj.setAttribute('attribute1', attr1)
  gj.setIndex(new THREE.Uint16BufferAttribute([0, 1, 2, 3], 1))
  gj.addGroup(0, 1, 2)
  gj.boundingSphere = new THREE.Sphere(new THREE.Vector3(2, 3, 4), 0.5)
  gj.userData.foo = 'bar'
  gj.morphAttributes.attribute1 = [attr1.clone()]
  const j0 = gj.toJSON(); j0.uuid = 'UUID'; E.json(j0)
  const gj2 = new THREE.BufferGeometry(); gj2.name = 'plain'
  const j1 = gj2.toJSON(); j1.uuid = 'UUID'; E.json(j1)

  check('geometry_methods', E)
}

// ---------- BoxGeometry ----------
{
  const E = new Expected()
  const emitBoxGeo = (g) => {
    E.str(g.type)
    const p = g.parameters
    E.num(p.width); E.num(p.height); E.num(p.depth)
    E.num(p.widthSegments); E.num(p.heightSegments); E.num(p.depthSegments)
    E.num(Object.keys(g.attributes).length)
    emitAttr(E, g.getAttribute('position'))
    emitAttr(E, g.getAttribute('normal'))
    emitAttr(E, g.getAttribute('uv'))
    emitAttr(E, g.getIndex())
    E.num(g.groups.length)
    for (const grp of g.groups) { E.num(grp.start); E.num(grp.count); E.num(grp.materialIndex) }
  }
  const b0 = new THREE.BoxGeometry()
  emitBoxGeo(b0)
  const b1 = new THREE.BoxGeometry(10, 20, 30, 2, 3, 4)
  emitBoxGeo(b1)
  const bfrac = new THREE.BoxGeometry(4, 6, 8, 2.9, 1.2, 3.7)
  emitBoxGeo(bfrac)
  const params = { width: 10, height: 20, depth: 30, widthSegments: 2, heightSegments: 3, depthSegments: 4 }
  const bf = THREE.BoxGeometry.fromJSON(params)
  emitBoxGeo(bf)
  const copied = new THREE.BoxGeometry(); copied.copy(b1)
  emitBoxGeo(copied)
  const dup = b1.clone()
  emitBoxGeo(dup)
  const jb1 = b1.toJSON(); jb1.uuid = 'UUID'; E.json(jb1)
  const bt = new THREE.BoxGeometry(10, 20, 30); bt.translate(1, 2, 3)
  const jbt = bt.toJSON(); jbt.uuid = 'UUID'; E.json(jbt)
  const btd = bt.clone()
  const jbtd = btd.toJSON(); jbtd.uuid = 'UUID'; E.json(jbtd)
  check('box', E)

  // A duplicated non-unit box must upload its source dimensions through the renderer bridge.
  const frameCap = 1024
  const framePtr = e.blood_alloc(frameCap * 4, 16)
  const originalWords = e.render_box(0, framePtr, frameCap)
  const originalFrame = Array.from(new Uint32Array(e.memory.buffer, framePtr, originalWords))
  const duplicateWords = e.render_box(1, framePtr, frameCap)
  const duplicateFrame = Array.from(new Uint32Array(e.memory.buffer, framePtr, duplicateWords))
  assert.equal(duplicateWords > 0, true)
  assert.deepEqual(duplicateFrame, originalFrame, 'duplicated box uploads the same frame as the source')
  assert.equal(originalFrame[7], 1, 'geometry upload command')
  const vertexCount = originalFrame[9], indexCount = originalFrame[10]
  assert.equal(vertexCount, 72); assert.equal(indexCount, 36)
  const view = new DataView(new Uint32Array(originalFrame).buffer)
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < vertexCount; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value = view.getFloat32((11 + i + axis) * 4, true)
      min[axis] = Math.min(min[axis], value); max[axis] = Math.max(max[axis], value)
    }
  }
  const refBox = new THREE.BoxGeometry(10, 20, 30); refBox.computeBoundingBox()
  const rb = refBox.boundingBox
  assert.deepEqual(min, [rb.min.x, rb.min.y, rb.min.z])
  assert.deepEqual(max, [rb.max.x, rb.max.y, rb.max.z])
}

// Copying into or disposing a rendered box evicts the old upload; the next frame re-uploads.
function parseFrameCommands(frame) {
  let at = 7
  const end = frame[6], evictions = [], uploads = [], draws = []
  while (at < end) {
    const kind = frame[at]
    if (kind === 1) {
      const id = frame[at + 1], vc = frame[at + 2], ic = frame[at + 3]
      uploads.push({ id, vc, ic, start: at + 4 })
      at += 4 + vc + ic
    } else if (kind === 5) {
      evictions.push(frame[at + 1])
      at += 2
    } else if (kind === 3) {
      at += 3
    } else if (kind === 2 || kind === 4) {
      const size = frame[at + 1], ids = []
      for (let i = 0; i < size; i++) {
        ids.push({
          geometry: frame[at + 6 + i * 3],
          batch: frame[at + 7 + i * 3],
          count: frame[at + 8 + i * 3]
        })
      }
      draws.push({ kind, size, ids })
      at += 6 + size * 23
    } else {
      throw new Error(`Unknown frame command ${kind} at ${at}`)
    }
  }
  assert.equal(at, end, 'frame command end')
  return { evictions, uploads, draws }
}
const lifecycleFrames = {}
for (const mode of [2, 3]) {
  const frameCap = 2048
  const framePtr = e.blood_alloc(frameCap * 4, 16)
  const total = e.render_lifecycle(mode, framePtr, frameCap)
  const words = new Uint32Array(e.memory.buffer, framePtr, total)
  const firstLen = words[0], secondLen = words[1], oldId = words[2]
  assert.equal(total, 3 + firstLen + secondLen, `mode ${mode}: packed frame length`)
  const first = Array.from(words.subarray(3, 3 + firstLen))
  const second = Array.from(words.subarray(3 + firstLen, 3 + firstLen + secondLen))
  lifecycleFrames[mode] = [first, second]
  const firstParsed = parseFrameCommands(first)
  assert.deepEqual(firstParsed.evictions, [], `mode ${mode}: first frame has no eviction`)
  assert.equal(firstParsed.uploads.length, 1, `mode ${mode}: first frame uploads geometry`)
  assert.equal(firstParsed.uploads[0].id, oldId, `mode ${mode}: old upload id`)
  const parsed = parseFrameCommands(second)
  assert.deepEqual(parsed.evictions, [oldId], `mode ${mode}: stale upload queued for eviction`)
  if (mode === 2) {
    assert.equal(parsed.uploads.length, 1, `mode ${mode}: second frame re-uploads the geometry`)
    const upload = parsed.uploads[0]
    assert.notEqual(upload.id, oldId, `mode ${mode}: fresh upload id`)
    assert.equal(upload.vc, 72); assert.equal(upload.ic, 36)
    const dv = new DataView(new Uint32Array(second).buffer)
    const ext = [5, 10, 15]
    for (let i = 0; i < upload.vc; i += 3) {
      for (let axis = 0; axis < 3; axis++) {
        const v = dv.getFloat32((upload.start + i + axis) * 4, true)
        assert(Math.abs(Math.abs(v) - ext[axis]) <= 1e-4, `mode ${mode}: ${v}`)
      }
    }
  } else {
    assert.equal(parsed.uploads.length, 0, 'mode 3: disposed geometry is not re-uploaded')
    assert.equal(parsed.draws.length, 1, 'mode 3: empty pass still emits draw command')
    assert.equal(parsed.draws[0].size, 0, 'mode 3: removed mesh leaves no draw')
  }
  e.blood_free(framePtr, frameCap * 4)
}

// ---------- two renderers sharing geometry keep per-renderer uploads/evictions ----------
{
  const frameCap = 2048
  const framePtr = e.blood_alloc(frameCap * 4, 16)
  const total = e.render_shared(framePtr, frameCap)
  const all = Array.from(new Uint32Array(e.memory.buffer, framePtr, total))
  assert.equal(all[0], 4, 'shared renderer export packs four frames')
  const lens = all.slice(1, 5)
  let offset = 5
  const frames = lens.map(n => { const frame = all.slice(offset, offset + n); offset += n; return frame })
  assert.equal(offset, all.length)
  const parsed = frames.map(parseFrameCommands)
  assert.equal(parsed[0].uploads.length, 1, 'renderer 1 uploads shared geometry')
  assert.deepEqual(parsed[0].evictions, [])
  assert.equal(parsed[1].uploads.length, 1, 'renderer 2 uploads shared geometry independently')
  assert.deepEqual(parsed[1].evictions, [])
  const id1 = parsed[0].uploads[0].id, id2 = parsed[1].uploads[0].id
  assert.equal(parsed[0].draws.length, 1); assert.equal(parsed[1].draws.length, 1)
  assert.equal(parsed[0].draws[0].ids[0].geometry, id1)
  assert.equal(parsed[1].draws[0].ids[0].geometry, id2)
  assert.deepEqual(parsed[2].evictions, [id1], 'dispose evicts renderer 1 own upload')
  assert.equal(parsed[2].uploads.length, 0, 'disposed geometry is not re-uploaded by renderer 1')
  assert.deepEqual(parsed[3].evictions, [id2], 'dispose evicts renderer 2 own upload')
  assert.equal(parsed[3].uploads.length, 0, 'disposed geometry is not re-uploaded by renderer 2')
  assert.equal(parsed[2].draws[0].size, 0, 'renderer 1 draws nothing after mesh removal')
  assert.equal(parsed[3].draws[0].size, 0, 'renderer 2 draws nothing after mesh removal')
  e.blood_free(framePtr, frameCap * 4)
}

// ---------- disposal and copy between two passes of one flush ----------
const twoPassFrames = {}
for (const mode of [2, 3]) {
  const frameCap = 2048
  const framePtr = e.blood_alloc(frameCap * 4, 16)
  const total = e.render_two_pass(mode, framePtr, frameCap)
  const frame = Array.from(new Uint32Array(e.memory.buffer, framePtr, total))
  twoPassFrames[mode] = frame
  const parsed = parseFrameCommands(frame)
  assert.equal(parsed.draws.length, 2, `mode ${mode}: two passes in one flush`)
  assert.equal(parsed.draws[0].ids[0].geometry, parsed.uploads[0].id)
  const oldId = parsed.uploads[0].id
  assert.deepEqual(parsed.evictions, [oldId], `mode ${mode}: eviction appears between passes`)
  if (mode === 2) {
    assert.equal(parsed.uploads.length, 2, `mode ${mode}: both passes upload`)
    assert.notEqual(parsed.uploads[1].id, oldId)
    assert.equal(parsed.draws[1].ids[0].geometry, parsed.uploads[1].id)
    const upload = parsed.uploads[1]
    const dv = new DataView(new Uint32Array(frame).buffer)
    const ext = [5, 10, 15]
    for (let i = 0; i < upload.vc; i += 3) {
      for (let axis = 0; axis < 3; axis++) {
        const v = dv.getFloat32((upload.start + i + axis) * 4, true)
        assert(Math.abs(Math.abs(v) - ext[axis]) <= 1e-4, `two-pass mode ${mode}: ${v}`)
      }
    }
  } else {
    assert.equal(parsed.uploads.length, 1, 'mode 3: disposed geometry uploads only in the first pass')
    assert.equal(parsed.draws[1].size, 0, 'mode 3: second pass draws nothing')
  }
  e.blood_free(framePtr, frameCap * 4)
}

// ---------- sharing and dispose cycles ----------
{
  const E = new Expected()
  const g1 = new THREE.BufferGeometry(), g2 = g1
  const a = new THREE.Float32BufferAttribute([1, 2, 3, 4, 5, 6], 3)
  g1.setAttribute('position', a)
  E.bool(g2.getAttribute('position') !== undefined)
  E.num(g2.getAttribute('position').getX(0)); E.num(g2.getAttribute('position').getY(0)); E.num(g2.getAttribute('position').getZ(0))
  const aCopy = a; aCopy.setX(0, 9)
  E.num(g2.getAttribute('position').getX(0))
  g2.setDrawRange(2, 3)
  E.num(g1.drawRange.start); E.num(g1.drawRange.count)
  g2.addGroup(0, 6, 1)
  E.num(g1.groups.length)
  E.num(g1.groups[0].start); E.num(g1.groups[0].count); E.num(g1.groups[0].materialIndex)
  g2.name = 'shared'; E.str(g1.name)
  g2.setIndirect(a, 5); E.bool(g1.getIndirect() !== null); E.num(g1.indirectOffset)
  g1.deleteAttribute('position'); E.bool(g2.hasAttribute('position'))
  const b = g1.clone(); b.name = 'other'
  E.str(g1.name); E.bool(b.id !== g1.id)
  const a3 = a; a3.setX(1, 8); E.num(a.getX(1))
  const a4 = a.clone(); a4.setX(1, 7)
  E.num(a.getX(1)); E.num(a4.getX(1))
  // deleteAttribute keeps the attribute alive until geometry.dispose(), so re-adding works.
  const gd = new THREE.BufferGeometry()
  const ad = new THREE.Float32BufferAttribute([1, 2, 3], 1)
  gd.setAttribute('position', ad)
  const held = gd.getAttribute('position')
  gd.deleteAttribute('position')
  E.bool(gd.hasAttribute('position'))
  gd.setAttribute('other', held)
  E.bool(gd.getAttribute('other') !== undefined)
  E.num(held.getX(0)); E.num(held.getY(0)); E.num(held.getZ(0))
  gd.dispose()
  check('shared', E)

  // deleteAttribute keeps the attribute alive until geometry.dispose; re-adding it works.
  {
    const g = new THREE.BufferGeometry()
    const a = new THREE.Float32BufferAttribute([1.5, 2.5, 3.5], 1)
    g.setAttribute('position', a)
    const held = g.getAttribute('position')
    g.deleteAttribute('position')
    const source = new THREE.BufferGeometry()
    source.setAttribute('position', new THREE.Float32BufferAttribute([9, 9, 9], 1))
    g.copy(source)
    g.setAttribute('other', held)
    assert.equal(g.hasAttribute('position'), true, 'r188 copyFrom leaves the copied attribute')
    assert.equal(g.getAttribute('other').getX(0), 1.5)
    g.dispose(); source.dispose()
    const count = e.readd(outPtr, OUT_CAPACITY)
    const rt = new Trace(new Float64Array(e.memory.buffer, outPtr, count))
    assert.equal(rt.bool(), false, 'deleted attribute is not in the geometry map')
    assert.equal(rt.bool(), true, 'deleted attribute survives copyFrom and re-adds under another name')
    assert.equal(rt.num(), 1.5); assert.equal(rt.num(), 2.5); assert.equal(rt.num(), 3.5)
    assert.equal(rt.i, rt.view.length)
  }

  // geometry.attributes is a live view: property reads/writes observe both handles.
  {
    const E = new Expected()
    const g = new THREE.BufferGeometry()
    const same = g
    g.setAttribute('position', new THREE.Float32BufferAttribute([1, 2, 3], 1))
    const fromSecond = same.attributes.position
    E.num(fromSecond.getX(0))
    fromSecond.setX(0, 7)
    const fromFirst = g.attributes.position
    E.num(fromFirst.getX(0))
    const replacement = new THREE.Float32BufferAttribute([9, 8, 7], 1)
    same.attributes.position = replacement
    E.num(g.attributes.position.getX(0))
    E.num(Object.keys(g.attributes).length)
    const custom = new THREE.Float32BufferAttribute([4, 5], 1)
    same.attributes.custom = custom
    E.num(g.attributes.custom.getX(1))
    delete same.attributes.position
    E.bool(same.hasAttribute('position'))
    g.dispose()
    check('attributes_view', E)
  }

  function runCycles() {
    const count = e.cycles(100, outPtr, OUT_CAPACITY)
    const t = new Trace(new Float64Array(e.memory.buffer, outPtr, count))
    assert.equal(t.bool(), true, 'geometry, attribute, interleaved and box cycles stay consistent')
    assert.equal(t.bool(), true, '100 create/dispose cycles return live bytes to baseline with keep alive')
    assert.equal(t.num(), 7); assert.equal(t.num(), 8); assert.equal(t.num(), 9)
    assert.equal(t.bool(), true, 'disposing the last geometry returns live bytes to zero')
    assert.equal(t.num(), 100)
    assert.equal(t.i, t.view.length)
  }
  runCycles()
  const afterFirst = e.memory.buffer.byteLength
  runCycles()
  assert.equal(e.memory.buffer.byteLength, afterFirst, '100 create and dispose cycles return memory to the baseline')

  // 1,000 setAttribute replacements free each replaced attribute without a release call.
  const counts = e.replacements(1000, outPtr, OUT_CAPACITY)
  const rt = new Trace(new Float64Array(e.memory.buffer, outPtr, counts))
  assert.equal(rt.bool(), true, '1,000 replacements keep the newest attribute value')
  assert.equal(rt.bool(), true, '1,000 replacements return live bytes to baseline')
  assert.equal(rt.bool(), true, 'disposing after replacements returns live bytes to zero')
  assert.equal(rt.num(), 1000)
  assert.equal(rt.i, rt.view.length)

  // A saved array handle whose storage copyFrom() replaced traps with the named error.
  const trapEngine = await freshEngine()
  assert.throws(() => trapEngine.stale_array_after_copy(), /ThreeBlood: the app used a disposed object/, 'saved array after copyFrom traps')
}

// ---------- InterleavedBuffer, InterleavedBufferAttribute, InstancedInterleavedBuffer ----------
{
  const E = new Expected()
  const ibArray = [1, 2, 3, 7, 8, 9]
  const ib = new THREE.InterleavedBuffer(new Float32Array(ibArray), 3)
  E.bool(ib.isInterleavedBuffer); E.bool(ib.isInstancedInterleavedBuffer === true)
  E.num(ib.count); E.num(ib.stride); E.num(ib.usage); E.num(ib.version)
  E.bool(ib.uuid.length > 0)
  E.num(ib.array.length); for (const v of ib.array) E.num(v)
  ib.setUsage(THREE.DynamicDrawUsage); E.num(ib.usage)
  ib.needsUpdate = true; E.num(ib.version)
  ib.addUpdateRange(1, 2); ib.addUpdateRange(4, 3)
  E.num(ib.updateRanges.length); for (const r of ib.updateRanges) { E.num(r.start); E.num(r.count) }
  ib.clearUpdateRanges(); E.num(ib.updateRanges.length)
  ib.onUpload(() => {}); E.num(1)
  const ibjson = ib.toJSON({})
  const normIbJson = { ...ibjson, uuid: 'UUID', buffer: 'UUID' }
  E.json(normIbJson)

  const a = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), 3)
  const b = new THREE.InterleavedBuffer(new Float32Array(9), 3)
  b.copyAt(1, a, 2); b.copyAt(0, a, 1); b.copyAt(2, a, 0)
  for (const v of b.array) E.num(v)
  const s = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 7, 8, 9]), 3)
  s.set([0, -1])
  E.num(s.array[0]); E.num(s.array[1])
  s.setUsage(THREE.DynamicDrawUsage)
  const copied = new THREE.InterleavedBuffer(new Float32Array([0]), 1)
  copied.copy(s)
  E.num(copied.count); E.num(copied.stride); E.num(copied.usage)
  for (const v of copied.array) E.num(v)
  const dup = s.clone({}); dup.array[0] = 77
  E.num(s.array[0]); E.num(dup.array[0]); E.num(dup.stride); E.num(dup.usage)
  E.bool(s.uuid === dup.uuid)

  const iib = new THREE.InstancedInterleavedBuffer(new Float32Array([1, 2, 3, 7, 8, 9]), 3, 123)
  E.bool(iib.isInterleavedBuffer); E.bool(iib.isInstancedInterleavedBuffer)
  E.num(iib.meshPerAttribute); iib.meshPerAttribute = 4; E.num(iib.meshPerAttribute)
  const iibcopy = new THREE.InstancedInterleavedBuffer(new Float32Array([0]), 1)
  iibcopy.copy(iib)
  E.bool(iibcopy.isInstancedInterleavedBuffer); E.num(iibcopy.meshPerAttribute)
  const iibjson = iib.toJSON({})
  E.json({ ...iibjson, uuid: 'UUID', buffer: 'UUID' })
  const iibdup = iib.clone({})
  E.bool(iibdup.isInstancedInterleavedBuffer); E.num(iibdup.meshPerAttribute)

  const ibb = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 7, 8, 9]), 3)
  const ia = new THREE.InterleavedBufferAttribute(ibb, 2, 0)
  E.bool(ia.isInterleavedBufferAttribute === true); E.bool(ia.isBufferAttribute === true)
  E.num(ia.count); E.num(ia.itemSize); E.num(ia.offset); E.bool(ia.normalized)
  E.str(ia.name); ia.name = 'inter'; E.str(ia.name)
  E.bool(ia.data.uuid === ibb.uuid)
  E.num(ia.getX(0)); E.num(ia.getY(0)); E.num(ia.getX(1)); E.num(ia.getY(1)); E.num(ia.getComponent(1, 1))
  ia.setX(0, 123); ia.setX(1, 321)
  for (const v of ia.array) E.num(v)
  const vbefore = ibb.version
  ia.needsUpdate = true
  E.num(ibb.version - vbefore)

  const iboff = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), 3)
  const iaoff = new THREE.InterleavedBufferAttribute(iboff, 2, 1)
  iaoff.setX(0, 123); iaoff.setX(1, 321)
  E.num(iaoff.array[1]); E.num(iaoff.array[4]); E.num(iaoff.getX(0))
  iaoff.setXY(0, 5, 6); iaoff.setZ(1, 7)
  E.num(iaoff.array[1]); E.num(iaoff.array[2]); E.num(iaoff.array[6])

  const ibfull = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 0, 4, 5, 6, 0]), 4)
  const iafull = new THREE.InterleavedBufferAttribute(ibfull, 3, 0)
  iafull.setXYZ(0, 1, 2, 3); iafull.setXYZW(1, 4, 5, 6, 7)
  E.num(iafull.getW(1)); E.num(iafull.getComponent(0, 2))

  const ibn = new THREE.InterleavedBuffer(new Uint8Array([0, 255, 128, 64]), 2)
  const ian = new THREE.InterleavedBufferAttribute(ibn, 1, 0, true)
  E.num(ian.getX(0)); E.num(ian.getX(1))
  ian.setX(0, 0.5); E.num(ibn.array[0])

  const ibm = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 0, 4, 5, 6, 0]), 4)
  const iam = new THREE.InterleavedBufferAttribute(ibm, 3, 0)
  iam.applyMatrix4(m4); for (const v of ibm.array) E.num(v)
  const ibm2 = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 0, 4, 5, 6, 0]), 4)
  const iam2 = new THREE.InterleavedBufferAttribute(ibm2, 3, 0)
  iam2.applyNormalMatrix(m3); for (const v of ibm2.array) E.num(v)
  const ibm3 = new THREE.InterleavedBuffer(new Float32Array([0, 1, 0, 0, 1, 2, 3, 0]), 4)
  const iam3 = new THREE.InterleavedBufferAttribute(ibm3, 3, 0)
  iam3.transformDirection(m4); for (const v of ibm3.array) E.num(v)

  E.json(ia.toJSON())
  const iaJsonData = ia.toJSON({})
  E.json({ ...iaJsonData, data: 'UUID' })
  const iaclone = ia.clone()
  E.bool(iaclone.isInterleavedBufferAttribute === true)
  E.bool(iaclone.isBufferAttribute === true)
  E.num(iaclone.itemSize); E.bool(iaclone.normalized)
  E.str(iaclone.array.constructor.name)
  emitArray(E, iaclone.array)
  iaclone.setX(0, -5); E.num(ia.getX(0))
  const emptyIa = new THREE.InterleavedBufferAttribute()
  E.bool(emptyIa.isInterleavedBufferAttribute)

  check('interleaved', E)
}

// ---------- interleaved geometry copy keeps shared cloned buffers ----------
{
  const E = new Expected()
  const ib = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 4)
  ib.setUsage(THREE.DynamicDrawUsage)
  const pos = new THREE.InterleavedBufferAttribute(ib, 3, 0)
  pos.name = 'pos'
  const uv = new THREE.InterleavedBufferAttribute(ib, 1, 3)
  const mp = new THREE.InterleavedBufferAttribute(ib, 3, 1)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', pos); g.setAttribute('uv', uv)
  g.morphAttributes = { position: [mp] }
  g.morphTargetsRelative = true
  const copy = g.clone()
  const cp = copy.getAttribute('position'), cu = copy.getAttribute('uv'), cm = copy.morphAttributes.position[0]
  E.bool(cp.isInterleavedBufferAttribute === true); E.bool(cp.isBufferAttribute === true)
  E.num(cp.itemSize); E.num(cp.offset); E.bool(cp.normalized); E.num(cp.count); E.str(cp.name)
  E.bool(cp.data.isInstancedInterleavedBuffer === true)
  E.num(cp.data.stride); E.num(cp.data.usage); E.bool(cp.data.uuid !== ib.uuid)
  E.num(cu.offset); E.bool(cu.data.uuid === cp.data.uuid)
  E.bool(cm.data.uuid === cp.data.uuid); E.num(cm.offset)
  cp.setX(0, 99)
  E.num(cp.data.array[0]); E.num(ib.array[0]); E.num(cu.getX(0)); E.str(cp.data.array.constructor.name)
  const iib = new THREE.InstancedInterleavedBuffer(new Float32Array([0, 1, 2, 0, 3, 4, 5, 0]), 4, 7)
  iib.setUsage(THREE.DynamicDrawUsage)
  const iv = new THREE.InterleavedBufferAttribute(iib, 3, 0)
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', iv)
  const c2 = g2.clone(); const b2 = c2.getAttribute('position').data
  E.bool(b2.isInstancedInterleavedBuffer === true); E.num(b2.meshPerAttribute); E.num(b2.usage); E.num(b2.stride); E.bool(b2.uuid !== iib.uuid)
  check('interleaved_copy', E)
}

// ---------- interleaved geometry JSON tables and r188 loader round-trip ----------
{
  const actualJson = JSON.parse(runString('interleaved_json'))
  const ib = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 4)
  ib.setUsage(THREE.DynamicDrawUsage)
  const iib = new THREE.InstancedInterleavedBuffer(new Float32Array([0, 1, 2, 0, 3, 4, 5, 0]), 4, 7)
  iib.setUsage(THREE.DynamicDrawUsage)
  const g = new THREE.BufferGeometry()
  g.name = 'interleaved'
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0))
  g.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 1, 3))
  g.setAttribute('color', new THREE.InterleavedBufferAttribute(iib, 3, 0, true))
  g.setIndex([0, 1, 2])
  g.morphAttributes = { position: [new THREE.InterleavedBufferAttribute(ib, 3, 2)] }
  g.morphTargetsRelative = true
  g.addGroup(0, 3, 1)
  const expectedJson = JSON.parse(JSON.stringify(g.toJSON()))
  compareJson(normalizeGeometryJson(actualJson), normalizeGeometryJson(expectedJson), 'interleaved geometry json')

  const restored = new THREE.BufferGeometryLoader().parse(actualJson)
  assert.equal(restored.name, 'interleaved')
  assert.equal(restored.morphTargetsRelative, true)
  assert.equal(restored.groups.length, 1)
  assert.equal(restored.groups[0].count, 3)
  const rp = restored.getAttribute('position'), ru = restored.getAttribute('uv'), rc = restored.getAttribute('color')
  const rm = restored.morphAttributes.position[0]
  assert.equal(rp.isInterleavedBufferAttribute, true)
  assert.equal(ru.isInterleavedBufferAttribute, true)
  assert.equal(rc.isInterleavedBufferAttribute, true)
  assert.equal(rm.isInterleavedBufferAttribute, true)
  assert.equal(rp.data, ru.data); assert.equal(rp.data, rm.data)
  assert.equal(rp.data.stride, 4); assert.equal(rp.data.usage, THREE.DynamicDrawUsage)
  assert.deepEqual(Array.from(rp.data.array), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  assert.equal(ru.offset, 3); assert.equal(rm.offset, 2)
  assert.equal(rc.normalized, true); assert.equal(rc.offset, 0)
  assert.equal(rc.data.isInstancedInterleavedBuffer, true)
  assert.equal(rc.data.meshPerAttribute, 7); assert.equal(rc.data.usage, THREE.DynamicDrawUsage)
  assert.deepEqual(Array.from(restored.getIndex().array), [0, 1, 2])
}

// ---------- a warm frame with many geometries stays linear in the geometry count ----------
{
  const cap = 2_000_000
  const ptr = e.blood_alloc(cap * 4, 16)
  assert(ptr, 'warm frame output allocation')
  try {
    const smallState = e.warm_setup(2000, ptr, cap)
    const largeState = e.warm_setup(10000, ptr, cap)
    assert(smallState && largeState, 'warm setup builds two scenes')
    const runWarm = state => {
      const start = performance.now()
      const words = e.warm_frame(state, ptr, cap)
      return { ms: performance.now() - start, words }
    }
    for (let i = 0; i < 3; i++) { assert(runWarm(smallState).words > 0); assert(runWarm(largeState).words > 0) }
    const small = [], large = []
    for (let i = 0; i < 7; i++) {
      const s = runWarm(smallState), l = runWarm(largeState)
      assert(s.words > 0 && l.words > 0)
      small.push(s.ms); large.push(l.ms)
    }
    const median = values => { const sorted = [...values].sort((a, b) => a - b); return sorted[sorted.length >> 1] }
    const sm = median(small), lm = median(large)
    assert(sm > 0, 'warm 2k frame time measured')
    assert(lm / sm < 12, `warm frame is linear: 10k ${lm.toFixed(2)}ms vs 2k ${sm.toFixed(2)}ms`)
  } finally { e.blood_free(ptr, cap * 4) }
}

// ---------- instanced geometry JSON keeps type and finite instance count ----------
{
  const actual = JSON.parse(runString('instanced_json'))
  const ig = new THREE.InstancedBufferGeometry()
  ig.name = 'instanced'; ig.instanceCount = 10
  ig.setAttribute('position', new THREE.Float32BufferAttribute([1, 2, 3, 4, 5, 6], 3))
  compareJson(normalizeGeometryJson(actual), normalizeGeometryJson(ig.toJSON()), 'instanced geometry json')
  const restored = new THREE.BufferGeometryLoader().parse(actual)
  assert.equal(restored.isInstancedBufferGeometry, true)
  assert.equal(restored.instanceCount, 10)
  assert.equal(restored.name, 'instanced')
  assert.deepEqual(Array.from(restored.getAttribute('position').array), [1, 2, 3, 4, 5, 6])
}
// The host replay destroys evicted upload buffers after submitting, keeping the cache flat.
{
  const dir = mkdtempSync(tmpdir() + '/geometry-gpu-')
  copyFileSync('host/web/gpu/replay.js', dir + '/replay.js')
  copyFileSync('host/web/gpu/lit.js', dir + '/lit.js')
  try {
    await browser(dir, async page => {
      const result = await page.evaluate(async scenarios => {
        const { replay } = await import('/replay.js')
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) throw Error('WebGPU unavailable for geometry host eviction test')
        const device = await adapter.requestDevice()
        const liveBuffers = new Set()
        const stats = { created: 0, destroyed: 0 }
        const createBuffer = device.createBuffer.bind(device)
        device.createBuffer = desc => {
          const buffer = createBuffer(desc)
          stats.created++
          liveBuffers.add(buffer)
          const destroy = buffer.destroy.bind(buffer)
          buffer.destroy = () => {
            if (liveBuffers.delete(buffer)) stats.destroyed++
            destroy()
          }
          return buffer
        }
        const out = {}
        for (const [name, frames] of Object.entries(scenarios)) {
          const before = { created: stats.created, destroyed: stats.destroyed }
          const canvas = document.createElement('canvas')
          const draw = await replay(device, canvas)
          device.pushErrorScope('validation')
          for (const frame of frames) {
            const words = Uint32Array.from(frame)
            draw(words, new Float32Array(words.buffer), words.length)
            await device.queue.onSubmittedWorkDone()
          }
          const during = {
            live: liveBuffers.size,
            created: stats.created - before.created,
            destroyed: stats.destroyed - before.destroyed
          }
          const error = await device.popErrorScope()
          draw.dispose()
          await device.queue.onSubmittedWorkDone()
          out[name] = { during, error: error?.message ?? null, liveAfterDispose: liveBuffers.size }
        }
        device.destroy()
        return out
      }, {
        disposeFrames: lifecycleFrames[3],
        twoPassCopy: [twoPassFrames[2]],
        twoPassDispose: [twoPassFrames[3]]
      })
      for (const name of ['disposeFrames', 'twoPassCopy', 'twoPassDispose']) {
        const r = result[name]
        assert.equal(r.error, null, `${name}: WebGPU validation passed`)
        const uploadsAgain = name === 'twoPassCopy'
        assert.equal(r.during.live, uploadsAgain ? 3 : 1, `${name}: live buffers after the frame`)
        assert.equal(r.during.created, uploadsAgain ? 5 : 3, `${name}: buffers created by the frame`)
        assert.equal(r.during.destroyed, 2, `${name}: evicted vertex and index buffers destroyed after submit`)
        assert.equal(r.liveAfterDispose, 0, `${name}: host dispose leaves no buffers`)
      }
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
console.log('geometry: attributes, interleaved, BufferGeometry, BoxGeometry, sharing, copy/JSON, dispose cycles and host eviction matched r188')
