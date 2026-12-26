import { readFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'
import { browser } from './reference/browser.mjs'
import { createAssetQueue } from '../host/web/assets/queue.js'

const file = 'examples/arena/assets/warden.glb'
const data = readFileSync(file)
const jsonEnd = data.readUInt32LE(12) + 20
const json = JSON.parse(data.toString('utf8',20,jsonEnd))
const cases = [[0,.35],[1,.11],[1,.47],[2,.23],[2,.45],[3,.12],[3,.31]]

mkdirSync('dist',{recursive:true})
execFileSync(process.env.BLOOD || '.tools/blood', [
  'build','asset_test.root','--release','--emit','cdylib','--target','wasm32-unknown-unknown','-o','dist/assets.wasm'
],{stdio:'inherit'})
const {instance:{exports:e}} = await WebAssembly.instantiate(readFileSync('dist/assets.wasm'))
e.__wasm_call_ctors()
const input = e.blood_alloc(data.length+4096,16)
const out = e.blood_alloc(4096*8,16)
assert(input && out)
function sample(bytes, clip=0, time=0, trace=false) {
  new Uint8Array(e.memory.buffer,input,bytes.length).set(bytes)
  return e.sample(input,bytes.length,out,trace ? 4096 : 0,clip,time)
}
assert.equal(sample(data),1)

const packedLength = 178673
const packed = e.blood_alloc(packedLength,16)
assert(packed)
assert.equal(e.pack(input,data.length,packed,packedLength-1),0)
new Uint8Array(e.memory.buffer,packed,packedLength).fill(0xff)
assert.equal(e.pack(input,data.length,packed,packedLength),packedLength)
const gpu = Buffer.from(new Uint8Array(e.memory.buffer,packed,packedLength))
assert.deepEqual([0,4,8].map(i=>gpu.readUInt32LE(i)),[3056,4908,117])
const range = view=>{
  const begin = jsonEnd+8+view.byteOffset
  return data.subarray(begin,begin+view.byteLength)
}
const accessor = i=>range(json.bufferViews[json.accessors[i].bufferView])
const indexStart = 12+3056*52
assert.deepEqual(gpu.subarray(indexStart+4908*4),range(json.bufferViews[0]))
let vertexBase=0, indexOffset=indexStart
const rigid=[]
for (const node of json.nodes.filter(n=>n.mesh !== undefined)) {
  const {attributes:a,indices} = json.meshes[node.mesh].primitives[0]
  const count = json.accessors[a.POSITION].count
  const slot = {RightSigil:3,LeftSigil:6}[node.name]
  for(let i=0;i<count;i++){
    const offset = 12+(vertexBase+i)*52
    const src=(attr,width)=>accessor(a[attr]).subarray(i*width,(i+1)*width)
    assert.deepEqual(gpu.subarray(offset+12,offset+24),src('NORMAL',12))
    assert.deepEqual(gpu.subarray(offset+24,offset+32),src('TEXCOORD_0',8))
    if (slot === undefined) {
      assert.deepEqual(gpu.subarray(offset,offset+12),src('POSITION',12))
      assert.deepEqual(gpu.subarray(offset+32,offset+36),src('JOINTS_0',4))
      assert.deepEqual(gpu.subarray(offset+36,offset+52),src('WEIGHTS_0',16))
    } else {
      assert.equal(gpu.readUInt32LE(offset+32),slot)
      assert.deepEqual([36,40,44,48].map(k=>gpu.readFloatLE(offset+k)),[1,0,0,0])
      rigid.push({slot,position:new Vector3(...[0,4,8].map(k=>gpu.readFloatLE(offset+k)))})
    }
  }
  const source = accessor(indices)
  for (let i=0;i<source.length;i+=2) {
    assert.equal(gpu.readUInt32LE(indexOffset),vertexBase+source.readUInt16LE(i))
    indexOffset+=4
  }
  vertexBase+=count
}
assert.equal(indexOffset,indexStart+4908*4)
assert.equal(vertexBase,3056)
assert.equal(rigid.length,160)
for (const size of [0,11,19,27,jsonEnd,data.length-1]) assert.equal(sample(data.subarray(0,size)),0)
function change(mutator) {
  const doc = structuredClone(json)
  mutator(doc)
  const encoded = Buffer.from(JSON.stringify(doc))
  const padded = Buffer.concat([encoded,Buffer.alloc((4-encoded.length%4)%4,32)])
  const bytes = Buffer.concat([data.subarray(0,20),padded,data.subarray(jsonEnd)])
  bytes.writeUInt32LE(bytes.length,8)
  bytes.writeUInt32LE(padded.length,12)
  return bytes
}
for (const mutate of [
  d=>d.buffers[0].byteLength++,
  d=>d.buffers[0].uri='https://invalid.example/evil.bin',
  d=>d.images[0].uri='../secret.png',
  d=>d.accessors[0].count=Number.MAX_SAFE_INTEGER,
  d=>d.accessors[1].byteOffset=1,
  d=>d.bufferViews[1].byteLength=1,
  d=>d.bufferViews[1].byteOffset=Number.MAX_SAFE_INTEGER,
  d=>d.skins[0].joints[1]=999,
  d=>d.nodes[1].children.push(1),
  d=>d.nodes[0].mesh=99,
  d=>d.animations[0].channels[0].sampler=100
]) assert.equal(sample(change(mutate)),0,String(mutate))
for (const [accessor, value, width] of [[6,65535,2],[4,255,1],[1,0x7fc00000,4]]) {
  const buf = Buffer.from(data)
  buf.writeUIntLE(value,jsonEnd+8+json.bufferViews[json.accessors[accessor].bufferView].byteOffset,width)
  assert.equal(sample(buf),0)
}
const png = json.bufferViews[json.images[0].bufferView]
const bomb = Buffer.from(data)
bomb.writeUInt32BE(100000,jsonEnd+8+png.byteOffset+16)
assert.equal(sample(bomb),0)

await browser('node_modules/three',async page=>{
  await page.route('**/queue.js',route=>route.fulfill({path:'host/web/assets/queue.js',contentType:'text/javascript'}))
  await page.route('**/warden.glb',route=>route.fulfill({path:file,contentType:'model/gltf-binary'}))
  await page.addScriptTag({type:'importmap',content:JSON.stringify({imports:{three:'/build/three.webgpu.js'}})})
  const results = await page.evaluate(async ({cases,png,binStart})=>{
    const {createAssetQueue} = await import('/queue.js')
    const {AnimationMixer, Vector3} = await import('three')
    const {GLTFLoader} = await import('/examples/jsm/loaders/GLTFLoader.js')
    const queue = createAssetQueue()
    await queue.request(1,'warden.glb')
    let bytes,bitmap
    queue.drain(r=>{bytes = r.data})
    await queue.decode(1,bytes.subarray(binStart+png.byteOffset,binStart+png.byteOffset+png.byteLength))
    queue.drain(r=>{bitmap=r.bitmap})
    if (bitmap.width !== 16 || bitmap.height !== 1) throw Error('Wrong texture')
    bitmap.close()
    const results=[]
    for (const [clip,seconds] of cases) {
      const asset = await new GLTFLoader().parseAsync(bytes.buffer,'')
      const mixer = new AnimationMixer(asset.scene)
      if (clip === 3) {
        const run = mixer.clipAction(asset.animations[1]).play()
        mixer.clipAction(asset.animations[2]).play().crossFadeFrom(run,.5,false)
      } else mixer.clipAction(asset.animations[clip]).play()
      mixer.setTime(seconds)
      asset.scene.updateMatrixWorld(true)
      const armor = asset.scene.getObjectByName('Armor')
      armor.skeleton.update()
      const result=[]
      function name(s) { result.push(s.length,...new TextEncoder().encode(s)) }
      for(const anim of asset.animations) name(anim.name)
      result.push(...armor.skeleton.boneMatrices,armor.geometry.attributes.position.array.byteLength,png.byteLength)
      const right = asset.scene.getObjectByName('RightSigil'), left = asset.scene.getObjectByName('LeftSigil')
      if (right.geometry !== left.geometry || right.material !== left.material) throw Error('Reference sharing changed')
      right.geometry.name='Shared'
      right.material.name='Both'
      for (const sigil of [right,left]) { name(sigil.geometry.name); name(sigil.material.name) }
      asset.scene.traverse(node=>{
        name(node.name)
        result.push(node.children.length,...node.matrixWorld.elements)
      })
      const sigils=[]
      for (const mesh of [right,left]) {
        const position = mesh.geometry.attributes.position
        for(let i=0;i<position.count;i++) {
          sigils.push(new Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld).toArray())
        }
      }
      results.push({result,sigils})
      armor.material.map.source.data.close()
    }
    return results
  },{cases,png,binStart:jsonEnd+8})
  results.forEach(({result:expected,sigils},i)=>{
    const n=sample(data,...cases[i],true)
    assert.equal(n,expected.length)
    const actual=new Float64Array(e.memory.buffer,out,n)
    rigid.forEach(({position,slot},vertex)=>{
      const bone = new Matrix4().fromArray(actual,16+slot*16)
      const moved = position.clone().applyMatrix4(bone)
      assert(moved.distanceTo(new Vector3(...sigils[vertex])) < 1e-5, 'Rigid sigil placement mismatch')
    })
    expected.forEach((x,j)=>{
      const tolerance = j>=16 && j<160 ? 1e-5 : 1e-10
      const ok = x===0 || !Number.isFinite(x) ? Object.is(x,actual[j]) : Math.abs(x-actual[j])<=tolerance*(1+Math.abs(x))
      assert(ok, 'case '+i+', slot '+j+' got '+actual[j]+' expected '+x)
    })
  })
})
console.log('Packed all 3056 vertices, 4908 indices, 117 texture bytes and verified animated sigils')
console.log('Warden hierarchy, shared geometry, skin matrices and seven clip and crossfade samples matched r188')

// Resolve fetch and decode out of order to exercise both sides of the generation guard.
const queue = createAssetQueue()
for (const path of ['../warden.glb','a/../warden.glb','//server/x.glb','https://x/a.glb','a%2fb.glb','a\\b.glb','/a.glb','a.png'])
  assert.throws(()=>queue.request(1,path),/relative GLB/)
const originalFetch = globalThis.fetch
const originalDecode = globalThis.createImageBitmap
const responses=[]
const defer=()=>new Promise(resolve=>responses.push(resolve))
try {
  globalThis.fetch = defer
  globalThis.createImageBitmap = defer
  const results = []
  function drain() { queue.drain(result=>results.push(result)) }
  const stale = queue.request(1,'old.glb')
  const current = queue.request(2,'new.glb')
  responses[1](new Response(data))
  await current
  responses[0](new Response(data))
  await stale
  drain()
  assert.equal(results.length,1)
  assert.equal(results[0].generation,2)
  assert(Buffer.from(results[0].data).equals(data))
  const start = jsonEnd+8+png.byteOffset
  let closed=0
  const decode = queue.decode(2,data.subarray(start,start+png.byteLength))
  queue.dispose()
  responses[2]({close(){closed++}})
  await decode
  drain()
  assert.equal(closed,1)
  assert.equal(results.length,1)
  assert.throws(()=>queue.request(2,'old.glb'),/generation/)
  let id=2
  for (const response of [
    new Response(null,{status:404}),
    new Response(data.subarray(0,40)),
    new Response(data,{headers:{'Content-Length': 9*1024*1024}}),
    new Response(Buffer.concat([data,Buffer.from([1])]))
  ]) {
    globalThis.fetch=async()=>response
    await queue.request(++id,'failed.glb')
    drain()
    assert(results.at(-1).error)
    assert.equal(results.at(-1).generation,id)
  }
  globalThis.fetch=async()=>new Response(data)
  await queue.request(++id,'warden.glb')
  drain()
  await queue.decode(id,bomb.subarray(start,start+png.byteLength))
  drain()
  assert.match(results.at(-1).error,/Invalid PNG/)
  assert.equal(responses.length,3,'PNG bomb reached decoder')
  console.log('Asset bounds, path restrictions, fetch errors and stale completions passed')
} finally {
  queue.dispose()
  globalThis.fetch = originalFetch
  if (originalDecode) globalThis.createImageBitmap = originalDecode
  else delete globalThis.createImageBitmap
}
