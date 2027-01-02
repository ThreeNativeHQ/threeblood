// Compare the configured pass order with meshopt_simplify. LIBRARY_ORDER=1 tests the original order of
// meshoptimizer f2b5da2, the version of the port. BENCH=1 also prints the time of both for the four shadow levels.
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three'
// js/meshopt_simplifier.js of that commit, unchanged. r188 ships version 1.1, which gives other lists.
import { MeshoptSimplifier } from './simplify/meshopt_simplifier.js'

const root = mkdtempSync(join(tmpdir(), 'simplify-'))
let e
try {
  cpSync('test/simplify', join(root, 'app'), { recursive: true })
  let source = readFileSync('src/pipelines/simplify.blood', 'utf8').replace('namespace three', 'namespace simplify_test')
  if (process.env.LIBRARY_ORDER === '1') {
    source = source.replace('SM_SMALL_PASSES: bool = true', 'SM_SMALL_PASSES: bool = false')
    assert(source.includes('SM_SMALL_PASSES: bool = false'))
    console.log('Testing library pass order')
  }
  writeFileSync(join(root, 'app/simplify.blood'), source)
  execFileSync('tools/runtime/build', [join(root, 'app'), 'simplify_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  e = (await WebAssembly.instantiate(readFileSync(join(root, 'app.wasm')))).instance.exports
  e.__wasm_call_ctors()
} finally { rmSync(root, { recursive: true, force: true }) }
await MeshoptSimplifier.ready

const geometry = g => [Float32Array.from(g.attributes.position.array), g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i)]
let seed = 7
const random = () => (seed = Math.imul(seed, 1103515245) + 12345 >>> 0) / 2 ** 32
const plane = new THREE.PlaneGeometry(10, 10, 60, 60)
for (let i = 0, p = plane.attributes.position; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i)) * Math.cos(p.getY(i) * 1.3))
// Triangles between random vertices of a small grid: edges with many faces, equal places, and faces without area.
const soup = [Float32Array.from({ length: 900 }, () => Math.floor(random() * 6)), Uint32Array.from({ length: 2400 }, () => Math.floor(random() * 300))]
// The vertices that the list does not use are outside of the rest.
const part = geometry(new THREE.SphereGeometry(1, 48, 32))
part[1] = part[1].slice(0, 3000)
const meshes = {
  sphere: geometry(new THREE.SphereGeometry(1, 48, 32)), knot: geometry(new THREE.TorusKnotGeometry(1, .3, 200, 16)), box: geometry(new THREE.BoxGeometry(1, 2, 3, 12, 12, 12)),
  plane: geometry(plane), cylinder: geometry(new THREE.CylinderGeometry(1, 1, 2, 32, 12)), loose: geometry(new THREE.IcosahedronGeometry(1, 6)), soup, part,
}
const model = (path, pick) => {
  const file = readFileSync(path), size = file.readUInt32LE(12), json = JSON.parse(file.subarray(20, 20 + size)), bin = file.subarray(28 + size)
  const read = (i, Kind, parts) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], out = new Kind(a.count * parts), stride = v.byteStride ?? parts * Kind.BYTES_PER_ELEMENT
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), view = new DataView(bin.buffer, bin.byteOffset)
    for (let k = 0; k < out.length; k++) { const o = at + Math.floor(k / parts) * stride + k % parts * Kind.BYTES_PER_ELEMENT; out[k] = Kind === Float32Array ? view.getFloat32(o, true) : Kind === Uint32Array ? view.getUint32(o, true) : view.getUint16(o, true) }
    return out }
  const p = json.meshes.flatMap(m => m.primitives)[pick]
  return [read(p.attributes.POSITION, Float32Array, 3), Uint32Array.from(read(p.indices, json.accessors[p.indices].componentType === 5125 ? Uint32Array : Uint16Array, 1))]
}
for (const k of [0, 1]) meshes['mannequin ' + k] = model('examples/stress/assets/mannequin.glb', k)
for (const k of [0, 1, 2, 3, 4, 5, 6]) meshes['ship ' + k] = model('examples/lanterns/assets/ship.glb', k)

// The engine gives positions from 0 to 1, and the library scales them so.
function unit(p) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
  p.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], v); high[i % 3] = Math.max(high[i % 3], v) })
  const size = Math.max(...high.map((v, i) => Math.fround(v - low[i])))
  return p.map((v, i) => Math.fround(v - low[i % 3]) / size) // a division gives exactly 1, so the library does not scale again
}
const out = e.blood_alloc(8, 16)
function ours(m, tris, target, reg, cap, locked) {
  m.at ??= [e.blood_alloc(m.p.byteLength, 16), e.blood_alloc(m.tris.byteLength, 16), e.blood_alloc(m.p.length, 16), e.blood_alloc(m.tris.byteLength, 16)]
  const [p, t, l, o] = m.at
  new Float32Array(e.memory.buffer, p, m.p.length).set(m.p)
  new Uint32Array(e.memory.buffer, t, tris.length).set(tris)
  new Uint8Array(e.memory.buffer, l, locked.length).set(locked)
  const n = e.simplify(p, m.p.length, t, tris.length, l, locked.length, target, reg, cap, o, m.tris.length, out, 1)
  return [new Uint32Array(e.memory.buffer, o, n).slice(), new Float64Array(e.memory.buffer, out, 1)[0]]
}
// Exercise the configured order before comparing it with the library.
const triangle = [0, 1, 2]
const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]
function check(points, indices, expected) {
  const tris = Uint32Array.from(indices)
  const [list, error] = ours({ p: Float32Array.from(points), tris }, tris, 3, 0, 1, [])
  assert.deepEqual([...list], expected)
  assert.equal(error, 0)
}
check([], [], [])
check(positions.slice(0, 9), triangle, triangle)
check(Array(9).fill(0), triangle, triangle)
check([NaN, ...positions.slice(1, 9)], triangle, triangle)
check(positions, [0, 1, 2, 3], triangle)
// A third distinct index used to probe a full two-slot table forever.
runInNewContext('invalid()', { invalid: () => check(positions.slice(0, 6), triangle, []) }, { timeout: 2000 })
console.log('Simplifier boundary cases passed')

const FLAG = { 0: [], 0.01: ['RegularizeLight'], 0.1: ['Regularize'] }
const theirs = (m, tris, target, reg, cap, locked) => locked.length
  ? MeshoptSimplifier.simplifyWithAttributes(tris, m.p, 3, new Float32Array(m.p.length / 3), 1, [0], locked, target, cap, ['Sparse', ...FLAG[reg]])
  : MeshoptSimplifier.simplify(tris, m.p, 3, target, cap, ['Sparse', ...FLAG[reg]])

let runs = 0
for (const [name, [points, tris]] of Object.entries(meshes)) {
  // One scale for both: a list that leaves vertices out is scaled by the vertices that it uses.
  const used = new Set(tris), only = Float32Array.from([...used].flatMap(v => [...points.slice(v * 3, v * 3 + 3)])), made = unit(only), p = points.slice()
  ;[...used].forEach((v, i) => p.set(made.subarray(i * 3, i * 3 + 3), v * 3))
  const m = meshes[name] = { p, tris }
  const some = Uint8Array.from({ length: p.length / 3 }, () => random() < .2 ? 1 : 0)
  for (const [ratio, reg, cap, locked] of [[.55, .01, .004, []], [.25, .01, .02, []], [.12, .01, .06, []], [.06, .1, .15, []], [0, 0, 1e10, []], [.5, 0, 1e10, some]]) {
    const target = Math.max(3, Math.floor(tris.length * ratio / 3) * 3)
    const [a, x] = ours(m, tris, target, reg, cap, locked), [b, y] = theirs(m, tris, target, reg, cap, locked)
    assert.equal(a.length, b.length, `${name} at ${ratio}: number of indices`)
    assert(a.every((v, i) => v === b[i]), `${name} at ${ratio}: index ${a.findIndex((v, i) => v !== b[i])} of ${a.length}`)
    assert(Math.abs(x - y) <= 1e-7 * Math.max(1, y), `${name} at ${ratio}: error ${x}, library ${y}`)
    runs++
  }
}
// No triangles, and triangles without area.
assert.equal(ours(meshes.box, new Uint32Array(0), 3, 0, 1, [])[0].length, 0)
assert.deepEqual([...ours(meshes.box, new Uint32Array([1, 1, 1]), 0, 0, 1, [])[0]], [1, 1, 1])
console.log(`${runs} simplified lists equal meshopt_simplify`)

if (process.env.BENCH) {
  console.log('load', loadavg()[0].toFixed(1))
  for (const [name, m] of Object.entries(meshes)) {
    const time = [[], []]
    for (let round = 0; round < 8; round++) for (const [i, run] of [ours, theirs].entries()) {
      const start = performance.now()
      let tris = m.tris
      for (const [ratio, reg, cap] of [[.55, .01, .004], [.25, .01, .02], [.12, .01, .06], [.06, .1, .15]]) tris = run(m, tris, Math.floor(m.tris.length * ratio / 3) * 3, reg, cap, [])[0]
      if (round) time[i].push(performance.now() - start)
    }
    const [a, b] = time.map(t => t.sort((x, y) => x - y)[3].toFixed(2))
    console.log(`${name.padEnd(12)} ${String(m.tris.length / 3).padStart(6)} triangles: ours ${a} ms, library ${b} ms`)
  }
}
