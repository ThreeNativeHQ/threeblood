import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import * as THREE from 'three'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/shapes', 'shapes_test.root', 'dist/shapes.wasm'], { stdio: 'inherit' })
const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync('dist/shapes.wasm'))
e.__wasm_call_ctors()

const ARGS = 8192
const OUT = 1 << 20
const argPtr = e.blood_alloc(ARGS * 8, 8)
const outPtr = e.blood_alloc(OUT * 8, 8)
assert(argPtr && outPtr)

function dump(id, args) {
  new Float64Array(e.memory.buffer, argPtr, ARGS).set(args)
  const n = e.dump(id, argPtr, args.length, outPtr, OUT)
  assert(n >= 0, 'dump overflow for shape ' + id)
  const out = new Float64Array(e.memory.buffer, outPtr, n)
  const [p, nm, t, ix, g] = out
  let at = 5
  const positions = Float32Array.from(out.slice(at, at + p)); at += p
  const normals = Float32Array.from(out.slice(at, at + nm)); at += nm
  const uvs = Float32Array.from(out.slice(at, at + t)); at += t
  const indices = Array.from(out.slice(at, at + ix)); at += ix
  const groups = []
  for (let k = 0; k < g; k++) groups.push({ start: out[at + k * 3], count: out[at + k * 3 + 1], materialIndex: out[at + k * 3 + 2] })
  return { positions, normals, uvs, indices, groups }
}

function close(actual, ref, label) {
  if (Object.is(actual, ref)) return
  if (!Number.isFinite(ref) || !Number.isFinite(actual)) {
    assert.ok(Object.is(actual, ref), `${label}: ${actual} vs ${ref}`)
    return
  }
  assert.ok(Math.abs(actual - ref) <= 1e-5 + 1e-5 * Math.abs(ref), `${label}: ${actual} vs ${ref}`)
}

function compare(name, got, geometry) {
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  const uv = geometry.getAttribute('uv')
  const index = geometry.getIndex()
  assert.equal(got.positions.length, position.count * 3, name + ' position count')
  for (let i = 0; i < got.positions.length; i++) close(got.positions[i], position.array[i], `${name} position[${i}]`)
  if (normal) {
    assert.equal(got.normals.length, normal.count * 3, name + ' normal count')
    for (let i = 0; i < got.normals.length; i++) close(got.normals[i], normal.array[i], `${name} normal[${i}]`)
  } else {
    assert.equal(got.normals.length, 0, name + ' has no normal')
  }
  if (uv) {
    assert.equal(got.uvs.length, uv.count * 2, name + ' uv count')
    for (let i = 0; i < got.uvs.length; i++) close(got.uvs[i], uv.array[i], `${name} uv[${i}]`)
  } else {
    assert.equal(got.uvs.length, 0, name + ' has no uv')
  }
  const expectedIndices = index ? Array.from(index.array) : []
  assert.deepEqual(got.indices, expectedIndices, name + ' indices')
  assert.equal(got.groups.length, geometry.groups.length, name + ' group count')
  for (let i = 0; i < got.groups.length; i++) {
    assert.equal(got.groups[i].start, geometry.groups[i].start, `${name} group[${i}].start`)
    assert.equal(got.groups[i].count, geometry.groups[i].count, `${name} group[${i}].count`)
    assert.equal(got.groups[i].materialIndex, geometry.groups[i].materialIndex, `${name} group[${i}].materialIndex`)
  }
}

const PI = Math.PI
const polyArgs = (vertices, indices, radius, detail) => [vertices.length, indices.length, ...indices, ...vertices, radius, detail]
const octaV = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1]
const octaI = [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2]
const cases = [
  ['Plane default', 1, [1, 1, 1, 1], () => new THREE.PlaneGeometry()],
  ['Plane args', 1, [2.5, 3.5, 4, 5], () => new THREE.PlaneGeometry(2.5, 3.5, 4, 5)],
  ['Sphere default', 2, [1, 32, 16, 0, PI * 2, 0, PI], () => new THREE.SphereGeometry()],
  ['Sphere args', 2, [2.25, 7, 5, 0.3, 4.2, 0.4, 2.1], () => new THREE.SphereGeometry(2.25, 7, 5, 0.3, 4.2, 0.4, 2.1)],
  ['Sphere south cut', 2, [1.5, 6, 4, 0, PI * 2, PI / 2, PI / 2], () => new THREE.SphereGeometry(1.5, 6, 4, 0, PI * 2, PI / 2, PI / 2)],
  ['Circle default', 3, [1, 32, 0, PI * 2], () => new THREE.CircleGeometry()],
  ['Circle args', 3, [2.5, 9, 0.7, 3.6], () => new THREE.CircleGeometry(2.5, 9, 0.7, 3.6)],
  ['Ring default', 4, [0.5, 1, 32, 1, 0, PI * 2], () => new THREE.RingGeometry()],
  ['Ring args', 4, [1.2, 3.4, 11, 3, 0.4, 4.4], () => new THREE.RingGeometry(1.2, 3.4, 11, 3, 0.4, 4.4)],
  ['Cylinder default', 5, [1, 1, 1, 32, 1, 0, 0, PI * 2], () => new THREE.CylinderGeometry()],
  ['Cylinder args', 5, [1.4, 0.7, 2.6, 9, 4, 0, 0.3, 4.1], () => new THREE.CylinderGeometry(1.4, 0.7, 2.6, 9, 4, false, 0.3, 4.1)],
  ['Cylinder open', 5, [1.2, 0.8, 2, 7, 3, 1, 0, PI * 2], () => new THREE.CylinderGeometry(1.2, 0.8, 2, 7, 3, true)],
  ['Cylinder top zero', 5, [0, 1.5, 2, 6, 2, 0, 0, PI * 2], () => new THREE.CylinderGeometry(0, 1.5, 2, 6, 2)],
  ['Cone default', 6, [1, 1, 32, 1, 0, 0, PI * 2], () => new THREE.ConeGeometry()],
  ['Cone args', 6, [1.7, 2.4, 11, 3, 0, 0.5, 4.0], () => new THREE.ConeGeometry(1.7, 2.4, 11, 3, false, 0.5, 4.0)],
  ['Cone open', 6, [1.7, 2.4, 11, 3, 1, 0, PI * 2], () => new THREE.ConeGeometry(1.7, 2.4, 11, 3, true)],
  ['Capsule default', 7, [1, 1, 4, 8, 1], () => new THREE.CapsuleGeometry()],
  ['Capsule args', 7, [0.7, 2.4, 5, 12, 3], () => new THREE.CapsuleGeometry(0.7, 2.4, 5, 12, 3)],
  ['Torus default', 8, [1, 0.4, 12, 48, PI * 2, 0, PI * 2], () => new THREE.TorusGeometry()],
  ['Torus args', 8, [2.2, 0.55, 9, 21, 4.5, 0.4, 5.1], () => new THREE.TorusGeometry(2.2, 0.55, 9, 21, 4.5, 0.4, 5.1)],
  ['TorusKnot default', 9, [1, 0.4, 64, 8, 2, 3], () => new THREE.TorusKnotGeometry()],
  ['TorusKnot args', 9, [1.6, 0.3, 30, 10, 3, 5], () => new THREE.TorusKnotGeometry(1.6, 0.3, 30, 10, 3, 5)],
  ['Lathe default points', 10, [3, 0, -0.5, 0.5, 0, 0, 0.5, 12, 0, PI * 2], () => new THREE.LatheGeometry()],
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
]

for (const [name, id, args, make] of cases) {
  try { compare(name, dump(id, args), make()) } catch (err) { console.error('FAIL', name, err.message); process.exit(1) }
}
console.log(cases.length + ' shape cases match r188')
