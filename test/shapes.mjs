import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { browser } from './reference/browser.mjs'
import { difference } from './reference/capture.mjs'
import { hook, ready } from './reference/gpu.mjs'
import { named } from '../host/web/gpu/trap.js'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/shapes', 'shapes_test.root', 'dist/shapes.wasm'], { stdio: 'inherit' })
const wasmBytes = readFileSync('dist/shapes.wasm')
const { instance: { exports: e } } = await WebAssembly.instantiate(wasmBytes)
e.__wasm_call_ctors()

async function freshEngine() {
  const { instance: { exports: fresh } } = await WebAssembly.instantiate(wasmBytes)
  const engine = named(fresh)
  engine.__wasm_call_ctors()
  return engine
}

const ARGS = 8192
const OUT = 1 << 20
const argPtr = e.blood_alloc(ARGS * 8, 8)
const outPtr = e.blood_alloc(OUT * 8, 8)
assert(argPtr && outPtr)
const PI = Math.PI

function readShape(n) {
  const meta = new Float64Array(e.memory.buffer, outPtr, n)
  const typeNames = ['Float32Array', 'Uint16Array', 'Uint32Array']
  const attr = at => {
    const code = meta[at + 3]
    if (code === -1) return null
    const addr = meta[at], len = meta[at + 1], itemSize = meta[at + 2]
    const buf = e.memory.buffer
    const view = code === 0 ? new Float32Array(buf, addr, len)
      : code === 1 ? new Uint16Array(buf, addr, len)
      : new Uint32Array(buf, addr, len)
    return { view, itemSize, typeName: typeNames[code] }
  }
  const position = attr(0), normal = attr(4), uv = attr(8)
  let index = null
  if (meta[12] === 1) {
    const code = meta[15]
    const view = code === 1 ? new Uint16Array(e.memory.buffer, meta[13], meta[14]) : new Uint32Array(e.memory.buffer, meta[13], meta[14])
    index = { view, itemSize: 1, typeName: typeNames[code] }
  }
  const g = meta[16]
  let at = 17
  const groups = []
  for (let k = 0; k < g; k++) groups.push({ start: meta[at + k * 3], count: meta[at + k * 3 + 1], materialIndex: meta[at + k * 3 + 2] })
  at += g * 3
  return { position, normal, uv, index, groups, type: meta[at] }
}

function dump(id, args) {
  new Float64Array(e.memory.buffer, argPtr, ARGS).set(args)
  const n = e.dump(id, argPtr, args.length, outPtr, OUT)
  assert(n >= 0, 'dump overflow for shape ' + id)
  return readShape(n)
}

function defaults(id) {
  const n = e.defaults(id, outPtr, OUT)
  assert(n >= 0, 'defaults overflow for shape ' + id)
  return readShape(n)
}

function fromJson(id) {
  const n = e.fromJson(id, outPtr, OUT)
  assert(n >= 0, 'fromJson overflow for shape ' + id)
  return readShape(n)
}

function paramsOf(id, args) {
  new Float64Array(e.memory.buffer, argPtr, ARGS).set(args)
  const n = e.params(id, argPtr, args.length, outPtr, OUT)
  const out = new Float64Array(e.memory.buffer, outPtr, Math.max(n, 0))
  return { n, out }
}

function tubeFrames(args) {
  new Float64Array(e.memory.buffer, argPtr, ARGS).set(args)
  const n = e.tubeFrames(argPtr, args.length, outPtr, OUT)
  assert(n >= 0, 'tubeFrames overflow')
  const out = new Float64Array(e.memory.buffer, outPtr, n)
  const at = 3
  const tCount = out[0], nCount = out[1], bCount = out[2]
  const vecs = (offset, count) => { const list = []; for (let i = 0; i < count; i++) list.push([out[at + offset + i * 3], out[at + offset + i * 3 + 1], out[at + offset + i * 3 + 2]]); return list }
  return { tangents: vecs(0, tCount), normals: vecs(tCount * 3, nCount), binormals: vecs((tCount + nCount) * 3, bCount) }
}

function close(actual, ref, label) {
  if (Object.is(actual, ref)) return
  if (!Number.isFinite(ref) || !Number.isFinite(actual)) {
    assert.ok(Object.is(actual, ref), `${label}: ${actual} vs ${ref}`)
    return
  }
  assert.ok(Math.abs(actual - ref) <= 1e-5 + 1e-5 * Math.abs(ref), `${label}: ${actual} vs ${ref}`)
}

function compareAttr(label, got, ref) {
  if (!ref) { assert.equal(got, null, label + ' unexpected'); return }
  assert.ok(got, label + ' missing')
  assert.equal(got.typeName, ref.array.constructor.name, label + ' type')
  assert.equal(got.itemSize, ref.itemSize, label + ' itemSize')
  assert.equal(got.view.length, ref.array.length, label + ' length')
  for (let i = 0; i < got.view.length; i++) close(got.view[i], ref.array[i], `${label}[${i}]`)
}

const typeIds = { BufferGeometry: 0, PlaneGeometry: 1, SphereGeometry: 2, CircleGeometry: 3, RingGeometry: 4, CylinderGeometry: 5, ConeGeometry: 6, CapsuleGeometry: 7, TorusGeometry: 8, TorusKnotGeometry: 9, LatheGeometry: 10, PolyhedronGeometry: 11, TetrahedronGeometry: 12, OctahedronGeometry: 13, IcosahedronGeometry: 14, DodecahedronGeometry: 15, EdgesGeometry: 16, WireframeGeometry: 17, TubeGeometry: 18 }

function compare(name, got, geometry) {
  assert.equal(got.type, typeIds[geometry.type], name + ' type ' + geometry.type)
  compareAttr(name + ' position', got.position, geometry.getAttribute('position') ?? null)
  compareAttr(name + ' normal', got.normal, geometry.getAttribute('normal') ?? null)
  compareAttr(name + ' uv', got.uv, geometry.getAttribute('uv') ?? null)
  const index = geometry.getIndex()
  if (!index) assert.equal(got.index, null, name + ' has no index')
  else {
    assert.ok(got.index, name + ' index missing')
    assert.equal(got.index.typeName, index.array.constructor.name, name + ' index type')
    assert.equal(got.index.itemSize, index.itemSize, name + ' index itemSize')
    assert.deepEqual(Array.from(got.index.view), Array.from(index.array), name + ' indices')
  }
  assert.equal(got.groups.length, geometry.groups.length, name + ' group count')
  for (let i = 0; i < got.groups.length; i++) {
    assert.equal(got.groups[i].start, geometry.groups[i].start, `${name} group[${i}].start`)
    assert.equal(got.groups[i].count, geometry.groups[i].count, `${name} group[${i}].count`)
    assert.equal(got.groups[i].materialIndex, geometry.groups[i].materialIndex, `${name} group[${i}].materialIndex`)
  }
}

const polyArgs = (vertices, indices, radius, detail) => [vertices.length, indices.length, ...indices, ...vertices, radius, detail]
const octaV = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1]
const octaI = [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2]

const cases = [
  ['Plane default', 1, [1, 1, 1, 1], () => new THREE.PlaneGeometry()],
  ['Plane args', 1, [2.5, 3.5, 4, 5], () => new THREE.PlaneGeometry(2.5, 3.5, 4, 5)],
  ['Sphere default', 2, [1, 32, 16, 0, PI * 2, 0, PI], () => new THREE.SphereGeometry()],
  ['Sphere args', 2, [2.25, 7, 5, 0.3, 4.2, 0.4, 2.1], () => new THREE.SphereGeometry(2.25, 7, 5, 0.3, 4.2, 0.4, 2.1)],
  ['Sphere clamped', 2, [1, 1, 1, 0, PI * 2, 0, PI], () => new THREE.SphereGeometry(1, 1, 1)],
  ['Sphere large index', 2, [1, 256, 256, 0, PI * 2, 0, PI], () => new THREE.SphereGeometry(1, 256, 256)],
  ['Sphere south cut', 2, [1.5, 6, 4, 0, PI * 2, PI / 2, PI / 2], () => new THREE.SphereGeometry(1.5, 6, 4, 0, PI * 2, PI / 2, PI / 2)],
  ['Circle default', 3, [1, 32, 0, PI * 2], () => new THREE.CircleGeometry()],
  ['Circle clamped', 3, [1, -2, 0, PI * 2], () => new THREE.CircleGeometry(1, -2)],
  ['Circle args', 3, [2.5, 9, 0.7, 3.6], () => new THREE.CircleGeometry(2.5, 9, 0.7, 3.6)],
  ['Ring default', 4, [0.5, 1, 32, 1, 0, PI * 2], () => new THREE.RingGeometry()],
  ['Ring clamped', 4, [0.5, 1, 1, 0, 0, PI * 2], () => new THREE.RingGeometry(0.5, 1, 1, 0)],
  ['Ring args', 4, [1.2, 3.4, 11, 3, 0.4, 4.4], () => new THREE.RingGeometry(1.2, 3.4, 11, 3, 0.4, 4.4)],
  ['Cylinder default', 5, [1, 1, 1, 32, 1, 0, 0, PI * 2], () => new THREE.CylinderGeometry()],
  ['Cylinder args', 5, [1.4, 0.7, 2.6, 9, 4, 0, 0.3, 4.1], () => new THREE.CylinderGeometry(1.4, 0.7, 2.6, 9, 4, false, 0.3, 4.1)],
  ['Cylinder open', 5, [1.2, 0.8, 2, 7, 3, 1, 0, PI * 2], () => new THREE.CylinderGeometry(1.2, 0.8, 2, 7, 3, true)],
  ['Cylinder top zero', 5, [0, 1.5, 2, 6, 2, 0, 0, PI * 2], () => new THREE.CylinderGeometry(0, 1.5, 2, 6, 2)],
  ['Cone default', 6, [1, 1, 32, 1, 0, 0, PI * 2], () => new THREE.ConeGeometry()],
  ['Cone args', 6, [1.7, 2.4, 11, 3, 0, 0.5, 4.0], () => new THREE.ConeGeometry(1.7, 2.4, 11, 3, false, 0.5, 4.0)],
  ['Cone open', 6, [1.7, 2.4, 11, 3, 1, 0, PI * 2], () => new THREE.ConeGeometry(1.7, 2.4, 11, 3, true)],
  ['Capsule default', 7, [1, 1, 4, 8, 1], () => new THREE.CapsuleGeometry()],
  ['Capsule zero height', 7, [0.8, 0, 3, 9, 2], () => new THREE.CapsuleGeometry(0.8, 0, 3, 9, 2)],
  ['Capsule args', 7, [0.7, 2.4, 5, 12, 3], () => new THREE.CapsuleGeometry(0.7, 2.4, 5, 12, 3)],
  ['Torus default', 8, [1, 0.4, 12, 48, PI * 2, 0, PI * 2], () => new THREE.TorusGeometry()],
  ['Torus args', 8, [2.2, 0.55, 9, 21, 4.5, 0.4, 5.1], () => new THREE.TorusGeometry(2.2, 0.55, 9, 21, 4.5, 0.4, 5.1)],
  ['TorusKnot default', 9, [1, 0.4, 64, 8, 2, 3], () => new THREE.TorusKnotGeometry()],
  ['TorusKnot args', 9, [1.6, 0.3, 30, 10, 3, 5], () => new THREE.TorusKnotGeometry(1.6, 0.3, 30, 10, 3, 5)],
  ['Lathe default points', 10, [3, 0, -0.5, 0.5, 0, 0, 0.5, 12, 0, PI * 2], () => new THREE.LatheGeometry()],
  ['Lathe phi clamp', 10, [3, 0, -0.5, 0.5, 0, 0, 0.5, 6, 0.2, 10], () => new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 0.5)], 6, 0.2, 10)],
  ['Lathe phi negative', 10, [3, 0, -0.5, 0.5, 0, 0, 0.5, 6, 0.2, -2], () => new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 0.5)], 6, 0.2, -2)],
  ['Lathe empty points', 10, [0, 12, 0, PI * 2], () => new THREE.LatheGeometry([])],
  ['Lathe args', 10, [4, 1, -1, 2, -0.5, 1.5, 0.5, 0.5, 1.5, 9, 0.4, 4.5], () => new THREE.LatheGeometry([new THREE.Vector2(1, -1), new THREE.Vector2(2, -0.5), new THREE.Vector2(1.5, 0.5), new THREE.Vector2(0.5, 1.5)], 9, 0.4, 4.5)],
  ['Polyhedron detail 0', 11, polyArgs(octaV, octaI, 2.5, 0), () => new THREE.PolyhedronGeometry(octaV, octaI, 2.5, 0)],
  ['Polyhedron detail 2', 11, polyArgs(octaV, octaI, 1.3, 2), () => new THREE.PolyhedronGeometry(octaV, octaI, 1.3, 2)],
  ['Tetrahedron default', 12, [1, 0], () => new THREE.TetrahedronGeometry()],
  ['Tetrahedron detail', 12, [1.7, 2], () => new THREE.TetrahedronGeometry(1.7, 2)],
  ['Octahedron default', 13, [1, 0], () => new THREE.OctahedronGeometry()],
  ['Octahedron detail', 13, [2.1, 1], () => new THREE.OctahedronGeometry(2.1, 1)],
  ['Icosahedron default', 14, [1, 0], () => new THREE.IcosahedronGeometry()],
  ['Icosahedron detail', 14, [1.4, 2], () => new THREE.IcosahedronGeometry(1.4, 2)],
  ['Dodecahedron default', 15, [1, 0], () => new THREE.DodecahedronGeometry()],
  ['Dodecahedron detail', 15, [1.4, 1], () => new THREE.DodecahedronGeometry(1.4, 1)],
  ['Edges sphere', 16, [1, 2, 0.7, 6, 4, 0, PI * 2, 0, PI], () => new THREE.EdgesGeometry(new THREE.SphereGeometry(0.7, 6, 4))],
  ['Edges cylinder 30', 16, [30, 5, 1, 1, 1, 8, 2, 0, 0, PI * 2], () => new THREE.EdgesGeometry(new THREE.CylinderGeometry(1, 1, 1, 8, 2), 30)],
  ['Edges polyhedron', 16, [1, 13, 1.2, 1], () => new THREE.EdgesGeometry(new THREE.OctahedronGeometry(1.2, 1))],
  ['Wireframe sphere', 17, [2, 1, 6, 4, 0, PI * 2, 0, PI], () => new THREE.WireframeGeometry(new THREE.SphereGeometry(1, 6, 4))],
  ['Wireframe torusknot', 17, [9, 1, 0.4, 20, 6, 2, 3], () => new THREE.WireframeGeometry(new THREE.TorusKnotGeometry(1, 0.4, 20, 6, 2, 3))],
  ['Wireframe polyhedron', 17, [13, 1.2, 0], () => new THREE.WireframeGeometry(new THREE.OctahedronGeometry(1.2, 0))],
  ['Tube quadratic', 20, [0, 64, 1, 8, 0], () => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(-1, 1, 0), new THREE.Vector3(1, 1, 0)))],
  ['Tube quadratic closed', 20, [0, 20, 2, 5, 1], () => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(-1, 1, 0), new THREE.Vector3(1, 1, 0)), 20, 2, 5, true)],
  ['Tube line', 20, [1, 16, 0.5, 6, 0], () => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)), 16, 0.5, 6, false)],
  ['Tube line closed', 20, [1, 16, 0.5, 6, 1], () => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)), 16, 0.5, 6, true)],
  ['Tube catmull', 20, [2, 40, 0.4, 8, 0], () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-10, 0, 10), new THREE.Vector3(-5, 5, 5), new THREE.Vector3(0, 0, 0), new THREE.Vector3(5, -5, 5), new THREE.Vector3(10, 0, 10)]), 40, 0.4, 8, false)],
  ['Tube catmull closed', 20, [2, 30, 0.7, 6, 1], () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-10, 0, 10), new THREE.Vector3(-5, 5, 5), new THREE.Vector3(0, 0, 0), new THREE.Vector3(5, -5, 5), new THREE.Vector3(10, 0, 10)]), 30, 0.7, 6, true)],
]

function rawGeometry(positions, indices) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  if (indices) g.setIndex(indices)
  return g
}
const edgeVerts = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1]
const rawEdgeCase = (name, indices, threshold = 1) => [name, 18, [threshold, 5, indices.length, ...edgeVerts, ...indices], () => new THREE.EdgesGeometry(rawGeometry(edgeVerts, indices), threshold)]
const rawEdgeCases = [
  rawEdgeCase('Edges singularity', [1, 1, 1]),
  rawEdgeCase('Edges needle', [0, 0, 1]),
  rawEdgeCase('Edges single triangle', [0, 1, 2]),
  rawEdgeCase('Edges two flat triangles', [0, 1, 2, 0, 2, 3]),
  rawEdgeCase('Edges two flat inverted', [0, 1, 2, 0, 3, 2]),
  rawEdgeCase('Edges two non-coplanar', [0, 1, 2, 0, 4, 2]),
  rawEdgeCase('Edges coplanar first', [0, 2, 3, 0, 1, 2, 0, 4, 2]),
  rawEdgeCase('Edges coplanar last', [0, 1, 2, 0, 4, 2, 0, 2, 3]),
  rawEdgeCase('Edges tetrahedron', [0, 1, 2, 0, 1, 4, 0, 4, 2, 1, 2, 4]),
  rawEdgeCase('Edges tetrahedron 30', [0, 1, 2, 0, 1, 4, 0, 4, 2, 1, 2, 4], 30),
]
const groupedPositions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]
const groupedIndices = [0, 1, 2, 0, 2, 3]
const groupedCase = ['Wireframe grouped', 19, [4, 6, 2, ...groupedPositions, ...groupedIndices, 0, 3, 0, 3, 3, 1],
  () => { const g = rawGeometry(groupedPositions, groupedIndices); g.addGroup(0, 3, 0); g.addGroup(3, 3, 1); return new THREE.WireframeGeometry(g) }]
// seeded non-default sweeps
let seed = 188
const rnd = () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 2 ** 32 }
const rf = (lo, hi) => lo + (hi - lo) * rnd()
const ri = (lo, hi) => Math.floor(rf(lo, hi + 1))
for (let k = 0; k < 6; k++) {
  { const a = [rf(0.1, 5), rf(0.1, 5), ri(1, 6), ri(1, 6)]
    cases.push(['Plane sweep ' + k, 1, a, () => new THREE.PlaneGeometry(...a)]) }
  { const a = [rf(0.2, 3), ri(3, 12), ri(2, 8), rf(0, 1), rf(0.5, 6), rf(0, 1), rf(0.5, 3)]
    cases.push(['Sphere sweep ' + k, 2, a, () => new THREE.SphereGeometry(...a)]) }
  { const a = [rf(0.2, 4), ri(3, 20), rf(-1, 2), rf(0.3, 6.28)]
    cases.push(['Circle sweep ' + k, 3, a, () => new THREE.CircleGeometry(...a)]) }
  { const inner = rf(0.1, 1); const a = [inner, inner + rf(0.2, 2), ri(3, 20), ri(1, 4), rf(-1, 2), rf(0.3, 6.28)]
    cases.push(['Ring sweep ' + k, 4, a, () => new THREE.RingGeometry(...a)]) }
  { const a = [rf(0, 2), rf(0, 2), rf(0.3, 4), ri(3, 16), ri(1, 5), ri(0, 1), rf(-1, 2), rf(0.3, 6.28)]
    cases.push(['Cylinder sweep ' + k, 5, a, () => new THREE.CylinderGeometry(a[0], a[1], a[2], a[3], a[4], a[5] !== 0, a[6], a[7])]) }
  { const a = [rf(0.2, 3), rf(0.3, 4), ri(3, 16), ri(1, 5), ri(0, 1), rf(-1, 2), rf(0.3, 6.28)]
    cases.push(['Cone sweep ' + k, 6, a, () => new THREE.ConeGeometry(a[0], a[1], a[2], a[3], a[4] !== 0, a[5], a[6])]) }
  { const a = [rf(0.2, 2), rf(0, 4), ri(1, 8), ri(3, 14), ri(1, 4)]
    cases.push(['Capsule sweep ' + k, 7, a, () => new THREE.CapsuleGeometry(...a)]) }
  { const radius = rf(0.5, 3); const a = [radius, rf(0.05, radius * 0.8), ri(3, 14), ri(3, 24), rf(0.5, 6.28), rf(-1, 2), rf(0.5, 6.28)]
    cases.push(['Torus sweep ' + k, 8, a, () => new THREE.TorusGeometry(...a)]) }
  { const a = [rf(0.5, 3), rf(0.05, 0.8), ri(8, 30), ri(3, 12), ri(1, 5), ri(1, 6)]
    cases.push(['TorusKnot sweep ' + k, 9, a, () => new THREE.TorusKnotGeometry(...a)]) }
  { const n = ri(2, 5); const pts = []; for (let i = 0; i < n; i++) pts.push(new THREE.Vector2(rf(0.1, 2), rf(-2, 2)))
    const a = [n, ...pts.flatMap(v => [v.x, v.y]), ri(1, 16), rf(-1, 2), rf(0.2, 6.28)]
    cases.push(['Lathe sweep ' + k, 10, a, () => new THREE.LatheGeometry(pts, a[1 + 2 * n], a[2 + 2 * n], a[3 + 2 * n])]) }
  for (const [name, id, make] of [['Tetrahedron', 12, THREE.TetrahedronGeometry], ['Octahedron', 13, THREE.OctahedronGeometry], ['Icosahedron', 14, THREE.IcosahedronGeometry], ['Dodecahedron', 15, THREE.DodecahedronGeometry]]) {
    if (k > 0) continue
    for (let d = 0; d < 3; d++) {
      const a = [rf(0.2, 3), d]
      cases.push([name + ' sweep ' + d, id, a, () => new make(...a)])
    }
  }
}

const defaultCases = [
  ['Plane', 1, () => new THREE.PlaneGeometry()],
  ['Sphere', 2, () => new THREE.SphereGeometry()],
  ['Circle', 3, () => new THREE.CircleGeometry()],
  ['Ring', 4, () => new THREE.RingGeometry()],
  ['Cylinder', 5, () => new THREE.CylinderGeometry()],
  ['Cone', 6, () => new THREE.ConeGeometry()],
  ['Capsule', 7, () => new THREE.CapsuleGeometry()],
  ['Torus', 8, () => new THREE.TorusGeometry()],
  ['TorusKnot', 9, () => new THREE.TorusKnotGeometry()],
  ['Lathe', 10, () => new THREE.LatheGeometry()],
  ['Polyhedron', 11, () => new THREE.PolyhedronGeometry()],
  ['Tetrahedron', 12, () => new THREE.TetrahedronGeometry()],
  ['Octahedron', 13, () => new THREE.OctahedronGeometry()],
  ['Icosahedron', 14, () => new THREE.IcosahedronGeometry()],
  ['Dodecahedron', 15, () => new THREE.DodecahedronGeometry()],
  ['Edges', 16, () => new THREE.EdgesGeometry()],
  ['Wireframe', 17, () => new THREE.WireframeGeometry()],
  ['Tube', 18, () => new THREE.TubeGeometry()],
]

const fromJsonCases = [
  ['Plane', 1, () => THREE.PlaneGeometry.fromJSON({ width: 2.5, height: 3.5, widthSegments: 4, heightSegments: 5 })],
  ['Sphere', 2, () => THREE.SphereGeometry.fromJSON({ radius: 2.25, widthSegments: 7, heightSegments: 5, phiStart: 0.3, phiLength: 4.2, thetaStart: 0.4, thetaLength: 2.1 })],
  ['Circle', 3, () => THREE.CircleGeometry.fromJSON({ radius: 2.5, segments: 9, thetaStart: 0.7, thetaLength: 3.6 })],
  ['Ring', 4, () => THREE.RingGeometry.fromJSON({ innerRadius: 1.2, outerRadius: 3.4, thetaSegments: 11, phiSegments: 3, thetaStart: 0.4, thetaLength: 4.4 })],
  ['Cylinder', 5, () => THREE.CylinderGeometry.fromJSON({ radiusTop: 1.4, radiusBottom: 0.7, height: 2.6, radialSegments: 9, heightSegments: 4, openEnded: false, thetaStart: 0.3, thetaLength: 4.1 })],
  ['Cone', 6, () => THREE.ConeGeometry.fromJSON({ radius: 1.7, height: 2.4, radialSegments: 11, heightSegments: 3, openEnded: false, thetaStart: 0.5, thetaLength: 4.0 })],
  ['Capsule', 7, () => THREE.CapsuleGeometry.fromJSON({ radius: 0.7, height: 2.4, capSegments: 5, radialSegments: 12, heightSegments: 3 })],
  ['Torus', 8, () => THREE.TorusGeometry.fromJSON({ radius: 2.2, tube: 0.55, radialSegments: 9, tubularSegments: 21, arc: 4.5, thetaStart: 0.4, thetaLength: 5.1 })],
  ['TorusKnot', 9, () => THREE.TorusKnotGeometry.fromJSON({ radius: 1.6, tube: 0.3, tubularSegments: 30, radialSegments: 10, p: 3, q: 5 })],
  ['Lathe', 10, () => THREE.LatheGeometry.fromJSON({ points: [new THREE.Vector2(1, -1), new THREE.Vector2(2, -0.5), new THREE.Vector2(1.5, 0.5), new THREE.Vector2(0.5, 1.5)], segments: 9, phiStart: 0.4, phiLength: 4.5 })],
  ['Polyhedron', 11, () => THREE.PolyhedronGeometry.fromJSON({ vertices: octaV, indices: octaI, radius: 1.3, detail: 2 })],
  ['Tetrahedron', 12, () => THREE.TetrahedronGeometry.fromJSON({ radius: 1.7, detail: 2 })],
  ['Octahedron', 13, () => THREE.OctahedronGeometry.fromJSON({ radius: 2.1, detail: 1 })],
  ['Icosahedron', 14, () => THREE.IcosahedronGeometry.fromJSON({ radius: 1.4, detail: 2 })],
  ['Dodecahedron', 15, () => THREE.DodecahedronGeometry.fromJSON({ radius: 1.4, detail: 1 })],
]

let count = 0
function run(label, fn) {
  try { fn() } catch (err) { console.error('FAIL', label, err.message); process.exit(1) }
  count++
}

for (const [name, id, args, make] of cases.concat(rawEdgeCases).concat([groupedCase])) run(name, () => compare(name, dump(id, args), make()))
for (const [name, id, make] of defaultCases) run(name + ' defaults', () => compare(name + ' defaults', defaults(id), make()))
for (const [name, id, make] of fromJsonCases) run(name + ' fromJSON', () => compare(name + ' fromJSON', fromJson(id), make()))

// parameters
const flatParams = p => {
  if (Array.isArray(p.vertices)) return [p.vertices.length, p.indices.length, ...p.vertices, ...p.indices, p.radius, p.detail]
  if (Array.isArray(p.points)) return [p.points.length, ...p.points.flatMap(v => [v.x, v.y]), p.segments, p.phiStart, p.phiLength]
  if (p.path) return [{ QuadraticBezierCurve3: 1, LineCurve3: 2, CatmullRomCurve3: 3 }[p.path.type], p.tubularSegments, p.radius, p.radialSegments, p.closed ? 1 : 0]
  return Object.entries(p).map(([, v]) => typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'object' && v !== null ? v.id : v)
}
const paramCases = [
  ['Plane', 1, [2.5, 3.5, 4, 5], new THREE.PlaneGeometry(2.5, 3.5, 4, 5).parameters],
  ['Sphere', 2, [2.25, 7, 5, 0.3, 4.2, 0.4, 2.1], new THREE.SphereGeometry(2.25, 7, 5, 0.3, 4.2, 0.4, 2.1).parameters],
  ['Circle', 3, [2.5, 9, 0.7, 3.6], new THREE.CircleGeometry(2.5, 9, 0.7, 3.6).parameters],
  ['Ring', 4, [1.2, 3.4, 11, 3, 0.4, 4.4], new THREE.RingGeometry(1.2, 3.4, 11, 3, 0.4, 4.4).parameters],
  ['Cylinder', 5, [1.4, 0.7, 2.6, 9, 4, 0, 0.3, 4.1], new THREE.CylinderGeometry(1.4, 0.7, 2.6, 9, 4, false, 0.3, 4.1).parameters],
  ['Capsule', 7, [0.7, 2.4, 5, 12, 3], new THREE.CapsuleGeometry(0.7, 2.4, 5, 12, 3).parameters],
  ['Torus', 8, [2.2, 0.55, 9, 21, 4.5, 0.4, 5.1], new THREE.TorusGeometry(2.2, 0.55, 9, 21, 4.5, 0.4, 5.1).parameters],
  ['TorusKnot', 9, [1.6, 0.3, 30, 10, 3, 5], new THREE.TorusKnotGeometry(1.6, 0.3, 30, 10, 3, 5).parameters],
  ['Lathe', 10, [4, 1, -1, 2, -0.5, 1.5, 0.5, 0.5, 1.5, 9, 0.4, 4.5], new THREE.LatheGeometry([new THREE.Vector2(1, -1), new THREE.Vector2(2, -0.5), new THREE.Vector2(1.5, 0.5), new THREE.Vector2(0.5, 1.5)], 9, 0.4, 4.5).parameters],
  ['Polyhedron', 11, polyArgs(octaV, octaI, 1.3, 2), new THREE.PolyhedronGeometry(octaV, octaI, 1.3, 2).parameters],
  ['Edges', 16, [30, 5, 1, 1, 1, 8, 2, 0, 0, PI * 2], (() => { const base = new THREE.CylinderGeometry(1, 1, 1, 8, 2); const e = new THREE.EdgesGeometry(base, 30); return { thresholdAngle: e.parameters.thresholdAngle, geometry: e.parameters.geometry === base ? { id: 1 } : { id: 0 } } })()],
  ['Wireframe', 17, [2, 1, 6, 4, 0, PI * 2, 0, PI], (() => { const base = new THREE.SphereGeometry(1, 6, 4); const w = new THREE.WireframeGeometry(base); return { geometry: w.parameters.geometry === base ? { id: 1 } : { id: 0 } } })()],
  ['Tube', 20, [1, 16, 0.5, 6, 0], new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)), 16, 0.5, 6, false).parameters],
]
for (const [name, id, args, ref] of paramCases) {
  run(name + ' parameters', () => {
    const { n, out } = paramsOf(id, args)
    const expected = flatParams(ref)
    assert.ok(n >= expected.length, name + ' parameters too short: ' + n + ' < ' + expected.length)
    for (let i = 0; i < expected.length; i++) {
      if (name === 'Edges' && i === 1) assert.equal(out[i], expected[i], 'Edges parameters geometry identity')
      else if (name === 'Wireframe' && i === 0) assert.equal(out[i], expected[i], 'Wireframe parameters geometry identity')
      else close(out[i], expected[i], `${name} parameter[${i}]`)
    }
  })
}

// Tube tangents, normals and binormals
for (const [name, args] of [
  ['Tube frames quadratic', [0, 20, 2, 5, 1]],
  ['Tube frames line', [1, 16, 0.5, 6, 0]],
  ['Tube frames catmull', [2, 30, 0.7, 6, 1]],
]) {
  run(name, () => {
    const got = tubeFrames(args)
    const kind = args[0]
    const path = kind === 0 ? new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(-1, 1, 0), new THREE.Vector3(1, 1, 0))
      : kind === 1 ? new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0))
      : new THREE.CatmullRomCurve3([new THREE.Vector3(-10, 0, 10), new THREE.Vector3(-5, 5, 5), new THREE.Vector3(0, 0, 0), new THREE.Vector3(5, -5, 5), new THREE.Vector3(10, 0, 10)])
    const g = new THREE.TubeGeometry(path, args[1], args[2], args[3], args[4] !== 0)
    for (const key of ['tangents', 'normals', 'binormals']) {
      assert.equal(got[key].length, g[key].length, `${name} ${key} length`)
      for (let i = 0; i < got[key].length; i++) {
        close(got[key][i][0], g[key][i].x, `${name} ${key}[${i}].x`)
        close(got[key][i][1], g[key][i].y, `${name} ${key}[${i}].y`)
        close(got[key][i][2], g[key][i].z, `${name} ${key}[${i}].z`)
      }
    }
  })
}

// AC-5: building a 256 x 256 sphere is not slower than r188.
const WS = 256
e.buildSphere(32, 32)
new THREE.SphereGeometry(1, 32, 32)
const bloodTimes = [], refTimes = []
for (let pair = 0; pair < 7; pair++) {
  let t = process.hrtime.bigint()
  for (let i = 0; i < 3; i++) e.buildSphere(WS, WS)
  bloodTimes.push(Number(process.hrtime.bigint() - t) / 1e6 / 3)
  t = process.hrtime.bigint()
  for (let i = 0; i < 3; i++) new THREE.SphereGeometry(1, WS, WS)
  refTimes.push(Number(process.hrtime.bigint() - t) / 1e6 / 3)
}
const median = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const bloodMs = median(bloodTimes), refMs = median(refTimes)
assert.ok(bloodMs <= refMs, `256x256 sphere: blood ${bloodMs.toFixed(2)} ms slower than r188 ${refMs.toFixed(2)} ms`)
console.log(`256x256 sphere: blood ${bloodMs.toFixed(2)} ms, r188 ${refMs.toFixed(2)} ms, ${(refMs / bloodMs).toFixed(1)}x faster`)

// ---- shape JSON and r188 loader round trip ----
function readText(n) {
  const view = new Float64Array(e.memory.buffer, outPtr, n)
  const len = view[0]
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) bytes[i] = view[i + 1]
  return new TextDecoder().decode(bytes)
}
function bloodJSON(id, args) {
  new Float64Array(e.memory.buffer, argPtr, ARGS).set(args)
  const n = e.toJSON(id, argPtr, args.length, outPtr, OUT)
  assert(n >= 0, 'toJSON overflow for shape ' + id)
  return readText(n)
}
function bloodJSONDefaults(id) {
  const n = e.toJSONDefaults(id, outPtr, OUT)
  assert(n >= 0, 'toJSONDefaults overflow for shape ' + id)
  return readText(n)
}
function bloodJSONTransformed(id, args) {
  new Float64Array(e.memory.buffer, argPtr, ARGS).set(args)
  const n = e.toJSONTransformed(id, argPtr, args.length, outPtr, OUT)
  assert(n >= 0, 'toJSONTransformed overflow for shape ' + id)
  return readText(n)
}
function normalizeJSON(v) {
  if (Array.isArray(v)) return v.map(normalizeJSON)
  if (v && typeof v === 'object') {
    const out = {}
    for (const k of Object.keys(v)) out[k] = k === 'uuid' ? 'UUID' : normalizeJSON(v[k])
    return out
  }
  return v
}
function compareJSON(actual, expected, label) {
  if (typeof expected === 'number' && typeof actual === 'number') {
    close(actual, expected, label)
  } else if (expected && typeof expected === 'object') {
    assert(actual && typeof actual === 'object', label + ' expected object')
    assert.equal(Array.isArray(actual), Array.isArray(expected), label + ' array shape')
    const ak = Object.keys(actual).sort(), ek = Object.keys(expected).sort()
    assert.deepEqual(ak, ek, label + ' keys')
    if (Array.isArray(expected)) for (let i = 0; i < expected.length; i++) compareJSON(actual[i], expected[i], `${label}[${i}]`)
    else for (const k of ek) compareJSON(actual[k], expected[k], `${label}.${k}`)
  } else {
    assert.equal(actual, expected, label)
  }
}
function compareLoaded(name, loaded, ref) {
  assert.ok(loaded, name + ' reloaded geometry')
  for (const key of ['position', 'normal', 'uv']) {
    const a = loaded.getAttribute(key), b = ref.getAttribute(key)
    if (!b) { assert.equal(a, undefined, `${name} loaded ${key} unexpected`); continue }
    assert.ok(a, `${name} loaded ${key} missing`)
    assert.equal(a.itemSize, b.itemSize, `${name} loaded ${key} itemSize`)
    assert.equal(a.array.constructor.name, b.array.constructor.name, `${name} loaded ${key} type`)
    assert.equal(a.array.length, b.array.length, `${name} loaded ${key} length`)
    for (let i = 0; i < b.array.length; i++) close(a.array[i], b.array[i], `${name} loaded ${key}[${i}]`)
  }
  const ai = loaded.getIndex(), bi = ref.getIndex()
  if (!bi) assert.equal(ai, null, `${name} loaded index unexpected`)
  else {
    assert.ok(ai, `${name} loaded index missing`)
    assert.equal(ai.array.constructor.name, bi.array.constructor.name, `${name} loaded index type`)
    assert.equal(ai.array.length, bi.array.length, `${name} loaded index length`)
    for (let i = 0; i < bi.array.length; i++) assert.equal(ai.array[i], bi.array[i], `${name} loaded index[${i}]`)
  }
  assert.equal(loaded.groups.length, ref.groups.length, `${name} loaded groups`)
  for (let i = 0; i < ref.groups.length; i++) {
    assert.equal(loaded.groups[i].start, ref.groups[i].start, `${name} loaded group start`)
    assert.equal(loaded.groups[i].count, ref.groups[i].count, `${name} loaded group count`)
    assert.equal(loaded.groups[i].materialIndex, ref.groups[i].materialIndex, `${name} loaded group material`)
  }
}
function objectLoaderFor(parsed) {
  if (parsed.type === 'BufferGeometry') return true
  const G = THREE[parsed.type]
  return !!(G && typeof G.fromJSON === 'function')
}
const jsonCases = [
  ['Plane JSON', 1, [2.5, 3.5, 4, 5], () => new THREE.PlaneGeometry(2.5, 3.5, 4, 5)],
  ['Sphere JSON', 2, [2.25, 7, 5, 0.3, 4.2, 0.4, 2.1], () => new THREE.SphereGeometry(2.25, 7, 5, 0.3, 4.2, 0.4, 2.1)],
  ['Circle JSON', 3, [2.5, 9, 0.7, 3.6], () => new THREE.CircleGeometry(2.5, 9, 0.7, 3.6)],
  ['Ring JSON', 4, [1.2, 3.4, 11, 3, 0.4, 4.4], () => new THREE.RingGeometry(1.2, 3.4, 11, 3, 0.4, 4.4)],
  ['Cylinder JSON', 5, [1.4, 0.7, 2.6, 9, 4, 1, 0.3, 4.1], () => new THREE.CylinderGeometry(1.4, 0.7, 2.6, 9, 4, true, 0.3, 4.1)],
  ['Cone JSON', 6, [1.7, 2.4, 11, 3, 0, 0.5, 4.0], () => new THREE.ConeGeometry(1.7, 2.4, 11, 3, false, 0.5, 4.0)],
  ['Capsule JSON', 7, [0.7, 2.4, 5, 12, 3], () => new THREE.CapsuleGeometry(0.7, 2.4, 5, 12, 3)],
  ['Torus JSON', 8, [2.2, 0.55, 9, 21, 4.5, 0.4, 5.1], () => new THREE.TorusGeometry(2.2, 0.55, 9, 21, 4.5, 0.4, 5.1)],
  ['TorusKnot JSON', 9, [1.6, 0.3, 30, 10, 3, 5], () => new THREE.TorusKnotGeometry(1.6, 0.3, 30, 10, 3, 5)],
  ['Lathe JSON', 10, [3, 0, -0.5, 0.5, 0, 0, 0.5, 6, 0.2, 10], () => new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 0.5)], 6, 0.2, 10)],
  ['Polyhedron JSON', 11, polyArgs(octaV, octaI, 1.3, 2), () => new THREE.PolyhedronGeometry(octaV, octaI, 1.3, 2)],
  ['Tetrahedron JSON', 12, [1.7, 2], () => new THREE.TetrahedronGeometry(1.7, 2)],
  ['Octahedron JSON', 13, [2.1, 1], () => new THREE.OctahedronGeometry(2.1, 1)],
  ['Icosahedron JSON', 14, [1.4, 2], () => new THREE.IcosahedronGeometry(1.4, 2)],
  ['Dodecahedron JSON', 15, [1.4, 1], () => new THREE.DodecahedronGeometry(1.4, 1)],
  ['Edges JSON', 16, [30, 5, 1, 1, 1, 8, 2, 0, 0, PI * 2], () => new THREE.EdgesGeometry(new THREE.CylinderGeometry(1, 1, 1, 8, 2), 30)],
  ['Wireframe JSON', 17, [2, 1, 6, 4, 0, PI * 2, 0, PI], () => new THREE.WireframeGeometry(new THREE.SphereGeometry(1, 6, 4))],
  ['Tube quadratic JSON', 20, [0, 20, 2.0, 5.0, 1], () => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(-1, 1, 0), new THREE.Vector3(1, 1, 0)), 20, 2.0, 5.0, true)],
  ['Tube line JSON', 20, [1, 16, 0.5, 6, 0], () => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)), 16, 0.5, 6, false)],
  ['Tube catmull JSON', 20, [2, 30, 0.7, 6, 1], () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-10, 0, 10), new THREE.Vector3(-5, 5, 5), new THREE.Vector3(0, 0, 0), new THREE.Vector3(5, -5, 5), new THREE.Vector3(10, 0, 10)]), 30, 0.7, 6, true)],
]
for (const [name, id, args, make] of jsonCases) {
  run(name, () => {
    const parsed = JSON.parse(bloodJSON(id, args))
    const ref = make()
    const refJson = JSON.parse(JSON.stringify(ref.toJSON()))
    compareJSON(normalizeJSON(parsed), normalizeJSON(refJson), name + ' json')
    if (objectLoaderFor(parsed)) {
      const loaded = new THREE.ObjectLoader().parseGeometries([parsed], {})[parsed.uuid]
      compareLoaded(name, loaded, ref)
      compareJSON(normalizeJSON(loaded.toJSON()), normalizeJSON(refJson), name + ' reloaded json')
    }
  })
}
for (const [name, id] of [['Edges default JSON', 16], ['Wireframe default JSON', 17]]) {
  run(name, () => {
    const parsed = JSON.parse(bloodJSONDefaults(id))
    const ref = (id === 16 ? new THREE.EdgesGeometry() : new THREE.WireframeGeometry()).toJSON()
    compareJSON(normalizeJSON(parsed), normalizeJSON(JSON.parse(JSON.stringify(ref))), name)
  })
}
for (const [name, id, args, make] of [
  ['Plane transformed JSON', 1, [8, 4, 2, 3], () => new THREE.PlaneGeometry(8, 4, 2, 3)],
  ['Sphere transformed JSON', 2, [1.5, 7, 5, 0, PI * 2, 0, PI], () => new THREE.SphereGeometry(1.5, 7, 5)],
  ['Lathe transformed JSON', 10, [3, 0, -0.5, 0.5, 0, 0, 0.5, 6, 0.2, 2], () => new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 0.5)], 6, 0.2, 2)],
  ['Tube transformed JSON', 20, [1, 16, 0.5, 6, 0], () => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)), 16, 0.5, 6, false)],
]) {
  run(name, () => {
    const parsed = JSON.parse(bloodJSONTransformed(id, args))
    const ref = make()
    ref.translate(1, 2, 3)
    assert.equal(parsed.type, 'BufferGeometry', name + ' type')
    const refJson = JSON.parse(JSON.stringify(ref.toJSON()))
    compareJSON(normalizeJSON(parsed), normalizeJSON(refJson), name)
    const loaded = new THREE.ObjectLoader().parseGeometries([parsed], {})[parsed.uuid]
    compareLoaded(name, loaded, ref)
  })
}

// ---- dispose frees generated buffers; shared attributes survive until the last geometry ----
run('shape dispose cycles', () => {
  e.cycles(2)
  const base = e.memory.buffer.byteLength
  e.cycles(100)
  assert.equal(e.memory.buffer.byteLength, base, 'shape dispose cycles leaked memory')
})
run('shared attributes survive dispose', () => {
  const n = e.sharedDispose(outPtr, OUT)
  assert.equal(n, 6)
  const out = new Float64Array(e.memory.buffer, outPtr, n)
  const ref = new THREE.SphereGeometry(1, 5, 4)
  const pos = ref.getAttribute('position'), idx = ref.getIndex()
  assert.equal(out[0], pos.count, 'shared position count')
  close(out[1], pos.getX(0), 'shared x'); close(out[2], pos.getY(0), 'shared y'); close(out[3], pos.getZ(0), 'shared z')
  assert.equal(out[4], idx.count, 'shared index count')
  assert.equal(out[5], idx.getX(2), 'shared index value')
})

// ---- round 2: external attribute disposal, plain copy, duplicate and derived source retention ----
run('dispose generated attribute keeps geometry data', () => {
  const n = e.disposeGeneratedAttribute(outPtr, OUT)
  const out = new Float64Array(e.memory.buffer, outPtr, n)
  const ref = new THREE.SphereGeometry(1, 4, 2)
  const pos = ref.getAttribute('position'), idx = ref.getIndex()
  assert.equal(out[0], pos.count, 'position count after dispose')
  close(out[1], pos.getX(0), 'position x'); close(out[2], pos.getY(0), 'position y'); close(out[3], pos.getZ(0), 'position z')
  assert.equal(out[4], idx.count, 'index count after dispose')
  assert.equal(out[5], idx.getX(0), 'index[0] after dispose')
  assert.equal(out[6], idx.getX(1), 'index[1] after dispose')
  assert.equal(out[7], idx.getX(2), 'index[2] after dispose')
})
run('plain copy from plane JSON', () => {
  const n = e.plainCopyJSON(outPtr, OUT)
  assert(n >= 0, 'plainCopyJSON overflow')
  const parsed = JSON.parse(readText(n))
  const refBase = new THREE.PlaneGeometry(8, 4, 2, 3)
  const refPlain = new THREE.BufferGeometry().copy(refBase)
  const refJson = JSON.parse(JSON.stringify(refPlain.toJSON()))
  assert.equal(parsed.type, 'BufferGeometry', 'plain copy type')
  assert.equal(parsed.width, undefined, 'plain copy has no plane width')
  assert.ok(parsed.data, 'plain copy data')
  compareJSON(normalizeJSON(parsed), normalizeJSON(refJson), 'plain copy JSON')
  const loaded = new THREE.ObjectLoader().parseGeometries([parsed], {})[parsed.uuid]
  compareLoaded('plain copy JSON', loaded, refPlain)
})
for (const [name, id, args, make] of [
  ['Plane duplicate JSON', 1, [2.5, 3.5, 4, 5], () => new THREE.PlaneGeometry(2.5, 3.5, 4, 5)],
  ['Lathe duplicate JSON', 10, [3, 0, -0.5, 0.5, 0, 0, 0.5, 6, 0.2, 2], () => new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 0.5)], 6, 0.2, 2)],
  ['Tube duplicate JSON', 20, [1, 16, 0.5, 6, 0], () => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)), 16, 0.5, 6, false)],
]) {
  run(name, () => {
    new Float64Array(e.memory.buffer, argPtr, ARGS).set(args)
    const n = e.duplicateJSON(id, argPtr, args.length, outPtr, OUT)
    assert(n >= 0, 'duplicateJSON overflow')
    const parsed = JSON.parse(readText(n))
    const ref = make().clone()
    const refJson = JSON.parse(JSON.stringify(ref.toJSON()))
    compareJSON(normalizeJSON(parsed), normalizeJSON(refJson), name)
    const loaded = new THREE.ObjectLoader().parseGeometries([parsed], {})[parsed.uuid]
    compareLoaded(name, loaded, ref)
  })
}
for (const [name, kind, args, make] of [
  ['Edges JSON after source dispose', 0, [1, 4, 2, 0, PI * 2, 0, PI], () => new THREE.EdgesGeometry(new THREE.SphereGeometry(1, 4, 2), 30)],
  ['Wireframe JSON after source dispose', 1, [1, 4, 2, 0, PI * 2, 0, PI], () => new THREE.WireframeGeometry(new THREE.SphereGeometry(1, 4, 2))],
]) {
  run(name, () => {
    new Float64Array(e.memory.buffer, argPtr, ARGS).set(args)
    const n = e.derivedSourceDisposeJSON(kind, 2, argPtr, args.length, outPtr, OUT)
    assert(n >= 0, 'derivedSourceDisposeJSON overflow')
    const parsed = JSON.parse(readText(n))
    const refJson = JSON.parse(JSON.stringify(make().toJSON()))
    compareJSON(normalizeJSON(parsed), normalizeJSON(refJson), name)
  })
}

run('cross-type copy into a shape exports BufferGeometry', () => {
  const n = e.crossCopyJSON(outPtr, OUT)
  assert(n >= 0, 'crossCopyJSON overflow')
  const parsed = JSON.parse(readText(n))
  assert.equal(parsed.type, 'BufferGeometry', 'cross copy type')
  assert.equal(parsed.width, undefined, 'cross copy has no stale plane width')
  assert.ok(parsed.data, 'cross copy data')
  const ref = new THREE.SphereGeometry(2, 7, 5)
  const loaded = new THREE.ObjectLoader().parseGeometries([parsed], {})[parsed.uuid]
  compareLoaded('cross copy reloaded', loaded, ref)
})
for (const [name, kind] of [['plane', 0], ['box', 1]]) {
  run(name + ' two-copy exports the copied buffers', () => {
    const n = e.twoCopyJSON(kind, outPtr, OUT)
    assert(n >= 0, 'twoCopyJSON overflow')
    const parsed = JSON.parse(readText(n))
    const ref = new THREE.BufferGeometry().copy(new THREE.SphereGeometry(2, 7, 5))
    assert.equal(parsed.type, 'BufferGeometry', name + ' two-copy type')
    assert.equal(parsed.width, undefined, name + ' two-copy has no stale width')
    assert.equal(parsed.widthSegments, undefined, name + ' two-copy has no stale segments')
    assert.ok(parsed.data, name + ' two-copy data')
    compareJSON(normalizeJSON(parsed), normalizeJSON(JSON.parse(JSON.stringify(ref.toJSON()))), name + ' two-copy JSON')
    const loaded = new THREE.ObjectLoader().parseGeometries([parsed], {})[parsed.uuid]
    compareLoaded(name + ' two-copy reloaded', loaded, ref)
  })
}
{
  const engine = await freshEngine()
  assert.throws(() => engine.sourceDisposeHandle(), /ThreeBlood: the app used a disposed object/, 'a disposed source handle traps while its outline stays serializable')
}
for (const [name, kind] of [['Edges', 0], ['Wireframe', 1]]) {
  const engine = await freshEngine()
  assert.throws(() => engine.savedParamsTrap(kind), /ThreeBlood: the app used a disposed object/, name + ' parameters() returns the public source handle, which traps after disposal; the outline still serializes')
}
for (const [name, kind] of [['Edges', 0], ['Wireframe', 1]]) {
  run(name + ' outline copy cycle exports baked buffers and frees memory', () => {
    const n = e.outlineCycle(kind, outPtr, OUT)
    assert(n >= 0, name + ' outlineCycle overflow or live geometry bytes leaked')
    const parsed = JSON.parse(readText(n))
    const base = kind === 0 ? new THREE.SphereGeometry(1, 4, 2) : new THREE.SphereGeometry(1, 4, 3)
    const a = kind === 0 ? new THREE.EdgesGeometry(base, 30) : new THREE.WireframeGeometry(base)
    const b = kind === 0 ? new THREE.EdgesGeometry(a, 30) : new THREE.WireframeGeometry(a)
    const ref = new THREE.BufferGeometry().copy(b)
    assert.equal(parsed.type, 'BufferGeometry', name + ' outline cycle type')
    assert.ok(parsed.data, name + ' outline cycle data')
    compareJSON(normalizeJSON(parsed), normalizeJSON(JSON.parse(JSON.stringify(ref.toJSON()))), name + ' outline cycle JSON')
    const loaded = new THREE.ObjectLoader().parseGeometries([parsed], {})[parsed.uuid]
    compareLoaded(name + ' outline cycle loaded', loaded, ref)
  })
}
run('derived source dispose releases GPU buffers', () => {
  const frameCap = 4096
  const framePtr = e.blood_alloc(frameCap * 4, 16)
  assert(framePtr, 'frame allocation')
  try {
    assert.equal(e.sourceDisposeGPU(framePtr, frameCap), 7, 'source dispose frees GPU buffers, outline JSON stays readable, draw allocated')
  } finally { e.blood_free(framePtr, frameCap * 4) }
})

// ---- every shape draws the same picture as r188 ----
{
  const cwd = mkdtempSync(tmpdir() + '/shapes-draw-')
  try {
    mkdirSync(cwd + '/app')
    writeFileSync(cwd + '/app/package.blood', readFileSync('examples/cube/package.blood', 'utf8').replaceAll('cube', 'shapesdraw'))
    writeFileSync(cwd + '/app/main.blood', `namespace shapesdraw
pub fn root() {}
pub struct App { renderer: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D }
fn add(scene: three.Object3D, geometry: three.BufferGeometry, color: u32, x: f64, y: f64) {
    let mesh = three.Mesh.new(geometry, three.MeshBasicMaterial.new(.{ color }))
    mesh.position.x = x
    mesh.position.y = y
    scene.add(mesh)
}
pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    renderer.setClearColor(0x101820, 1.0)
    let camera = three.PerspectiveCamera.new(45.0, width / height, 0.1, 1000.0)
    camera.position.z = 14.0
    let scene = three.Scene.new()
    add(scene, three.BoxGeometry.new(1.3, 1.3, 1.3), 0xcc3311, -3.9, 4.6)
    add(scene, three.PlaneGeometry.new(1.5, 1.3, 3.0, 2.0), 0x33aa55, -1.3, 4.6)
    add(scene, three.SphereGeometry.new(0.8, 16.0, 12.0), 0x3355cc, 1.3, 4.6)
    add(scene, three.CircleGeometry.new(0.8, 20.0), 0xddbb22, 3.9, 4.6)
    add(scene, three.RingGeometry.new(0.35, 0.8, 20.0, 2.0), 0xaa33cc, -3.9, 2.3)
    add(scene, three.CylinderGeometry.new(0.55, 0.55, 1.4, 12.0, 1.0), 0x33ccaa, -1.3, 2.3)
    add(scene, three.ConeGeometry.new(0.65, 1.4, 12.0, 1.0), 0xee6633, 1.3, 2.3)
    add(scene, three.CapsuleGeometry.new(0.45, 0.9, 4.0, 10.0), 0x88dd44, 3.9, 2.3)
    add(scene, three.TorusGeometry.new(0.6, 0.22, 10.0, 20.0), 0x4488ee, -3.9, 0.0)
    add(scene, three.TorusKnotGeometry.new(0.5, 0.17, 48.0, 8.0, 2.0, 3.0), 0xee4488, -1.3, 0.0)
    let lathePoints = Vec.new<three.Vector2>()
    lathePoints.push(three.Vector2 { x: 0.0, y: -0.65 })
    lathePoints.push(three.Vector2 { x: 0.45, y: -0.25 })
    lathePoints.push(three.Vector2 { x: 0.3, y: 0.25 })
    lathePoints.push(three.Vector2 { x: 0.0, y: 0.65 })
    add(scene, three.LatheGeometry.new(lathePoints, 12.0, 0.0, 6.283185307179586), 0xdddddd, 1.3, 0.0)
    let verts = Vec.new<f64>()
    for x in [1.0f64, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, -1.0] { verts.push(x) }
    let ids = Vec.new<u32>()
    for x in [0u32, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2] { ids.push(x) }
    add(scene, three.PolyhedronGeometry.new(verts, ids, 0.8, 0.0), 0x55ccdd, 3.9, 0.0)
    add(scene, three.TetrahedronGeometry.new(0.8, 0.0), 0xffaa33, -3.9, -2.3)
    add(scene, three.OctahedronGeometry.new(0.8, 0.0), 0x66ee99, -1.3, -2.3)
    add(scene, three.IcosahedronGeometry.new(0.8, 0.0), 0xcc66ff, 1.3, -2.3)
    add(scene, three.DodecahedronGeometry.new(0.8, 0.0), 0xffee66, 3.9, -2.3)
    add(scene, three.EdgesGeometry.new(three.CylinderGeometry.new(0.6, 0.6, 1.3, 8.0, 1.0), 30.0), 0xff5555, -3.9, -4.6)
    add(scene, three.WireframeGeometry.new(three.SphereGeometry.new(0.75, 6.0, 4.0)), 0x55ff55, -1.3, -4.6)
    add(scene, three.TubeGeometry.new(three.QuadraticBezierCurve3.new(three.Vector3.new(-0.6, -0.5, 0.0), three.Vector3.new(-0.6, 0.6, 0.5), three.Vector3.new(0.6, 0.6, 0.0)), 16.0, 0.28, 6.0, false), 0x5555ff, 1.3, -4.6)
    add(scene, three.EdgesGeometry.new(three.BoxGeometry.new(0.9, 0.9, 0.9), 1.0), 0xffffff, 3.9, -4.6)
    App { renderer, scene, camera }
}
pub fn animate(mut app: App, time: f64) { app.renderer.render(app.scene, app.camera) }
pub fn resize(mut app: App, width: f64, height: f64) {}
`)
    execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })
    const picture = async page => (await page.screenshot()).toString('base64')
    const queue = () => {
      const request = GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); window.queue = device.queue; return device }
    }
    await browser(cwd + '/dist', async page => {
      await ready(page)
      await page.evaluate(async () => { await window.tick(0); await window.queue.onSubmittedWorkDone() })
      const shot = await picture(page)
      await browser('node_modules/three/build', async three => {
        await three.setViewportSize(page.viewportSize())
        await three.evaluate(queue)
        await three.evaluate(async () => {
          const T = await import('/three.webgpu.js')
          document.body.style.margin = 0
          const renderer = new T.WebGPURenderer()
          renderer.setSize(innerWidth, innerHeight)
          renderer.setClearColor(0x101820, 1)
          await renderer.init()
          renderer.domElement.style.display = 'block'
          document.body.append(renderer.domElement)
          const scene = new T.Scene(), camera = new T.PerspectiveCamera(45, innerWidth / innerHeight, .1, 1000)
          camera.position.z = 14
          const add = (geometry, color, x, y) => { const m = new T.Mesh(geometry, new T.MeshBasicMaterial({ color })); m.position.set(x, y, 0); scene.add(m) }
          add(new T.BoxGeometry(1.3, 1.3, 1.3), 0xcc3311, -3.9, 4.6)
          add(new T.PlaneGeometry(1.5, 1.3, 3, 2), 0x33aa55, -1.3, 4.6)
          add(new T.SphereGeometry(0.8, 16, 12), 0x3355cc, 1.3, 4.6)
          add(new T.CircleGeometry(0.8, 20), 0xddbb22, 3.9, 4.6)
          add(new T.RingGeometry(0.35, 0.8, 20, 2), 0xaa33cc, -3.9, 2.3)
          add(new T.CylinderGeometry(0.55, 0.55, 1.4, 12, 1), 0x33ccaa, -1.3, 2.3)
          add(new T.ConeGeometry(0.65, 1.4, 12, 1), 0xee6633, 1.3, 2.3)
          add(new T.CapsuleGeometry(0.45, 0.9, 4, 10), 0x88dd44, 3.9, 2.3)
          add(new T.TorusGeometry(0.6, 0.22, 10, 20), 0x4488ee, -3.9, 0)
          add(new T.TorusKnotGeometry(0.5, 0.17, 48, 8, 2, 3), 0xee4488, -1.3, 0)
          add(new T.LatheGeometry([new T.Vector2(0, -0.65), new T.Vector2(0.45, -0.25), new T.Vector2(0.3, 0.25), new T.Vector2(0, 0.65)], 12), 0xdddddd, 1.3, 0)
          const verts = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1]
          const ids = [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2]
          add(new T.PolyhedronGeometry(verts, ids, 0.8, 0), 0x55ccdd, 3.9, 0)
          add(new T.TetrahedronGeometry(0.8, 0), 0xffaa33, -3.9, -2.3)
          add(new T.OctahedronGeometry(0.8, 0), 0x66ee99, -1.3, -2.3)
          add(new T.IcosahedronGeometry(0.8, 0), 0xcc66ff, 1.3, -2.3)
          add(new T.DodecahedronGeometry(0.8, 0), 0xffee66, 3.9, -2.3)
          add(new T.EdgesGeometry(new T.CylinderGeometry(0.6, 0.6, 1.3, 8, 1), 30), 0xff5555, -3.9, -4.6)
          add(new T.WireframeGeometry(new T.SphereGeometry(0.75, 6, 4)), 0x55ff55, -1.3, -4.6)
          add(new T.TubeGeometry(new T.QuadraticBezierCurve3(new T.Vector3(-0.6, -0.5, 0), new T.Vector3(-0.6, 0.6, 0.5), new T.Vector3(0.6, 0.6, 0)), 16, 0.28, 6, false), 0x5555ff, 1.3, -4.6)
          add(new T.EdgesGeometry(new T.BoxGeometry(0.9, 0.9, 0.9), 1), 0xffffff, 3.9, -4.6)
          renderer.render(scene, camera)
          await window.queue.onSubmittedWorkDone()
        })
        const result = await three.evaluate(difference, [shot, await picture(three)])
        console.log('shapes picture', JSON.stringify(result))
        assert(result.within >= .99999 && result.covered > .005, 'shapes picture differs from r188')
      })
    }, async page => { await hook(page); await page.addInitScript(queue) })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
console.log(count + ' shape checks passed (attributes against r188, JSON + loader round trips, dispose cycles, shared attributes, picture)')
