import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { Vector3, Quaternion, Euler, Matrix4, Box3, Color } from 'three'

mkdirSync('dist',{recursive:true})
execFileSync('tools/runtime/build', ['test/math','math_test.root','dist/math.wasm'], {stdio:'inherit'})
const {instance:{exports:e}} = await WebAssembly.instantiate(readFileSync('dist/math.wasm'))
e.__wasm_call_ctors()
const a = e.blood_alloc(56,16)
const b = e.blood_alloc(1024,16)
const input = new Float64Array(e.memory.buffer,a,7)
const output = new Float64Array(e.memory.buffer,b,128)
let seed = 188
function next() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed / 2**29 - 4
}
for (let i = 0; i < 256; i++) {
  input.set(Array.from({length:7},next))
  if (i === 0) input.fill(0)
  if (i === 1) input[6] = -0
  if (i === 2) input[0] = Infinity
  if (i === 3) input[2] = NaN
  if (i === 4) input[1] = -Infinity
  if (i===5 || i===6) input.fill((i===5?1:-1)*Math.PI/2,3,6)
  const v = new Vector3().fromArray(input)
  const w = new Vector3().fromArray(input,3)
  const original = v.clone()
  assert.equal(v.add(w).multiplyScalar(input[6]),v)
  const expected = [...v, original.x, v.dot(w), ...v.cross(w), ...v.normalize()]
  const q = new Quaternion().setFromEuler(new Euler(...w))
  const m = new Matrix4().compose(original,q,w)
  const bounds = new Box3().expandByPoint(original).expandByPoint(w)
  const color = new Color().setRGB(...original)
  expected.push(...q,...m.elements,...m.multiply(m).elements,...bounds.min,...bounds.max,...color.toArray())
  for(const order of ['XYZ','YXZ','ZXY','ZYX','YZX','XZY']){
    const rotation=new Quaternion().setFromEuler(new Euler(...w,order))
    const recovered=new Euler().setFromQuaternion(rotation,order)
    expected.push(...rotation,recovered.x,recovered.y,recovered.z)
  }
  const chain=new Vector3(1,2,3)
  const same=chain.set(...w)
  assert.equal(same,chain)
  expected.push(same.x,chain.x,chain.add(w).y,chain.y)
  output.fill(NaN)
  e.sample(a,input.length,b,output.length)
  expected.forEach((ref,j) => {
    const actual = output[j]
    const match = ref === 0 || !Number.isFinite(ref) ? Object.is(actual,ref) :
      Math.abs(actual-ref) <= 1e-10 + 1e-10 * Math.abs(ref) ||
      // At the gimbal pole one rounding step in the sine moves asin by 2e-8. Compare the sines there.
      Math.abs(Math.abs(ref)-Math.PI/2) < 1e-6 && Math.abs(actual-ref) < 1e-7 && Math.abs(Math.sin(actual)-Math.sin(ref)) <= 1e-10
    assert(match, 'case ' + i + ' slot ' + j + ': ' + actual + ' vs ' + ref)
  })
}
console.log('256 seeded r188 math cases passed')
