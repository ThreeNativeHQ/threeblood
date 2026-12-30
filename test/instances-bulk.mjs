// A bulk write of instance matrices is what getMatrixAt reads back, and a range outside the count gives no
// address.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { named } from '../host/web/gpu/trap.js'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/instances-bulk', 'instancesbulk.root', 'dist/instances-bulk.wasm'], { stdio: 'inherit' })
const wasmBytes = readFileSync('dist/instances-bulk.wasm')
const { instance: { exports: rawExports } } = await WebAssembly.instantiate(wasmBytes)
const e = named(rawExports)
e.__wasm_call_ctors()

const CAPACITY = 4096
const outPtr = e.blood_alloc(CAPACITY * 8, 16)
assert(outPtr, 'output allocation failed')
const count = e.readback(outPtr, CAPACITY)
const got = Array.from(new Float64Array(e.memory.buffer, outPtr, count))
let at = 0
assert.equal(got[at++], 1, 'the bulk write returned no address')
for (let i = 0; i < 4; i++) {
  const want = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, i * 2, i * 3, -i, 1]
  for (let j = 0; j < 16; j++) assert.equal(got[at++], want[j], `matrix ${i} element ${j}`)
}
assert.equal(got[at++], 1, 'a first past the count gave an address')
assert.equal(got[at++], 1, 'a count past the end gave no address')
assert.equal(at, got.length, 'unconsumed trace')
console.log('bulk instance matrices read back through getMatrixAt')
