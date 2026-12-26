// Original Warden model. Run node test/assets/warden.mjs to regenerate the CC0 GLB.
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { Vector3 } from 'three'

const gltf = {
  asset: {version:'2.0', generator:'ThreeBlood Warden', copyright:'CC0-1.0'},
  scene:0, scenes:[{name:'Warden', nodes:[0,1]}],
  nodes:[], meshes:[], skins:[], animations:[], accessors:[], bufferViews:[],
  materials:[{name:'Enamel', pbrMetallicRoughness:{baseColorTexture:{index:0}, metallicFactor:0, roughnessFactor:0.75}}],
  textures:[{source:0,sampler:0}], samplers:[{magFilter:9728,minFilter:9728}]
}
const bin = []
let length = 0
function view(bytes) {
  const index = gltf.bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.length})-1
  const pad = Buffer.alloc((4-bytes.length%4)%4)
  bin.push(bytes,pad)
  length += bytes.length + pad.length
  return index
}
function accessor(data, type, componentType = 5126, limits = false) {
  const ArrayType = {5126:Float32Array,5123:Uint16Array,5121:Uint8Array}[componentType]
  const array = new ArrayType(data)
  const n = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[type]
  const entry = {bufferView:view(Buffer.from(array.buffer)),componentType,type,count:data.length/n}
  if (limits) {
    entry.min = Array(n).fill(Infinity)
    entry.max = Array(n).fill(-Infinity)
    array.forEach((x,i)=>{
      entry.min[i%n] = Math.min(entry.min[i%n],x)
      entry.max[i%n] = Math.max(entry.max[i%n],x)
    })
  }
  return gltf.accessors.push(entry)-1
}
function u32(n) {
  const out = Buffer.alloc(4)
  out.writeUInt32BE(n>>>0)
  return out
}
function chunk(type, data) {
  const bytes = Buffer.concat([Buffer.from(type),data])
  let crc = -1
  for (const byte of bytes) {
    crc ^= byte
    for (let i=0;i<8;i++) crc = (crc>>>1)^((crc&1) ? 0xedb88320 : 0)
  }
  return Buffer.concat([u32(data.length),bytes,u32(~crc)])
}
const palette = ['101628','293654','41577c','819dc1','d6f3fb','128b98','1ed3c6','b6ffef','985326','ec9132','ffdb76','673354','c53e48','fc7951','073d54','195f7b']
const png = Buffer.concat([
  Buffer.from('89504e470d0a1a0a','hex'),
  chunk('IHDR',Buffer.concat([u32(16),u32(1),Buffer.from([8,2,0,0,0])])),
  chunk('IDAT',deflateSync(Buffer.from('00'+palette.join(''),'hex'))),
  chunk('IEND',Buffer.alloc(0))
])
gltf.images = [{mimeType:'image/png',bufferView:view(png)}]

const nodes = gltf.nodes
nodes.push({name:'Armor',mesh:0,skin:0})
const bones = []
function joint(name, parent, x, y, z=0) {
  const id = nodes.length
  const at = [x,y,z]
  const translation = parent ? at.map((v,i)=>v-bones[parent-1][i]) : at
  nodes.push({name,translation})
  if (parent) (nodes[parent].children ??= []).push(id)
  bones.push(at)
  return id
}
const hips = joint('Hips',0,0,.88)
const chest = joint('Chest',hips,0,1.1)
const head = joint('Head',chest,0,1.55)
const arms = [], legs = [], knees = []
for (const sign of [-1,1]) {
  const side = sign<0 ? 'Right' : 'Left'
  arms.push(joint(side+'Arm',chest,sign*.38,1.43))
  const leg = joint(side+'Leg',hips,sign*.18,.88)
  legs.push(leg)
  knees.push(joint(side+'Shin',leg,sign*.18,.48))
}
const inverse = bones.flatMap(([x,y,z])=>[1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,-z,1])
gltf.skins.push({joints:bones.map((_,i)=>i+1),inverseBindMatrices:accessor(inverse,'MAT4')})

let positions=[], normals=[], uv=[], indices=[], joints=[], weights=[]
function face(points, color, bone) {
  const offset = positions.length/3
  const [a,b,c] = points.map(p=>new Vector3(...p))
  const normal = b.sub(a).cross(c.sub(a)).normalize()
  for (const p of points) {
    positions.push(...p)
    normals.push(...normal)
    uv.push((color+.5)/16,.5)
    joints.push(bone-1,0,0,0)
    weights.push(1,0,0,0)
  }
  for (let i=2;i<points.length;i++) indices.push(offset,offset+i-1,offset+i)
}
// Stacked octagonal profiles. Each ring specifies height, half width/depth, side color and Z shift.
function plate(bone,x,z,profile) {
  let last
  for (const [y,w,d,color,shift=0] of profile) {
    const ring = [[1,.5],[.5,1],[-.5,1],[-1,.5],[-1,-.5],[-.5,-1],[.5,-1],[1,-.5]]
      .map(([u,v])=>[x+u*w,y,z+shift+v*d])
    if (!last) face(ring,color,bone)
    else for(let i=0;i<8;i++) {
      const j = (i+1)%8
      face([last[i],ring[i],ring[j],last[j]],color,bone)
    }
    last = ring
  }
  face(last.reverse(),profile.at(-1)[3],bone)
}
function mesh(name,skinned) {
  const attributes = {POSITION:accessor(positions,'VEC3',5126,true), NORMAL:accessor(normals,'VEC3'), TEXCOORD_0:accessor(uv,'VEC2')}
  if (skinned) Object.assign(attributes,{JOINTS_0:accessor(joints,'VEC4',5121),WEIGHTS_0:accessor(weights,'VEC4')})
  gltf.meshes.push({name, primitives:[{attributes,indices:accessor(indices,'SCALAR',5123),material:0}]})
  positions=[]; normals=[]; uv=[]; indices=[]; joints=[]; weights=[]
}
plate(hips,0,0,[[.73,.3,.175,0],[.9,.27,.17,1],[.95,.28,.18,8],[1.01,.27,.185,9],[1.17,.22,.15,0]])
plate(hips,0,.18,[[.89,.06,.03,8],[.96,.1,.035,10],[1.03,.055,.025,9]])
plate(chest,0,0,[[1.02,.23,.17,1],[1.1,.265,.185,2],[1.15,.27,.19,8],[1.33,.34,.225,14],[1.46,.335,.195,15],[1.54,.195,.15,5]])
plate(chest,0,.218,[[1.16,.012,.01,9],[1.34,.115,.04,9],[1.46,.025,.015,10]])
plate(chest,0,.253,[[1.25,.008,.01,5],[1.34,.06,.015,6],[1.40,.005,.005,7]])
plate(chest,0,-.2,[[.47,.325,.032,11,-.26],[.57,.32,.038,9,-.22],[1.42,.26,.045,12],[1.52,.135,.02,13]])
plate(chest,0,0,[[1.43,.18,.18,11],[1.5,.255,.225,12],[1.56,.24,.2,13],[1.61,.2,.18,12]])
plate(head,0,.005,[[1.53,.145,.165,0],[1.63,.24,.21,1],[1.79,.245,.24,0],[1.82,.265,.25,9],[1.96,.23,.23,2],[2.035,.14,.15,3]])
plate(head,0,.222,[[1.687,.1,.015,5],[1.735,.165,.027,6],[1.76,.13,.022,7]])
plate(head,0,0,[[1.81,.038,.26,8],[1.97,.06,.23,9],[2.075,.035,.15,10]])
plate(head,0,-.04,[[2.01,.055,.125,11],[2.15,.07,.14,12,-.045],[2.2,.035,.055,13,-.185]])
for (const [i,sign] of [-1,1].entries()) {
  const x=sign*.40, l=sign*.18
  plate(legs[i],l,0,[[.42,.112,.105,0],[.72,.142,.13,1],[.88,.135,.14,2]])
  plate(knees[i],l,0,[[0,.148,.215,0,.06],[.07,.15,.22,1,.06],[.17,.13,.18,2,.045],[.22,.115,.11,0],[.39,.135,.126,15],[.42,.14,.135,9],[.51,.124,.125,2]])
  plate(knees[i],l,.13,[[.36,.04,.03,1],[.46,.11,.045,2],[.55,.05,.026,3]])
  plate(arms[i],x,0,[[.82,.095,.105,0],[.94,.118,.125,1],[1.02,.118,.13,9],[1.18,.104,.113,15],[1.28,.09,.11,0],[1.47,.105,.12,1]])
  plate(arms[i],x,0,[[1.29,.17,.186,8],[1.345,.18,.19,10],[1.49,.15,.17,2],[1.565,.098,.12,3]])
  plate(head,sign*.213,0,[[1.61,.05,.105,8],[1.785,.065,.12,9],[1.91,.04,.09,2]])
}
const hilt = positions.length
plate(arms[0],-.4,.015,[[.76,.04,.04,9],[1.005,.033,.03,8],[1.04,.14,.05,10],[1.08,.135,.05,9]])
plate(arms[0],-.4,.015,[[1.075,.078,.028,5,.012],[1.22,.088,.025,6,.06],[1.72,.068,.021,4,.3],[1.88,.003,.002,7,.37]])
// Tip the blade out of the shoulder and away from the body.
for (let i=hilt; i<positions.length; i+=3) {
  const dx = positions[i]+.4, dy = positions[i+1]-.9, nx = normals[i], ny = normals[i+1]
  const a = .38, c = Math.cos(a), s = Math.sin(a)
  positions[i] = -.4 + c*dx - s*dy
  positions[i+1] = .9 + s*dx + c*dy
  normals[i] = c*nx-s*ny
  normals[i+1] = s*nx+c*ny
}
mesh('WardenArmor',true)
plate(1,0,0,[[-.07,.005,.01,5],[0,.052,.035,6],[.068,.005,.01,7]])
mesh('Sigil',false)
for (const [i,id] of arms.entries()) {
  nodes[id].children=[nodes.length]
  nodes.push({name:i?'LeftSigil':'RightSigil',mesh:1,translation:[i?.02:-.02,0,.185]})
}
function clip(name,duration,tracks) {
  const times = accessor([0,.25,.5,.75,1].map(t=>duration*t),'SCALAR',5126,true)
  const samplers=[], channels=[]
  for (const [node,axis,keys] of tracks) {
    const values = keys.flatMap(a=>[axis===0?Math.sin(a/2):0,axis===1?Math.sin(a/2):0,axis===2?Math.sin(a/2):0,Math.cos(a/2)])
    samplers.push({input:times,output:accessor(values,'VEC4')})
    channels.push({sampler:channels.length,target:{node,path:'rotation'}})
  }
  gltf.animations.push({name,samplers,channels})
}
clip('Idle',2,[[chest,0,[-.04,0,.04,0,-.04]],[head,1,[0,.15,0,-.15,0]]])
clip('Run',.8,[[chest,0,[.16,.24,.16,.24,.16]],...arms.map((id,i)=>[id,0,[.55,0,-.55,0,.55].map(a=>i?a:-a)]),
  ...legs.map((id,i)=>[id,0,[.7,0,-.7,0,.7].map(a=>i?-a:a)]),...knees.map((id,i)=>[id,0,i?[.1,.8,.3,.1,.1]:[.3,.1,.1,.8,.3]])])
clip('Attack',.6,[[chest,1,[0,-.62,.5,.22,0]],[arms[0],0,[0,-1.8,-1.1,-.55,0]],[arms[1],0,[0,.48,-.36,-.14,0]]])
gltf.buffers=[{byteLength:length}]
const json = Buffer.from(JSON.stringify(gltf))
const header = Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)])
const total = 28+header.length+length
const le = n=>u32(n).reverse()
const file = Buffer.concat([Buffer.from('glTF'),le(2),le(total),le(header.length),Buffer.from('JSON'),header,le(length),Buffer.from('BIN\0'),...bin])
writeFileSync(new URL('../../examples/arena/assets/warden.glb',import.meta.url),file)
