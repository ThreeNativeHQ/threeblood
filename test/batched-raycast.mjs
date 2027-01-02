// PRD-039 AC-1: Raycaster on a BatchedMesh against r188: transforms, draw ranges, hidden and deleted instances, batchId.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import * as THREE from 'three'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/batched-raycast', 'batched_raycast.root', 'dist/batched-raycast.wasm'], { stdio: 'inherit' })
const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync('dist/batched-raycast.wasm'))
e.__wasm_call_ctors()

const place = (x, y, z, turn, sx, sy, sz) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(turn, turn * 0.5, 0)), new THREE.Vector3(sx, sy, sz))
function batch(indexed, side) {
  let box = new THREE.BoxGeometry(1, 1, 1), ball = new THREE.SphereGeometry(0.7, 12, 8)
  if (!indexed) { box = box.toNonIndexed(); ball = ball.toNonIndexed() }
  const mesh = new THREE.BatchedMesh(8, 2000, indexed ? 4000 : undefined, new THREE.MeshBasicMaterial({ side }))
  const a = mesh.addGeometry(box), b = mesh.addGeometry(ball)
  const places = [place(-3, 0, 0, 0.3, 1, 1, 1), place(0, 0, -2, 0.7, 1, 2, 1), place(3, 0, 1, 0, 1.5, 1.5, 1.5),
    place(0, 3, 0, 0.2, -1, 1, 1), place(0, 0, 2, 0.9, 1, 1, 1), place(-3, 0, -3, 1.1, 2, 1, 1)]
  places.forEach((m, i) => mesh.setMatrixAt(mesh.addInstance(i % 2 ? b : a), m))
  mesh.setVisibleAt(4, false)
  mesh.deleteInstance(5)
  mesh.position.set(0.25, -0.1, 0.5)
  mesh.rotation.y = 0.2
  mesh.updateMatrixWorld()
  return mesh
}

// Rays at each instance, along z, x and y and at an angle, and one with near and far.
const rays = []
const aim = (from, to, near = 0, far = Infinity) => rays.push([...from, ...new THREE.Vector3(...to).sub(new THREE.Vector3(...from)).normalize().toArray(), near, far])
for (const to of [[-3, 0, 0], [0.1, 0.05, -1.5], [3, 0.1, 1], [0.3, 2.9, 0.5], [0.4, 0, 2.5], [-3, 0, -3], [0, 0, 0]])
  for (const from of [[to[0] + 0.03, to[1] + 0.02, 12], [-12, to[1] + 0.07, to[2] + 0.11], [to[0] + 0.2, 12, to[2] + 0.1], [7, 6, 9]]) aim(from, to)
aim([0.3, 0, 12], [0.3, 0, -12], 11, 16)
aim([0.3, 0, 12], [0.3, 0, -12], 0, 3)
let seed = 7
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
for (let i = 0; i < 400; i++) aim([random() * 16 - 8, random() * 16 - 8, 9], [random() * 8 - 4, random() * 8 - 3, random() * 6 - 3])

const LIMIT = 100000, input = e.blood_alloc(rays.length * 64, 16), output = e.blood_alloc(LIMIT * 8, 16)
const failures = []
for (const [scene, name] of ['indexed', 'without an index', 'DoubleSide'].entries()) {
  const mesh = batch(scene !== 1, scene === 2 ? THREE.DoubleSide : THREE.FrontSide), expected = []
  const seen = new Set()
  for (const ray of rays) {
    const hits = new THREE.Raycaster(new THREE.Vector3(...ray), new THREE.Vector3(...ray.slice(3)), ray[6], ray[7]).intersectObject(mesh)
    expected.push(hits.length)
    for (const h of hits) {
      seen.add(h.batchId)
      expected.push(h.distance, ...h.point, h.faceIndex, h.face.a, h.face.b, h.face.c, ...h.normal, ...h.uv, +(h.object === mesh), h.batchId)
    }
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3], 'the rays of the reference reach each visible instance')
  new Float64Array(e.memory.buffer, input, rays.length * 8).set(rays.flat())
  const length = e.hits(scene, input, rays.length * 8, output, LIMIT)
  const got = [...new Float64Array(e.memory.buffer, output, length)]
  const wrong = expected.findIndex((value, i) => !(Math.abs(got[i] - value) <= 1e-9 + 1e-9 * Math.abs(value)))
  if (wrong !== -1 || got.length !== expected.length) failures.push(`${name}: number ${wrong} of ${expected.length} is ${got[wrong]} and not ${expected[wrong]}; ${got.length} numbers`)
  else console.log(`${name}: ${rays.length} rays and ${expected.length} numbers equal r188`)
}
assert.deepEqual(failures, [])
