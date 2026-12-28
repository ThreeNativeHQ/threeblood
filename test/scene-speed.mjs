import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { cpus } from 'node:os'
import { browser } from './reference/browser.mjs'

mkdirSync('dist',{recursive:true})
execFileSync('tools/runtime/build',['bench/live','scene_speed.root','dist/live.wasm'],{stdio:'inherit'})

async function prepare({count,depth,stride,wasm}) {
  let step, snapshot, dispose
  if (wasm) {
    const e = window.engine
    const ptr = e.init(count,depth)
    if (!ptr) throw Error('Scene initialization failed')
    const words = count*32
    const output = e.blood_alloc(words*8,16)
    let buffer
    step = frame => e.step(ptr,stride,frame)
    snapshot = () => {
      if (e.snapshot(ptr,output,words) !== words) throw Error('Incomplete snapshot')
      // The first update allocates the order list. Later updates must not allocate.
      buffer = e.memory.buffer
      return new Float64Array(buffer,output,words)
    }
    dispose = () => {
      if (buffer !== e.memory.buffer) throw Error('Unexpected memory growth')
      e.blood_free(output,words*8)
      e.drop_state(ptr)
    }
  } else {
    const { Object3D } = await import('/three.module.js')
    const nodes = Array.from({length:count},(_,i)=>{
      const node = new Object3D()
      node.position.set(0,i,1)
      return node
    })
    for(let i=1;i<count;i++) if(i%depth) nodes[i-1].add(nodes[i])
    step = frame => {
      if (stride) for (let i=0;i<count;i+=stride) nodes[i].position.x = frame
      for (let i=0;i<count;i+=depth) nodes[i].updateMatrixWorld(false)
      let sum = 0
      for (const node of nodes) sum += node.matrixWorld.elements[12]
      return sum
    }
    snapshot = () => Float64Array.from(nodes.flatMap(n=>[...n.matrix.elements,...n.matrixWorld.elements]))
    dispose = () => {}
  }
  window.measure = () => {
    const times = new Float64Array(600)
    const batch = count === 16 ? 64 : 1
    let sum = 0
    for(let i=-120;i<600;i++) {
      const start = performance.now()
      for(let j=0;j<batch;j++) sum += step((i+120)*batch+j+1)
      if(i>=0) times[i]=(performance.now()-start)/batch
    }
    times.sort()
    return {sum,p50:times[299],p95:times[569]}
  }
  window.release = dispose
  step(13)
  // Compare every bit on this integer-valued fixture without timing diagnostic readbacks.
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',snapshot())))
}

await browser('node_modules/three/build', async js => {
  const candidate = await js.context().browser().newPage()
  await candidate.goto(js.url())
  await candidate.route('**/live.wasm',r=>r.fulfill({path:'dist/live.wasm',contentType:'application/wasm'}))
  await candidate.evaluate(async()=>{
    const {module,instance} = await WebAssembly.instantiateStreaming(fetch('/live.wasm'))
    if (WebAssembly.Module.imports(module).length) throw Error('Unexpected import')
    window.engine=instance.exports
    window.engine.__wasm_call_ctors()
    if (!crossOriginIsolated) throw Error('High resolution timer unavailable')
  })
  console.log(cpus()[0].model,js.context().browser().version())
  const failed = []
  for(const count of [16,10000]) for(const depth of [2,64]) for(const stride of [1,100,0]) {
    const cfg = {count,depth,stride}
    const baseline = await js.evaluate(prepare,cfg)
    assert.deepEqual(await candidate.evaluate(prepare,{...cfg,wasm:true}),baseline)
    const pairs = []
    for(let i=0;i<7;i++) {
      const runs = []
      for(const page of i%2?[candidate,js]:[js,candidate]) runs.push(await page.evaluate(()=>window.measure()))
      const [a,b] = i%2 ? runs.reverse() : runs
      assert.equal(a.sum,b.sum)
      pairs.push([a.p50,a.p95,b.p50,b.p95])
    }
    for(const page of [js,candidate]) await page.evaluate(()=>window.release())
    const ratio = k=>pairs.map(p=>p[k]/p[k+2]).sort((a,b)=>a-b)[3]
    console.log(JSON.stringify({...cfg,p50:ratio(0),p95:ratio(1),pairs}))
    if (count===10000 && stride===1 && ratio(0)<2) failed.push({...cfg,ratio:ratio(0)})
    // The median pair, as for the ratios.
    const p95 = pairs.map(p=>p[3]).sort((a,b)=>a-b)[3]*1000
    if (count===16) {
      console.log(`  16-node control: ${p95.toFixed(3)} us at p95`)
      if (p95>=1) failed.push({...cfg,p95})
    }
  }
  assert.deepEqual(failed,[], 'Missed 2x at 10,000 changing nodes or 1 us at p95 for 16 nodes')
})
