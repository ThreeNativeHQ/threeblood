import { readFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { browser } from './reference/browser.mjs'

const file = 'examples/arena/assets/warden.glb'
// The loader builds geometry only for materials without a texture (PRD-015 owns textures);
// the r188 side loads the original textured file, whose hits come from the same geometry.
function untextured(glb) {
  const jsonLength = glb.readUInt32LE(12)
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString())
  for (const m of json.materials) delete m.pbrMetallicRoughness.baseColorTexture
  const text = Buffer.from(JSON.stringify(json))
  const padded = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)])
  const bin = glb.subarray(28 + jsonLength)
  const out = Buffer.alloc(28 + padded.length + bin.length)
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(padded.length, 12); out.writeUInt32LE(0x4e4f534a, 16); padded.copy(out, 20)
  out.writeUInt32LE(bin.length, 20 + padded.length); out.writeUInt32LE(0x004e4942, 24 + padded.length); bin.copy(out, 28 + padded.length)
  return out
}
const data = untextured(readFileSync(file))

// Off-center coordinates keep rays away from shared edges, where rounding picks the face.
const rays = []
for (let y=0;y<15;y++) for (let x=0;x<15;x++) rays.push(-.4137+x*.0591, -.8213+y*.1173)
rays.push(.97,.96,-.98,.95)

const base = {
  camera:[0,1.2,4,0,0,0], root:[0,0,0,0,0,0,1,1,1], near:0, far:1e9, mask:1, armorOnly:0
}
const side = {camera:[3.1,1.9,2.7,-.31,.83,.21]}
const moved = {root:[.3,-.2,.4,.2,2.6,-.1,1.3,.8,1.1]}
const cases = [
  [0,.35,{}],[0,1.6,{}],[1,.11,{}],[1,.47,{}],[2,.23,{}],[2,.45,{}],[3,.12,{}],[3,.31,{}],
  [0,2.35,{}],[1,1.73,{}],[2,.81,{}],[3,.58,{}],[3,1.02,{}],
  [1,.11,side],[2,.45,side],[1,.47,moved],[2,.23,{...side,...moved}],
  [2,.23,{near:3.8,far:4.1}],[2,.23,{mask:2}],[2,.23,{armorOnly:1}],[4,.27,{}],[5,.12,{}]
].map(([clip,seconds,options])=>({clip,seconds,...base,...options}))

mkdirSync('dist',{recursive:true})
execFileSync('tools/runtime/build', ['test/playback','playback_test.root','dist/playback.wasm'],{stdio:'inherit'})
const {instance:{exports:e}} = await WebAssembly.instantiate(readFileSync('dist/playback.wasm'))
e.__wasm_call_ctors()
const capacity = 1<<17
const [input,setup,coords,out] = [data.length,19*8,rays.length*8,capacity*8].map(n=>e.blood_alloc(n,16))
assert(input && setup && coords && out)

function pick(c, bytes=data) {
  new Uint8Array(e.memory.buffer,input,bytes.length).set(bytes)
  new Float64Array(e.memory.buffer,setup,19).set([...c.camera,...c.root,c.near,c.far,c.mask,c.armorOnly])
  new Float64Array(e.memory.buffer,coords,rays.length).set(rays)
  const n = e.pick(input,bytes.length,setup,19,coords,rays.length,out,capacity,c.clip,c.seconds)
  return Array.from(new Float64Array(e.memory.buffer,out,n))
}

await browser('node_modules/three',async page=>{
  await page.route('**/warden.glb',route=>route.fulfill({path:file,contentType:'model/gltf-binary'}))
  await page.addScriptTag({type:'importmap',content:JSON.stringify({imports:{three:'/build/three.webgpu.js'}})})
  const results = await page.evaluate(async ({cases,rays})=>{
    const {WebGPURenderer,AnimationMixer,PerspectiveCamera,Raycaster,Vector2,WebGPUCoordinateSystem,REVISION} = await import('three')
    const {GLTFLoader} = await import('/examples/jsm/loaders/GLTFLoader.js')
    if (REVISION !== '188') throw Error('Wrong reference '+REVISION)
    const bytes = await (await fetch('/warden.glb')).arrayBuffer()
    const renderer = new WebGPURenderer()
    renderer.setSize(640,360)
    await renderer.init()
    if (!renderer.backend.isWebGPUBackend) throw Error('Expected WebGPU')
    const results = []
    for (const c of cases) {
      const asset = await new GLTFLoader().parseAsync(bytes,'')
      const root = asset.scene
      const [x,y,z,rx,ry,rz,...scale] = c.root
      root.position.set(x,y,z)
      root.rotation.set(rx,ry,rz)
      root.scale.set(...scale)
      const mixer = new AnimationMixer(root)
      if (c.clip >= 3) {
        const run = mixer.clipAction(asset.animations[1]).play()
        const attack=mixer.clipAction(asset.animations[2]).play().crossFadeFrom(run,.5,false)
        if (c.clip === 4) run.stop()
        if (c.clip === 5) {
          mixer.update(.51)
          run.reset().play().crossFadeFrom(attack,.5,false)
        }
      } else mixer.clipAction(asset.animations[c.clip]).play()
      if(c.clip===5) mixer.update(c.seconds)
      else mixer.setTime(c.seconds)
      root.updateMatrixWorld(true)
      const armor = root.getObjectByName('Armor')
      armor.layers.mask = c.mask
      const camera = new PerspectiveCamera(50,16/9,.1,100)
      camera.coordinateSystem = WebGPUCoordinateSystem
      camera.updateProjectionMatrix()
      camera.position.fromArray(c.camera)
      camera.rotation.set(...c.camera.slice(3))
      camera.updateMatrixWorld(true)
      const caster = new Raycaster()
      caster.near = c.near
      caster.far = c.far
      const values = [], counts = [], ids = []
      for (let i=0;i<rays.length;i+=2) {
        caster.setFromCamera(new Vector2(rays[i],rays[i+1]),camera)
        values.push(...caster.ray.origin,...caster.ray.direction)
        const hits = c.armorOnly ? caster.intersectObject(armor,false) : caster.intersectObject(root)
        values.push(hits.length)
        counts.push(hits.length)
        for (const h of hits) {
          const id = ['Armor','RightSigil','LeftSigil'].indexOf(h.object.name)
          ids.push(id)
          values.push(id,h.faceIndex,h.face.a,h.face.b,h.face.c,h.distance,
            ...h.point,...h.barycoord,...h.normal,...h.face.normal,...h.uv)
        }
      }
      renderer.render(root,camera)
      if (!renderer.info.render.calls) throw Error('No reference render')
      armor.skeleton.update()
      // GPU bone textures pad to a square. Compare only actual joint matrices.
      values.push(...armor.skeleton.boneMatrices.subarray(0,armor.skeleton.bones.length*16))
      armor.material.map.source.data.close()
      results.push({values,counts,ids})
    }
    renderer.dispose()
    return results
  },{cases,rays})

  let hits=0, misses=0, layered=0, worst=0
  const objects = new Set()
  results.forEach(({values,counts,ids},i)=>{
    const actual = pick(cases[i])
    assert.equal(actual.length,values.length,'case '+i+' length')
    values.forEach((x,j)=>{
      const error = Math.abs(x-actual[j])/(1+Math.abs(x))
      assert(error <= 1e-10,'case '+i+', slot '+j+' got '+actual[j]+' expected '+x)
      worst = Math.max(worst,error)
    })
    for (const n of counts) { hits+=n; misses+=n===0; layered+=n>1 }
    for (const id of ids) objects.add(id)
  })
  assert(misses && layered,'Rays must cover misses and sorted multiple hits')
  assert.deepEqual([...objects].sort(),[0,1,2],'Rays must reach the skin and both sigils')
  // The same rays must hit different triangles at different times, or the pose is ignored.
  assert.notDeepEqual(results[2].values,results[3].values)
  assert.notDeepEqual(results[4].values,results[5].values)
  assert(results[18].ids.length && !results[18].ids.includes(0),'Layers must hide the armor')
  assert(results[19].ids.length && results[19].ids.every(id=>id===0),'Armor pick must exclude the sigils')
  assert(results[17].ids.length < results[4].ids.length,'Near and far must drop hits')
  console.log(`${cases.length} poses, ${cases.length*rays.length/2} rays: ${hits} hits, ${misses} misses, ${layered} rays with sorted multiple hits matched r188 (worst relative error ${worst.toExponential(1)})`)
})
assert.equal(pick(cases[0],data.subarray(0,100)).length,0)
