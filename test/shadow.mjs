import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { Matrix4, Vector3, Box3, Object3D, PerspectiveCamera, OrthographicCamera, WebGPUCoordinateSystem } from 'three'
import { CSMFrustum } from 'three/addons/csm/CSMFrustum.js'
import { LIGHT, layout, orbit } from './stress/layout.mjs'

mkdirSync('dist',{recursive:true})
execFileSync('tools/runtime/build', ['test/shadow','shadow_test.root','dist/shadow.wasm'], {stdio:'inherit'})
const {instance:{exports:e}} = await WebAssembly.instantiate(readFileSync('dist/shadow.wasm'))
e.__wasm_call_ctors()

const golden = JSON.parse(readFileSync('test/stress/golden/frame-t10.json'))
const output = e.blood_alloc(140*8,16)
const hsl = e.blood_alloc(9*8,16)
const view = () => new Float64Array(e.memory.buffer,output,140)
function close(actual, want, what) {
  assert(Math.abs(actual-want) <= 1e-5 * Math.max(1,Math.abs(want)), `${what}: got ${actual}, want ${want}`)
}
function list(got, want, what) { want.forEach((x,i) => close(got[i], x, `${what}[${i}]`)) }

const state = e.begin()
assert(state, 'open')
const breaks = LIGHT.cascades.map(d => d / LIGHT.cascades.at(-1))
const up = new Vector3(0,1,0)
const sunPosition = new Vector3(...LIGHT.sunDirection).normalize().multiplyScalar(30)
const biasMatrix = new Matrix4().set(0.5,0,0,0.5, 0,0.5,0,0.5, 0,0,1,0, 0,0,0,1)
function sample(t) {
  const p = orbit(t)
  assert.equal(e.frame(state,p[0],p[1],p[2],output,140), 140, 'frame length')
  return view().slice()
}

// AC-3: t = 10 s against the r188 golden capture.
const f = sample(10)
const part = (f, i) => ({ start: f[i*35], end: f[i*35+1], bias: f[i*35+2], matrix: f.subarray(i*35+3, i*35+19), clip: f.subarray(i*35+19, i*35+35) })
assert.equal(golden.cascades.length, 4)
for (let i = 0; i < golden.cascades.length; i++) {
  const want = golden.cascades[i], got = part(f, i)
  close(got.start, i === 0 ? 0 : golden.breaks[i-1], `cascade[${i}].start`)
  close(got.end, golden.breaks[i], `cascade[${i}].end`)
  close(got.bias, want.bias, `cascade[${i}].bias`)
  list(got.matrix, want.matrix, `cascade[${i}].matrix`)
  // An r188 shadow camera built from the golden position, target and box gives the clip.
  const box = want.box
  const shadow = new OrthographicCamera(box[0], box[1], box[2], box[3], box[4], box[5])
  shadow.coordinateSystem = WebGPUCoordinateSystem
  shadow.position.fromArray(want.position)
  shadow.lookAt(new Vector3().fromArray(want.target))
  shadow.updateMatrixWorld(true)
  shadow.updateProjectionMatrix()
  const expectedClip = new Matrix4().multiplyMatrices(shadow.projectionMatrix, shadow.matrixWorldInverse)
  list(got.clip, expectedClip.elements, `cascade[${i}].clip`)
  // The box corners through our clip matrix land on the 0..1 clip cube.
  const clip = new Matrix4().fromArray(Array.from(got.clip))
  for (const x of [box[0], box[1]]) for (const y of [box[2], box[3]]) for (const z of [box[4], box[5]]) {
    const corner = new Vector3(x, y, -z).applyMatrix4(shadow.matrixWorld).applyMatrix4(clip)
    close(Math.abs(corner.x), 1, `cascade[${i}].box clip x`)
    close(Math.abs(corner.y), 1, `cascade[${i}].box clip y`)
    close(corner.z, z === box[4] ? 0 : 1, `cascade[${i}].box clip z`)
  }
}

// Color.setHSL in the working color space: the props' colors from layout().
new Float64Array(e.memory.buffer, hsl, 9).set(layout().props.slice(0,3).flatMap(p => p.hsl))
assert.equal(e.propColors(hsl, 9, output, 9), 9)
list(new Float64Array(e.memory.buffer, output, 9), golden.propColors.flat(), 'propColors')

// lookAt: camera down -z, other objects +z, and Matrix4.lookAt with up parallel to z.
const lookOutput = e.blood_alloc(30*8,16)
assert.equal(e.lookAt(lookOutput,30), 30)
const look = new Float64Array(e.memory.buffer, lookOutput, 30)
{
  const cam = new PerspectiveCamera(60, 16/9, 0.1, 600)
  cam.position.set(10,20,30)
  cam.lookAt(0,2,0)
  list(look.subarray(0,3), [cam.rotation.x,cam.rotation.y,cam.rotation.z], 'camera rotation')
  list(look.subarray(3,7), [cam.quaternion.x,cam.quaternion.y,cam.quaternion.z,cam.quaternion.w], 'camera quaternion')
  const parallel = new Matrix4().lookAt(new Vector3(0,5,0), new Vector3(), new Vector3(0,1,0))
  list(look.subarray(7,23), parallel.elements, 'parallel lookAt')
  const node = new Object3D()
  node.position.set(10,20,30)
  node.lookAt(0,2,0)
  list(look.subarray(23,27), [node.quaternion.x,node.quaternion.y,node.quaternion.z,node.quaternion.w], 'object quaternion')
  list(look.subarray(27,30), [node.rotation.x,node.rotation.y,node.rotation.z], 'object rotation')
}

// 20 more times of the orbit against r188 CSMFrustum, Matrix4 and Vector3 run directly in Node.
function oracle(t) {
  const camera = new PerspectiveCamera(60, 1280/720, 0.1, 600)
  camera.position.set(...orbit(t))
  camera.lookAt(0, 2, 0)
  camera.coordinateSystem = WebGPUCoordinateSystem
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
  const maxFar = LIGHT.cascades.at(-1)
  const main = new CSMFrustum({ projectionMatrix: camera.projectionMatrix, maxFar })
  const splits = []
  main.split(breaks, splits)
  const lightOrientation = new Matrix4().lookAt(sunPosition, new Vector3(), up)
  const cameraToLight = new Matrix4().multiplyMatrices(lightOrientation.clone().invert(), camera.matrixWorld)
  const lightDirection = new Vector3().subVectors(new Vector3(), sunPosition).normalize()
  const cascades = splits.map(frustum => {
    const p1 = frustum.vertices.far[0]
    const p2 = p1.distanceTo(frustum.vertices.far[2]) > p1.distanceTo(frustum.vertices.near[2])
      ? frustum.vertices.far[2] : frustum.vertices.near[2]
    const width = p1.distanceTo(p2)
    const left = -width/2, right = width/2, top = width/2, bottom = -width/2
    const texelWidth = (right-left)/LIGHT.mapSize, texelHeight = (top-bottom)/LIGHT.mapSize
    const bounds = new Box3()
    for (let j = 0; j < 4; j++) {
      bounds.expandByPoint(frustum.vertices.near[j].clone().applyMatrix4(cameraToLight))
      bounds.expandByPoint(frustum.vertices.far[j].clone().applyMatrix4(cameraToLight))
    }
    const center = new Vector3()
    bounds.getCenter(center)
    center.z = bounds.max.z + LIGHT.lightMargin
    center.x = Math.floor(center.x/texelWidth)*texelWidth
    center.y = Math.floor(center.y/texelHeight)*texelHeight
    center.applyMatrix4(lightOrientation)
    const target = center.clone().add(lightDirection)
    const shadowWorld = new Matrix4().lookAt(center, target, up)
    shadowWorld.setPosition(center.x, center.y, center.z)
    const projection = new Matrix4().makeOrthographic(left, right, top, bottom, 0.5, 500, WebGPUCoordinateSystem)
    const clip = new Matrix4().multiplyMatrices(projection, shadowWorld.clone().invert())
    const matrix = new Matrix4().multiplyMatrices(biasMatrix, clip)
    return { matrix: matrix.elements, clip: clip.elements }
  })
  return cascades
}
for (let i = 0; i < 20; i++) {
  const t = i*2 + 1
  const frame = sample(t)
  const want = oracle(t)
  want.forEach((cascade,j) => {
    const got = part(frame, j)
    close(got.start, j === 0 ? 0 : breaks[j-1], `t${t} start[${j}]`)
    close(got.end, breaks[j], `t${t} end[${j}]`)
    close(got.bias, LIGHT.bias*(j+1), `t${t} bias[${j}]`)
    list(got.matrix, cascade.matrix, `t${t} matrix[${j}]`)
    list(got.clip, cascade.clip, `t${t} clip[${j}]`)
  })
}

// The reused cascade vector does not allocate: no Wasm memory growth over 600 calls.
const before = e.memory.buffer.byteLength
for (let i = 0; i < 600; i++) {
  const p = orbit(i*0.5)
  assert.equal(e.frame(state, p[0], p[1], p[2], output, 140), 140, `call ${i}`)
}
assert.equal(e.memory.buffer.byteLength, before, 'Wasm memory grew over 600 calls')
e.dispose(state)
console.log('shadow cascades and prop colors matched r188')
