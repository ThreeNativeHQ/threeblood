import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {loadavg,tmpdir} from 'node:os'
import {resolve} from 'node:path'
import {browser} from './reference/browser.mjs'
import {difference} from './reference/capture.mjs'
import {budget,hook,ready} from './reference/gpu.mjs'
import {withTwoPassCube} from './render.mjs'

const BENCH=process.env.BENCH==='1'
await withTwoPassCube(cwd=>budget(cwd,2))

// 10,000 separate meshes: 4 geometries and 25 materials. `time` picks the work of a frame: 0 nothing moves, 1 the
// camera moves, 2 one percent of the meshes moves, 3 all meshes move. The fraction is the clock.
const MODES=['still','camera','1% of the meshes','all meshes']
const APP=`namespace meshes
pub fn root() {}
pub struct App { scene: three.Object3D, camera: three.Object3D, renderer: three.WebGPURenderer, meshes: Vec<three.Object3D> }
pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    let scene = three.Scene.new()
    let camera = three.PerspectiveCamera.new(60.0, width / height, 1.0, 1000.0)
    camera.position.z = 130.0
    let geometries: Vec<three.BufferGeometry> = []
    for i: u32 in 0..4 { geometries.push(three.BoxGeometry.new(0.6 + i.to_f64() * 0.1, 0.8, 1.0)) }
    let materials: Vec<three.Material> = []
    for i: u32 in 0..25 { materials.push(three.MeshBasicMaterial.new(.{ color: 0x203040 + i * 0x080503 })) }
    let meshes: Vec<three.Object3D> = []
    for i: u32 in 0..10000 {
        let mesh = three.Mesh.new(geometries[(i % 4).to_u64()], materials[(i % 25).to_u64()])
        mesh.position.set((i % 100).to_f64() * 1.4 - 70.0, (i / 100).to_f64() * 1.4 - 70.0, 0.0)
        scene.add(mesh)
        meshes.push(mesh)
    }
    App { scene, camera, renderer, meshes }
}
pub fn animate(mut app: App, time: f64) {
    let mode = std.f64.floor(time)
    let clock = (time - mode) * 1000.0
    if mode == 1.0 { app.camera.position.x = clock * 0.01 }
    if mode == 2.0 { for i: u32 in 0..100 { app.meshes[((i * 7919 + clock.to_u32()) % 10000).to_u64()].rotation.x = clock } }
    if mode == 3.0 { for mesh in app.meshes { mesh.rotation.y = clock * 0.01 } }
    app.renderer.render(app.scene, app.camera)
}
pub fn resize(mut app: App, width: f64, height: f64) {}
`
async function reference() {
  const T=await import('/three.webgpu.js')
  document.body.style.margin=0
  const renderer=new T.WebGPURenderer()
  renderer.setSize(innerWidth,innerHeight)
  await renderer.init()
  renderer.domElement.style.display='block'
  document.body.append(renderer.domElement)
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,innerWidth/innerHeight,1,1000)
  camera.position.z=130
  const geometries=Array.from({length:4},(_,i)=>new T.BoxGeometry(.6+i*.1,.8,1))
  const materials=Array.from({length:25},(_,i)=>new T.MeshBasicMaterial({color:0x203040+i*0x080503}))
  const meshes=Array.from({length:10000},(_,i)=>{
    const mesh=new T.Mesh(geometries[i%4],materials[i%25])
    mesh.position.set(i%100*1.4-70,Math.floor(i/100)*1.4-70,0)
    scene.add(mesh)
    return mesh
  })
  window.tick=time=>{
    const mode=Math.floor(time),clock=(time-mode)*1000
    if(mode===1) camera.position.x=clock*.01
    if(mode===2) for(let i=0;i<100;i++) meshes[(i*7919+Math.floor(clock))%10000].rotation.x=clock
    if(mode===3) for(const mesh of meshes) mesh.rotation.y=clock*.01
    renderer.render(scene,camera)
  }
}
// The time of the frame call without the GPU: the call, then a wait for an empty queue.
const cpu=(page,mode,frames)=>page.evaluate(async([mode,frames])=>{
  const times=[]
  for(let i=0;i<frames;i++){
    const start=performance.now()
    const done=window.tick(mode+(i%900+1)/1000)
    times.push(performance.now()-start)
    await done
    await window.queue.onSubmittedWorkDone()
  }
  return times.sort((a,b)=>a-b)[frames>>1]
},[mode,frames])
const queue=()=>{
  const request=GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice=async function(...args){const device=await request.apply(this,args);window.queue=device.queue;return device}
}
const picture=async page=>(await page.screenshot()).toString('base64')
const median=list=>[...list].sort((a,b)=>a-b)[list.length>>1]

const cwd=mkdtempSync(tmpdir()+'/render-speed-')
try {
  mkdirSync(cwd+'/meshes')
  writeFileSync(cwd+'/meshes/main.blood',APP)
  writeFileSync(cwd+'/meshes/package.blood',readFileSync('examples/cube/package.blood','utf8').replaceAll('cube','meshes'))
  execFileSync(resolve('tools/web/build'),['meshes'],{cwd,stdio:'inherit'})
  await browser(cwd+'/dist',async page=>{
    await ready(page)
    const bytes={}
    const shots=[]
    for(const [mode,name] of MODES.entries()) {
      await cpu(page,mode,20)
      const before=await page.evaluate(()=>window.stats.uploadBytes)
      await cpu(page,mode,100)
      bytes[name]=(await page.evaluate(()=>window.stats.uploadBytes)-before)/100
      shots.push(await picture(page))
    }
    console.log('Upload bytes of a frame',JSON.stringify(bytes),'of 800,000 object bytes')
    await browser('node_modules/three/build',async three=>{
      await three.setViewportSize(page.viewportSize())
      await three.evaluate(queue)
      await three.evaluate(reference)
      for(const [mode,name] of MODES.entries()) {
        await cpu(three,mode,20); await cpu(three,mode,100)
        const result=await three.evaluate(difference,[shots[mode],await picture(three)])
        console.log(name,JSON.stringify(result))
        assert(result.within>=.999&&result.covered>.02,name+' differs from r188')
      }
      assert.equal(bytes.still,0)
      assert(bytes.camera>0&&bytes.camera<=256,'A moved camera uploads more than its uniforms')
      assert(bytes['1% of the meshes']<=.02*800000,'1% moving meshes upload more than 2%')
      if(!BENCH) return
      const slow=[]
      for(const [mode,name] of MODES.entries()) {
        const pairs=[]
        for(let i=0;i<7;i++) {
          const run={}
          for(const [arm,p] of i%2?[['blood',page],['r188',three]]:[['r188',three],['blood',page]]) { await p.bringToFront(); run[arm]=await cpu(p,mode,200) }
          pairs.push([run.r188,run.blood])
        }
        const ratio=median(pairs.map(([a,b])=>a/b))
        console.log(name,'CPU p50 r188',median(pairs.map(p=>p[0])).toFixed(3),'ms, Blood',median(pairs.map(p=>p[1])).toFixed(3),'ms, paired ratio',ratio.toFixed(2))
        if(ratio<2) slow.push(name)
      }
      assert.deepEqual(slow,[],'Missed 2x of r188')
    })
  },async page=>{ await hook(page); await page.addInitScript(queue) })
  if(BENCH) stress()
} finally {rmSync(cwd,{recursive:true,force:true})}

// The stress scene against the last commit before PRD-003, in alternate runs of one machine.
function stress() {
  const build=(root,out)=>{ execFileSync(resolve(root,'tools/web/build'),['stress'],{cwd:resolve(root,'examples'),stdio:'inherit'}); execFileSync('mv',[resolve(root,'examples/dist'),out]) }
  const old=cwd+'/old'
  mkdirSync(old)
  execFileSync('sh',['-c','git archive 03d8da8 | tar -x -C "$1"','sh',old])
  for(const link of ['.tools','node_modules']) symlinkSync(resolve(link),old+'/'+link)
  build(old,cwd+'/before')
  build('.',cwd+'/after')
  const runs={before:[],after:[]}
  for(let i=0;i<7;i++) for(const arm of i%2?['after','before']:['before','after']) {
    execFileSync('node',['test/reference/arm.mjs','threeblood'],{stdio:'pipe',env:{...process.env,STRESS_DIST:cwd+'/'+arm,
      STRESS_MODE:'measure',STRESS_OUT:cwd+'/run.csv',STRESS_SETTLE:'4',STRESS_PROFILE:'6',STRESS_UNCAPPED:'1',STRESS_VIEW:'orbit'}})
    const rows=readFileSync(cwd+'/run.csv','utf8').trim().split('\n').slice(1).map(l=>l.split(',').map(Number))
    // A frame without a GPU time has 0 there.
    runs[arm].push([median(rows.map(r=>r[1])),median(rows.map(r=>r[2]).filter(t=>t>0))])
  }
  const [before,after]=['before','after'].map(arm=>[0,1].map(k=>median(runs[arm].map(r=>r[k]))))
  console.log(`stress scene p50 before PRD-003: CPU ${before[0].toFixed(3)} ms, GPU ${before[1].toFixed(3)} ms. Now: CPU ${after[0].toFixed(3)} ms, GPU ${after[1].toFixed(3)} ms. Load ${loadavg().map(x=>x.toFixed(1))}`)
  assert(after[0]<=before[0],'The stress scene is slower than before PRD-003')
  assert(after[1]<=before[1]*1.05,'The generated shader needs more than 5% extra GPU time')
}
