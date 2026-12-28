import {compare} from './reference/capture.mjs'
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
fn make(scene: three.Object3D) -> Set {
    let set = Set {}
    for i: u32 in 0..4 {
        let geometry = three.BoxGeometry.new(0.5, 0.5, 0.5)
        let material = if i == 3 { three.MeshStandardMaterial.new(.{ color: 0x44aa88 }) } else { three.MeshBasicMaterial.new(.{ color: 0x8844aa }) }
        let node = if i == 1 { three.InstancedMesh.new(geometry, material, 3) } else { three.Mesh.new(geometry, material) }
        if i == 1 {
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
        scene.add(node)
        set.nodes.push(node)
        set.geometries.push(geometry)
        set.materials.push(material)
    }
    set
}
fn drop(scene: three.Object3D, set: Set) {
    for node in set.nodes { scene.remove(node); node.dispose() }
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
      .replace(render,`drop(app.scene, app.kept)
    app.kept = make(app.scene)
    let now = make(app.scene)
    ${render}
    drop(app.scene, now)`)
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
