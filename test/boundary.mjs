import { instrument } from "./reference/instrument.mjs"
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { bridge, submit } from '../host/web/bridge.js'

execFileSync('tools/web/build', ['examples/probe'])
const module = await instrument(readFileSync('dist/app.wasm'))
const engine = await bridge(module)
// Startup only: input, output, the scene store with its first page, one geometry with its real attribute arrays,
// the material store with its first page, and the GPU state that numbers the geometries.
// Blood 0.0.30 grows the geometry UUID from 24 to 36 bytes via realloc, saving one fresh allocation.
const startupAllocations = 38
assert.equal(engine.allocations.value, startupAllocations)
const extraImport = new WebAssembly.Module(Uint8Array.from([
  0,97,115,109,1,0,0,0, 1,4,1,96,0,0, 2,7,1,1,97,1,98,0,0
]))
await assert.rejects(bridge(extraImport), /Unexpected Wasm import/)
let draws = 0
function draw(x) { assert.equal(x, 7 + draws++) }
for (const count of [1, 10000]) {
  for (let i = 0; i < 120; i++) { draws = 0; engine.frame(7, count, draw) }
  const before = {...engine.stats}
  const buffer = engine.memory.buffer
  for (let i = 0; i < 600; i++) {
    draws = 0
    engine.frame(7, count, draw)
    assert.equal(draws, count)
  }
  assert.equal(engine.memory.buffer, buffer)
  assert.equal(engine.allocations.value, startupAllocations)
  assert.deepEqual(engine.stats, {...before, calls:before.calls + 600, inputBytes:before.inputBytes + 7200})
  console.log(count, 'draws × 600 frames, 600 calls, 7200 input bytes, no growth or new views')
}
engine.memory.grow(1)
draws = 0
engine.frame(7, 1, draw)
assert.equal(draws, 1)
assert.equal(engine.stats.views, 4)
draws = 0
for (const count of [-1, 1.5, 10001, NaN]) assert.throws(() => engine.frame(7, count, draw))
for (const [i, bad] of [[0,2],[1,2],[2,20],[3,7],[3,12],[5,999]]) {
  const data = Uint32Array.of(1,1,16,8,1,2)
  data[i] = bad
  assert.throws(() => submit(data,24,1,2,draw))
}
for (const bytes of [0,15,20,25,2**32]) {
  assert.throws(() => submit(Uint32Array.of(1,1,16,8,1,2),bytes,1,2,draw))
}
assert.equal(draws, 0)
