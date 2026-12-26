import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { Object3D, REVISION } from 'three'
import { cpus } from 'node:os'

mkdirSync('dist',{recursive:true})
execFileSync(process.env.BLOOD || '.tools/blood', ['build','scene_speed.root','--release','--emit','cdylib','--target','wasm32-unknown-unknown','-o','dist/bench.wasm'], {stdio:'inherit'})
const {instance:{exports:e}} = await WebAssembly.instantiate(readFileSync('dist/bench.wasm'))
e.__wasm_call_ctors()
const words = 42
const pointer = e.blood_alloc(10000 * words * 8,16)
assert(pointer)
const memory = new Float64Array(e.memory.buffer,pointer,10000 * words)
console.log('CPU prototype only', process.version, cpus()[0].model, 'r'+REVISION)
function run(step) {
  const times = new Float64Array(600)
  let sum = 0
  for (let i=-120; i<600; i++) {
    const start = performance.now()
    sum += step(i + 121)
    if (i>=0) times[i] = performance.now()-start
  }
  times.sort()
  return {sum,p50:times[299],p95:times[569]}
}
function compare(count,depth,stride) {
  const nodes = Array.from({length:count},(_,i)=>{
    const node = new Object3D()
    node.position.set(0,i,1)
    return node
  })
  for(let i=1;i<count;i++) if (i%depth) nodes[i-1].add(nodes[i])
  const reference = frame => {
    if (stride) for (let i=0;i<count;i+=stride) nodes[i].position.x = frame
    for (let i=0;i<count;i+=depth) nodes[i].updateMatrixWorld(false)
    let sum = 0
    for (let i=0;i<count;i++) sum += nodes[i].matrixWorld.elements[12]
    return sum
  }
  e.init(pointer,count)
  const candidate = frame => e.step(pointer,count,depth,stride,frame)
  assert.equal(candidate(1),reference(1))
  for(let i=0;i<count;i++) {
    const offset = i*words + 10
    assert.deepEqual(Array.from(memory.subarray(offset,offset+32)),
      [...nodes[i].matrix.elements,...nodes[i].matrixWorld.elements])
  }
  const pairs = []
  for (let i=0;i<7;i++) {
    const [js,wasm] = i%2 ? [run(candidate),run(reference)].reverse() : [run(reference),run(candidate)]
    assert.equal(js.sum,wasm.sum)
    pairs.push([js.p50,js.p95,wasm.p50,wasm.p95])
  }
  const ratio = k => pairs.map(p=>p[k]/p[k+2]).sort((a,b)=>a-b)[3]
  console.log(JSON.stringify({count,depth,stride,p50:ratio(0),p95:ratio(1),pairs}))
  return ratio(0)
}
for (const count of [16,10000]) {
  for (const depth of [2,64]) {
    for (const stride of [1,100,0]) compare(count,depth,stride)
  }
}
