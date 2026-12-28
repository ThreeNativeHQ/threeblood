import {compare} from './reference/capture.mjs'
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
    const render='app.renderer.render(app.scene, app.camera)'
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
      const app=e.start(64,64,0)
      const draw=await replay(device,canvas)
      const n=e.frame(app,i,ptr,1024)
      draw(new Uint32Array(e.memory.buffer,ptr,n),new Float32Array(e.memory.buffer,ptr,n),n)
      if(live.size!==4) throw Error('Expected depth, draws, vertices and indices')
      if(i===0){
        // Half-alpha linear gray should read back as unpremultiplied sRGB.
        const words=new Uint32Array([3,14,64,64,64,64,14,2,0,0,0,0,0,0])
        const floats=new Float32Array(words.buffer)
        floats.set([.25,.25,.25,.5],9)
        draw(words,floats,words.length)
        const ctx=new OffscreenCanvas(1,1).getContext('2d')
        ctx.drawImage(canvas,0,0)
        const pixel=ctx.getImageData(0,0,1,1).data
        if(pixel.some((v,j)=>Math.abs(v-(j===3?128:137))>2)) throw Error('Bad clear '+pixel)
      }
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
