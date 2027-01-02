import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { browser } from './reference/browser.mjs'
import { difference } from './reference/capture.mjs'
import { hook, ready } from './reference/gpu.mjs'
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
  // Node 20 has no Float16Array. The browser part of this test checks the 16 bit values.
  E.str(attr.isFloat16BufferAttribute ? 'Float16Array' : attr.array.constructor.name)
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

  {
    const gpu = await freshEngine()
    const ptr = gpu.blood_alloc(64, 16)
    const n = gpu.queued_writes(ptr, 16)
    assert.deepEqual([...new Uint32Array(gpu.memory.buffer, ptr, n)], [0, 4, 4, 1, 2, 2, 3], 'queued storage writes survive disposal')
  }

  // The PRD-003 render cache frees GPU buffers of disposed or replaced geometry.
  {
    const gpu = await freshEngine()
    const frameCap = 128
    const framePtr = gpu.blood_alloc(frameCap * 4, 16)
    assert.equal(gpu.cache_lifecycle(framePtr, frameCap), 63,
      'cache grows on draw, frees buffers on dispose, replacement and redraw cycles')

    const count = gpu.render_default(framePtr, frameCap)
    assert.equal(count, 16, 'render_default writes a frame header')
    const header = new Uint32Array(gpu.memory.buffer, framePtr, count)
    assert.equal(header[0], 4, 'frame version')
    const mem = new Uint32Array(gpu.memory.buffer)
    const commandStart = header[10] >>> 2, commandWords = header[12]
    let draws = 0
    for (let at = 0; at < commandWords;) {
      const head = mem[commandStart + at], code = head & 255, words = head >>> 8
      assert(words > 0, 'valid frame command width')
      if (code === 29 || code === 30) draws++
      at += words
    }
    assert.equal(draws, 0, 'a mesh with an empty geometry draws nothing, as in r188')

    // A warmed app that keeps on making, drawing and disposing geometries keeps its memory and its GPU objects.
    const warm = gpu.warm_setup(4, framePtr, frameCap)
    const live = gpu.churn(warm, 300, framePtr, frameCap), bytes = gpu.memory.buffer.byteLength
    assert.equal(gpu.churn(warm, 20000, framePtr, frameCap), live, 'geometry churn keeps GPU objects')
    assert.equal(gpu.memory.buffer.byteLength, bytes, 'geometry churn grows the memory')
    gpu.blood_free(framePtr, frameCap * 4)
  }
}

// ---------- picking follows the attributes ----------
{
  const E = new Expected()
  const pick = (geometry, x, y) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
    const hits = new THREE.Raycaster(new THREE.Vector3(x, y, 5), new THREE.Vector3(0, 0, -1)).intersectObject(mesh)
    E.num(hits.length)
    for (const h of hits) for (const v of [h.distance, h.faceIndex, h.face.a, h.face.b, h.face.c, h.uv?.x ?? 0, h.uv?.y ?? 0, h.normal?.x ?? 0, h.normal?.z ?? 0]) E.num(v)
  }
  const box = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2)
  pick(box, .2, .1)
  box.translate(2, 0, 0)
  pick(box, .2, .1); pick(box, 2.2, .1)
  box.setDrawRange(0, 24); pick(box, 2.2, .1)
  box.setDrawRange(96, 24); pick(box, 2.2, .1)
  pick(box.toNonIndexed(), 2.2, .1)
  const flat = new THREE.BufferGeometry()
  flat.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 1, 1, -1, 1, 0, 1, 1], 3))
  pick(flat, .1, 0)
  flat.getAttribute('position').setZ(2, 3)
  flat.computeBoundingBox(); pick(flat, .1, 0)
  flat.boundingBox.min.set(5, 5, 5); flat.boundingBox.max.set(6, 6, 6); pick(flat, .1, 0)
  check('picks', E)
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

  // three.packages.isDisposed is a hook for packages: no use of a disposed handle traps in it.
  {
    const count = e.is_disposed(outPtr, OUT_CAPACITY)
    assert.deepEqual([...new Float64Array(e.memory.buffer, outPtr, count)], [0, 1, 1, 0, 1],
      'live, disposed, disposed as the mesh sees it, live copy, disposed copy')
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
  // A mesh with a disposed geometry must not draw the geometry that took its place in the GPU cache.
  for (const size of [1, 3]) {
    const engine = await freshEngine(), words = 1 << 16, out = engine.blood_alloc(words * 4, 16)
    assert.throws(() => engine.stale_geometry_draw(size, out, words), /ThreeBlood: the app used a disposed object/, 'a disposed geometry of a mesh traps')
    const shared = await freshEngine(), room = shared.blood_alloc(words * 4, 16)
    assert.throws(() => shared.dispose_shared_in_callback(size, room, words), /ThreeBlood: the app used a disposed object/, 'a geometry that a callback disposed traps at the next draw')
  }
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
// ---------- PRD-014 part c: DataUtils, Shape, ShapePath, ShapeUtils, ShapeGeometry, ExtrudeGeometry, mesh queries ----------
const coord = (E, pts) => { E.num(pts.length); for (const p of pts) { E.num(p.x); E.num(p.y) } }
const emitFlatAttr = (E, g, name) => {
  const a = g.getAttribute(name)
  E.bool(!!a)
  if (a) emitAttr(E, a)
}
const emitFlatGeometry = (E, g) => {
  E.str(g.type)
  E.num(g.groups.length)
  for (const grp of g.groups) { E.num(grp.start); E.num(grp.count); E.num(grp.materialIndex) }
  emitFlatAttr(E, g, 'position')
  emitFlatAttr(E, g, 'normal')
  emitFlatAttr(E, g, 'uv')
  const idx = g.getIndex()
  E.bool(!!idx)
  if (idx) emitAttr(E, idx)
}
const squareInto = (s, closed, clockwise) => {
  if (clockwise) {
    s.moveTo(-1, -1); s.lineTo(-1, 1); s.lineTo(1, 1); s.lineTo(1, -1)
    if (closed) s.lineTo(-1, -1)
  } else {
    s.moveTo(-1, -1); s.lineTo(1, -1); s.lineTo(1, 1); s.lineTo(-1, 1)
    if (closed) s.lineTo(-1, -1)
  }
}
const squareShape = (closed, clockwise) => { const s = new THREE.Shape(); squareInto(s, closed, clockwise); return s }
const triangleShape = () => { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(2.5, 0); s.lineTo(0.75, 1.8); return s }
const addRectHole = (s, x0, y0, x1, y1, clockwise) => {
  const h = new THREE.Path()
  if (clockwise) { h.moveTo(x0, y0); h.lineTo(x0, y1); h.lineTo(x1, y1); h.lineTo(x1, y0); h.lineTo(x0, y0) }
  else { h.moveTo(x0, y0); h.lineTo(x1, y0); h.lineTo(x1, y1); h.lineTo(x0, y1); h.lineTo(x0, y0) }
  s.holes.push(h)
}
const circleShape = () => { const s = new THREE.Shape(); s.moveTo(2, 0); s.absarc(0, 0, 2, 0, Math.PI * 2, false); return s }
const curvyShape = () => {
  const s = new THREE.Shape()
  s.moveTo(0, 0); s.lineTo(2, 0); s.quadraticCurveTo(2.5, 1, 2, 1.5); s.bezierCurveTo(1.5, 2, 0.8, 2.2, 0.6, 1.8)
  s.splineThru([new THREE.Vector2(0.3, 1.5), new THREE.Vector2(0, 1)])
  return s
}
const bowtieShape = () => { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(1, 1); s.lineTo(1, 0); s.lineTo(0, 1); return s }
const touchingShape = () => {
  const s = new THREE.Shape()
  s.moveTo(0, 0); s.lineTo(2, 0); s.lineTo(1, 1); s.lineTo(2, 2); s.lineTo(0, 2); s.lineTo(1, 1)
  return s
}
const squareWithHole = clockwiseHole => { const s = squareShape(false, false); addRectHole(s, -0.5, -0.5, 0.5, 0.5, clockwiseHole); return s }

// DataUtils half floats
{
  const E = new Expected()
  const vals = [0, -0, 1, -1, 0.5, 0.25, 65504, 65505, -65505, 1e10, -1e10, Infinity, -Infinity, NaN,
    6.103515625e-05, 6.097555160522461e-05, 5.960464477539063e-08, 1e-8, -1e-8, Math.PI, Math.E, 1234.5678, -0.000123456, 32768]
  E.num(vals.length)
  for (const v of vals) E.num(THREE.DataUtils.toHalfFloat(v))
  const bits = [0, 1, 2, 1023, 1024, 15360, 48128, 31743, 31744, 64512, 32256, 32768, 32769, 1023, 1024, 65535]
  E.num(bits.length)
  for (const b of bits) E.num(THREE.DataUtils.fromHalfFloat(b))
  let sum = 0, nans = 0, negZero = 0
  for (let i = 0; i < 65536; i++) {
    const v = THREE.DataUtils.fromHalfFloat(i)
    if (v !== v) nans++
    else { sum += v; if (v === 0 && 1 / v < 0) negZero++ }
  }
  E.num(sum); E.num(nans); E.num(negZero)
  const fbuf = new Float32Array(1), ubuf = new Uint32Array(fbuf.buffer)
  let halfSum = 0
  for (let i = 0; i < 4096; i++) {
    ubuf[0] = ((i << 20) | (i * 65537) | 0x3f800000) >>> 0
    halfSum += THREE.DataUtils.toHalfFloat(fbuf[0])
  }
  E.num(halfSum)
  check('half_utils', E)
}

// Shape, ShapePath.toShapes and ShapeUtils
{
  const E = new Expected()
  const s = new THREE.Shape()
  E.str(s.type)
  E.bool(s.uuid.length === 36)
  E.bool(s.uuid === s.uuid)
  E.num(s.holes.length)
  const pts = [[0, 0], [2, 0], [2, 1], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y))
  const s2 = new THREE.Shape(pts)
  E.str(s2.type)
  E.bool(s2.uuid !== s.uuid)
  coord(E, s2.getPoints(12))
  const s3 = squareWithHole(true)
  addRectHole(s3, 0.7, 0.7, 0.9, 0.9, false)
  const ex = s3.extractPoints(6)
  coord(E, ex.shape)
  E.num(ex.holes.length)
  for (const h of ex.holes) coord(E, h)
  const hp = s3.getPointsHoles(4)
  E.num(hp.length)
  for (const h of hp) coord(E, h)
  const dup = s3.clone()
  E.bool(dup.uuid !== s3.uuid)
  E.num(dup.holes.length)
  coord(E, dup.getPoints(12))
  const dst = new THREE.Shape()
  dst.copy(s3)
  E.bool(dst.uuid !== s3.uuid)
  E.num(dst.holes.length)
  const sc = curvyShape()
  coord(E, sc.getPoints(8))
  const circle = circleShape()
  coord(E, circle.getPoints(6))

  const sq = [[0, 0], [2, 0], [2, 2], [0, 2]].map(([x, y]) => new THREE.Vector2(x, y))
  E.num(THREE.ShapeUtils.area(sq)); E.bool(THREE.ShapeUtils.isClockWise(sq))
  const cw = [[0, 0], [0, 2], [2, 2], [2, 0]].map(([x, y]) => new THREE.Vector2(x, y))
  E.num(THREE.ShapeUtils.area(cw)); E.bool(THREE.ShapeUtils.isClockWise(cw))
  E.num(THREE.ShapeUtils.area([])); E.bool(THREE.ShapeUtils.isClockWise([]))
  const v2s = list => list.map(([x, y]) => new THREE.Vector2(x, y))
  const faces = (contour, holes = []) => {
    const result = THREE.ShapeUtils.triangulateShape(contour.map(p => p.clone()), holes.map(h => h.map(p => p.clone())))
    E.num(result.length)
    for (const f of result) { E.num(f[0]); E.num(f[1]); E.num(f[2]) }
  }
  faces(v2s([[0, 0], [2, 0], [2, 2], [0, 2]]))
  faces(v2s([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]))
  faces(v2s([[0, 0], [4, 0], [4, 4], [0, 4]]), [v2s([[1, 1], [1, 3], [3, 3], [3, 1]])])
  faces(v2s([[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]))
  faces(v2s([[0, 0], [1, 1], [1, 0], [0, 1]]))
  faces(v2s([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2], [1, 1]]))
  faces([])

  const sp = new THREE.ShapePath()
  E.str(sp.type)
  E.num(sp.color.r); E.num(sp.color.g); E.num(sp.color.b)
  E.bool(sp.currentPath === null)
  E.num(sp.subPaths.length)
  E.str(JSON.stringify(sp.userData))
  sp.moveTo(0, 0); sp.lineTo(1, 0); sp.quadraticCurveTo(1.5, 0.5, 1, 1); sp.bezierCurveTo(0.5, 1.5, 0, 1, 0, 0)
  sp.splineThru([new THREE.Vector2(-0.5, 0.5), new THREE.Vector2(-1, 0)])
  E.num(sp.subPaths.length)
  E.bool(sp.currentPath !== null)
  coord(E, sp.currentPath.getPoints(5))
  sp.color = new THREE.Color(0.25, 0.5, 0.75)
  E.num(sp.color.r); E.num(sp.color.g); E.num(sp.color.b)
  sp.userData = { style: { fillRule: 'evenodd' } }
  E.str(JSON.stringify(sp.userData))
  for (let i = 0; i < sp.subPaths.length; i++) coord(E, sp.subPaths[i].getPoints(3))

  const putShapes = shapes => {
    E.num(shapes.length)
    for (const shape of shapes) {
      E.str(shape.type)
      E.num(shape.holes.length)
      coord(E, shape.getPoints(12))
      for (const h of shape.holes) coord(E, h.getPoints(12))
    }
  }
  const shapePathCase = caseId => {
    const path = new THREE.ShapePath()
    if (caseId === 0) {
      path.moveTo(0, 0); path.lineTo(2, 0); path.lineTo(0, 2)
    } else if (caseId === 1 || caseId === 2 || caseId === 3) {
      path.moveTo(-2, -2); path.lineTo(2, -2); path.lineTo(2, 2); path.lineTo(-2, 2); path.lineTo(-2, -2)
      if (caseId === 1) { path.moveTo(-1, -1); path.lineTo(-1, 1); path.lineTo(1, 1); path.lineTo(1, -1); path.lineTo(-1, -1) }
      else { path.moveTo(-1, -1); path.lineTo(1, -1); path.lineTo(1, 1); path.lineTo(-1, 1); path.lineTo(-1, -1) }
      if (caseId === 3) path.userData = { style: { fillRule: 'evenodd' } }
    } else if (caseId === 4) {
      path.moveTo(-3, -3); path.lineTo(3, -3); path.lineTo(3, 3); path.lineTo(-3, 3); path.lineTo(-3, -3)
      path.moveTo(-2, -2); path.lineTo(-2, 2); path.lineTo(2, 2); path.lineTo(2, -2); path.lineTo(-2, -2)
      path.moveTo(-1, -1); path.lineTo(1, -1); path.lineTo(1, 1); path.lineTo(-1, 1); path.lineTo(-1, -1)
    } else if (caseId === 5) {
      path.moveTo(-4, -1); path.lineTo(-2, -1); path.lineTo(-2, 1); path.lineTo(-4, 1); path.lineTo(-4, -1)
      path.moveTo(2, -1); path.lineTo(4, -1); path.lineTo(4, 1); path.lineTo(2, 1); path.lineTo(2, -1)
    } else if (caseId === 6) {
      path.moveTo(0, 0); path.lineTo(1, 0)
      path.moveTo(0, 0); path.lineTo(1, 0); path.lineTo(2, 0)
      path.moveTo(-3, -3); path.lineTo(3, -3); path.lineTo(0, 3)
    } else if (caseId === 7) {
      path.moveTo(2, 0)
      path.bezierCurveTo(2, 1.2, 1.2, 2, 0, 2)
      path.bezierCurveTo(-1.2, 2, -2, 1.2, -2, 0)
      path.bezierCurveTo(-2, -1.2, -1.2, -2, 0, -2)
      path.bezierCurveTo(1.2, -2, 2, -1.2, 2, 0)
      path.moveTo(1, 0)
      path.quadraticCurveTo(0, -1, -1, 0)
      path.quadraticCurveTo(0, 1, 1, 0)
    }
    putShapes(path.toShapes())
  }
  for (let c = 0; c < 8; c++) shapePathCase(c)
  check('shape_data', E)
}

// ShapeGeometry
{
  const E = new Expected()
  const emitShapeParams = g => {
    const p = g.parameters
    E.bool(!!p)
    if (!p) return
    E.num(p.curveSegments)
    const list = Array.isArray(p.shapes) ? p.shapes : [p.shapes]
    E.num(list.length)
    if (list.length > 0) coord(E, list[0].getPoints(12))
  }
  const emitShapeCase = g => { emitFlatGeometry(E, g); emitShapeParams(g) }
  emitShapeCase(new THREE.ShapeGeometry())
  { const tri = triangleShape(); emitShapeCase(new THREE.ShapeGeometry(tri)) }
  { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(2, 0); s.lineTo(0, 2); s.lineTo(0, 0); emitShapeCase(new THREE.ShapeGeometry(s, 8)) }
  { const c = circleShape(); emitShapeCase(new THREE.ShapeGeometry(c, 5)) }
  emitShapeCase(new THREE.ShapeGeometry(squareWithHole(true)))
  emitShapeCase(new THREE.ShapeGeometry(squareWithHole(false), 12))
  emitShapeCase(new THREE.ShapeGeometry([triangleShape(), squareWithHole(true)], 8))
  emitShapeCase(new THREE.ShapeGeometry([], 12))
  emitShapeCase(new THREE.ShapeGeometry(new THREE.Shape()))
  { const one = new THREE.Shape(); one.moveTo(1, 2); emitShapeCase(new THREE.ShapeGeometry(one)) }
  emitShapeCase(new THREE.ShapeGeometry(bowtieShape()))
  emitShapeCase(new THREE.ShapeGeometry(touchingShape()))
  { const cp = new THREE.ShapeGeometry().clone(); emitShapeCase(cp) }
  { const src = new THREE.ShapeGeometry(squareShape(false, false), 4); const dst = new THREE.ShapeGeometry(); dst.copy(src); emitShapeCase(dst) }
  { const shape = triangleShape(); emitShapeCase(THREE.ShapeGeometry.fromJSON({ shapes: [shape.uuid], curveSegments: 7 }, { [shape.uuid]: shape })) }
  check('shape_geometry', E)
}

// ExtrudeGeometry and custom UV generators
const customTopUV = (geometry, vertices, a, b, c) => {
  const tag = geometry.parameters ? 0 : 50
  const uv = i => new THREE.Vector2(vertices[i * 3] * 2 + tag, vertices[i * 3 + 1] - 0.5)
  return [uv(a), uv(b), uv(c)]
}
const customSideWallUV = (geometry, vertices, a, b, c, d) => {
  const tag = geometry.parameters ? 1 : 60
  const uv = i => new THREE.Vector2(vertices[i * 3 + 2] * 0.5 + tag, vertices[i * 3] + vertices[i * 3 + 1])
  return [uv(a), uv(b), uv(c), uv(d)]
}
const flatQuadraticPath = () => new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(-1, 1, 0), new THREE.Vector3(1, 1, 0))
const flatCatmullPath = () => new THREE.CatmullRomCurve3([
  new THREE.Vector3(-10, 0, 10), new THREE.Vector3(-5, 5, 5), new THREE.Vector3(0, 0, 0), new THREE.Vector3(5, -5, 5),
], true)
{
  const E = new Expected()
  const emitExtrudeParams = g => {
    const p = g.parameters
    E.bool(!!p)
    if (!p) return
    const list = Array.isArray(p.shapes) ? p.shapes : [p.shapes]
    E.num(list.length)
    if (list.length > 0) coord(E, list[0].getPoints(12))
    const o = p.options
    const has = k => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined
    E.bool(has('curveSegments')); if (has('curveSegments')) E.num(o.curveSegments)
    E.bool(has('steps')); if (has('steps')) E.num(o.steps)
    E.bool(has('depth')); if (has('depth')) E.num(o.depth)
    E.bool(has('bevelEnabled')); if (has('bevelEnabled')) E.bool(o.bevelEnabled)
    E.bool(has('bevelThickness')); if (has('bevelThickness')) E.num(o.bevelThickness)
    E.bool(has('bevelSize')); if (has('bevelSize')) E.num(o.bevelSize)
    E.bool(has('bevelOffset')); if (has('bevelOffset')) E.num(o.bevelOffset)
    E.bool(has('bevelSegments')); if (has('bevelSegments')) E.num(o.bevelSegments)
    E.bool(has('extrudePath')); if (has('extrudePath')) E.str(o.extrudePath.type)
    E.bool(has('UVGenerator'))
  }
  const emitExtrudeCase = g => { emitFlatGeometry(E, g); emitExtrudeParams(g) }
  emitExtrudeCase(new THREE.ExtrudeGeometry())
  emitExtrudeCase(new THREE.ExtrudeGeometry(squareShape(true, false)))
  emitExtrudeCase(new THREE.ExtrudeGeometry(squareWithHole(true), {
    curveSegments: 4, steps: 2, depth: 2.5, bevelEnabled: true, bevelThickness: 0.4, bevelSize: 0.25, bevelOffset: 0.1, bevelSegments: 2,
  }))
  emitExtrudeCase(new THREE.ExtrudeGeometry(squareShape(true, false), { steps: 3, depth: 1.7, bevelEnabled: false }))
  emitExtrudeCase(new THREE.ExtrudeGeometry(squareWithHole(true), { bevelSegments: 0, bevelSize: 0.3, bevelOffset: 0.05 }))
  emitExtrudeCase(new THREE.ExtrudeGeometry([squareShape(true, false), triangleShape()], { depth: 0.5, bevelEnabled: false }))
  {
    const curve = flatQuadraticPath()
    emitExtrudeCase(new THREE.ExtrudeGeometry(squareShape(false, true), { extrudePath: curve, steps: 4, depth: 1 }))
  }
  {
    const cat = flatCatmullPath()
    emitExtrudeCase(new THREE.ExtrudeGeometry(triangleShape(), { extrudePath: cat, steps: 3 }))
  }
  {
    const gen = { generateTopUV: customTopUV, generateSideWallUV: customSideWallUV }
    emitExtrudeCase(new THREE.ExtrudeGeometry(squareShape(true, false), {
      curveSegments: 3, steps: 2, bevelEnabled: true, bevelSegments: 2, UVGenerator: gen,
    }))
  }
  emitExtrudeCase(new THREE.ExtrudeGeometry(new THREE.Shape()))
  emitExtrudeCase(new THREE.ExtrudeGeometry([]))
  emitExtrudeCase(new THREE.ExtrudeGeometry(bowtieShape(), { bevelEnabled: false }))
  emitExtrudeCase(new THREE.ExtrudeGeometry(touchingShape(), { bevelEnabled: false }))
  { const cp = new THREE.ExtrudeGeometry().clone(); emitExtrudeCase(cp) }
  {
    const shape = squareShape(false, false)
    emitExtrudeCase(THREE.ExtrudeGeometry.fromJSON({ shapes: [shape.uuid], options: { depth: 1.5, bevelEnabled: false } }, { [shape.uuid]: shape }))
    const curve = flatQuadraticPath()
    emitExtrudeCase(THREE.ExtrudeGeometry.fromJSON({ shapes: [shape.uuid], options: { steps: 3, extrudePath: curve.toJSON() } }, { [shape.uuid]: shape }))
  }
  check('extrude_geometry', E)
}

// Curve JSON: each kind, a curve of the same kind that reads it, a Path, and a tube from its own JSON.
{
  const { Vector2: V2, Vector3: V3 } = THREE
  const line = () => new THREE.LineCurve3(new V3(1, 2, 3), new V3(-3, 4.5, 6))
  const quad = () => new THREE.QuadraticBezierCurve3(new V3(0, 1, 1), new V3(2, 3, 2), new V3(4, -1, 3))
  const catmull = () => new THREE.CatmullRomCurve3([new V3(0, 1, 2), new V3(2, 3, 1), new V3(4, -1, 0)], true, 'catmullrom', 0.75)
  const kinds = [
    () => new THREE.ArcCurve(1, 2, 3, 0.5, 4, true), () => new THREE.EllipseCurve(1, 2, 3, 1.5, 0.5, 4, false, 0.25),
    () => new THREE.LineCurve(new V2(1, 2), new V2(-3, 4.5)), line,
    () => new THREE.SplineCurve([new V2(0, 1), new V2(2, 3), new V2(4, -1)]), catmull,
    () => new THREE.CubicBezierCurve(new V2(0, 1), new V2(2, 3), new V2(4, -1), new V2(5, 0.5)),
    () => new THREE.CubicBezierCurve3(new V3(0, 1, 1), new V3(2, 3, 2), new V3(4, -1, 3), new V3(5, 0.5, 4)),
    () => new THREE.QuadraticBezierCurve(new V2(0, 1), new V2(2, 3), new V2(4, -1)), quad,
    () => { const path = new THREE.CurvePath(); path.add(line()); path.add(quad()); path.autoClose = true; return path },
    () => new THREE.Curve(),
  ]
  const C = new Expected()
  kinds.forEach((make, kind) => {
    const c = make()
    c.arcLengthDivisions = 40 + kind
    const json = JSON.parse(JSON.stringify(c.toJSON()))
    C.json(json)
    const back = new c.constructor().fromJSON(json)
    C.json(JSON.parse(JSON.stringify(back.toJSON())))
    if (kind < 11) C.num(back.getLength())
  })
  const p = new THREE.Path()
  p.moveTo(1, 2).lineTo(3, 5).quadraticCurveTo(4, 5, 6, 1)
  const json = JSON.parse(JSON.stringify(p.toJSON()))
  C.json(json)
  C.json(JSON.parse(JSON.stringify(new THREE.Path().fromJSON(json).lineTo(9, 9).toJSON())))
  emitFlatGeometry(C, THREE.TubeGeometry.fromJSON(JSON.parse(JSON.stringify(new THREE.TubeGeometry(catmull(), 12, 0.5, 5, true).toJSON()))))
  check('curve_json', C)

  // Two shapes with one hole: the second one keeps it when the first one goes.
  const H = new Expected()
  for (let turn = 0; turn < 2; turn++) {
    const shape = squareShape(false, false), hole = new THREE.Path()
    hole.moveTo(-0.5, -0.5).lineTo(-0.5, 0.5).lineTo(0.5, 0.5)
    shape.holes.push(hole)
    emitFlatGeometry(H, new THREE.ShapeGeometry(shape))
  }
  check('shared_holes', H)

  const engine = await freshEngine()
  assert.equal(engine.flat_json_churn(100), 1)
  const pages = engine.memory.buffer.byteLength
  assert.equal(engine.flat_json_churn(3000), 1)
  assert.equal(engine.memory.buffer.byteLength, pages, 'geometry from JSON and shared holes free their curves')
}

// Shape and Extrude JSON
{
  const normalizeFlatJson = input => {
    const obj = JSON.parse(JSON.stringify(input))
    const walk = v => {
      if (Array.isArray(v)) return v.map(walk)
      if (v && typeof v === 'object') {
        const out = {}
        for (const k of Object.keys(v)) {
          if (k === 'uuid') out[k] = 'UUID'
          else if (k === 'shapes' && Array.isArray(v[k])) out[k] = v[k].map(() => 'SHAPE')
          else out[k] = walk(v[k])
        }
        return out
      }
      return v
    }
    return walk(obj)
  }
  const readStrings = name => {
    const t = run(name)
    const out = []
    const n = name === 'shape_geometry_json' ? 3 : 5
    for (let i = 0; i < n; i++) out.push(t.str())
    assert.equal(t.i, t.view.length)
    return out
  }
  {
    const got = readStrings('shape_geometry_json')
    const expected = []
    expected.push(new THREE.ShapeGeometry().toJSON())
    {
      const g = new THREE.ShapeGeometry(squareWithHole(true), 6)
      g.name = 'géométrie-図-∆'
      g.userData = { 'étiquette': 'valeur-✓' }
      expected.push(g.toJSON())
    }
    expected.push(new THREE.ShapeGeometry([triangleShape(), squareShape(false, true)], 9).toJSON())
    for (let i = 0; i < expected.length; i++) {
      compareJson(normalizeFlatJson(JSON.parse(got[i])), normalizeFlatJson(expected[i]), `shape geometry json ${i}`)
    }
  }
  {
    const got = readStrings('extrude_geometry_json')
    const expected = []
    expected.push(new THREE.ExtrudeGeometry().toJSON())
    {
      const g = new THREE.ExtrudeGeometry(squareWithHole(true), {
        curveSegments: 4, steps: 2, depth: 2.5, bevelEnabled: false, bevelThickness: 0.4, bevelSize: 0.25, bevelOffset: 0.1, bevelSegments: 2,
      })
      g.name = 'extrusion-日本-✓'
      g.userData = { 'ünité': 'cm-℃' }
      expected.push(g.toJSON())
    }
    expected.push(new THREE.ExtrudeGeometry(triangleShape(), { steps: 3, extrudePath: flatQuadraticPath() }).toJSON())
    expected.push(new THREE.ExtrudeGeometry(squareShape(true, false), {
      bevelEnabled: false, UVGenerator: { generateTopUV: customTopUV, generateSideWallUV: customSideWallUV },
    }).toJSON())
    expected.push(new THREE.ExtrudeGeometry([triangleShape(), squareShape(false, true)]).toJSON())
    for (let i = 0; i < expected.length; i++) {
      compareJson(normalizeFlatJson(JSON.parse(got[i])), normalizeFlatJson(expected[i]), `extrude geometry json ${i}`)
    }
  }
}

// Mesh vertex queries and InstancedMesh bounding sphere
{
  const E = new Expected()
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 2, 3, -1, 0.5, 4, 2, -3, 0.25], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 0, 1, 0, 0, 0.6, 0.8, 0], 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8], 2))
  g.setAttribute('weights', new THREE.Float32BufferAttribute([1, 2, 3, 4, 5, 6, 7, 8], 4))
  const material = new THREE.MeshBasicMaterial()
  const mesh = new THREE.Mesh(g, material)
  for (let i = 0; i < 4; i++) {
    const p = mesh.getVertexPosition(i, new THREE.Vector3(9, 9, 9))
    E.num(p.x); E.num(p.y); E.num(p.z)
  }
  const n = mesh.getVertexAttribute('normal', 2, new THREE.Vector3(0, 0, 0))
  E.num(n.x); E.num(n.y); E.num(n.z)
  const uv = mesh.getVertexAttribute('uv', 3, new THREE.Vector2(0, 0))
  E.num(uv.x); E.num(uv.y)
  const w = mesh.getVertexAttribute('weights', 1, new THREE.Vector4(0, 0, 0, 0))
  E.num(w.x); E.num(w.y); E.num(w.z); E.num(w.w)
  const p2 = mesh.getVertexAttribute('position', 3, new THREE.Vector2(0, 0))
  E.num(p2.x); E.num(p2.y)

  const mg = new THREE.BufferGeometry()
  mg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 2, 3, -1, 0.5, 4, 2, -3, 0.25], 3))
  const morph1 = new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, 0, 0], 3)
  const morph2 = new THREE.Float32BufferAttribute([0, 0, 1, 1, 1, 1, 0, 1, 0, -1, 0, 0], 3)
  morph2.name = 'smile'
  mg.morphAttributes = { position: [morph1, morph2] }
  const mesh2 = new THREE.Mesh(mg, material)
  const emitMorph = m => {
    if (m.morphTargetInfluences === undefined) E.bool(false)
    else { E.bool(true); E.num(m.morphTargetInfluences.length); for (const v of m.morphTargetInfluences) E.num(v) }
    if (m.morphTargetDictionary === undefined) E.bool(false)
    else {
      E.bool(true)
      const d = m.morphTargetDictionary
      E.num(Object.keys(d).length)
      for (const k of ['0', 'smile']) { if (k in d) { E.bool(true); E.num(d[k]) } else E.bool(false) }
    }
  }
  emitMorph(mesh2)
  mesh2.morphTargetInfluences = [0.25, 0.75]
  for (let i = 0; i < 4; i++) {
    const p = mesh2.getVertexPosition(i, new THREE.Vector3(0, 0, 0))
    E.num(p.x); E.num(p.y); E.num(p.z)
  }
  mg.morphTargetsRelative = true
  for (let i = 0; i < 4; i++) {
    const p = mesh2.getVertexPosition(i, new THREE.Vector3(0, 0, 0))
    E.num(p.x); E.num(p.y); E.num(p.z)
  }
  mg.morphAttributes = { position: [morph1] }
  mesh2.updateMorphTargets()
  emitMorph(mesh2)
  const im2 = new THREE.InstancedMesh(mg, material, 2)
  E.bool(im2.morphTargetInfluences === undefined)
  im2.updateMorphTargets()
  E.bool(im2.morphTargetInfluences === undefined)

  const box = new THREE.BoxGeometry(2, 2, 2)
  E.bool(box.boundingSphere === null)
  const im = new THREE.InstancedMesh(box, material, 3)
  E.bool(im.boundingSphere === null)
  im.setMatrixAt(1, new THREE.Matrix4().makeTranslation(5, 0, 0))
  const composed = new THREE.Matrix4().makeRotationZ(0.7)
  composed.multiply(new THREE.Matrix4().makeScale(1.5, 0.5, 2.0))
  composed.elements[12] = -3; composed.elements[13] = 1; composed.elements[14] = 2
  im.setMatrixAt(2, composed)
  im.computeBoundingSphere()
  const emitSphere = () => {
    if (im.boundingSphere === null) E.bool(false)
    else {
      E.bool(true)
      E.num(im.boundingSphere.center.x); E.num(im.boundingSphere.center.y); E.num(im.boundingSphere.center.z); E.num(im.boundingSphere.radius)
    }
  }
  emitSphere()
  E.bool(box.boundingSphere !== null)
  im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-2, 3, 1))
  im.computeBoundingSphere()
  emitSphere()
  im.count = 1
  im.computeBoundingSphere()
  emitSphere()
  im.count = 0
  im.computeBoundingSphere()
  emitSphere()
  check('mesh_queries', E)
}

// Flat handles trap after dispose and churn keeps memory flat
{
  const trapEngine = await freshEngine()
  assert.throws(() => trapEngine.shape_disposed(), /ThreeBlood: the app used a disposed object/, 'a disposed Shape traps')
  const ownerEngine = await freshEngine()
  assert.throws(() => ownerEngine.owned_shape_disposed(), /ThreeBlood: the app used a disposed object/, 'the default Shape of a disposed ShapeGeometry traps')
  const extrudeEngine = await freshEngine()
  assert.throws(() => extrudeEngine.owned_extrude_disposed(), /ThreeBlood: the app used a disposed object/, 'the default Shape of a disposed ExtrudeGeometry traps')

  for (const which of [0, 1]) {
    const engine = await freshEngine()
    assert.throws(() => engine.missing_shape(which), /ThreeBlood/, 'fromJSON() stops for a shape that is not there')
  }

  const engine = await freshEngine()
  const cap = 64
  const out = engine.blood_alloc(cap * 8, 8)
  const runChurn = n => {
    const count = engine.flat_churn(n, out, cap)
    const t = new Trace(new Float64Array(engine.memory.buffer, out, count))
    const good = t.bool(), flat = t.bool(), live = t.num()
    assert.equal(t.i, t.view.length)
    return { good, flat, live }
  }
  let r = runChurn(20)
  assert.equal(r.good, true, 'flat churn steps stay consistent')
  assert.equal(r.flat, true, 'flat churn returns live bytes to baseline')
  assert.equal(r.live, 0, 'flat churn starts from no live geometry bytes')
  const bytes = engine.memory.buffer.byteLength
  r = runChurn(2000)
  assert.equal(r.good, true, '2000 flat churn cycles stay consistent')
  assert.equal(r.flat, true, '2000 flat churn cycles return live bytes to baseline')
  assert.equal(r.live, 0, '2000 flat churn cycles leave no live geometry bytes')
  assert.equal(engine.memory.buffer.byteLength, bytes, '2000 flat churn cycles keep memory flat')
  engine.blood_free(out, cap * 8)
}

// The PRD-003 web executor draws a mesh and frees geometry buffers on copy and dispose.
{
  const cwd = mkdtempSync(tmpdir() + '/geometry-cache-')
  try {
    const appDir = cwd + '/app'
    mkdirSync(appDir)
    writeFileSync(appDir + '/package.blood', readFileSync('examples/cube/package.blood', 'utf8').replaceAll('cube', 'geomcache'))
    writeFileSync(appDir + '/main.blood', `namespace geomcache
pub fn root() {}
pub struct App { renderer: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, big: three.Object3D, geometry: three.BufferGeometry, many: three.Object3D, count: u32 }
pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    renderer.setClearColor(0x101820, 1.0)
    let camera = three.PerspectiveCamera.new(75.0, width / height, 0.1, 1000.0)
    camera.position.z = 10.0
    let scene = three.Scene.new()
    let small = three.Mesh.new(three.BoxGeometry.new())
    scene.add(small)
    let geometry = three.BoxGeometry.new(4.0, 4.0, 4.0, 4.0, 4.0, 4.0)
    let big = three.Mesh.new(geometry, three.MeshBasicMaterial.new(.{ color: 0xcc3311 }))
    big.position.x = 3.0
    scene.add(big)
    let many = three.InstancedMesh.new(three.BoxGeometry.new(), three.MeshBasicMaterial.new(), 1)
    many.setMatrixAt(0, three.Matrix4.new().makeTranslation(100.0, 0.0, 0.0))
    scene.add(many)
    App { renderer, scene, camera, big, geometry, many, count: 0 }
}
pub fn animate(mut app: App, time: f64) {
    app.count += 1
    if app.count == 2 {
        let replacement = three.BoxGeometry.new(2.0, 2.0, 2.0, 4.0, 4.0, 4.0)
        let _ = app.geometry.copyFrom(replacement)
        replacement.dispose()
    }
    if app.count == 3 {
        let _ = app.scene.remove(app.big)
        app.geometry.dispose()
    }
    if app.count == 5 { app.many.setMatrixAt(0, three.Matrix4.new()) }
    if app.count == 6 { app.many.computeBoundingSphere() }
    if app.count == 7 { app.many.boundingSphere = .Some(three.Sphere.new(three.Vector3.new(100.0, 0.0, 0.0), 1.0)); app.many.instanceMatrix.needsUpdate = true }
    if app.count == 8 { app.many.boundingSphere = .None }
    app.renderer.render(app.scene, app.camera)
}
pub fn resize(mut app: App, width: f64, height: f64) {
    app.camera.aspect = width / height
    app.camera.updateProjectionMatrix()
    app.renderer.setSize(width, height)
}
`)
    execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })
    await browser(cwd + '/dist', async page => {
      const result = await page.evaluate(async () => {
        const { open } = await import('./app.js'), { executor } = await import('./exec.js')
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) throw Error('WebGPU unavailable for geometry cache test')
        const device = await adapter.requestDevice()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 64
        const errors = []
        const buffers = { live: 0, created: 0, destroyed: 0, draws: 0 }
        device.onuncapturederror = event => errors.push(event.error.message)
        const createBuffer = device.createBuffer.bind(device)
        device.createBuffer = desc => {
          const buffer = createBuffer(desc)
          buffers.live++; buffers.created++
          const destroy = buffer.destroy.bind(buffer)
          buffer.destroy = () => { buffers.live--; buffers.destroyed++; destroy() }
          return buffer
        }
        for (const name of ['draw', 'drawIndexed']) {
          const make = GPURenderPassEncoder.prototype[name]
          GPURenderPassEncoder.prototype[name] = function (...args) { buffers.draws++; return make.apply(this, args) }
        }
        const app = await open(64, 64, 0)
        const exec = executor(device, canvas, app.memory, app.push, text => errors.push(text))
        const frames = []
        for (let i = 0; i < 8; i++) {
          const before = { ...buffers }
          await exec.execute(app.frame(i * 16))
          await device.queue.onSubmittedWorkDone()
          frames.push({
            draws: buffers.draws - before.draws, live: buffers.live,
            created: buffers.created - before.created, destroyed: buffers.destroyed - before.destroyed
          })
        }
        app.dispose(); exec.dispose()
        await device.queue.onSubmittedWorkDone()
        device.destroy()
        return { frames, errors }
      })
      assert.deepEqual(result.errors, [], 'geometry cache frames pass WebGPU validation')
      assert(result.frames[0].draws >= 2, 'the small and the large box draw')
      assert(result.frames[1].destroyed >= 2 && result.frames[1].created >= 2, 'copyFrom frees old buffers and uploads the replacement')
      assert(result.frames[2].destroyed >= 2 && result.frames[2].live < result.frames[1].live, 'dispose frees the replacement buffers')
      assert.equal(result.frames[3].draws, 1, 'the small box still draws after the large box leaves')
      assert.equal(result.frames[3].live, result.frames[2].live, 'a steady frame leaks no GPU buffers')
      assert.equal(result.frames[4].draws, 1, 'an instanced mesh keeps its bounding sphere, as in r188')
      assert.equal(result.frames[5].draws, 2, 'computeBoundingSphere() brings the edited instanced mesh into view')
      assert.equal(result.frames[6].draws, 1, 'the sphere that the app sets stays, also after new matrices')
      assert.equal(result.frames[7].draws, 2, 'without a sphere the next draw makes one')
    })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// Edits of drawn geometries, bounds that are not at the origin and 16 bit floats against r188 in the browser.
{
  const cwd = mkdtempSync(tmpdir() + '/geometry-edits-')
  try {
    mkdirSync(cwd + '/app')
    writeFileSync(cwd + '/app/package.blood', readFileSync('examples/cube/package.blood', 'utf8').replaceAll('cube', 'geomedits'))
    writeFileSync(cwd + '/app/main.blood', `namespace geomedits
pub fn root() {}
pub struct App { renderer: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, a: three.BufferGeometry, b: three.BufferGeometry, c: three.BufferGeometry, d: three.BufferGeometry, buffer: three.InterleavedBuffer, step: u32 }
fn mesh(scene: three.Object3D, geometry: three.BufferGeometry, color: u32, x: f64, y: f64) {
    let mesh = three.Mesh.new(geometry, three.MeshBasicMaterial.new(.{ color }))
    mesh.position.set(x, y, 0.0)
    scene.add(mesh)
}
pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    let camera = three.PerspectiveCamera.new(60.0, width / height, 0.1, 100.0)
    camera.position.z = 8.0
    let scene = three.Scene.new()
    let a = three.BoxGeometry.new()
    let b = three.BoxGeometry.new(1.5, 1.5, 1.5, 4, 4, 4)
    let values: Vec<f32> = [-1.0f32, -1.0f32, 0.0f32, 0.0f32, 1.0f32, -1.0f32, 0.0f32, 0.0f32, 0.0f32, 1.0f32, 0.0f32, 0.0f32]
    let buffer = three.InterleavedBuffer.new(move values, 4)
    let c = three.BufferGeometry.new()
    c.setAttribute("position", three.InterleavedBufferAttribute.new(buffer, 3, 0))
    let d = three.BoxGeometry.new()
    d.translate(40.0, 0.0, 0.0)
    mesh(scene, a, 0xcc3311, -3.0, 0.0)
    mesh(scene, b, 0x33aa55, 0.0, 0.0)
    mesh(scene, c, 0x3355cc, 3.0, 0.0)
    mesh(scene, d, 0xddbb22, -40.0, -2.5)
    App { renderer, scene, camera, a, b, c, d, buffer, step: 0 }
}
fn flatten(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {
    let p: three.BufferAttribute = three.present(geometry.getAttribute("position"))
    p.needsUpdate = true
    for i: u32 in 0..p.count.to_u32() { p.setY(i.to_f64(), p.getY(i.to_f64()) * 0.5) }
}
fn replace(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {
    let p: three.BufferAttribute = three.present(geometry.getAttribute("position")).duplicate()
    for i: u32 in 0..p.count.to_u32() { p.setX(i.to_f64(), p.getX(i.to_f64()) * 0.4) }
    let _ = geometry.setAttribute("position", p)
}
fn fill(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {
    let _ = geometry.setAttribute("position", three.Float32BufferAttribute.new([-1.0f32, -1.0f32, 0.0f32, 1.0f32, -1.0f32, 0.0f32, 0.0f32, 1.0f32, 0.0f32], 3.0))
}
fn shorten(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {
    scene.children[0].geometry.setDrawRange(0.0, 6.0)
    geometry.setDrawRange(6.0, 6.0)
}
fn lengthen(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {
    scene.children[0].geometry.setDrawRange(0.0, std.f64.INFINITY)
    scene.children[1].geometry.setDrawRange(0.0, 6.0)
}
fn keep(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {}
fn hooked(scene: three.Object3D, geometry: three.BufferGeometry, color: u32, x: f64, y: f64, call: fn(mut three.WebGPURenderer, three.Object3D, three.Object3D, three.BufferGeometry, three.Material, Option<three.GeometryGroup>)) {
    let mesh = three.Mesh.new(geometry, three.MeshBasicMaterial.new(.{ color }))
    mesh.position.set(x, y, 0.0)
    mesh.frustumCulled = false
    mesh.onBeforeRender = call
    scene.add(mesh)
}
pub fn animate(mut app: App, time: f64) {
    let step = time.to_u32()
    if step != app.step {
        app.step = step
        let a: three.BufferAttribute = three.present(app.a.getAttribute("position"))
        let b: three.BufferAttribute = three.present(app.b.getAttribute("position"))
        if step == 1 {
            for i: u32 in 0..24 { a.setY(i.to_f64(), a.getY(i.to_f64()) * 2.0) }
            a.needsUpdate = true
            for i: u32 in 0..b.count.to_u32() { b.setX(i.to_f64(), b.getX(i.to_f64()) * 1.4) }
            b.addUpdateRange(0, 120)
            b.addUpdateRange(240, 60)
            b.needsUpdate = true
            app.buffer.array.set(9.0, 2.0)
            app.buffer.needsUpdate = true
        }
        if step == 2 {
            app.a.translate(0.0, 1.0, 0.0)
            let index: three.BufferAttribute = three.present(app.b.getIndex())
            for i: u32 in 200..400 { index.setX(i.to_f64(), 0.0) }
            index.needsUpdate = true
            app.buffer.setUsage(three.DynamicDrawUsage.to_f64())
        }
        // No needsUpdate: r188 uploads a dynamic attribute when its mesh changes, and Blood at each render.
        if step == 3 { app.buffer.array.set(8.0, 1.0); app.scene.children[2].position.x = 3.1 }
        if step == 4 { app.d.boundingSphere = .Some(three.BoundingSphere.new(three.Vector3.new(0.0, 0.0, 0.0), 0.5)) }
        if step == 5 { app.d.computeBoundingSphere() }
        // Render callbacks that change a geometry: in place, by a new attribute on a shared geometry (large, then small),
        // and from empty.
        if step == 6 { app.scene.children[1].onBeforeRender = flatten }
        if step == 7 { app.scene.children[1].onBeforeRender = keep; hooked(app.scene, app.b, 0xaa33cc, 0.0, 2.5, replace) }
        if step == 8 { app.scene.children[4].onBeforeRender = keep; hooked(app.scene, app.a, 0x33ccaa, -3.0, 2.5, replace) }
        if step == 9 { app.scene.children[5].onBeforeRender = keep; hooked(app.scene, three.BufferGeometry.new(), 0xffffff, 3.0, 2.5, fill) }
        // An index that grows in place: a small geometry next to others in the pool, and a large one.
        if step == 10 {
            for g in [app.a, app.b] {
                let index: three.BufferAttribute = three.present(g.getIndex())
                let more: Vec<u32> = Vec.new()
                for i: u32 in 0..index.count.to_u32()+30 { more.push(index.getX((i % 24).to_f64()).to_u32()) }
                let _ = index.copyFrom(three.Uint32BufferAttribute.new(move more, 1.0))
                index.needsUpdate = true
            }
        }
        // Draw ranges of warm geometries: in the pool, with buffers, and with instances. Then an empty range and a start below 0.
        if step == 11 {
            app.a.setDrawRange(6.0, 12.0)
            app.b.setDrawRange(3.0, 15.0)
            let twice = three.InstancedMesh.new(app.b, three.MeshBasicMaterial.new(.{ color: 0x77ddee }), 2)
            for i: u32 in 0..2 { twice.setMatrixAt(i, three.Matrix4.new().makeTranslation(i.to_f64() * 3.0 - 1.5, -2.5, 0.0)) }
            app.scene.add(twice)
        }
        if step == 12 { app.c.setDrawRange(0.0, 0.0); app.b.setDrawRange(-3.0, 9.0) }
        // A callback changes the range for the draws after it, and the last callback sets it back.
        if step == 13 { app.scene.children[4].onBeforeRender = shorten; app.scene.children[6].onBeforeRender = lengthen }
    }
    app.renderer.render(app.scene, app.camera)
}
pub fn resize(mut app: App, width: f64, height: f64) {}
`)
    execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })
    const picture = async page => (await page.screenshot()).toString('base64')
    const step = (page, i) => page.evaluate(async i => { await window.tick(i); await window.queue.onSubmittedWorkDone() }, i)
    const queue = () => {
      const request = GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); window.queue = device.queue; return device }
    }
    await browser(cwd + '/dist', async page => {
      await ready(page)
      const shots = []
      for (let i = 0; i < 14; i++) { await step(page, i); shots.push(await picture(page)) }
      await browser('node_modules/three/build', async three => {
        await three.setViewportSize(page.viewportSize())
        await three.evaluate(queue)
        await three.evaluate(async () => {
          const T = await import('/three.webgpu.js')
          window.T = T
          document.body.style.margin = 0
          const renderer = new T.WebGPURenderer()
          renderer.setSize(innerWidth, innerHeight)
          await renderer.init()
          renderer.domElement.style.display = 'block'
          document.body.append(renderer.domElement)
          const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, innerWidth / innerHeight, .1, 100)
          camera.position.z = 8
          const mesh = (geometry, color, x, y) => { const m = new T.Mesh(geometry, new T.MeshBasicMaterial({ color })); m.position.set(x, y, 0); scene.add(m) }
          const a = new T.BoxGeometry(), b = new T.BoxGeometry(1.5, 1.5, 1.5, 4, 4, 4), c = new T.BufferGeometry(), d = new T.BoxGeometry()
          const buffer = new T.InterleavedBuffer(new Float32Array([-1, -1, 0, 0, 1, -1, 0, 0, 0, 1, 0, 0]), 4)
          c.setAttribute('position', new T.InterleavedBufferAttribute(buffer, 3, 0))
          d.translate(40, 0, 0)
          mesh(a, 0xcc3311, -3, 0); mesh(b, 0x33aa55, 0, 0); mesh(c, 0x3355cc, 3, 0); mesh(d, 0xddbb22, -40, -2.5)
          window.tick = step => {
            const p = a.attributes.position, q = b.attributes.position
            if (step === 1) {
              for (let i = 0; i < 24; i++) p.setY(i, p.getY(i) * 2)
              p.needsUpdate = true
              for (let i = 0; i < q.count; i++) q.setX(i, q.getX(i) * 1.4)
              q.addUpdateRange(0, 120); q.addUpdateRange(240, 60); q.needsUpdate = true
              buffer.array[9] = 2; buffer.needsUpdate = true
            }
            if (step === 2) {
              a.translate(0, 1, 0)
              for (let i = 200; i < 400; i++) b.index.setX(i, 0)
              b.index.needsUpdate = true
              buffer.setUsage(T.DynamicDrawUsage)
            }
            if (step === 3) { buffer.array[8] = 1; scene.children[2].position.x = 3.1 }
            if (step === 4) d.boundingSphere = new T.Sphere(new T.Vector3(), .5)
            if (step === 5) d.computeBoundingSphere()
            const keep = () => {}, hooked = (geometry, color, x, y, call) => { mesh(geometry, color, x, y); const m = scene.children.at(-1); m.frustumCulled = false; m.onBeforeRender = call }
            const replace = (r, s, c, geometry) => {
              const p = geometry.attributes.position.clone()
              for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * .4)
              geometry.setAttribute('position', p)
            }
            if (step === 6) scene.children[1].onBeforeRender = (r, s, c, geometry) => {
              const p = geometry.attributes.position
              for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * .5)
              p.needsUpdate = true
            }
            if (step === 7) { scene.children[1].onBeforeRender = keep; hooked(b, 0xaa33cc, 0, 2.5, replace) }
            if (step === 8) { scene.children[4].onBeforeRender = keep; hooked(a, 0x33ccaa, -3, 2.5, replace) }
            if (step === 9) {
              scene.children[5].onBeforeRender = keep
              hooked(new T.BufferGeometry(), 0xffffff, 3, 2.5, (r, s, c, geometry) => geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 0, 1, 0], 3)))
            }
            // r188 cannot grow a GPU buffer, so its reference gets new attributes with the same values.
            if (step === 10) for (const g of [a, b]) {
              const index = g.index
              g.setIndex(Array.from({ length: index.count + 30 }, (_, i) => index.getX(i % 24)))
            }
            if (step === 11) {
              a.setDrawRange(6, 12)
              b.setDrawRange(3, 15)
              const twice = new T.InstancedMesh(b, new T.MeshBasicMaterial({ color: 0x77ddee }), 2)
              for (let i = 0; i < 2; i++) twice.setMatrixAt(i, new T.Matrix4().makeTranslation(i * 3 - 1.5, -2.5, 0))
              scene.add(twice)
            }
            if (step === 12) { c.setDrawRange(0, 0); b.setDrawRange(-3, 9) }
            if (step === 13) {
              scene.children[4].onBeforeRender = () => { a.setDrawRange(0, 6); b.setDrawRange(6, 6) }
              scene.children[6].onBeforeRender = () => { a.setDrawRange(0, Infinity); b.setDrawRange(0, 6) }
            }
            renderer.render(scene, camera)
          }
        })
        for (let i = 0; i < 14; i++) {
          await step(three, i)
          const result = await three.evaluate(difference, [shots[i], await picture(three)])
          console.log('geometry edit step', i, JSON.stringify(result))
          assert(result.within >= .99999 && result.covered > .005, 'geometry edit step ' + i + ' differs from r188')
          if (i) assert(shots[i] !== shots[i - 1], 'geometry edit step ' + i + ' changed nothing')
        }
        // Node 20 has no Float16Array, so the browser gives the reference.
        const values = [1.0003, 70000, 65519, 65520, -65504, 2 ** -24, 2 ** -25, 3 * 2 ** -25, 6.1e-5, -0, NaN, -Infinity]
        values.push(...values, 1.00048828125 + 2 ** -40, 1.0014648437, .1, -.3333333333)
        while (values.length % 2) values.push(0)
        const half = values.length / 2
        const want = await three.evaluate(([values, half]) => {
          const a = new window.T.Float16BufferAttribute(values.map(Math.fround), 1)
          const out = values.map((value, i) => { if (i >= half) a.setX(i, value); return String(Object.is(a.getX(i), -0) ? '-0' : a.getX(i)) })
          return { out, bytes: a.array.byteLength, type: a.toJSON().type }
        }, [values, half])
        const engine = await freshEngine()
        const at = engine.blood_alloc(values.length * 8, 16)
        new Float64Array(engine.memory.buffer, at, values.length).set(values)
        const bytes = engine.half(at, values.length)
        const got = Array.from(new Float64Array(engine.memory.buffer, at, values.length), v => Object.is(v, -0) ? '-0' : String(v))
        assert.deepEqual({ got, bytes, type: 'Float16Array' }, { got: want.out, bytes: want.bytes, type: want.type }, '16 bit floats')
      })
    }, async page => { await hook(page); await page.addInitScript(queue) })
  } finally { rmSync(cwd, { recursive: true, force: true }) }
}
console.log('geometry: attributes, interleaved, BufferGeometry, BoxGeometry, sharing, copy/JSON, cache lifecycle and dispose cycles matched r188')
