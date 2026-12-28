import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import * as THREE from 'three'
import { Vector3, Quaternion, Euler, Matrix4, Box3, Color } from 'three'
import vectorCases from './math/cases-vectors.mjs'
import matrixCases from './math/cases-matrices.mjs'
import volumeCases from './math/cases-volumes.mjs'
import utilCases from './math/cases-utils.mjs'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/math', 'math_test.root', 'dist/math.wasm'], { stdio: 'inherit' })
const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync('dist/math.wasm'))
e.__wasm_call_ctors()

// Existing 256-case chain test over sample.
{
  const a = e.blood_alloc(56, 16)
  const b = e.blood_alloc(1024, 16)
  const input = new Float64Array(e.memory.buffer, a, 7)
  const output = new Float64Array(e.memory.buffer, b, 128)
  let seed = 188
  function next() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 29 - 4
  }
  for (let i = 0; i < 256; i++) {
    input.set(Array.from({ length: 7 }, next))
    if (i === 0) input.fill(0)
    if (i === 1) input[6] = -0
    if (i === 2) input[0] = Infinity
    if (i === 3) input[2] = NaN
    if (i === 4) input[1] = -Infinity
    if (i === 5 || i === 6) input.fill((i === 5 ? 1 : -1) * Math.PI / 2, 3, 6)
    const v = new Vector3().fromArray(input)
    const w = new Vector3().fromArray(input, 3)
    const original = v.clone()
    assert.equal(v.add(w).multiplyScalar(input[6]), v)
    const expected = [...v, original.x, v.dot(w), ...v.cross(w), ...v.normalize()]
    const q = new Quaternion().setFromEuler(new Euler(...w))
    const m = new Matrix4().compose(original, q, w)
    const bounds = new Box3().expandByPoint(original).expandByPoint(w)
    const color = new Color().setRGB(...original)
    expected.push(...q, ...m.elements, ...m.multiply(m).elements, ...bounds.min, ...bounds.max, ...color.toArray())
    for (const order of ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY']) {
      const rotation = new Quaternion().setFromEuler(new Euler(...w, order))
      const recovered = new Euler().setFromQuaternion(rotation, order)
      expected.push(...rotation, recovered.x, recovered.y, recovered.z)
    }
    const chain = new Vector3(1, 2, 3)
    const same = chain.set(...w)
    assert.equal(same, chain)
    expected.push(same.x, chain.x, chain.add(w).y, chain.y)
    output.fill(NaN)
    e.sample(a, input.length, b, output.length)
    expected.forEach((ref, j) => {
      const actual = output[j]
      const match = ref === 0 || !Number.isFinite(ref) ? Object.is(actual, ref) :
        Math.abs(actual - ref) <= 1e-10 + 1e-10 * Math.abs(ref) ||
        // At the gimbal pole one rounding step in the sine moves asin by 2e-8. Compare the sines there.
        Math.abs(Math.abs(ref) - Math.PI / 2) < 1e-6 && Math.abs(actual - ref) < 1e-7 && Math.abs(Math.sin(actual) - Math.sin(ref)) <= 1e-10
      assert(match, 'case ' + i + ' slot ' + j + ': ' + actual + ' vs ' + ref)
    })
  }
  console.log('256 seeded r188 math cases passed')
}

const cases = []
const add = (name, exp, input, expected, outLen = 512) => {
  cases.push({ name, exp, input, expected, outLen })
}
vectorCases(THREE, add)
matrixCases(THREE, add)
volumeCases(THREE, add)
utilCases(THREE, add)

function call(exp, input, outLen = 512) {
  const inPtr = e.blood_alloc(Math.max(8, input.length * 8), 16)
  const outPtr = e.blood_alloc(Math.max(8, outLen * 8), 16)
  const inView = new Float64Array(e.memory.buffer, inPtr, input.length)
  inView.set(input)
  e[exp](inPtr, input.length, outPtr, outLen)
  return Array.from(new Float64Array(e.memory.buffer, outPtr, outLen))
}

const same = (actual, expected) => {
  if (Object.is(actual, expected)) return true
  if (Number.isNaN(actual) && Number.isNaN(expected)) return true
  if (expected === 0) return Object.is(actual, expected)
  if (!Number.isFinite(expected) || !Number.isFinite(actual)) return false
  return Math.abs(actual - expected) <= 1e-10 + 1e-10 * Math.abs(expected)
}

let failed = 0
for (const c of cases) {
  let out
  try {
    out = call(c.exp, c.input, c.outLen)
    if (Array.isArray(c.expected)) {
      for (let j = 0; j < c.expected.length; j++) {
        assert(same(out[j], c.expected[j]), `slot ${j}: ${out[j]} vs ${c.expected[j]}`)
      }
    } else {
      c.expected(out)
    }
  } catch (err) {
    failed++
    if (failed <= 200) console.error(`FAIL ${c.exp} ${c.name}: ${err.message}`)
  }
}
assert.equal(failed, 0, `${failed} of ${cases.length} case groups failed`)
console.log(`${cases.length} r188 comparison groups passed`)

// AC-4: 10,000 calls of each hot math method allocate no wasm memory and are no slower than r188.
const rowMajor = m => {
  const el = m.elements
  return [el[0], el[4], el[8], el[12], el[1], el[5], el[9], el[13], el[2], el[6], el[10], el[14], el[3], el[7], el[11], el[15]]
}
function benchPayload(op) {
  if (op === 0) {
    const a = new THREE.Matrix4().makeRotationZ(0.013).setPosition(0.1, 0.2, 0.3)
    const b = new THREE.Matrix4().makeRotationX(-0.021).setPosition(-0.2, 0.05, 0.15)
    return { input: [0, 10000, ...rowMajor(a), ...rowMajor(b)], ref: () => { const m = new THREE.Matrix4(); for (let i = 0; i < 10000; i++) m.multiplyMatrices(a, b); return [m.elements.reduce((s, x) => s + x, 0)] } }
  }
  if (op === 1) {
    const m = new THREE.Matrix4().makeRotationY(0.011).setPosition(0.001, 0.002, 0.003)
    const v0 = new THREE.Vector3(0.5, -0.25, 0.75)
    return { input: [1, 10000, v0.x, v0.y, v0.z, ...rowMajor(m)], ref: () => { const v = v0.clone(); let sum = 0; for (let i = 0; i < 10000; i++) { v.applyMatrix4(m); sum += v.x } return [v.x, v.y, v.z, sum] } }
  }
  const a0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -0.2, 0.4)).normalize()
  const b = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, 0.5, -0.2)).normalize()
  return {
    input: [2, 10000, a0.x, a0.y, a0.z, a0.w, b.x, b.y, b.z, b.w, 0.01],
    ref: () => { const a = a0.clone(); let sum = 0; for (let i = 0; i < 10000; i++) { a.slerp(b, 0.01); sum += a.x } return [a.x, a.y, a.z, a.w, sum] }
  }
}
function runBenchExport(input, outLen) {
  const inPtr = e.blood_alloc(input.length * 8, 16)
  const outPtr = e.blood_alloc(outLen * 8, 16)
  const inView = new Float64Array(e.memory.buffer, inPtr, input.length)
  inView.set(input)
  const outView = new Float64Array(e.memory.buffer, outPtr, outLen)
  const bytesBefore = e.memory.buffer.byteLength
  const t0 = performance.now()
  e.bench(inPtr, input.length, outPtr, outLen)
  const ms = performance.now() - t0
  const bytesAfter = e.memory.buffer.byteLength
  return { out: Array.from(new Float64Array(e.memory.buffer, outPtr, outLen)), ms, alloc: bytesAfter !== bytesBefore }
}
for (const op of [0, 1, 2]) {
  const { input, ref } = benchPayload(op)
  const expected = ref()
  const allocSlot = op === 0 ? 1 : op === 1 ? 4 : 5
  const first = runBenchExport(input, 8)
  for (let j = 0; j < expected.length; j++) {
    assert(same(first.out[j], expected[j]), `bench op ${op} slot ${j}: ${first.out[j]} vs ${expected[j]}`)
  }
  assert(first.out[allocSlot] === 0, `bench op ${op} heap allocs: ${first.out[allocSlot]}`)
  let bloodBest = Infinity
  for (let r = 0; r < 5; r++) {
    const res = runBenchExport(input, 8)
    assert(!res.alloc, `bench op ${op} allocated wasm memory`)
    assert(res.out[allocSlot] === 0, `bench op ${op} heap allocs: ${res.out[allocSlot]}`)
    bloodBest = Math.min(bloodBest, res.ms)
  }
  let refBest = Infinity
  for (let r = 0; r < 5; r++) {
    const t0 = performance.now()
    ref()
    refBest = Math.min(refBest, performance.now() - t0)
  }
  console.log(`bench op ${op}: blood ${bloodBest.toFixed(3)}ms, r188 ${refBest.toFixed(3)}ms, alloc 0`)
  assert(bloodBest <= refBest * 1.05 + 0.15, `bench op ${op}: blood ${bloodBest}ms slower than r188 ${refBest}ms`)
}
console.log('10,000-call allocation and speed benchmark passed')
