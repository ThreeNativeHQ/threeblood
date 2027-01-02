// The same work in r188 and ThreeBlood: pictures first, then draw counts, CPU, GPU and whole-frame time.
// node test/matched-speed.mjs checks the pictures. BENCH=1 adds seven alternating pairs. ROWS=<file> writes them.
// ONLY=1,2 measures those cases alone. DIST=<dir> takes a ready build of test/matched-speed.blood, to compare two trees.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {cpus,loadavg,tmpdir} from 'node:os'
import {resolve} from 'node:path'
import {browser} from './reference/browser.mjs'
import {difference} from './reference/capture.mjs'

const CASES=[['separate boxes',0,0],['instanced boxes',1,1],['terrain',2,2],['terrain, sorted from the front',3,2]]
const SIZE={width:1920,height:1080}

function prepare(){
  const raf=window.requestAnimationFrame
  window.requestAnimationFrame=cb=>{if(cb.name==='tick'){window.draw=cb;return 1}return raf(cb)}
  const request=GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice=async function(desc={}){
    if(this.info.isFallbackAdapter) throw Error('software adapter')
    window.adapter=[this.info.vendor,this.info.architecture]
    const device=await request.call(this,{...desc,requiredFeatures:[...new Set([...(desc.requiredFeatures??[]),'timestamp-query'])]})
    window.queue=device.queue
    window.device=device
    device.addEventListener('uncapturederror',e=>window.failure=e.error.message)
    return device
  }
  // Counting and GPU times are off in the CPU and whole-frame loops.
  const begin=GPUCommandEncoder.prototype.beginRenderPass
  GPUCommandEncoder.prototype.beginRenderPass=function(desc){
    const t=window.timing
    if(!t) return begin.call(this,desc)
    const n=t.passes++
    return begin.call(this,{...desc,timestampWrites:{querySet:t.set,beginningOfPassWriteIndex:n*2,endOfPassWriteIndex:n*2+1}})
  }
  const bind=GPURenderPassEncoder.prototype.setVertexBuffer
  GPURenderPassEncoder.prototype.setVertexBuffer=function(slot,buffer,...args){if(slot===1)window.trace?.push(buffer);return bind.call(this,slot,buffer,...args)}
  for(const name of ['draw','drawIndexed']){
    const draw=GPURenderPassEncoder.prototype[name]
    GPURenderPassEncoder.prototype[name]=function(...args){if(window.timing){window.timing.draws++;window.timing.indices+=args[0]*(args[1]??1)}return draw.apply(this,args)}
  }
}
async function reference(){
  const T=await import('/three.webgpu.js')
  if(T.REVISION!=='188') throw Error('wrong revision')
  document.body.style.margin=0
  const renderer=new T.WebGPURenderer()
  renderer.setSize(innerWidth,innerHeight)
  await renderer.init()
  if(!renderer.backend.isWebGPUBackend) throw Error('fallback')
  renderer.domElement.style.display='block'
  document.body.append(renderer.domElement)
  const camera=new T.PerspectiveCamera(60,innerWidth/innerHeight,1,1000)
  const separate=new T.Scene(),instanced=new T.Scene(),terrain=new T.Scene(),dummy=new T.Object3D()
  const geometries=Array.from({length:4},(_,i)=>new T.BoxGeometry(.6+i*.1,.8,1))
  const materials=Array.from({length:25},(_,i)=>new T.MeshBasicMaterial({color:0x203040+i*0x080503}))
  const batches=geometries.map(g=>{const b=new T.InstancedMesh(g,new T.MeshBasicMaterial({color:0xffffff}),2500);instanced.add(b);return b})
  const place=(o,i)=>o.position.set(i%100*1.4-70,Math.floor(i/100)*1.4-70,0)
  const meshes=Array.from({length:10000},(_,i)=>{
    const mesh=new T.Mesh(geometries[i%4],materials[i%25])
    place(mesh,i);separate.add(mesh)
    batches[i%4].setColorAt(Math.floor(i/4),new T.Color(0x203040+i%25*0x080503))
    return mesh
  })
  const div=(a,b)=>Math.trunc(a/b),tri=(v,p)=>Math.abs(v%p-p/2)
  const height=(x,z)=>6+div(tri(x,96),4)+div(tri(z,74),3)+div(tri(x+z,58),5)+div(x*73+z*151+x*z*7,8)%3
  const chunk=(cx,cz)=>{
    const positions=[],colors=[],indices=[]
    const face=(o,u,v,shade,y)=>{
      const first=positions.length/3
      for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
        positions.push(...[0,1,2].map(i=>o[i]+u[i]*a+v[i]*b))
        colors.push((.25+y*.01)*shade,.55*shade,(.2+y*.005)*shade)
      }
      indices.push(...[0,1,2,0,2,3].map(i=>first+i))
    }
    for(let z=0;z<40;z++)for(let x=0;x<40;x++){
      const wx=cx*40+x+200,wz=cz*40+z+200,h=height(wx,wz)
      face([x,h,z],[0,0,1],[1,0,0],1,h)
      for(let y=height(wx-1,wz);y<h;y++)face([x,y,z],[0,0,1],[0,1,0],.6,y)
      for(let y=height(wx+1,wz);y<h;y++)face([x+1,y,z],[0,1,0],[0,0,1],.7,y)
      for(let y=height(wx,wz-1);y<h;y++)face([x,y,z],[0,1,0],[1,0,0],.5,y)
      for(let y=height(wx,wz+1);y<h;y++)face([x,y,z+1],[1,0,0],[0,1,0],.8,y)
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.setIndex(new T.Uint32BufferAttribute(indices,1))
    return g
  }
  const ground=new T.MeshBasicMaterial({vertexColors:true})
  for(let i=0;i<127;i++){
    const mesh=new T.Mesh(chunk(i%12,div(i,12)),ground)
    mesh.position.set(i%12*40,0,div(i,12)*40)
    mesh.frustumCulled=false
    terrain.add(mesh)
  }
  window.draw=time=>{
    const mode=Math.floor(time/1e6),clock=time-mode*1e6
    if(mode<2){camera.position.set(0,0,130);camera.lookAt(0,0,0)}
    if(mode===0){
      for(const mesh of meshes) mesh.rotation.y=clock*.001
      renderer.render(separate,camera)
    } else if(mode===1){
      dummy.rotation.y=clock*.001
      for(let i=0;i<10000;i++){place(dummy,i);dummy.updateMatrix();batches[i%4].setMatrixAt(Math.floor(i/4),dummy.matrix)}
      for(const b of batches) b.instanceMatrix.needsUpdate=true
      renderer.render(instanced,camera)
    } else {
      const a=clock*.0005
      camera.position.set(240+190*Math.cos(a),48,220+190*Math.sin(a))
      camera.lookAt(240,12,220)
      renderer.render(terrain,camera)
    }
  }
}
// CPU: the frame call alone. Frame: all frames, with an empty queue every 120 frames.
// Group12: the same every 12 frames, where the fixed delay of each empty queue is a large part. GPU: the sum of the render passes.
async function measure([mode,frames]){
  const at=i=>mode*1e6+(i%1200)*10,median=list=>list.sort((a,b)=>a-b)[list.length>>1]
  const {queue,device,draw}=window
  // A frame that makes a buffer ends later.
  for(let i=0;i<(mode>1?140:frames/10);i++){await draw(at(i));await queue.onSubmittedWorkDone()}
  const cpu=[]
  for(let i=0;i<frames;i++){const t=performance.now();draw(at(i));cpu.push(performance.now()-t);await queue.onSubmittedWorkDone()}
  const whole=async group=>{
    const start=performance.now()
    for(let i=0;i<frames;i++){draw(at(i));if(i%group===group-1)await queue.onSubmittedWorkDone()}
    return (performance.now()-start)/frames
  }
  const group12=await whole(12),frame=await whole(120)
  const set=device.createQuerySet({type:'timestamp',count:32}),size=256
  const resolved=device.createBuffer({size,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
  const read=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
  const gpu=[]
  let last
  for(let i=0;i<frames/5;i++){
    last=window.timing={set,passes:0,draws:0,indices:0}
    draw(at(i*5))
    window.timing=null
    const enc=device.createCommandEncoder()
    enc.resolveQuerySet(set,0,last.passes*2,resolved,0)
    enc.copyBufferToBuffer(resolved,0,read,0,size)
    queue.submit([enc.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const t=new BigUint64Array(read.getMappedRange())
    let sum=0
    for(let p=0;p<last.passes;p++) sum+=Number(t[p*2+1]-t[p*2])/1e6
    gpu.push(sum)
    read.unmap()
  }
  for(const x of [set,resolved,read]) x.destroy()
  if(window.failure) throw Error(window.failure)
  return {cpu:median(cpu),gpu:median(gpu),frame,group12,draws:last.draws,passes:last.passes,indices:last.indices}
}
const median=list=>[...list].sort((a,b)=>a-b)[list.length>>1]

function build(){
  const cwd=mkdtempSync(tmpdir()+'/matched-speed-')
  mkdirSync(cwd+'/matched')
  copyFileSync('test/matched-speed.blood',cwd+'/matched/main.blood')
  writeFileSync(cwd+'/matched/package.blood',readFileSync('examples/cube/package.blood','utf8').replaceAll('cube','matched'))
  execFileSync(resolve('tools/web/build'),['matched'],{cwd,stdio:'inherit'})
  return cwd
}
const cwd=process.env.DIST?null:build()
try {
  await browser(process.env.DIST??cwd+'/dist',async blood=>{
    await browser('node_modules/three/build',async three=>{
      const pages={r188:three,threeblood:blood}
      await three.setViewportSize(SIZE)
      await three.evaluate(prepare)
      await three.evaluate(reference)
      await blood.waitForFunction(()=>!!window.draw||document.querySelector('p')?.textContent,null,{polling:50,timeout:60000})
      assert.equal(await blood.locator('p').textContent(),'')
      assert.deepEqual(await three.evaluate(()=>window.adapter),await blood.evaluate(()=>window.adapter))
      for(const [name,mode,ref] of CASES) for(const clock of [700,5200]){
        const shots=[]
        for(const [page,m] of [[blood,mode],[three,ref]]){
          await page.bringToFront()
          await page.evaluate(async t=>{await window.draw(t);await window.draw(t);await window.queue.onSubmittedWorkDone()},m*1e6+clock)
          const shot=await page.screenshot(process.env.CAPTURE?{path:`${process.env.CAPTURE}/${name}-${clock}-${page===blood?'blood':'r188'}.png`}:{})
          shots.push(shot.toString('base64'))
        }
        const result=await three.evaluate(difference,shots)
        console.log(name,clock,JSON.stringify(result))
        assert(result.within>=.999&&result.covered>.02,name+' differs from r188')
      }
      // The terrain draws from the front without a sort function, and its vertices have only a position and a color.
      const [same,bytes]=await blood.evaluate(async()=>{
        const list=[]
        for(const mode of [2,3]) for(const clock of [700,5200]){window.trace=[];await window.draw(mode*1e6+clock);list.push(window.trace.slice(0,127));window.trace=null}
        const order=(a,b)=>a.length===127&&a.every((x,i)=>x===b[i])
        return [order(list[0],list[2])&&order(list[1],list[3])&&!order(list[0],list[1]),list[0].reduce((n,b)=>n+b.size,0)]
      })
      assert(same,'The terrain does not draw from the front')
      assert.equal(bytes,(3675963-3)/6*4*24,'The terrain vertices are not 24 bytes')
      if(process.env.BENCH!=='1') return
      const rows=[]
      for(const [name,mode,ref] of CASES.filter(c=>!process.env.ONLY||process.env.ONLY.split(',').includes(String(c[1])))){
        const pairs=[]
        for(let i=0;i<7;i++){
          const pair={load:+loadavg()[0].toFixed(1)}
          for(const arm of i%2?['threeblood','r188']:['r188','threeblood']){
            await pages[arm].bringToFront()
            pair[arm]=await pages[arm].evaluate(measure,[arm==='r188'?ref:mode,mode?600:120])
          }
          pairs.push(pair)
        }
        const row={name}
        for(const arm of ['r188','threeblood']) row[arm]=Object.fromEntries(['cpu','gpu','frame','group12','draws','passes','indices'].map(k=>[k,+median(pairs.map(p=>p[arm][k])).toFixed(3)]))
        row.pairedFrameRatio=+median(pairs.map(p=>p.r188.frame/p.threeblood.frame)).toFixed(3)
        console.log(JSON.stringify(row))
        rows.push({...row,pairs})
      }
      if(process.env.ROWS) writeFileSync(process.env.ROWS,JSON.stringify({date:new Date().toISOString().slice(0,10),commit:execFileSync('git',['rev-parse','HEAD']).toString().trim(),cpu:cpus()[0].model,size:SIZE,rows},null,1)+'\n')
    },undefined)
  },async page=>{await page.setViewportSize(SIZE);await page.addInitScript(prepare)})
} finally {if(cwd) rmSync(cwd,{recursive:true,force:true})}
