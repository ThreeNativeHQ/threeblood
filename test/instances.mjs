import {browser} from './reference/browser.mjs'
import {difference} from './reference/capture.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,symlinkSync,rmSync,cpSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {cpus,tmpdir} from 'node:os'

const folder=process.env.CAPTURE
if(folder) mkdirSync(folder,{recursive:true})

// Observe one warmed frame and restore the native methods before timing.
async function inspect(count){
  const draws=[],uploads=[]
  const counts={draw:0,beginRenderPass:0,submit:0}
  const restore=[]
  for(const [proto,method] of [[GPURenderPassEncoder.prototype,'draw'],[GPUCommandEncoder.prototype,'beginRenderPass'],[GPUQueue.prototype,'submit']]){
    const fn=proto[method]
    proto[method]=function(...args){counts[method]++;return fn.apply(this,args)}
    restore.push(()=>{proto[method]=fn})
  }
  let matrices
  const pass=GPURenderPassEncoder.prototype, queue=GPUQueue.prototype
  const {drawIndexed}=pass,{writeBuffer}=queue
  pass.drawIndexed=function(...args){
    draws.push(args.slice(0,2))
    return drawIndexed.apply(this,args)
  }
  queue.writeBuffer=function(...args){
    const [, ,data,offset=0,length]=args
    const unit=data.BYTES_PER_ELEMENT??1
    uploads.push(length===undefined?data.byteLength-offset*unit:length*unit)
    if(uploads.at(-1)===count*64||uploads.at(-1)===count*48){
      const source=data.buffer??data
      const start=(data.byteOffset??0)+offset*unit
      const rows=new Float32Array(source.slice(start,start+uploads.at(-1)))
      // ThreeBlood sends three vec4 rows per instance; the reference of three.js sends four columns.
      if(uploads.at(-1)===count*48){
        matrices=new Float32Array(count*16)
        for(let i=0;i<count;i++)for(let r=0;r<3;r++)for(let c=0;c<4;c++)matrices[i*16+c*4+r]=rows[i*12+r*4+c]
        for(let i=0;i<count;i++)matrices[i*16+15]=1
      } else matrices=rows
    }
    return writeBuffer.apply(this,args)
  }
  try {
    window.draw(1300)
    await window.queue.onSubmittedWorkDone()
    if(!matrices) throw Error('Missing full instance upload')
    return {draws,counts,uploads,matrices:Array.from(matrices)}
  } finally {
    for(const reset of restore) reset()
    pass.drawIndexed=drawIndexed
    queue.writeBuffer=writeBuffer
  }
}

function prepare(){
  const raf=window.requestAnimationFrame
  window.requestAnimationFrame=cb=>{if(cb.name==='tick'){window.draw=cb;return 1}return raf(cb)}
  const request=GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice=async function(...args){
    if(this.info.isFallbackAdapter) throw Error('wrong GPU')
    window.arch=[this.info.vendor,this.info.architecture,this.info.device]
    const device=await request.apply(this,args)
    window.queue=device.queue
    device.addEventListener('uncapturederror',ev=>window.failure=ev.error.message)
    return device
  }
}
async function vanilla(side){
  const count=side*side,center=(side-1)/2
  const T=await import('/three/three.webgpu.js')
  if(T.REVISION!=='188') throw Error('wrong revision')
  document.body.style.margin=0
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(75,1920/1080,.1,1000)
  camera.position.z=side/16
  const size=.05
  // The same constant colors and linear canvas output avoid an extra conversion pass.
  const batch=new T.InstancedMesh(new T.BoxGeometry(size,size,size),new T.MeshBasicMaterial({color:0x8ad5c1}),count)
  const mesh=new T.Object3D()
  batch.frustumCulled=false // All instances stay visible. Neither arm needs a bounds check.
  scene.add(batch)
  const renderer=new T.WebGPURenderer()
  renderer.setSize(1920,1080)
  renderer.outputColorSpace=T.LinearSRGBColorSpace
  renderer.setClearColor(0x475666,1)
  await renderer.init()
  if(!renderer.backend.isWebGPUBackend)throw Error('fallback')
  renderer.domElement.style.display='block'
  document.body.append(renderer.domElement)
  window.draw=t=>{
    mesh.rotation.x=t/2000
    mesh.rotation.y=t/1000
    for(let i=0;i<count;i++){
      mesh.position.set((i%side-center)*.14,(Math.floor(i/side)-center)*.09,0)
      mesh.updateMatrix()
      // One matrix is projective (its last row is not 0 0 0 1), as the Blood app does.
      if(i===count-1)mesh.matrix.elements[3]=8
      batch.setMatrixAt(i,mesh.matrix)
    }
    batch.instanceMatrix.needsUpdate=true
    renderer.render(scene,camera)
  }
}
async function measure(){
  const cpu=new Float64Array(600),done=new Float64Array(600)
  const draw=window.draw,queue=window.queue
  let start
  for(let i=-120;i<600;i++){
    const t=(i+120)*1000/120
    const a=performance.now()
    if(!i)start=a
    draw(t)
    const b=performance.now()
    await queue.onSubmittedWorkDone()
    const c=performance.now()
    if(i>=0){cpu[i]=b-a;done[i]=c-a}
  }
  const elapsed=performance.now()-start
  cpu.sort();done.sort()
  if(window.failure||document.querySelector('p')?.textContent)throw Error(window.failure||document.querySelector('p').textContent)
  // Also allow CPU and GPU overlap. Drain every twelve frames to bound the backlog.
  // A headless queue drain is not a display presentation timestamp.
  for(let i=-120;i<600;i++){
    if(!i) start=performance.now()
    draw((i+120)*1000/120)
    if((i+1)%12===0) await queue.onSubmittedWorkDone()
  }
  const pipelined=(performance.now()-start)/600
  if(window.failure||document.querySelector('p')?.textContent)throw Error(window.failure||document.querySelector('p').textContent)
  return [cpu[299],cpu[569],done[299],done[569],elapsed/600,pipelined]
}
for(const side of [32,100]) await compare(side)

async function compare(side){
  const cwd=mkdtempSync(join(tmpdir(),'threeblood-bench-'))
  try {
    // The folders in bench/instances are programs of their own.
    for(const name of ['main.blood','package.blood']) cpSync(join('bench/instances',name),join(cwd,'app',name))
    const file=join(cwd,'app/main.blood')
    writeFileSync(file,readFileSync(file,'utf8').replace('SIDE: u32 = 32','SIDE: u32 = '+side))
    execFileSync(resolve('tools/web/build'),['app'],{cwd,stdio:'inherit'})
    symlinkSync(resolve('node_modules/three/build'),join(cwd,'three'))
    await browser(cwd,async root=>{
      const base=root.url()
      console.log(cpus()[0].model,'Chrome',root.context().browser().version())
      const count=side*side
      let adapter,reference
      const pages={}
      const images=[[],[]]
      for(const engine of ['three','blood']){
        const p=pages[engine]=await root.context().browser().newPage()
        p.on('pageerror',e=>console.error(e))
        p.on('console',m=>{if(m.type()==='error') console.error(m.text())})
        await p.setViewportSize({width:1920,height:1080})
        await p.addInitScript(prepare)
        await p.goto(base+(engine==='three'?'':'dist/index.html'))
        if(engine==='three')await p.evaluate(vanilla,side)
        await p.waitForFunction(()=>!!window.draw||document.querySelector('p')?.textContent,null,{polling:50})
        const info=await p.evaluate(()=>crossOriginIsolated && devicePixelRatio===1 && window.arch)
        assert(info)
        adapter??=info
        assert.deepEqual(info,adapter)
        for(const [i,time] of [1000,2600].entries()){
          await p.evaluate(async t=>{await window.draw(t);await window.queue.onSubmittedWorkDone()},time)
          const pic=await p.screenshot({path:folder && join(folder,'batch-'+count+'-'+engine+'-'+time+'.png')})
          images[i].push(pic.toString('base64'))
        }
        const stats=await p.evaluate(inspect,count)
        console.log(engine,info,stats.draws,stats.uploads,stats.counts)
        if(reference){
          const deltas=stats.matrices.map((v,i)=>Math.abs(v-reference[i]))
          const worst=deltas.reduce((a,b)=>Math.max(a,b),0)
          const index=deltas.indexOf(worst)
          console.log('Matrix error',worst,index,stats.matrices[index],reference[index])
          assert(worst<=1e-5,'Instance matrices differ')
        } else reference=stats.matrices
        assert.deepEqual(stats.counts,{draw:0,beginRenderPass:1,submit:1})
        assert.deepEqual(stats.draws,[[36,count]])
      }
      for(const image of images){
        const d=await root.evaluate(difference,image)
        console.log(count,d);assert(d.within>=.999&&d.covered>.02)
      }
      if(process.env.BENCH!=='1') return
      const ratios=[]
      for(let pair=0;pair<7;pair++){
        const result={count,pair}
        for(const engine of pair%2?['blood','three']:['three','blood']){
          await pages[engine].bringToFront()
          result[engine]=await pages[engine].evaluate(measure)
        }
        console.log(JSON.stringify(result))
        ratios.push(result.three.map((v,i)=>v/result.blood[i]))
      }
      console.log('Median paired ratios (r188 / Blood) CPU p50,p95 then queue completion p50,p95,mean and pipelined mean',
        ratios[0].map((_,i)=>ratios.map(row=>row[i]).sort((a,b)=>a-b)[3]))
    })
  } finally {rmSync(cwd,{recursive:true,force:true})}
}
