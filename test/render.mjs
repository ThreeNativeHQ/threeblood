import {compare,difference} from './reference/capture.mjs'
import {ready,hook} from './reference/gpu.mjs'
import {browser} from './reference/browser.mjs'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync,cpSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'

export async function withTwoPassCube(run) {
  const cwd=mkdtempSync(tmpdir()+'/render-')
  try {
    cpSync('examples/cube',cwd+'/cube',{recursive:true})
    const file=cwd+'/cube/main.blood'
    const render='app.renderer.render(app.scene, app.camera)'
    writeFileSync(file,readFileSync(file,'utf8').replace(render,render+'\n    '+render))
    execFileSync(resolve('tools/web/build'),['cube'],{cwd,stdio:'inherit'})
    await run(cwd)
  } finally {rmSync(cwd,{recursive:true,force:true})}
}

// One app of a page: its frames run here and not in main.js, so a test can count the GPU objects.
const start=(page,frames)=>page.evaluate(async frames=>{
  const {open}=await import('./app.js'),{executor}=await import('./exec.js')
  const device=await (await navigator.gpu.requestAdapter()).requestDevice()
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=64
  const live=[],errors=[]
  device.onuncapturederror=event=>errors.push(event.error.message)
  // Two apps, one after the other: the second one starts with no object of the first one.
  for(let run=0;run<2;run++){
    const app=await open(64,64,0,0)
    const exec=executor(device,canvas,app.memory,app.push,text=>errors.push(text))
    const counts=[]
    for(let i=0;i<frames;i++){await exec.execute(app.frame(i*16)); counts.push(exec.live())}
    live.push(counts)
    app.dispose()
    exec.dispose()
  }
  await device.queue.onSubmittedWorkDone()
  device.destroy()
  return {live,errors}
},frames)

if(import.meta.filename===process.argv[1]) await withTwoPassCube(cwd=>browser(cwd+'/dist',async page=>{
  const {live,errors}=await start(page,100)
  assert.deepEqual(errors,[])
  for(const counts of live) assert.deepEqual(new Set(counts),new Set([live[0][0]]))
  console.log('100 two-pass frames of two apps keep',live[0][0],'live GPU objects')
}))

// AC-10. Each frame draws new objects of each kind. One set goes in the frame that drew it, one set before the next draw.
const CYCLE=`
struct Set { nodes: Vec<three.Object3D> = [], geometries: Vec<three.BufferGeometry> = [], materials: Vec<three.Material> = [] }
fn tint(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) { material.color.setHex(0xcc3311) }
// The mesh ends itself in its own callback and stays in the scene.
fn leave(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {
    for node in scene.children() { if node.name() == "leaves" && node.visible() { node.visible = false; node.dispose() } }
}
fn make(scene: three.Object3D, leaves: bool) -> Set {
    let set = Set {}
    for i: u32 in 0..5 {
        let geometry = three.BoxGeometry.new(0.5, 0.5, 0.5)
        let material = if i == 3 { three.MeshStandardMaterial.new(.{ color: 0x44aa88 }) } else { three.MeshBasicMaterial.new(.{ color: 0x8844aa }) }
        let node = if i == 1 || i == 4 { three.InstancedMesh.new(geometry, material, 3) } else { three.Mesh.new(geometry, material) }
        if i == 1 || i == 4 {
            for k: u32 in 0..3 {
                let matrix = three.Matrix4.new()
                matrix.elements[12] = k.to_f64()*0.2
                node.setMatrixAt(k, matrix)
                let red = three.Color {}
                red.setHex(0xff0000)
                node.setColorAt(k, red)
            }
        }
        if i == 2 { node.onBeforeRender = tint }
        if i == 4 && leaves { node.name = "leaves"; node.onAfterRender = leave }
        scene.add(node)
        set.nodes.push(node)
        set.geometries.push(geometry)
        set.materials.push(material)
    }
    set
}
// An instanced mesh that stays in the scene also gives its buffers back.
fn drop(scene: three.Object3D, set: Set, stay: bool) {
    for node in set.nodes {
        if node.name() == "leaves" { assert !node.visible(); continue }
        if stay && node.isInstancedMesh() { node.visible = false } else { scene.remove(node) }
        node.dispose()
    }
    for geometry in set.geometries { geometry.dispose() }
    for material in set.materials { material.dispose() }
}
`
if(import.meta.filename===process.argv[1]) {
  const cwd=mkdtempSync(tmpdir()+'/dispose-')
  try {
    cpSync('examples/cube',cwd+'/cube',{recursive:true})
    const file=cwd+'/cube/main.blood'
    const render='app.renderer.render(app.scene, app.camera)'
    const source=readFileSync(file,'utf8').replace('renderer: three.WebGPURenderer }','renderer: three.WebGPURenderer, kept: Set }')
      .replace('App { scene, camera, cube, renderer }','App { scene, camera, cube, renderer, kept: Set {} }')
      .replace(render,`drop(app.scene, app.kept, false)
    app.kept = make(app.scene, false)
    let now = make(app.scene, true)
    ${render}
    drop(app.scene, now, true)`)
    writeFileSync(file,source+CYCLE)
    execFileSync(resolve('tools/web/build'),['cube'],{cwd,stdio:'inherit'})
    await browser(cwd+'/dist',async page=>{
      const {live,errors}=await start(page,101)
      assert.deepEqual(errors,[])
      // The first frame opens the shared objects, so the count holds from the end of the first cycle.
      for(const counts of live) assert.deepEqual([counts.length,...new Set(counts)],[101,live[0][0]])
      console.log('browser 100 create, draw and dispose cycles keep',live[0][0],'live GPU objects')
    })
    execFileSync('tools/native/build',[cwd+'/cube',cwd+'/native'],{stdio:'inherit',timeout:600000})
    const count=frames=>{
      const run=spawnSync(cwd+'/native/threeblood-host',[cwd+'/native/app.so'],{encoding:'utf8',timeout:60000,
        env:{...process.env,STRESS_MODE:'capture',STRESS_FREEZE:'1',STRESS_FRAMES:frames,STRESS_OUT:cwd+'/native/out.png'}})
      assert.equal(run.status,0,run.stderr||run.signal)
      assert.doesNotMatch(run.stderr,/error/i)
      return +run.stderr.match(/(\d+) live GPU objects/)[1]
    }
    const first=count('1')
    assert.equal(count('101'),first)
    console.log('native 100 create, draw and dispose cycles keep',first,'live GPU objects')
  } finally {rmSync(cwd,{recursive:true,force:true})}
}

if(import.meta.filename===process.argv[1]) {

  const cwd=mkdtempSync(tmpdir()+'/callbacks-')
  try {
    cpSync('examples/cube',cwd+'/cube',{recursive:true})
    const file=cwd+'/cube/main.blood'
    const render='app.renderer.render(app.scene, app.camera)'
    const source=readFileSync(file,'utf8').replace('    App { scene,',`    let other = three.Mesh.new(three.BoxGeometry.new(1.5, 0.5, 0.75), three.MeshBasicMaterial.new(.{ color: 0x000000 }))
    other.position.set(0.4, 0.3, 0.2)
    other.rotation.y = 0.5
    other.onBeforeRender = tint
    other.onAfterRender = blacken
    // Without the LOD update of the renderer, the far level covers the picture.
    let far = three.Mesh.new(three.BoxGeometry.new(9, 9, 0.1), three.MeshBasicMaterial.new())
    let lod = three.LOD.new()
    lod.addLevel(other, 0).addLevel(far, 1000)
    scene.add(lod)
    scene.onBeforeRender = before
    scene.onAfterRender = after
    App { scene,`).replace(render,`app.scene.name = ""
    ${render}
    ${render}
    assert app.scene.name == "BABA"`)
    writeFileSync(file,source+`
fn before(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {
    assert camera.position.z == 2.0
    scene.name = if scene.name == "" { "B" } else if scene.name == "BA" { "BAB" } else { "error" }
    scene.children[1].visible = scene.name == "BAB"
    camera.fov = if scene.name == "BAB" { 60.0 } else { 75.0 }
    camera.updateProjectionMatrix()
}
fn tint(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) { material.color.setHex(0xcc3311) }
fn blacken(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) { material.color.setHex(0x000000) }
fn after(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {
    scene.name = if scene.name == "B" { "BA" } else if scene.name == "BAB" { "BABA" } else { "error" }
}
`)
    execFileSync(resolve('tools/web/build'),['cube'],{cwd,stdio:'inherit'})
    await compare(cwd,'callbacks',true)
  } finally {rmSync(cwd,{recursive:true,force:true})}
}

if(import.meta.filename===process.argv[1]) {
  const cwd=mkdtempSync(tmpdir()+'/transparent-')
  try {
    cpSync('examples/cube',cwd+'/cube',{recursive:true})
    const file=cwd+'/cube/main.blood'
    const source=readFileSync(file,'utf8').replace('    App { scene,',`    let front = three.Mesh.new(three.BoxGeometry.new(0.6,0.65,0.1), three.MeshBasicMaterial.new(.{ color: 0xee4433, transparent: true, opacity: 0.5 }))
    front.position.set(-0.12,0.0,0.95)
    scene.add(front)
    let back = three.Mesh.new(three.BoxGeometry.new(0.8,0.5,0.1), three.MeshBasicMaterial.new(.{ color: 0x3366ee, transparent: true, opacity: 0.4 }))
    back.position.set(0.15,0.0,0.8)
    scene.add(back)
    let outside = three.Mesh.new(three.BoxGeometry.new(1.0,1.0,1.0), three.MeshBasicMaterial.new(.{ color: 0xffffff }))
    outside.position.x = 100.0
    scene.add(outside)
    let hidden = three.InstancedMesh.new(three.BoxGeometry.new(1.0,1.0,1.0), three.MeshBasicMaterial.new(.{ color: 0xffffff }), 2)
    let m = three.Matrix4.new()
    m.elements[12] = -100.0
    hidden.setMatrixAt(0,m)
    m.elements[12] = 100.0
    hidden.setMatrixAt(1,m)
    scene.add(hidden)
    App { scene,`)
    writeFileSync(file,source)
    execFileSync(resolve('tools/web/build'),['cube'],{cwd,stdio:'inherit'})
    await compare(cwd,'transparent',false)
  } finally {rmSync(cwd,{recursive:true,force:true})}
}

// The app updates the matrices itself, so the renderer must not take the later position of the camera and the box.
if(import.meta.filename===process.argv[1]) {
  const cwd=mkdtempSync(tmpdir()+'/manual-')
  try {
    cpSync('examples/cube',cwd+'/cube',{recursive:true})
    const file=cwd+'/cube/main.blood'
    const render='app.renderer.render(app.scene, app.camera)'
    const source=readFileSync(file,'utf8').replace('    App { scene,',`    let other = three.Mesh.new(three.BoxGeometry.new(1.5, 0.5, 0.75), three.MeshBasicMaterial.new(.{ color: 0xcc3311 }))
    other.position.set(0.4, 0.3, 0.2)
    scene.add(other)
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
    scene.matrixWorldAutoUpdate = false
    camera.matrixWorldAutoUpdate = false
    other.position.x = 5
    camera.position.x = 1
    App { scene,`).replace(render,`app.scene.children[0].updateMatrixWorld()
    ${render}`)
    writeFileSync(file,source)
    execFileSync(resolve('tools/web/build'),['cube'],{cwd,stdio:'inherit'})
    await compare(cwd,'manual',false)
  } finally {rmSync(cwd,{recursive:true,force:true})}
}

// One scene in steps: 0 as made, 1 a mesh of a drawn batch gets a callback, 2 an override, 3 no override, 4 the callback
// of a mesh installs the override, 5 the override stays for the later draws. The three
// transparent panels have the same depth, and two of them share a batch.
if(import.meta.filename===process.argv[1]) {
  const cwd=mkdtempSync(tmpdir()+'/steps-')
  try {
    cpSync('examples/cube',cwd+'/steps',{recursive:true})
    writeFileSync(cwd+'/steps/package.blood',readFileSync('examples/cube/package.blood','utf8').replaceAll('cube','steps'))
    writeFileSync(cwd+'/steps/main.blood',`namespace steps
pub fn root() {}
pub struct App { renderer: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, second: three.Object3D, step: u32 }
fn tint(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) { material.color.setHex(0xcc3311) }
fn restore(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) { if material.color.r > 0.5 { material.color.setHex(0x33aa55) } }
fn cover(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) { scene.overrideMaterial = three.MeshBasicMaterial.new(.{ color: 0xddbb22, opacity: 0.5 }) }
fn uncover(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) { scene.overrideMaterial = null }
fn keep(mut r: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, geometry: three.BufferGeometry, material: three.Material, group: Option<three.GeometryGroup>) {}
pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    renderer.setClearColor(0x101820, 1)
    let camera = three.PerspectiveCamera.new(60, width / height, 0.1, 100)
    camera.position.z = 4
    let scene = three.Scene.new()
    let box = three.BoxGeometry.new(1, 1, 1)
    let green = three.MeshBasicMaterial.new(.{ color: 0x33aa55 })
    let first = three.Mesh.new(box, green)
    first.position.set(-1, 1, 0)
    let second = three.Mesh.new(box, three.MeshBasicMaterial.new(.{ color: 0x33aa55 }))
    second.position.set(1, 1, 0)
    scene.add(first)
    scene.add(second)
    // In the batch of the first mesh, but behind the second one.
    let behind = three.Mesh.new(box, green)
    behind.position.set(0, 1.5, -3)
    scene.add(behind)
    // Adjacent meshes share selection until handedness changes.
    let plane = three.PlaneGeometry.new(0.4, 0.4)
    for i: u32 in 0..3 {
        let tile = three.Mesh.new(plane, green)
        tile.position.x = i.to_f64()-1.0
        if i == 2 { tile.scale.x = -1.0 }
        scene.add(tile)
    }
    let wide = three.BoxGeometry.new(1.5, 0.8, 0.1)
    let tall = three.BoxGeometry.new(0.8, 1.5, 0.1)
    let red = three.MeshBasicMaterial.new(.{ color: 0xee4433, transparent: true, opacity: 0.5 })
    let blue = three.MeshBasicMaterial.new(.{ color: 0x3366ee, transparent: true, opacity: 0.6 })
    let a = three.Mesh.new(wide, red)
    a.position.set(-0.5, -1, 0)
    let b = three.Mesh.new(tall, blue)
    b.position.set(0, -1, 0)
    let c = three.Mesh.new(wide, red)
    c.position.set(0.5, -1, 0)
    scene.add(a)
    scene.add(b)
    scene.add(c)
    App { renderer, scene, camera, second, step: 0 }
}
pub fn animate(mut app: App, time: f64) {
    let step = time.to_u32()
    if step != app.step {
        app.step = step
        if step == 1 { app.second.onBeforeRender = tint; app.second.onAfterRender = restore }
        if step == 2 { app.scene.overrideMaterial = three.MeshBasicMaterial.new(.{ color: 0x3355cc, opacity: 0.5 }) }
        if step == 3 { app.scene.overrideMaterial = null }
        if step == 4 { app.second.onBeforeRender = cover; app.second.onAfterRender = uncover }
        if step == 5 { app.second.onAfterRender = keep }
    }
    app.renderer.render(app.scene, app.camera)
}
pub fn resize(mut app: App, width: f64, height: f64) {}
`)
    execFileSync(resolve('tools/web/build'),['steps'],{cwd,stdio:'inherit'})
    const picture=async page=>(await page.screenshot()).toString('base64')
    const step=(page,i)=>page.evaluate(async i=>{await window.tick(i); await window.queue?.onSubmittedWorkDone()},i)
    const queue=()=>{
      const request=GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice=async function(...args){const device=await request.apply(this,args); window.queue=device.queue; return device}
    }
    await browser(cwd+'/dist',async page=>{
      await ready(page)
      const shots=[]
      for(let i=0;i<6;i++){await step(page,i); shots.push(await picture(page))}
      await browser('node_modules/three/build',async three=>{
        await three.setViewportSize(page.viewportSize())
        await three.evaluate(queue)
        await three.evaluate(async()=>{
          const T=await import('/three.webgpu.js')
          document.body.style.margin=0
          const renderer=new T.WebGPURenderer()
          renderer.setSize(innerWidth,innerHeight)
          renderer.setClearColor(0x101820,1)
          await renderer.init()
          renderer.domElement.style.display='block'
          document.body.append(renderer.domElement)
          const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,innerWidth/innerHeight,.1,100)
          camera.position.z=4
          const mesh=(geometry,material,x,y)=>{const m=new T.Mesh(geometry,material); m.position.set(x,y,0); scene.add(m); return m}
          const box=new T.BoxGeometry(),green=new T.MeshBasicMaterial({color:0x33aa55})
          mesh(box,green,-1,1)
          const second=mesh(box,new T.MeshBasicMaterial({color:0x33aa55}),1,1)
          mesh(box,green,0,1.5).position.z=-3
          const plane=new T.PlaneGeometry(.4,.4)
          mesh(plane,green,-1,0)
          mesh(plane,green,0,0)
          mesh(plane,green,1,0).scale.x=-1
          const wide=new T.BoxGeometry(1.5,.8,.1),tall=new T.BoxGeometry(.8,1.5,.1)
          const red=new T.MeshBasicMaterial({color:0xee4433,transparent:true,opacity:.5}),blue=new T.MeshBasicMaterial({color:0x3366ee,transparent:true,opacity:.6})
          mesh(wide,red,-.5,-1); mesh(tall,blue,0,-1); mesh(wide,red,.5,-1)
          window.tick=step=>{
            if(step===1){
              second.onBeforeRender=(r,s,c,g,material)=>{material.color.setHex(0xcc3311)}
              second.onAfterRender=(r,s,c,g,material)=>{if(material.color.getHex()===0xcc3311) material.color.setHex(0x33aa55)}
            }
            if(step===2) scene.overrideMaterial=new T.MeshBasicMaterial({color:0x3355cc,opacity:.5})
            if(step===3) scene.overrideMaterial=null
            if(step===4){
              second.onBeforeRender=()=>{scene.overrideMaterial=new T.MeshBasicMaterial({color:0xddbb22,opacity:.5})}
              second.onAfterRender=()=>{scene.overrideMaterial=null}
            }
            if(step===5) second.onAfterRender=()=>{}
            renderer.render(scene,camera)
          }
        })
        const failed=[]
        for(let i=0;i<6;i++){
          await step(three,i)
          const result=await three.evaluate(difference,[shots[i],await picture(three)])
          console.log('render step',i,JSON.stringify(result))
          if(result.within<.999||result.covered<.02) failed.push(i)
        }
        assert.deepEqual(failed,[],'steps that differ from r188')
      })
    },async page=>{await hook(page); await page.addInitScript(queue)})
  } finally {rmSync(cwd,{recursive:true,force:true})}
}
