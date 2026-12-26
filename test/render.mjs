import {browser} from './reference/browser.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,cpSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'

export async function withTwoPassCube(run) {
  const cwd=mkdtempSync(tmpdir()+'/render-')
  try {
    cpSync('examples/cube',cwd+'/cube',{recursive:true})
    const file=cwd+'/cube/main.blood'
    const render='app.renderer.render(mut app.scene, mut app.camera)'
    writeFileSync(file,readFileSync(file,'utf8').replace(render,render+'\n    '+render))
    execFileSync(resolve('tools/web/build'),['cube'],{cwd,stdio:'inherit'})
    await run(cwd)
  } finally {rmSync(cwd,{recursive:true,force:true})}
}

if(import.meta.filename===process.argv[1]) await withTwoPassCube(cwd=>browser(cwd+'/dist',async page=>{
  const cycles=await page.evaluate(async()=>{
    const {replay}=await import('./replay.js')
    const device=await (await navigator.gpu.requestAdapter()).requestDevice()
    const canvas=document.createElement('canvas')
    const {instance:{exports:e}}=await WebAssembly.instantiateStreaming(fetch('./app.wasm'))
    e.__wasm_call_ctors()
    const ptr=e.blood_alloc(4096,16)
    const live=new Set()
    for(const key of ['createTexture','createBuffer']){
      const create=device[key].bind(device)
      device[key]=desc=>{
        const resource=create(desc)
        live.add(resource)
        const destroy=resource.destroy.bind(resource)
        resource.destroy=()=>{live.delete(resource); destroy()}
        return resource
      }
    }
    device.pushErrorScope('validation')
    for(let i=0;i<100;i++){
      const app=e.start(64,64)
      const draw=await replay(device,canvas)
      const n=e.frame(app,i,ptr,1024)
      draw(new Uint32Array(e.memory.buffer,ptr,n),new Float32Array(e.memory.buffer,ptr,n),n)
      if(live.size!==4) throw Error('Expected depth, draws, vertices and indices')
      draw.dispose()
      e.dispose(app)
      if(live.size) throw Error('Resource leak on cycle '+i)
    }
    await device.queue.onSubmittedWorkDone()
    const error=await device.popErrorScope()
    if(error) throw Error(error.message)
    e.blood_free(ptr,4096)
    device.destroy()
    return 100
  })
  assert.equal(cycles,100)
  console.log('100 two-pass renderer lifetimes returned to zero live buffers and textures')
}))
