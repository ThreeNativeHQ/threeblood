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

// Shared result-buffer lifecycle: repeated creation, rebinding and teardown must not grow memory.
{
  const inPtr = e.blood_alloc(16, 16)
  const outPtr = e.blood_alloc(16, 16)
  const inView = new Float64Array(e.memory.buffer, inPtr, 2)
  const outView = new Float64Array(e.memory.buffer, outPtr, 2)
  inView[0] = 0
  inView[1] = 200
  e.interp_lifecycle(inPtr, 2, outPtr, 2)
  assert.equal(outView[0], 1.25)
  assert.equal(outView[1], 200)
  const bytesBefore = e.memory.buffer.byteLength
  inView[1] = 20000
  e.interp_lifecycle(inPtr, 2, outPtr, 2)
  const bytesAfter = e.memory.buffer.byteLength
  assert.equal(outView[0], 1.25)
  assert.equal(outView[1], 20000)
  assert.equal(bytesAfter, bytesBefore, `interpolant lifecycle grew wasm memory from ${bytesBefore} to ${bytesAfter}`)
}

// AC-4: 10,000 calls of each hot math method allocate no wasm memory and are no slower than r188.
const rowMajor = m => {
  const el = m.elements
  return [el[0], el[4], el[8], el[12], el[1], el[5], el[9], el[13], el[2], el[6], el[10], el[14], el[3], el[7], el[11], el[15]]
}
function benchPayload(op, iterations) {
  if (op === 0) {
    const a = new THREE.Matrix4().makeRotationZ(0.013).setPosition(0.1, 0.2, 0.3)
    const b = new THREE.Matrix4().makeRotationX(-0.021).setPosition(-0.2, 0.05, 0.15)
    return {
      input: [0, iterations, ...rowMajor(a), ...rowMajor(b)],
      ref: () => { const m = new THREE.Matrix4(); const bb = b.clone(); let sum = 0; for (let i = 0; i < iterations; i++) { m.multiplyMatrices(a, bb); bb.elements[0] = m.elements[0]; for (let k = 0; k < 16; k++) sum += m.elements[k] } return [sum] }
    }
  }
  if (op === 1) {
    const m = new THREE.Matrix4().makeRotationY(0.011).setPosition(0.001, 0.002, 0.003)
    const v0 = new THREE.Vector3(0.5, -0.25, 0.75)
    return {
      input: [1, iterations, v0.x, v0.y, v0.z, ...rowMajor(m)],
      ref: () => { const v = new THREE.Vector3(); let sum = 0; for (let i = 0; i < iterations; i++) { const k = i * 0.0001; v.set(v0.x + k, v0.y - k, v0.z + k).applyMatrix4(m); sum += v.x + v.y + v.z } return [v.x, v.y, v.z, sum] }
    }
  }
  const a0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -0.2, 0.4)).normalize()
  const b = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, 0.5, -0.2)).normalize()
  return {
    input: [2, iterations, a0.x, a0.y, a0.z, a0.w, b.x, b.y, b.z, b.w, 0.01],
    ref: () => { const a = a0.clone(); let sum = 0; for (let i = 0; i < iterations; i++) { a.slerp(b, 0.01); sum += a.x } return [a.x, a.y, a.z, a.w, sum] }
  }
}
function bindBench(input, outLen) {
  const inPtr = e.blood_alloc(input.length * 8, 16)
  const outPtr = e.blood_alloc(outLen * 8, 16)
  const inView = new Float64Array(e.memory.buffer, inPtr, input.length)
  inView.set(input)
  return {
    reachable: () => new Float64Array(e.memory.buffer, outPtr, outLen),
    run: () => e.bench(inPtr, input.length, outPtr, outLen)
  }
}
const median = values => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[sorted.length >> 1]
}
// Wall time of this thread. process.cpuUsage() also counts the V8 compiler threads during warm-up.
const cpuMs = () => performance.now()
for (const op of [0, 1, 2]) {
  const allocSlot = op === 0 ? 1 : op === 1 ? 4 : 5
  const allocPayload = benchPayload(op, 10000)
  const expected = allocPayload.ref()
  const allocBench = bindBench(allocPayload.input, 8)
  const bytesBefore = e.memory.buffer.byteLength
  const tAlloc = cpuMs()
  allocBench.run()
  const allocMs = cpuMs() - tAlloc
  const outAfterAlloc = Array.from(allocBench.reachable())
  const bytesAfter = e.memory.buffer.byteLength
  for (let j = 0; j < expected.length; j++) {
    assert(same(outAfterAlloc[j], expected[j]), `bench op ${op} slot ${j}: ${outAfterAlloc[j]} vs ${expected[j]}`)
  }
  assert.equal(outAfterAlloc[allocSlot], 0, `bench op ${op} heap allocs: ${outAfterAlloc[allocSlot]}`)
  assert.equal(bytesAfter, bytesBefore, `bench op ${op} grew wasm memory`)
  const timingPayload = benchPayload(op, 100000)
  const timingExpected = timingPayload.ref()
  const timingBench = bindBench(timingPayload.input, 8)
  for (let r = 0; r < 60; r++) {
    timingBench.run()
    timingPayload.ref()
  }
  const bloodTimes = []
  const refTimes = []
  const rounds = 21
  let measuredOk = true
  for (let r = 0; r < rounds; r++) {
    const bloodFirst = (r & 1) === 0
    let t0 = cpuMs()
    if (bloodFirst) {
      timingBench.run()
      const bloodMs = cpuMs() - t0
      const out = Array.from(timingBench.reachable())
      for (let j = 0; j < timingExpected.length; j++) {
        if (!same(out[j], timingExpected[j])) measuredOk = false
      }
      if (out[allocSlot] !== 0) measuredOk = false
      t0 = cpuMs()
      timingPayload.ref()
      const refMs = cpuMs() - t0
      bloodTimes.push(bloodMs)
      refTimes.push(refMs)
    } else {
      timingPayload.ref()
      const refMs = cpuMs() - t0
      t0 = cpuMs()
      timingBench.run()
      const bloodMs = cpuMs() - t0
      const out = Array.from(timingBench.reachable())
      for (let j = 0; j < timingExpected.length; j++) {
        if (!same(out[j], timingExpected[j])) measuredOk = false
      }
      if (out[allocSlot] !== 0) measuredOk = false
      bloodTimes.push(bloodMs)
      refTimes.push(refMs)
    }
  }
  assert(measuredOk, `bench op ${op} measured output mismatch or heap allocation`)
  const bloodMedian = median(bloodTimes)
  const refMedian = median(refTimes)
  console.log(`bench op ${op}: 10k single ${allocMs.toFixed(3)}ms, paired median blood ${bloodMedian.toFixed(3)}ms, r188 ${refMedian.toFixed(3)}ms, alloc 0`)
  // Two equal programs differ by a few percent from run to run on a shared machine.
  assert(bloodMedian <= refMedian * 1.1, `bench op ${op}: blood ${bloodMedian.toFixed(3)}ms slower than r188 ${refMedian.toFixed(3)}ms`)
}
console.log('10,000-call allocation and speed benchmark passed')
