import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { named } from '../host/web/gpu/trap.js'
import { decode, gpu } from './reference/frame.mjs'

const { Object3D, Group, Scene, Mesh, BoxGeometry, MeshBasicMaterial, InstancedMesh, LOD, PerspectiveCamera, OrthographicCamera, ArrayCamera, CubeCamera, StereoCamera, Camera, Raycaster, Vector2, Vector3, Vector4, Quaternion, Euler, Matrix4, Frustum, Clock, Timer, WebGLCoordinateSystem, WebGPUCoordinateSystem, Sphere, Box3 } = THREE

const temp = mkdtempSync(join(tmpdir(), 'threeblood-cameras-'))
let module
try {
  const wasm = join(temp, 'cameras.wasm')
  execFileSync('tools/runtime/build', ['test/cameras', 'cameras_test.root', wasm], { stdio: 'inherit' })
  module = await WebAssembly.compile(readFileSync(wasm))
} finally { rmSync(temp, { recursive: true }) }
async function engine() {
  const { exports } = await WebAssembly.instantiate(module)
  exports.__wasm_call_ctors()
  return named(exports)
}

let t
const number = x => t.push(x)
const flag = x => { assert.equal(typeof x, 'boolean'); t.push(+x) }
const text = s => t.push(s.length, ...Buffer.from(s))
const vector2 = v => t.push(v.x, v.y)
const vector3 = v => t.push(v.x, v.y, v.z)
const turn = q => t.push(q.x, q.y, q.z, q.w)
const matrix = m => t.push(...m.elements)
const coordinate = value => t.push(value === null ? -1 : value)

// One extra pure mesh plus the loaded GLB, with the same transforms on both sides.
function buildWorld(asset) {
  const scene = new Scene()
  scene.name = 'Stage'
  const material = new MeshBasicMaterial()
  const rig = new Group()
  rig.position.set(0.35, 0.15, -0.1)
  rig.rotation.set(-0.12, 0.08, 0.06)
  rig.scale.set(0.95, 1.05, 1.0)
  const box = new Mesh(new BoxGeometry(1.5, 2.25, 3.0), material)
  box.name = 'Box'
  box.position.set(0.25, -0.4, 0.75)
  box.rotation.set(0.35, -0.6, 0.2)
  box.scale.set(1.2, 0.8, 1.1)
  rig.add(box)
  scene.add(rig)
  const instanced = new InstancedMesh(new BoxGeometry(0.8, 0.8, 0.8), material, 4)
  instanced.name = 'Instances'
  const m = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), s = new Vector3()
  const seeds = [-1.6, 0.3, 0.4, -0.5, -0.2, 0.5]
  for (let i = 0; i < 4; i++) {
    p.set(seeds[i] + 0.1, seeds[i] * 0.5 + 0.4, 0.2 - seeds[i] * 0.25)
    e.set(0.2 * (i - 1), 0.45, -0.15 * i)
    q.setFromEuler(e)
    const scale = 0.75 + 0.15 * i
    s.set(scale, 1.0 + 0.2 * i, scale * 0.9)
    m.compose(p, q, s)
    instanced.setMatrixAt(i, m)
  }
  instanced.position.set(-1.5, 0.2, 0.5)
  instanced.rotation.set(0.1, 0.4, -0.2)
  instanced.scale.set(0.9, 1.1, 1.0)
  scene.add(instanced)
  const lod = new LOD()
  lod.name = 'Lod'
  const lodNear = new Mesh(new BoxGeometry(0.5, 0.5, 0.5), material)
  lodNear.name = 'LodNear'
  lodNear.position.set(1.2, 0.9, -0.2)
  const lodFar = new Mesh(new BoxGeometry(0.7, 0.7, 0.7), material)
  lodFar.name = 'LodFar'
  lodFar.position.set(1.2, 0.9, -0.2)
  lod.addLevel(lodNear, 0)
  lod.addLevel(lodFar, 8)
  lod.position.set(0.4, 0.2, -0.3)
  scene.add(lod)
  asset.scene.position.set(-0.4, 0.3, -0.2)
  asset.scene.rotation.set(0.15, -0.5, 0.25)
  asset.scene.scale.set(1.25, 0.85, 1.1)
  asset.scene.getObjectByName('BoneA').rotation.set(0.35, -0.25, 0.4)
  const boneB = asset.scene.getObjectByName('BoneB')
  boneB.position.set(0.25, 0.7, -0.15)
  boneB.rotation.set(-0.2, 0.55, 0.3)
  scene.add(asset.scene)
  scene.updateMatrixWorld(true)
  return scene
}

let stats = null
function hitTrace(h) {
  if (stats) {
    stats.count++
    stats.names.add(h.object.name)
    if (h.instanceId !== undefined) stats.instance++
  }
  number(h.distance)
  vector3(h.point)
  vector3(h.normal)
  vector3(h.face.normal)
  vector3(h.barycoord)
  vector2(h.uv)
  number(h.faceIndex)
  number(h.face.a)
  number(h.face.b)
  number(h.face.c)
  number(h.face.materialIndex)
  number(h.instanceId === undefined ? -1 : h.instanceId)
  text(h.object.name)
}
function traceList(hits) {
  number(hits.length)
  for (const h of hits) hitTrace(h)
}

// A small GLB: an unskinned bent quad named Panel, a skinned quad named Skin on two bones, and a double-sided material on Panel.
function glbFixture() {
  const chunks = []
  let length = 0
  const views = [], accessors = []
  const view = bytes => {
    while (length % 4) { chunks.push(Buffer.alloc(1)); length++ }
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length })
    chunks.push(bytes)
    length += bytes.length
    return views.length - 1
  }
  const f32 = values => Buffer.from(new Float32Array(values).buffer)
  const u16 = values => Buffer.from(new Uint16Array(values).buffer)
  const accessor = (bytes, componentType, type, count) => {
    accessors.push({ bufferView: view(bytes), componentType, count, type })
    return accessors.length - 1
  }
  const unit = v => { const d = Math.hypot(v[0], v[1], v[2]); return [v[0] / d, v[1] / d, v[2] / d] }
  const position = positions => {
    const rounded = positions.map(Math.fround)
    const id = accessor(f32(rounded), 5126, 'VEC3', 4)
    const min = [], max = []
    for (let k = 0; k < 3; k++) {
      const values = rounded.filter((_, i) => i % 3 === k)
      min.push(Math.min(...values)); max.push(Math.max(...values))
    }
    accessors[id].min = min; accessors[id].max = max
    return id
  }
  const mesh = (positions, normals, uvs, indices, joints, weights) => {
    const flatNormals = normals.flatMap(unit)
    const attributes = {
      POSITION: position(positions),
      NORMAL: accessor(f32(flatNormals), 5126, 'VEC3', 4),
      TEXCOORD_0: accessor(f32(uvs), 5126, 'VEC2', 4)
    }
    if (joints) {
      attributes.JOINTS_0 = accessor(Buffer.from(joints), 5121, 'VEC4', 4)
      attributes.WEIGHTS_0 = accessor(f32(weights), 5126, 'VEC4', 4)
    }
    return { attributes, indices: accessor(u16(indices), 5123, 'SCALAR', indices.length), material: 0, mode: 4 }
  }
  const panel = mesh(
    [-0.8, -0.6, 0.05, 0.85, -0.55, -0.1, 0.75, 0.65, 0.15, -0.7, 0.7, 0.0],
    [[0.2, 0.1, 0.96], [-0.15, 0.05, 0.98], [0.1, 0.2, 0.97], [-0.1, -0.15, 0.98]],
    [0.125, 0.25, 0.9, 0.3, 0.85, 0.8, 0.1, 0.75],
    [0, 1, 2, 0, 2, 3])
  panel.material = 1
  const skin = mesh(
    [-0.6, 0.3, 0.1, 0.5, 0.25, -0.05, 0.55, 1.15, 0.12, -0.55, 1.2, 0.0],
    [[0.1, 0.2, 0.97], [-0.2, 0.1, 0.97], [0.05, 0.1, 0.99], [-0.1, 0.15, 0.98]],
    [0.2, 0.1, 0.8, 0.15, 0.75, 0.9, 0.15, 0.85],
    [0, 1, 2, 0, 2, 3],
    [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    [1, 0, 0, 0, 1, 0, 0, 0, 0.6, 0.4, 0, 0, 0.6, 0.4, 0, 0])
  const inverses = accessor(f32([
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.7, 0, 1,
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1.3, 0, 1
  ]), 5126, 'MAT4', 2)
  const pad = (4 - length % 4) % 4
  if (pad) { chunks.push(Buffer.alloc(pad)); length += pad }
  const bin = Buffer.concat(chunks)
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ name: 'Asset', nodes: [0, 1, 2] }],
    nodes: [
      { name: 'Panel', mesh: 0 },
      { name: 'Skin', mesh: 1, skin: 0 },
      { name: 'BoneA', translation: [0, 0.7, 0], children: [3] },
      { name: 'BoneB', translation: [0, 0.6, 0] }
    ],
    meshes: [{ name: 'PanelMesh', primitives: [panel] }, { name: 'SkinMesh', primitives: [skin] }],
    skins: [{ name: 'Rig', joints: [2, 3], inverseBindMatrices: inverses }],
    materials: [{ name: 'Mat', pbrMetallicRoughness: { baseColorFactor: [0.8, 0.5, 0.3, 1.0], metallicFactor: 0.0, roughnessFactor: 0.75 } },
      { name: 'Both', doubleSided: true }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: views,
    accessors
  }
  const jsonText = Buffer.from(JSON.stringify(json))
  const jsonChunk = Buffer.concat([jsonText, Buffer.alloc((4 - jsonText.length % 4) % 4, 0x20)])
  const out = Buffer.alloc(12 + 8 + jsonChunk.length + 8 + bin.length)
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(jsonChunk.length, 12); out.writeUInt32LE(0x4e4f534a, 16); jsonChunk.copy(out, 20)
  const binAt = 20 + jsonChunk.length
  out.writeUInt32LE(bin.length, binAt); out.writeUInt32LE(0x004e4942, binAt + 4); bin.copy(out, binAt + 8)
  return out
}
const glb = glbFixture()
const glbBuffer = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length)

// Seeded rays: origin xyz and target xyz, then a few explicit ones aimed at each kind of mesh.
const pickRays = []
{
  let seed = 1234567
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  for (let i = 0; i < 40; i++) {
    const ox = -1.9 + rnd() * 3.8, oy = -1.3 + rnd() * 3.4, oz = 2.6 + rnd() * 1.6
    pickRays.push(ox, oy, oz, ox * 0.25 + (rnd() - 0.5) * 0.7, 0.45 + (rnd() - 0.5) * 1.3, -0.3 + (rnd() - 0.5) * 0.5)
  }
  const aimed = [
    [0.6, 0.3, 3.4, 0.1, -0.1, 0.6],      // the parented box
    [1.6, 1.1, 2.5, 1.6, 1.1, -0.5],      // the LOD near level
    [1.6, 1.1, 9.0, 1.6, 1.1, -0.5],      // the LOD far level
    [-0.1, 0.6, 3.2, -0.1, 0.55, 0.0],    // the skinned quad
    [0.1, 0.1, 3.0, 0.0, 0.0, 0.0],       // the loaded panel
    [-1.6, 0.6, 3.0, -1.6, 0.5, 0.4]      // an instance
  ]
  for (const ray of aimed) pickRays.push(...ray)
}

const cameraInput = [
  0.7, -1.1, 4.2, 0.35, -0.4, 0.15, 1.2, 0.85, 0.9,
  62, 1.6, 0.3, 120, 1.35, 18, 35, 2.5,
  1920, 1080, 120, 40, 960, 540,
  -4, 6, 3.5, -3, 1.25,
  0.1, 0.2, 0.3, 0.4, 7.5, 28
]
const rayInput = [0.9, -0.4, 2.6, -0.12, 0.2, -1.0, 0.5, 40, 0, 0, 1.25, 0.15, 30]

const programs = {
  async camera() {
    const d = cameraInput
    {
      const camera = new PerspectiveCamera(d[9], d[10], d[11], d[12])
      text(camera.type)
      flag(Boolean(camera.isCamera))
      flag(Boolean(camera.isPerspectiveCamera))
      flag(Boolean(camera.isOrthographicCamera))
      flag(Boolean(camera.isArrayCamera))
      coordinate(camera.coordinateSystem)
      flag(camera.reversedDepth)
      camera.zoom = d[13]; camera.focus = d[14]; camera.filmGauge = d[15]; camera.filmOffset = d[16]
      camera.updateProjectionMatrix()
      number(camera.fov); number(camera.aspect); number(camera.near); number(camera.far)
      number(camera.zoom); number(camera.focus); number(camera.filmGauge); number(camera.filmOffset)
      matrix(camera.projectionMatrix)
      matrix(camera.projectionMatrixInverse)
      number(camera.getFilmWidth()); number(camera.getFilmHeight()); number(camera.getFocalLength()); number(camera.getEffectiveFOV())
      flag(camera.view === null)
      camera.setViewOffset(d[17], d[18], d[19], d[20], d[21], d[22])
      number(camera.aspect)
      flag(camera.view.enabled)
      number(camera.view.fullWidth); number(camera.view.fullHeight); number(camera.view.offsetX)
      number(camera.view.offsetY); number(camera.view.width); number(camera.view.height)
      matrix(camera.projectionMatrix)
      matrix(camera.projectionMatrixInverse)
      const minTarget = new Vector2(), maxTarget = new Vector2()
      camera.getViewBounds(d[32], minTarget, maxTarget)
      vector2(minTarget); vector2(maxTarget)
      const size = new Vector2()
      camera.getViewSize(d[32], size)
      vector2(size)
      camera.clearViewOffset()
      flag(camera.view === null)
      flag(camera.view.enabled)
      matrix(camera.projectionMatrix)
      camera.setFocalLength(d[33])
      number(camera.fov)
      matrix(camera.projectionMatrix)
      camera.viewport = new Vector4(d[28], d[29], d[30], d[31])
      flag(camera.viewport == null)
      number(camera.viewport.x); number(camera.viewport.y); number(camera.viewport.z); number(camera.viewport.w)
      camera.viewport = null
      flag(camera.viewport == null)
      camera.coordinateSystem = WebGPUCoordinateSystem
      camera.updateProjectionMatrix()
      matrix(camera.projectionMatrix)
      matrix(camera.projectionMatrixInverse)
      camera.coordinateSystem = WebGLCoordinateSystem
      camera.position.set(d[0], d[1], d[2])
      camera.rotation.set(d[3], d[4], d[5])
      camera.scale.set(d[6], d[7], d[8])
      camera.updateMatrixWorld(true)
      matrix(camera.matrixWorld)
      matrix(camera.matrixWorldInverse)
      camera.lookAt(d[0] + 1, d[1] - 0.5, d[2] - 2)
      camera.updateMatrixWorld(true)
      turn(camera.quaternion)
      matrix(camera.matrixWorld)
      const direction = new Vector3()
      camera.getWorldDirection(direction)
      vector3(direction)
      const copy = camera.clone()
      camera.fov = 30; camera.zoom = 2.5; camera.updateProjectionMatrix()
      copy.updateProjectionMatrix()
      text(copy.type)
      number(copy.fov); number(copy.zoom); number(copy.focus); number(copy.filmGauge); number(copy.filmOffset)
      number(copy.aspect); number(copy.near); number(copy.far)
      matrix(copy.projectionMatrix)
      coordinate(copy.coordinateSystem)
      flag(copy.view === null)
      matrix(copy.matrixWorldInverse)
    }
    {
      const camera = new OrthographicCamera(d[23], d[24], d[25], d[26], d[11], d[12])
      text(camera.type)
      flag(Boolean(camera.isCamera))
      flag(Boolean(camera.isOrthographicCamera))
      flag(Boolean(camera.isPerspectiveCamera))
      coordinate(camera.coordinateSystem)
      flag(camera.reversedDepth)
      camera.zoom = d[27]
      camera.updateProjectionMatrix()
      number(camera.left); number(camera.right); number(camera.top); number(camera.bottom)
      number(camera.near); number(camera.far); number(camera.zoom)
      matrix(camera.projectionMatrix)
      matrix(camera.projectionMatrixInverse)
      flag(camera.view === null)
      camera.setViewOffset(d[17], d[18], d[19], d[20], d[21], d[22])
      flag(camera.view.enabled)
      number(camera.view.fullWidth); number(camera.view.fullHeight); number(camera.view.offsetX)
      number(camera.view.offsetY); number(camera.view.width); number(camera.view.height)
      matrix(camera.projectionMatrix)
      matrix(camera.projectionMatrixInverse)
      camera.clearViewOffset()
      flag(camera.view.enabled)
      matrix(camera.projectionMatrix)
      camera.coordinateSystem = WebGPUCoordinateSystem
      camera.updateProjectionMatrix()
      matrix(camera.projectionMatrix)
      camera.position.set(d[0], d[1], d[2])
      camera.rotation.set(d[3], d[4], d[5])
      camera.scale.set(d[6], d[7], d[8])
      camera.updateMatrixWorld(true)
      matrix(camera.matrixWorld)
      matrix(camera.matrixWorldInverse)
    }
    {
      const left = new PerspectiveCamera(d[9], d[10], d[11], d[12])
      const right = new PerspectiveCamera(d[9] * 0.5 + 15, d[10] * 0.5, d[11], d[12])
      const list = [left, right]
      const camera = new ArrayCamera(list)
      text(camera.type)
      flag(Boolean(camera.isArrayCamera))
      flag(Boolean(camera.isMultiViewCamera))
      flag(Boolean(camera.isCamera))
      flag(Boolean(camera.isPerspectiveCamera))
      flag(Boolean(camera.perCameraFrustumCulled))
      number(camera.cameras.length)
      flag(camera.cameras[0] === left)
      flag(camera.cameras[1] === right)
      flag(camera.cameras[0] === right)
      camera.perCameraFrustumCulled = true
      flag(Boolean(camera.perCameraFrustumCulled))
      number(camera.fov); number(camera.aspect)
      coordinate(camera.coordinateSystem)
      camera.position.set(d[0], d[1], d[2])
      camera.rotation.set(d[3], d[4], d[5])
      camera.updateMatrixWorld(true)
      matrix(camera.matrixWorld)
      matrix(left.matrixWorld)
      matrix(right.matrixWorld)
      flag(camera.getObjectByProperty('isArrayCamera', true) === camera)
      const single = new PerspectiveCamera()
      flag(single.getObjectByProperty('isArrayCamera', true) == null)
      const empty = new ArrayCamera()
      number(empty.cameras.length)
      text(empty.type)
      // A clone has its own empty list. copy() leaves the list, the flag, the viewport and reversed depth alone.
      const clone = camera.clone()
      number(clone.cameras.length)
      flag(clone.isArrayCamera)
      flag(clone.perCameraFrustumCulled)
      clone.cameras = [right]
      number(camera.cameras.length)
      const kept = new ArrayCamera([right])
      kept.viewport = new Vector4(1, 2, 3, 4)
      kept.perCameraFrustumCulled = true
      kept.copy(empty)
      number(kept.cameras.length)
      flag(kept.cameras[0] === right)
      flag(kept.perCameraFrustumCulled)
      number(kept.viewport.z)
      kept.cameras = [left, right]
      number(empty.cameras.length)
    }
    {
      const camera = new CubeCamera(d[11], d[12], { width: 1234 })
      text(camera.type)
      flag(Boolean(camera.isCamera))
      flag(Boolean(camera.isPerspectiveCamera))
      coordinate(camera.coordinateSystem)
      number(camera.renderTarget.width)
      number(camera.activeMipmapLevel)
      number(camera.children.length)
      for (const child of camera.children) {
        text(child.type)
        number(child.fov); number(child.aspect); number(child.near); number(child.far)
        number(child.layers.mask)
        flag(child.matrixAutoUpdate)
      }
      camera.activeMipmapLevel = 2
      number(camera.activeMipmapLevel)
      camera.coordinateSystem = WebGLCoordinateSystem
      camera.updateCoordinateSystem()
      coordinate(camera.coordinateSystem)
      for (const child of camera.children) {
        number(child.layers.mask)
        vector3(child.up)
        turn(child.quaternion)
        matrix(child.matrixWorld)
      }
      camera.layers.enable(2)
      camera.coordinateSystem = WebGPUCoordinateSystem
      camera.updateCoordinateSystem()
      coordinate(camera.coordinateSystem)
      for (const child of camera.children) {
        number(child.layers.mask)
        vector3(child.up)
        turn(child.quaternion)
        matrix(child.matrixWorld)
      }
    }
    {
      const camera = new PerspectiveCamera(d[9], d[10], d[11], d[12])
      camera.zoom = d[13]; camera.focus = d[14]
      camera.position.set(d[0], d[1], d[2])
      camera.rotation.set(d[3], d[4], d[5])
      camera.scale.set(d[6], d[7], d[8])
      camera.updateMatrixWorld(true)
      camera.updateProjectionMatrix()
      const stereo = new StereoCamera()
      text(stereo.type)
      number(stereo.aspect)
      number(stereo.eyeSep)
      const left = stereo.cameraL, right = stereo.cameraR
      for (const eye of [left, right]) {
        text(eye.type)
        number(eye.fov); number(eye.aspect); number(eye.near); number(eye.far); number(eye.zoom)
        number(eye.layers.mask)
        flag(eye.matrixAutoUpdate)
      }
      stereo.aspect = d[10]
      stereo.eyeSep = d[13] * 0.1
      stereo.update(camera)
      matrix(left.projectionMatrix); matrix(right.projectionMatrix)
      matrix(left.matrix); matrix(right.matrix)
      flag(left.matrixWorldNeedsUpdate); flag(right.matrixWorldNeedsUpdate)
      left.updateMatrixWorld(); right.updateMatrixWorld()
      matrix(left.matrixWorld); matrix(right.matrixWorld)
      camera.focus = d[14] * 1.5
      stereo.update(camera)
      matrix(left.projectionMatrix); matrix(right.projectionMatrix)
      camera.updateMatrixWorld(true)
      camera.zoom = d[13] * 1.25
      stereo.eyeSep = d[13] * 0.2
      stereo.update(camera)
      matrix(left.projectionMatrix); matrix(right.projectionMatrix)
      matrix(left.matrix); matrix(right.matrix)
      vector3(new Vector3(left.matrixWorld.elements[12], left.matrixWorld.elements[13], left.matrixWorld.elements[14]))
    }
    {
      const camera = new Camera()
      text(camera.type)
      flag(Boolean(camera.isCamera)); flag(Boolean(camera.isPerspectiveCamera)); flag(Boolean(camera.isOrthographicCamera))
      coordinate(camera.coordinateSystem)
      flag(camera.reversedDepth)
      matrix(camera.projectionMatrix)
      matrix(camera.projectionMatrixInverse)
      matrix(camera.matrixWorldInverse)
      flag(camera.viewport == null)
      camera.viewport = new Vector4(1, 2, 3, 4)
      number(camera.viewport.z)
      camera.viewport = null
      flag(camera.viewport == null)
    }
    return t
  },

  async ray() {
    const d = rayInput
    const bare = new Raycaster()
    vector3(bare.ray.origin)
    vector3(bare.ray.direction)
    number(bare.near)
    number(bare.far)
    flag(bare.camera === null)
    number(bare.layers.mask)
    number(bare.params.Line.threshold)
    number(bare.params.Points.threshold)
    bare.params.Line.threshold = 2.5
    number(bare.params.Line.threshold)
    bare.layers.enable(3)
    number(bare.layers.mask)

    const origin = new Vector3(d[0], d[1], d[2])
    const direction = new Vector3(d[3], d[4], d[5])
    direction.normalize()
    const caster = new Raycaster(origin, direction, d[6], d[7])
    vector3(caster.ray.origin)
    vector3(caster.ray.direction)
    number(caster.near)
    number(caster.far)
    flag(caster.camera === null)
    caster.set(origin, direction)
    vector3(caster.ray.origin)
    vector3(caster.ray.direction)

    const camera = new PerspectiveCamera(50, d[10], d[11], d[12])
    camera.position.set(d[0], d[1], d[2])
    camera.rotation.set(d[3], d[4], d[5])
    camera.updateMatrixWorld(true)
    caster.setFromCamera(new Vector2(d[10], -d[10] * 0.5), camera)
    vector3(caster.ray.origin)
    vector3(caster.ray.direction)
    flag(caster.camera === camera)
    camera.coordinateSystem = WebGPUCoordinateSystem
    camera.updateProjectionMatrix()
    caster.setFromCamera(new Vector2(-0.7, 0.35), camera)
    vector3(caster.ray.origin)
    vector3(caster.ray.direction)
    camera.coordinateSystem = WebGLCoordinateSystem
    camera.updateProjectionMatrix()

    const ortho = new OrthographicCamera(-2.0, 3.0, 1.5, -2.5, 0.25, 60.0)
    ortho.position.set(d[0] * 0.5, d[1] * 0.5, d[2] * 0.5)
    ortho.rotation.set(d[4] * 0.5, d[3] * 0.5, d[5] * 0.25)
    ortho.updateMatrixWorld(true)
    caster.setFromCamera(new Vector2(d[10] - 1.0, d[10] * 0.25), ortho)
    vector3(caster.ray.origin)
    vector3(caster.ray.direction)
    flag(caster.camera === ortho)
    ortho.coordinateSystem = WebGPUCoordinateSystem
    ortho.updateProjectionMatrix()
    caster.setFromCamera(new Vector2(0.3, -0.6), ortho)
    vector3(caster.ray.origin)
    vector3(caster.ray.direction)

    const controller = new Group()
    controller.position.set(d[0], d[1], d[2])
    controller.rotation.set(d[3], d[4], d[5])
    controller.updateMatrixWorld(true)
    caster.setFromXRController(controller)
    vector3(caster.ray.origin)
    vector3(caster.ray.direction)
    return t
  },

  async pick() {
    const loader = new GLTFLoader()
    const asset = await loader.parseAsync(glbBuffer, '')
    const scene = buildWorld(asset)
    const caster = new Raycaster()
    stats = { count: 0, instance: 0, names: new Set(), misses: 0 }
    for (let i = 0; i < pickRays.length / 6; i++) {
      const o = i * 6
      const origin = new Vector3(pickRays[o], pickRays[o + 1], pickRays[o + 2])
      const direction = new Vector3(pickRays[o + 3] - pickRays[o], pickRays[o + 4] - pickRays[o + 1], pickRays[o + 5] - pickRays[o + 2])
      direction.normalize()
      caster.set(origin, direction)
      const hits = caster.intersectObject(scene, true)
      if (hits.length === 0) stats.misses++
      traceList(hits)
    }
    for (const name of ['Box', 'Instances', 'Panel', 'Skin', 'LodNear', 'LodFar']) assert(stats.names.has(name), `no hit on ${name}: ${[...stats.names]}`)
    assert(stats.instance > 0, 'no instanceId hit')
    assert(stats.count > 30, `only ${stats.count} hits`)
    assert(stats.misses > 0, 'no ray missed')
    stats = null
    const box = scene.getObjectByName('Box')
    const dir = new Vector3(-0.1, -0.05, -1.0)
    dir.normalize()
    const directCaster = new Raycaster(new Vector3(0.6, 0.4, 3.0), dir)
    const direct = []
    box.raycast(directCaster, direct)
    assert(direct.length > 0, 'direct Box.raycast found nothing')
    traceList(direct)
    traceList(caster.intersectObjects(scene.children))
    const subset = [box, scene.getObjectByName('Instances')]
    traceList(caster.intersectObjects(subset, false))

    const rayDir = new Vector3(-0.15, 0.05, -1.0)
    rayDir.normalize()
    const layerCaster = new Raycaster(new Vector3(0.6, -0.2, 3.5), rayDir, 0.0, Infinity)
    box.layers.mask = 2
    traceList(layerCaster.intersectObject(box, false))
    layerCaster.layers.set(2)
    traceList(layerCaster.intersectObject(box, false))
    layerCaster.layers.set(0)
    box.layers.mask = 1
    layerCaster.near = 2.0
    layerCaster.far = 3.0
    traceList(layerCaster.intersectObject(box, false))
    layerCaster.near = 0.0
    layerCaster.far = Infinity

    const lod = scene.getObjectByName('Lod')
    const down = new Vector3(0.0, 0.0, -1.0)
    const lodCaster = new Raycaster(new Vector3(1.6, 1.1, 2.5), down, 0.0, Infinity)
    traceList(lodCaster.intersectObject(lod, false))
    lodCaster.set(new Vector3(1.6, 1.1, 9.0), down)
    traceList(lodCaster.intersectObject(lod, false))

    // The skinned mesh keeps its skeleton after the model is duplicated and after it leaves its GLTF group.
    const twin = SkeletonUtils.clone(asset.scene)
    twin.position.set(1.6, 0.3, -0.2)
    const twinBoneB = twin.getObjectByName('BoneB')
    twinBoneB.position.set(-0.3, 0.5, 0.2)
    twinBoneB.rotation.set(0.3, -0.4, 0.2)
    scene.add(twin)
    scene.updateMatrixWorld(true)
    const twinSkin = twin.getObjectByName('Skin')
    const twinOrigins = [1.9, 0.6, 3.2, 1.7, 0.9, 3.0, 2.1, 0.8, 3.0, 1.9, 1.1, 2.8]
    const twinTargets = [1.9, 0.55, 0.0, 1.75, 0.85, 0.0, 2.05, 0.75, 0.0, 1.9, 1.05, 0.0]
    let twinHits = 0
    for (let i = 0; i < 4; i++) {
      const o = new Vector3(twinOrigins[i * 3], twinOrigins[i * 3 + 1], twinOrigins[i * 3 + 2])
      const d = new Vector3(twinTargets[i * 3] - twinOrigins[i * 3], twinTargets[i * 3 + 1] - twinOrigins[i * 3 + 1], twinTargets[i * 3 + 2] - twinOrigins[i * 3 + 2])
      d.normalize()
      caster.set(o, d)
      const hits = caster.intersectObject(twinSkin, false)
      twinHits += hits.length
      traceList(hits)
    }
    assert(twinHits > 0, 'no hit on the duplicated skinned mesh')
    const skin = scene.getObjectByName('Skin')
    const holder = new Group()
    holder.position.set(1.5, -0.5, 0.25)
    holder.rotation.set(0.2, 0.3, -0.1)
    scene.add(holder)
    holder.attach(skin)
    scene.updateMatrixWorld(true)
    const skinOrigins = [-0.1, 0.6, 3.2, -0.3, 0.8, 3.0, 0.1, 0.95, 3.0, 0.3, 0.6, 3.2]
    const skinTargets = [-0.1, 0.55, 0.0, -0.25, 0.75, 0.0, 0.05, 0.9, 0.0, 0.25, 0.55, 0.0]
    let movedHits = 0
    for (let i = 0; i < 4; i++) {
      const o = new Vector3(skinOrigins[i * 3], skinOrigins[i * 3 + 1], skinOrigins[i * 3 + 2])
      const d = new Vector3(skinTargets[i * 3] - skinOrigins[i * 3], skinTargets[i * 3 + 1] - skinOrigins[i * 3 + 1], skinTargets[i * 3 + 2] - skinOrigins[i * 3 + 2])
      d.normalize()
      caster.set(o, d)
      const hits = caster.intersectObject(skin, false)
      movedHits += hits.length
      traceList(hits)
    }
    assert(movedHits > 0, 'no hit on the reparented skinned mesh')
    let partHits = 0
    skin.geometry.setDrawRange(3, 3)
    for (let i = 0; i < 4; i++) {
      const o = new Vector3(skinOrigins[i * 3], skinOrigins[i * 3 + 1], skinOrigins[i * 3 + 2])
      caster.set(o, new Vector3(skinTargets[i * 3], skinTargets[i * 3 + 1], skinTargets[i * 3 + 2]).sub(o).normalize())
      const hits = caster.intersectObject(skin, false)
      partHits += hits.length
      traceList(hits)
    }
    skin.geometry.setDrawRange(0, Infinity)
    assert(partHits < movedHits, 'the draw range of a loaded geometry limits the picks')

    // Material side on a box, a loaded quad, an instanced mesh and a mirrored mesh, from both sides.
    {
      const sideCaster = new Raycaster()
      const sideOrigins = [0.15, 0.1, 3.0, 0.15, 0.1, 0.0, 0.15, 0.1, -3.0, 0.15, 0.1, 0.0]
      const sideTargets = [0.15, 0.1, 0.0, 0.15, 0.1, 3.0, 0.15, 0.1, 0.0, 0.15, 0.1, -3.0]
      const sides = [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]
      const expectedCounts = [[1, 0, 1, 0], [1, 1, 1, 1], [2, 1, 2, 1]]
      const castSide = (target, material, origins, targets, count, side, label, expected) => {
        material.side = side
        const counts = []
        for (let j = 0; j < count; j++) {
          const o = new Vector3(origins[j * 3], origins[j * 3 + 1], origins[j * 3 + 2])
          const d = new Vector3(targets[j * 3] - o.x, targets[j * 3 + 1] - o.y, targets[j * 3 + 2] - o.z)
          d.normalize()
          sideCaster.set(o, d)
          const hits = sideCaster.intersectObject(target, false)
          counts.push(hits.length)
          number(side)
          traceList(hits)
        }
        if (expected) assert.deepEqual(counts, expected, `${label} side ${side} hit counts ${counts}`)
        return counts
      }
      const sideMaterial = new MeshBasicMaterial()
      const sideBox = new Mesh(new BoxGeometry(1.2, 1.2, 0.4), sideMaterial)
      sideBox.name = 'SideBox'
      const sideScene = new Scene()
      sideScene.add(sideBox)
      sideScene.updateMatrixWorld(true)
      for (let i = 0; i < 3; i++) castSide(sideBox, sideMaterial, sideOrigins, sideTargets, 4, sides[i], 'box', expectedCounts[i])

      const panel = scene.getObjectByName('Panel')
      const panelMaterial = panel.material
      const panelWorld = panel.matrixWorld
      const panelOrigins = [0.2666667, -0.1666667, 2.0, 0.2666667, -0.1666667, -2.0]
      const panelTargets = [0.2666667, -0.1666667, 0.0333333, 0.2666667, -0.1666667, 0.0333333]
      for (let j = 0; j < 2; j++) {
        panelTargets[j * 3 + 0] = new Vector3(0.2666667, -0.1666667, 0.0333333).applyMatrix4(panelWorld).x
        panelTargets[j * 3 + 1] = new Vector3(0.2666667, -0.1666667, 0.0333333).applyMatrix4(panelWorld).y
        panelTargets[j * 3 + 2] = new Vector3(0.2666667, -0.1666667, 0.0333333).applyMatrix4(panelWorld).z
        panelOrigins[j * 3 + 0] = new Vector3(0.2666667, -0.1666667, j === 0 ? 2.0 : -2.0).applyMatrix4(panelWorld).x
        panelOrigins[j * 3 + 1] = new Vector3(0.2666667, -0.1666667, j === 0 ? 2.0 : -2.0).applyMatrix4(panelWorld).y
        panelOrigins[j * 3 + 2] = new Vector3(0.2666667, -0.1666667, j === 0 ? 2.0 : -2.0).applyMatrix4(panelWorld).z
      }
      const panelExpected = [[1, 0], [0, 1], [1, 1]]
      // First the side that the loader set.
      castSide(panel, panelMaterial, panelOrigins, panelTargets, 2, panelMaterial.side, 'loaded', [1, 1])
      for (let i = 0; i < 3; i++) castSide(panel, panelMaterial, panelOrigins, panelTargets, 2, sides[i], 'panel', panelExpected[i])

      const instanceMaterial = new MeshBasicMaterial()
      const sideInstances = new InstancedMesh(new BoxGeometry(1.2, 1.2, 0.4), instanceMaterial, 2)
      sideInstances.name = 'SideInstances'
      const instanceMatrix = new Matrix4()
      sideInstances.setMatrixAt(0, instanceMatrix)
      instanceMatrix.setPosition(3.0, 0.0, 0.0)
      sideInstances.setMatrixAt(1, instanceMatrix)
      const instanceScene = new Scene()
      instanceScene.add(sideInstances)
      instanceScene.updateMatrixWorld(true)
      for (let i = 0; i < 3; i++) {
        instanceMaterial.side = sides[i]
        const ids = new Set()
        const counts = []
        for (let k = 0; k < 2; k++) {
          const offset = k * 3.0
          for (let j = 0; j < 4; j++) {
            const o = new Vector3(sideOrigins[j * 3] + offset, sideOrigins[j * 3 + 1], sideOrigins[j * 3 + 2])
            const d = new Vector3(sideTargets[j * 3] + offset - o.x, sideTargets[j * 3 + 1] - o.y, sideTargets[j * 3 + 2] - o.z)
            d.normalize()
            sideCaster.set(o, d)
            const hits = sideCaster.intersectObject(sideInstances, false)
            counts.push(hits.length)
            number(sides[i])
            traceList(hits)
            for (const h of hits) ids.add(h.instanceId)
          }
        }
        assert.deepEqual(counts, [...expectedCounts[i], ...expectedCounts[i]], `instances side ${sides[i]} hit counts ${counts}`)
        assert.deepEqual([...ids].sort(), [0, 1], `instances side ${sides[i]} ids ${[...ids]}`)
      }

      const mirrorMaterial = new MeshBasicMaterial()
      const sideMirror = new Mesh(new BoxGeometry(1.2, 1.2, 0.4), mirrorMaterial)
      sideMirror.name = 'SideMirror'
      sideMirror.scale.set(-1.0, 1.0, 1.0)
      const mirrorScene = new Scene()
      mirrorScene.add(sideMirror)
      mirrorScene.updateMatrixWorld(true)
      for (let i = 0; i < 3; i++) castSide(sideMirror, mirrorMaterial, sideOrigins, sideTargets, 4, sides[i], 'mirror', expectedCounts[i])
    }
    return t
  },

  async cull() {
    const loader = new GLTFLoader()
    const asset = await loader.parseAsync(glbBuffer, '')
    const scene = buildWorld(asset)
    const material = new MeshBasicMaterial()
    const cube = new BoxGeometry(1.0, 1.0, 1.0)
    const add = (name, position, parent = scene, scale = 1) => {
      const mesh = new Mesh(cube, material)
      mesh.name = name
      mesh.position.set(...position)
      mesh.scale.set(scale, scale, scale)
      parent.add(mesh)
      return mesh
    }
    add('Inside', [-0.5, 0.2, 0.5])
    add('Behind', [0.0, 0.0, 12.0])
    add('Right', [5.0, 0.3, 0.0])
    add('High', [0.0, 4.0, 1.0])
    add('Far', [0.0, 0.0, -39.0])
    const nest = new Group()
    nest.position.set(2.0, 1.0, -1.0)
    scene.add(nest)
    add('Nested', [-0.5, 0.2, 0.3], nest, 1.5)
    scene.updateMatrixWorld(true)
    const camera = new PerspectiveCamera(45.0, 1.5, 0.5, 30.0)
    camera.position.set(0.5, 0.8, 5.0)
    camera.rotation.set(-0.08, 0.05, 0.0)
    camera.updateMatrixWorld(true)
    const frustum = new Frustum()
    const pv = new Matrix4()
    const seen = []
    const checkAll = () => {
      for (const name of ['Stage', 'Box', 'Instances', 'Lod', 'LodNear', 'LodFar', 'Panel', 'Skin', 'Inside', 'Behind', 'Right', 'High', 'Far', 'Nested']) {
        const node = scene.getObjectByName(name)
        assert(node, name)
        const value = node.intersectsFrustum(frustum)
        seen.push([name, value])
        flag(value)
      }
    }
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(pv)
    checkAll()
    const first = Object.fromEntries(seen)
    assert(first.Stage && first.Inside && !first.Behind && !first.Far, JSON.stringify(first))
    assert(first.Box && first.Instances && first.Panel && first.Skin && first.Lod, JSON.stringify(first))
    flag(camera.intersectsFrustum(frustum))
    camera.position.set(-1.0, 0.5, 4.0)
    camera.rotation.set(0.2, -0.35, 0.1)
    camera.updateMatrixWorld(true)
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(pv)
    checkAll()
    camera.coordinateSystem = WebGPUCoordinateSystem
    camera.updateProjectionMatrix()
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(pv, WebGPUCoordinateSystem)
    checkAll()
    // Reparented and duplicated skinned meshes keep their skeleton for culling too.
    const twin = SkeletonUtils.clone(asset.scene)
    twin.position.set(2.2, 0.4, 0.3)
    twin.rotation.set(0.1, -0.4, 0.2)
    scene.add(twin)
    const skin = scene.getObjectByName('Skin')
    const holder = new Group()
    holder.position.set(1.5, -0.5, 0.25)
    holder.rotation.set(0.2, 0.3, -0.1)
    scene.add(holder)
    holder.attach(skin)
    scene.updateMatrixWorld(true)
    const movedInside = skin.intersectsFrustum(frustum)
    assert(movedInside, 'reparented skinned mesh should be inside the frustum')
    flag(movedInside)
    const twinInside = twin.getObjectByName('Skin').intersectsFrustum(frustum)
    assert(twinInside, 'duplicated skinned mesh should be inside the frustum')
    flag(twinInside)
    const panel = scene.getObjectByName('Panel')
    const geometry = panel.geometry
    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1) { geometry.computeBoundingBox(); geometry.computeBoundingSphere() }
      const { boundingBox: box, boundingSphere: sphere } = geometry
      vector3(box.min); vector3(box.max); vector3(sphere.center); number(sphere.radius)
    }
    const copies = new InstancedMesh(geometry, material, 2)
    const m = new Matrix4()
    const inside = []
    for (const far of [0, 60]) {
      copies.setMatrixAt(0, m.makeTranslation(far, 0.5, -1))
      copies.setMatrixAt(1, m.makeTranslation(far + 1.5, 0.25, -2))
      copies.updateMatrixWorld(true)
      copies.computeBoundingSphere()
      vector3(copies.boundingSphere.center); number(copies.boundingSphere.radius)
      inside.push(copies.intersectsFrustum(frustum))
      flag(inside.at(-1))
    }
    assert.deepEqual(inside, [true, false], 'the instances of the glTF geometry')
    for (const i of [0, 3, 4]) {
      // Blood has no undefined number, so a vertex that is not there gives NaN.
      const known = v => { for (const k of Object.keys(v)) v[k] ??= NaN; return v }
      vector3(known(panel.getVertexPosition(i, new Vector3())))
      if (i < 4) {
        vector3(skin.getVertexPosition(i, new Vector3()))
        vector3(skin.getVertexAttribute('normal', i, new Vector3()))
        vector2(skin.getVertexAttribute('uv', i, new Vector2()))
      }
      vector3(known(copies.getVertexAttribute('normal', i, new Vector3())))
      vector2(known(panel.getVertexAttribute('uv', i, new Vector2())))
    }
    const away = new Sphere(new Vector3(500, 0, 0), 1), farBox = new Box3(new Vector3(500, 0, 0), new Vector3(501, 1, 1))
    const fresh = new InstancedMesh(geometry, material, 1)
    fresh.setMatrixAt(0, m.makeTranslation(0, 0, 0))
    const picks = []
    for (let step = 0; step < 12; step++) {
      if (step === 1) fresh.setMatrixAt(0, m.makeTranslation(40, 0, 0))
      if (step === 2) fresh.computeBoundingSphere()
      if (step === 3) fresh.boundingSphere = away
      if (step === 4) fresh.boundingSphere = null
      if (step === 5) geometry.boundingSphere = away
      if (step === 6) geometry.boundingSphere = null
      if (step === 7) geometry.boundingBox = farBox
      if (step === 8) { geometry.boundingBox = null; scene.getObjectByName('BoneA').position.x += 30 }
      if (step === 9) skin.computeBoundingSphere()
      if (step === 10) skin.boundingBox = farBox
      if (step === 11) { skin.boundingBox = null; skin.boundingSphere = away }
      scene.updateMatrixWorld(true)
      fresh.updateMatrixWorld(true)
      picks.push([fresh, panel, skin].map(node => {
        let hits = 0
        for (const dx of [0, 30, 40]) {
          const at = new Vector3(0.1, -0.1, 0)
          if (node === skin) {
            at.set(0, 0, 0)
            for (const i of [0, 1, 2]) at.add(node.getVertexPosition(i, new Vector3()))
            at.multiplyScalar(1 / 3)
          } else at.x += dx
          at.applyMatrix4(node.matrixWorld)
          hits += new Raycaster(at.clone().add(new Vector3(0, 0, 5)), new Vector3(0, 0, -1)).intersectObject(node, false).length
        }
        number(hits)
        return hits
      }))
    }
    console.log('picks of the instances, the panel and the skinned mesh for each change of the bounds', JSON.stringify(picks))
    for (const k of [0, 1, 2]) assert(new Set(picks.map(p => p[k])).size > 1, 'no change of the bounds matters for mesh ' + k)
    return t
  },

  async time() {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance')
    const now = { value: 0 }
    Object.defineProperty(globalThis, 'performance', { value: { now: () => now.value }, configurable: true })
    const warn = console.warn
    console.warn = () => {}
    try {
      const setTime = value => { now.value = value }
      setTime(1000)
      const clock = new Clock()
      flag(clock.autoStart)
      number(clock.startTime); number(clock.oldTime); number(clock.elapsedTime); flag(clock.running)
      setTime(1500)
      number(clock.getDelta()); number(clock.startTime); number(clock.oldTime); number(clock.elapsedTime); flag(clock.running)
      setTime(1620)
      number(clock.getDelta()); number(clock.oldTime); number(clock.elapsedTime)
      setTime(1750.5)
      number(clock.getElapsedTime()); number(clock.elapsedTime); flag(clock.running)
      setTime(1900)
      clock.stop()
      number(clock.elapsedTime); number(clock.oldTime); flag(clock.running); flag(clock.autoStart)
      setTime(2500)
      number(clock.getDelta()); number(clock.getElapsedTime())
      clock.start()
      number(clock.startTime); number(clock.elapsedTime); flag(clock.running)
      setTime(2777)
      number(clock.getDelta()); number(clock.elapsedTime)
      const manual = new Clock(false)
      flag(manual.autoStart)
      setTime(6000)
      number(manual.getDelta())
      manual.start()
      setTime(6100)
      number(manual.getDelta())
      clock.oldTime = 100
      clock.elapsedTime = 2
      setTime(50)
      number(clock.getDelta()); number(clock.elapsedTime)

      setTime(2000)
      const timer = new Timer()
      number(timer.getDelta()); number(timer.getElapsed()); number(timer.getTimescale())
      setTime(2016)
      timer.update()
      number(timer.getDelta()); number(timer.getElapsed())
      timer.update(2040)
      number(timer.getDelta()); number(timer.getElapsed())
      number(timer.getDelta()); number(timer.getElapsed())
      timer.setTimescale(0.5)
      number(timer.getTimescale())
      timer.update(2080)
      number(timer.getDelta()); number(timer.getElapsed())
      setTime(2500)
      timer.reset()
      timer.update(2540)
      number(timer.getDelta()); number(timer.getElapsed())
      timer.dispose()
      timer.update(2560)
      number(timer.getDelta()); number(timer.getElapsed())
      timer.setTimescale(-2)
      timer.update(2600)
      number(timer.getDelta()); number(timer.getElapsed())
      setTime(500)
      const second = new Timer()
      second.update(520)
      number(second.getDelta()); number(second.getElapsed())
    } finally {
      console.warn = warn
      Object.defineProperty(globalThis, 'performance', descriptor)
    }
    return t
  }
}

const e = await engine()
let outPtr = e.blood_alloc(200000 * 8, 8)
const glbPtr = e.blood_alloc(glb.length, 16)
new Uint8Array(e.memory.buffer, glbPtr, glb.length).set(glb)
const read = n => [...new Float64Array(e.memory.buffer, outPtr, n)]

function callFloats(name, values, invoke) {
  const inputPtr = e.blood_alloc(values.length * 8, 8)
  new Float64Array(e.memory.buffer, inputPtr, values.length).set(values)
  return read(Number(invoke(inputPtr, values.length, outPtr, 200000)))
}
const actual = {
  camera: callFloats('camera', cameraInput, (a, b, c, d) => e.camera(a, b, c, d)),
  ray: callFloats('ray', rayInput, (a, b, c, d) => e.ray(a, b, c, d)),
  pick: callFloats('pick', pickRays, (a, b, c, d) => e.pick(glbPtr, glb.length, a, b, c, d)),
  cull: read(Number(e.cull(glbPtr, glb.length, outPtr, 200000))),
  time: read(Number(e.time(outPtr, 200000)))
}

let total = 0
for (const [name, program] of Object.entries(programs)) {
  t = []
  const expected = await program()
  const got = actual[name]
  expected.forEach((x, i) => assert(Object.is(x, got[i]) || Math.abs(x - got[i]) <= 1e-10 * (1 + Math.abs(x)), `${name} ${i}: r188 ${x}, Blood ${got[i]}`))
  assert.equal(got.length, expected.length, `${name} length`)
  total += got.length
}

// Frames through WebGPURenderer: both coordinate systems and both depth directions match r188.
// Main pass of a frame of WebGPURenderer.
const drawn = gpu(), headerPtr = e.blood_alloc(64, 16)
function frameOf(input) {
  new Float64Array(e.memory.buffer, frameInputPtr, 3).set(input)
  const n = Number(e.frame(glbPtr, glb.length, frameInputPtr, 3, outPtr, 200000))
  assert.equal(n, 16)
  new Uint32Array(e.memory.buffer, headerPtr, 16).set(Array.from(new Float64Array(e.memory.buffer, outPtr, n)))
  return drawn(e, headerPtr)
}
// True when the uniforms of the pass hold this matrix.
const holds = (draw, matrix) => {
  const floats = new Float32Array(draw.groups[0][0].buffer)
  for (let at = 0; at + 16 <= floats.length; at += 4)
    if (matrix.elements.every((v, i) => Math.abs(floats[at + i] - v) <= 2e-5 * (1 + Math.abs(v)))) return true
  return false
}

const frameInputPtr = e.blood_alloc(3 * 8, 8)
for (const cs of [WebGLCoordinateSystem, WebGPUCoordinateSystem]) {
  for (const reversed of [false, true]) {
    const rc = new PerspectiveCamera(50, 1.3333333333333333, 2, 50)
    rc.position.set(0, 0, 5)
    rc.updateMatrixWorld(true)
    rc.coordinateSystem = cs
    if (reversed) rc._reversedDepth = true
    rc.updateProjectionMatrix()
    const wc = new PerspectiveCamera(50, 1.3333333333333333, 2, 50)
    wc.position.set(0, 0, 5)
    wc.updateMatrixWorld(true)
    wc.coordinateSystem = WebGPUCoordinateSystem
    wc.updateProjectionMatrix()
    const expectedFrameProjection = (reversed || cs === WebGPUCoordinateSystem) ? rc.projectionMatrix.clone() : wc.projectionMatrix.clone()
    for (const mode of [0, 1, 2, 3]) {
      const label = `${mode < 2 ? 'basic' : 'lit'} frame, cs ${cs}, reversed ${reversed}`
      const { draws, far } = frameOf([cs, mode, reversed ? 1 : 0])
      assert.equal(far, reversed ? 0 : 1, `${label}: depth clear`)
      assert.equal(draws.length, mode % 2, `${label}: ${mode % 2 ? 'mesh in view did not draw' : 'mesh in front of the near plane drew'}`)
      if (mode % 2 === 0) continue
      assert(holds(draws[0], expectedFrameProjection), `${label}: projection differs from r188`)
      assert(holds(draws[0], rc.matrixWorldInverse), `${label}: view matrix differs from r188`)
    }
  }
}

// A reparented skinned mesh renders with its bound rig palette, and the pick lies on the rendered triangle.
{
  const { draws } = frameOf([WebGLCoordinateSystem, 4, 0])
  assert.equal(draws.length, 1, 'reparented skinned mesh did not draw')
  const [objects, palette] = draws[0].groups[2]
  assert(palette, 'reparented mesh did not draw through the skinned pipeline')
  const bones = new Float32Array(palette.buffer)
  // The last number of an object row. Only the skinned mesh has a row that is not empty.
  const row = Array.from({ length: objects.length / 20 }, (_, i) => objects.slice(i * 20, i * 20 + 20)).find(r => r.some(x => x))
  const firstBone = row ? row[19] : 0

  const loader = new GLTFLoader()
  const asset = await loader.parseAsync(glbBuffer, '')
  asset.scene.position.set(-0.4, 0.3, -0.2)
  asset.scene.rotation.set(0.15, -0.5, 0.25)
  asset.scene.scale.set(1.25, 0.85, 1.1)
  asset.scene.getObjectByName('BoneA').rotation.set(0.35, -0.25, 0.4)
  const boneB = asset.scene.getObjectByName('BoneB')
  boneB.position.set(0.25, 0.7, -0.15)
  boneB.rotation.set(-0.2, 0.55, 0.3)
  asset.scene.updateMatrixWorld(true)
  const skin = asset.scene.getObjectByName('Skin')
  const holder = new Group()
  holder.position.set(1.5, -0.5, 0.25)
  holder.rotation.set(0.2, 0.3, -0.1)
  const scene = new Scene()
  scene.add(holder)
  holder.attach(skin)
  scene.updateMatrixWorld(true)

  const expectedBones = []
  const joint = new Matrix4()
  for (let j = 0; j < skin.skeleton.bones.length; j++) {
    joint.multiplyMatrices(skin.skeleton.bones[j].matrixWorld, skin.skeleton.boneInverses[j])
    const m = joint.elements
    for (const row of [0, 1, 2]) for (let column = 0; column < 4; column++) expectedBones.push(m[column * 4 + row])
  }
  assert(firstBone * 12 + expectedBones.length <= bones.length, `bone palette too short: first ${firstBone}, ${bones.length} floats`)
  expectedBones.forEach((v, i) => assert(Math.abs(v - bones[firstBone * 12 + i]) <= 2e-5 * (1 + Math.abs(v)), `bone palette ${i}: r188 ${v} Blood ${bones[firstBone * 12 + i]}`))

  const geometry = skin.geometry
  const position = geometry.attributes.position, joints = geometry.attributes.skinIndex, weights = geometry.attributes.skinWeight
  const rendered = index => {
    const x = position.getX(index), y = position.getY(index), z = position.getZ(index)
    const out = new Vector3()
    const j = [joints.getX(index), joints.getY(index), joints.getZ(index), joints.getW(index)]
    const w = [weights.getX(index), weights.getY(index), weights.getZ(index), weights.getW(index)]
    for (let k = 0; k < 4; k++) {
      if (!w[k]) continue
      const base = (firstBone + j[k]) * 12
      out.x += w[k] * (bones[base] * x + bones[base + 1] * y + bones[base + 2] * z + bones[base + 3])
      out.y += w[k] * (bones[base + 4] * x + bones[base + 5] * y + bones[base + 6] * z + bones[base + 7])
      out.z += w[k] * (bones[base + 8] * x + bones[base + 9] * y + bones[base + 10] * z + bones[base + 11])
    }
    return out
  }
  const indices = geometry.index
  let probe = null
  for (let t = 0; t < indices.count; t += 3) {
    const ia = indices.getX(t), ib = indices.getX(t + 1), ic = indices.getX(t + 2)
    const pa = rendered(ia), pb = rendered(ib), pc = rendered(ic)
    const normal = pb.clone().sub(pa).cross(pc.clone().sub(pa))
    if (normal.z <= 0) continue
    probe = pa.clone().add(pb).add(pc).multiplyScalar(1 / 3)
    break
  }
  assert(probe, 'no front triangle in the rendered skinned mesh')
  const caster = new Raycaster(probe.clone().add(new Vector3(0, 0, 3)), new Vector3(0, 0, -1))
  const hits = caster.intersectObject(skin, false)
  assert(hits.length > 0, 'no pick on the reparented skinned mesh')
  const point = hits[0].point
  const face = hits[0].face
  const a = rendered(face.a), b = rendered(face.b), c = rendered(face.c)
  const v0 = b.clone().sub(a), v1 = c.clone().sub(a), v2 = point.clone().sub(a)
  const d00 = v0.dot(v0), d01 = v0.dot(v1), d11 = v1.dot(v1), d20 = v2.dot(v0), d21 = v2.dot(v1)
  const denom = d00 * d11 - d01 * d01
  const v = (d11 * d20 - d01 * d21) / denom
  const w = (d00 * d21 - d01 * d20) / denom
  const u = 1 - v - w
  const plane = Math.abs(v2.dot(v0.clone().cross(v1))) / v0.clone().cross(v1).length()
  assert(u >= -1e-3 && v >= -1e-3 && w >= -1e-3 && plane <= 2e-3, `picked point is off the rendered triangle: ${u} ${v} ${w} plane ${plane}`)
}

// A Clock or Timer made in GAME.start sees the host startup time, not zero.
{
  const gameDir = mkdtempSync(join(tmpdir(), 'threeblood-tickgame-'))
  try {
    writeFileSync(join(gameDir, 'package.blood'), `Package {
    name: "tickgame"
    src: "."
    entry: "tickgame.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
    writeFileSync(join(gameDir, 'main.blood'), `namespace tickgame
pub fn root() {}

pub struct App { renderer: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, timer: three.Timer, clock: three.Clock, first: bool = true }

pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    let camera = three.PerspectiveCamera.new(50.0, width / height, 0.1, 100.0)
    let scene = three.Scene.new()
    let timer = three.Timer.new()
    let clock = three.Clock.new()
    clock.start()
    App { renderer, scene, camera, timer, clock, first: true }
}

pub fn animate(mut app: App, time: f64) {
    let _ = time
    let _ = app.timer.update()
    let seconds = if app.first { app.timer.getDelta() } else { app.clock.getDelta() }
    app.first = false
    app.renderer.setClearColor(0, seconds)
    app.renderer.render(app.scene, app.camera)
}

pub fn resize(mut app: App, width: f64, height: f64) {
    app.camera.aspect = width / height
    app.camera.updateProjectionMatrix()
    app.renderer.setSize(width, height)
}
`)
    execFileSync(resolve('tools/web/build'), [gameDir], { cwd: gameDir, stdio: 'inherit' })
    const game = (await WebAssembly.instantiate(await WebAssembly.compile(readFileSync(join(gameDir, 'dist/app.wasm'))))).exports
    game.__wasm_call_ctors()
    const capacity = 1024
    const out = game.blood_alloc(capacity * 4, 16)
    const app = game.start(64, 64, 1200)
    assert(app !== 0, 'tickgame start failed')
    const alpha = time => {
      assert(game.frame(app, time, out, capacity) > 0, 'tickgame frame failed')
      const { commands } = decode(game, out)
      return new Float32Array(new Uint32Array([commands.find(([code]) => code === 18)[14]]).buffer)[0]
    }
    const timerDelta = alpha(1216)
    assert(Math.abs(timerDelta - 0.016) < 1e-6, `Timer made at startup advanced by ${timerDelta}`)
    const clockDelta = alpha(1280)
    assert(Math.abs(clockDelta - 0.08) < 1e-6, `Clock started at startup advanced by ${clockDelta}`)
  } finally { rmSync(gameDir, { recursive: true, force: true }) }
}

e.cycle(100n)
const warmed = e.memory.buffer.byteLength
e.cycle(20000n)
assert.equal(e.memory.buffer.byteLength, warmed, 'Memory after 20,000 disposed array cameras')

console.log(total, 'camera, raycast, frustum, frame and time values matched r188')
