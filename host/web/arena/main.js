import {createAssetQueue} from './queue.js'

const byId = id => document.getElementById(id)
const veil = byId('veil')
const title = document.querySelector('h1')
const canvas = document.querySelector('canvas')
const assets = createAssetQueue()
const controls = new Map([['KeyW',1],['KeyS',2],['KeyA',4],['KeyD',8],['Space',16],
  ['KeyR',32],['ArrowLeft',64],['ArrowRight',128],['ArrowUp',1],['ArrowDown',2]])
const held = new Set()
let keys = 0, taps = 0, stopped = false
function fail(error) {
  stopped = true
  veil.hidden = false
  title.textContent = 'Arena unavailable'
  byId('notice').textContent = error.message
}
async function receive(request) {
  await request
  let result
  assets.drain(data => {result=data})
  if (!result || result.error) throw Error(result?.error || 'Asset unavailable')
  return result
}

async function start() {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter) throw Error('WebGPU unavailable. Use a browser with hardware acceleration.')
  const device = await adapter.requestDevice()
  device.onuncapturederror = e => fail(e.error)
  device.lost.then(info => { if (!stopped) fail(Error('WebGPU device lost. ' + info.message)) })
  const context = canvas.getContext('webgpu')
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({device,format,alphaMode:'opaque'})
  const [module,code,{data}] = await Promise.all([
    WebAssembly.compileStreaming(fetch('./app.wasm')),
    fetch('./court.wgsl').then(r=>r.text()),
    receive(assets.request(1,'assets/warden.glb'))
  ])
  if(WebAssembly.Module.imports(module).length) throw Error('Unexpected engine import')
  const {exports:e} = await WebAssembly.instantiate(module)
  e.__wasm_call_ctors()
  const alloc = size => {
    const ptr = e.blood_alloc(size,16) >>> 0
    if(!ptr) throw Error('Out of Wasm memory')
    return ptr
  }
  const input = alloc(data.length), capacity=262144, packed = alloc(capacity)
  new Uint8Array(e.memory.buffer,input,data.length).set(data)
  const state = e.start(input,data.length,packed,capacity)
  if(!state) throw Error('Invalid character model')
  e.blood_free(input,data.length)
  const [vertices,indices,png] = new Uint32Array(e.memory.buffer,packed,3)
  const end = 12+vertices*52+indices*4
  if(!vertices || !indices || indices%3 || !png || end+png>capacity) throw Error('Invalid geometry')
  function upload(ptr,size,usage) {
    const buffer = device.createBuffer({size,usage:usage|GPUBufferUsage.COPY_DST})
    device.queue.writeBuffer(buffer,0,e.memory.buffer,ptr,size)
    return buffer
  }
  const body = upload(packed+12,vertices*52,GPUBufferUsage.VERTEX)
  const faces = upload(packed+12+vertices*52,indices*4,GPUBufferUsage.INDEX)
  const {bitmap} = await receive(assets.decode(1,new Uint8Array(e.memory.buffer,packed+end,png)))
  e.blood_free(packed,capacity)
  const palette = device.createTexture({format:'rgba8unorm',size:[bitmap.width,bitmap.height],
    usage: GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT})
  device.queue.copyExternalImageToTexture({source:bitmap},{texture:palette},[bitmap.width,bitmap.height])
  bitmap.close()
  const max = 150000*9, ptr=alloc(max*4)
  const count = e.court(ptr,max)
  if(!count || count%3 || count*9>max) throw Error('Invalid court')
  const world = upload(ptr,count*36,GPUBufferUsage.VERTEX)
  e.blood_free(ptr,max*4)

  const shader = device.createShaderModule({code})
  const errors = (await shader.getCompilationInfo()).messages.filter(x=>x.type==='error')
  if(errors.length) throw Error(errors.map(e=>e.lineNum+' '+e.message).join('\n'))
  const words = 1504, output=alloc(words*4)
  const scene = device.createBuffer({size:words*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
  const frameLayout = device.createBindGroupLayout({entries:[
    {binding:0,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'read-only-storage'}}
  ]})
  const lighting = device.createBindGroupLayout({entries:[
    {binding:0,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'depth'}},
    {binding:1,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'comparison'}},
    {binding:2,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}}
  ]})
  const shadow = device.createTexture({size:[2048,2048],format:'depth32float',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING})
  const shadowView = shadow.createView()
  const frameGroup = device.createBindGroup({layout:frameLayout,entries:[{binding:0,resource:{buffer:scene}}]})
  const lightGroup = device.createBindGroup({layout:lighting,entries:[
    {binding:0,resource:shadowView},
    {binding:1,resource:device.createSampler({compare:'less-equal',magFilter:'linear',minFilter:'linear'})},
    {binding:2,resource:palette.createView()}
  ]})
  const stone = [{arrayStride:36,attributes:[
    {shaderLocation:0,offset:0,format:'float32x3'}, {shaderLocation:1,offset:12,format:'float32x3'}, {shaderLocation:2,offset:24,format:'float32x3'}
  ]}]
  const rig = [{arrayStride:52,attributes:[
    {shaderLocation:0,offset:0,format:'float32x3'}, {shaderLocation:1,offset:12,format:'float32x3'},
    {shaderLocation:2,offset:24,format:'float32x2'}, {shaderLocation:3,offset:32,format:'uint8x4'}, {shaderLocation:4,offset:36,format:'float32x4'}
  ]}]
  const shadowLayout = device.createPipelineLayout({bindGroupLayouts:[frameLayout]})
  const layout = device.createPipelineLayout({bindGroupLayouts:[frameLayout,lighting]})
  function pipeline(entryPoint,buffers,fragment) {
    return device.createRenderPipelineAsync({
      layout:fragment?layout:shadowLayout,
      vertex:{module:shader,entryPoint,buffers},
      fragment:fragment?{module:shader,entryPoint:fragment,targets:[{format}]}:undefined,
      depthStencil:{format:fragment?'depth24plus':'depth32float',depthCompare:'less-equal',depthWriteEnabled:entryPoint!=='sky'}
    })
  }
  const [skydome, terrain, knight, castStone, castRig] = await Promise.all([
    pipeline('sky',[],'horizon'), pipeline('terrain',stone,'lit'), pipeline('knight',rig,'lit'),
    pipeline('castStone',stone), pipeline('castRig',rig)
  ])
  function draw(pass, architecture, character) {
    pass.setPipeline(architecture)
    pass.setBindGroup(0,frameGroup)
    pass.setVertexBuffer(0,world)
    pass.draw(count)
    pass.setPipeline(character)
    pass.setVertexBuffer(0,body)
    pass.setIndexBuffer(faces,'uint32')
    pass.drawIndexed(indices,9)
    pass.end()
  }

  let depth, view, last, prevHp, prevKills, prevStatus
  function resize() {
    canvas.width = Math.max(1,Math.min(device.limits.maxTextureDimension2D, innerWidth))
    canvas.height = Math.max(1,Math.min(device.limits.maxTextureDimension2D, innerHeight))
    depth?.destroy()
    depth = device.createTexture({size:[canvas.width,canvas.height],format:'depth24plus',usage:GPUTextureUsage.RENDER_ATTACHMENT})
    view = depth.createView()
  }
  resize()
  addEventListener('resize',resize)
  addEventListener('keydown',ev=>{
    if(!controls.has(ev.code) || ev.ctrlKey || ev.metaKey || ev.altKey) return
    ev.preventDefault()
    if (!ev.repeat) taps |= controls.get(ev.code)
    held.add(ev.code)
    keys |= controls.get(ev.code)
  })
  addEventListener('keyup',ev=>{
    if(!held.delete(ev.code)) return
    keys=0
    for(const code of held) keys |= controls.get(code)
  })
  addEventListener('blur',()=>{held.clear(); keys=0; taps=0; last=undefined})
  let disposed=false
  addEventListener('pagehide',event=>{
    if(event.persisted || disposed) return
    disposed=true
    stopped = true
    e.dispose(state)
    e.blood_free(output,words*4)
    assets.dispose()
    device.destroy()
  })
  let frame
  function tick(time) {
    if(stopped) return
    try {
      const dt = last===undefined ? 0 : Math.min(0.1,Math.max(0,(time-last)/1000))
      last = time
      const size = e.frame(state,dt,keys|taps,canvas.width/canvas.height,output,words)
      taps = 0
      if(size!==words) throw Error('Invalid frame')
      if(frame?.buffer!==e.memory.buffer) frame=new Float32Array(e.memory.buffer,output,words)
      device.queue.writeBuffer(scene,0,frame)
      const encoder=device.createCommandEncoder()
      const shadows=encoder.beginRenderPass({colorAttachments:[],depthStencilAttachment:{
        view:shadowView,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'}})
      draw(shadows,castStone,castRig)
      const pass=encoder.beginRenderPass({colorAttachments:[{
        view:context.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store'}],
        depthStencilAttachment:{view,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'discard'}})
      pass.setPipeline(skydome)
      pass.setBindGroup(0,frameGroup)
      pass.setBindGroup(1,lightGroup)
      pass.draw(3)
      draw(pass,terrain,knight)
      device.queue.submit([encoder.finish()])
      if(prevHp!==frame[26]){
        prevHp=frame[26]
        byId('health').setAttribute('aria-valuenow',prevHp)
        byId('hp').style.transform='scaleX('+prevHp/100+')'
      }
      if(prevKills!==frame[25]){
        prevKills=frame[25]
        byId('count').textContent=prevKills+' / 8'
      }
      if(prevStatus!==frame[24]){
        prevStatus=frame[24]
        veil.hidden=!prevStatus
        title.textContent=prevStatus===1?'Victory':'Defeated'
        byId('notice').textContent='Press R to restart'
      }
      byId('flash').style.opacity=frame[45]*2
      requestAnimationFrame(tick)
    } catch(error) {fail(error)}
  }
  requestAnimationFrame(tick)
}
start().catch(fail)
