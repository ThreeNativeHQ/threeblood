import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three'
import { Storage3DTexture } from 'three/webgpu'
import { DRACOLoader as ReferenceDRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { KTX2Loader as ReferenceKTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-lower-'))
try {
  const wasm = join(temp, 'lower.wasm')
  execFileSync('tools/runtime/build', ['test/lower', 'lower_test.root', wasm], { stdio: 'inherit' })
  const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(wasm))
  e.__wasm_call_ctors()
  const at = e.blood_alloc(512, 16)
  new Float64Array(e.memory.buffer, at, 64).fill(NaN)
  e.sample(at, 64)
  const actual = new Float64Array(e.memory.buffer, at, 64), expected = r188()
  expected.forEach((x, i) => assert(Math.abs(x - actual[i]) <= 1e-10 * (1 + Math.abs(x)), `Value ${i}: r188 ${x}, Blood ${actual[i]}`))
  const atMembers = e.blood_alloc(128, 16)
  new Float64Array(e.memory.buffer, atMembers, 16).fill(NaN)
  e.liveMembers(atMembers, 16)
  const memberActual = new Float64Array(e.memory.buffer, atMembers, 16), memberExpected = r188LiveMembers()
  memberExpected.forEach((x, i) => assert(Math.abs(x - memberActual[i]) <= 1e-10 * (1 + Math.abs(x)), `Member ${i}: r188 ${x}, Blood ${memberActual[i]}`))

  // Errors name the line and column of the source, not of the lowered code.
  refuses('let v = make()\n    let w = v.clone()', /unknown type[^\n]* at app\/main\.blood:5:13\n/)
  refuses('cube.position.x += 1; cube.children = Vec.new()', /`children` is read-only[^\n]* at app\/main\.blood:4:27\n/)
  refuses('cube.position.x += 1; cube.position.x = "one"', /type_mismatch[^\n]* at app\/main\.blood:4:4\d\b[\s\S]*4 \|     cube\.position\.x \+= 1; cube\.position\.x = "one"/)
  refuses('cube.position.x += 1; cube.positon.x = 1', /positon[^\n]* at app\/main\.blood:4:\d+/)
  // three.SkeletonUtils.clone is SkeletonUtils.duplicate in Blood: the static call lowers like the handle clone.
  {
    const app = join(temp, 'static-clone')
    mkdirSync(app, { recursive: true })
    cpSync('test/lower/package.blood', join(app, 'package.blood'))
    writeFileSync(join(app, 'main.blood'), `namespace lower_test
pub fn root() {}
@export("sample")
pub fn sample(mut out: [f64]) -> u32 {
    let source = three.Object3D.new()
    let copy = three.SkeletonUtils.clone(source)
    out[0] = if copy == source { 0.0 } else { 1.0 }
    out[1] = if copy.parent is .None { 1.0 } else { 0.0 }
    let map = three.Texture.new()
    let nearest = map.clone()
    nearest.minFilter = three.NearestFilter
    out[2] = map.minFilter.to_f64()
    3u32
}
// take() of a LoaderRequest<Object3D> gives an Object3D, so its properties lower too.
pub struct Waiting { model: three.LoaderRequest<three.Object3D>, geometry: three.LoaderRequest<three.BufferGeometry> }
fn arrive(app: Waiting, scene: three.Object3D) {
    if app.model.take() is .Some(object) { object.position.x = 1; scene.add(object) }
    if app.geometry.take() is .Some(geometry) {
        geometry.name = "file"
        let v = three.Vector3.new()
        v.fromBufferAttribute(geometry.attributes.position, 0)
        scene.position.x = v.x
    }
}
@export("arriveFiles")
pub fn arriveFiles() {
    let app = Waiting { model: three.ObjectLoader.loadAsync(three.ObjectLoader.new(), "a.json"), geometry: three.PLYLoader.loadAsync(three.PLYLoader.new(), "a.ply") }
    arrive(app, three.Object3D.new())
}
`)
    const outWasm = join(temp, 'static-clone.wasm')
    execFileSync('tools/runtime/build', [app, 'lower_test.root', outWasm], { stdio: 'inherit' })
    const { instance: { exports: c } } = await WebAssembly.instantiate(readFileSync(outWasm))
    c.__wasm_call_ctors()
    const at = c.blood_alloc(24, 16)
    assert.equal(c.sample(at, 3), 3)
    assert.deepEqual([...new Float64Array(c.memory.buffer, at, 3)], [1, 1, 1008], 'three.SkeletonUtils.clone makes a new object with no parent, and the clone of a texture has its own filters')
  }
  console.log(`${expected.length} property values and ${memberExpected.length} instance member values matched r188, and 4 errors named the source position, and three.SkeletonUtils.clone lowers to duplicate`)
} finally { rmSync(temp, { recursive: true }) }

function refuses(code, message) {
  const app = join(temp, 'bad')
  mkdirSync(app, { recursive: true })
  cpSync('test/lower/package.blood', join(app, 'package.blood'))
  writeFileSync(join(app, 'main.blood'), `namespace lower_test\npub fn root() {}\n@export("sample") pub fn sample(cube: u64) { let cube = three.Object3D.new()\n    ${code}\n}\n`)
  const run = spawnSync('tools/runtime/build', [app, 'lower_test.root', join(temp, 'bad.wasm')], { encoding: 'utf8' })
  assert.equal(run.status, 1, code)
  assert.match(run.stderr, message)
}

// The program of test/lower/main.blood in JavaScript.
function r188() {
  const out = []
  const scene = new THREE.Scene()
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial({ color: 0xff0000 }))
  const other = new THREE.Group()
  scene.add(cube, other)
  cube.position.x = 2
  cube.position.x += 3 * cube.position.x
  cube.position.y -= 1 - 4
  cube.position.z = cube.position.x / 2
  cube.position.z *= cube.position.y + 1
  cube.position.z /= 4
  cube.rotation.y += 0.5
  cube.rotation.order = 'ZYX'
  cube.rotation.x = cube.rotation.y * 2
  cube.scale.set(1, 2, 3)
  cube.visible = !cube.visible
  cube.renderOrder += 2
  cube.name = 'cube'
  cube.name = `${cube.name}!`
  out.push(cube.position.x, cube.position.y, cube.position.z, cube.quaternion.x, cube.quaternion.w, +cube.visible, cube.renderOrder, 1)
  other.position.copy(cube.position).add(cube.scale).multiplyScalar(2)
  const v = new THREE.Vector3(1, 2, 3)
  v.add(other.position).sub(cube.position)
  const direction = other.position.clone().sub(cube.position).normalize()
  other.scale.copy(v)
  other.quaternion.setFromEuler(new THREE.Euler(0, 0.25, 0))
  other.lookAt(1, 2, 3)
  cube.getWorldPosition(v)
  cube.getWorldPosition(other.up)
  out.push(other.position.x, other.position.z, other.scale.y, direction.x, other.quaternion.y, v.z, other.up.z, other.position.distanceTo(cube.position))
  const chained = new THREE.Vector3().set(3, 4, 5).add(v).sub(cube.position).multiplyScalar(2)
  const chains = [chained.x, chained.z, chained.copy(v).sub(cube.position).normalize().x]
  const player = { mesh: cube, position: 0, last: cube.position.clone() }
  player.position = 5
  player.position += 1
  player.mesh.position.x = player.position + 1
  player.last.x += 10
  out.push(player.position, cube.position.x, player.last.x)
  const turret = { barrel: other, parts: [cube, other] }
  turret.parts[1].position.y = 9
  turret.parts[0].parent.position.z -= 7
  const list = []
  for (let i = 0; i < 3; i++) list.push(new THREE.Object3D())
  for (let i = 0; i < 3; i++) list[i].position.x = i * 2
  for (const node of list) node.position.x += 1
  turret.barrel.add(list[0], list[1])
  turret.barrel.children[1].position.y = 4
  scene.children[1].children[1].position.y += 1
  list[2].matrixAutoUpdate = false
  list[2].matrix.elements[12] = 3
  list[2].matrix.elements[12] += 4
  scene.background = new THREE.Color(1, 0, 0)
  out.push(other.position.y, scene.position.z, list[1].position.x + list[2].position.x * 10, list[1].position.y, list[2].matrix.elements[12],
    scene.background.r, +(cube.parent === scene), other.children.length)
  let calls = 0
  const pick = node => (calls++, node)
  const first = () => (calls++, 0)
  turret.parts[first()].position.x += 1
  pick(cube).position.z = 6
  pick(other).children[0].scale.multiplyScalar(3)
  out.push(calls, cube.position.x, list[0].scale.x)
  let visits = 0
  scene.traverse(node => {
    visits += 1
    node.position.y += visits
    node.userData = true
  })
  scene.traverse(node => { node.scale.set(2, 2, 2) })
  out.push(visits, list[1].position.y, cube.scale.z)
  const same = cube, copy = cube.clone()
  same.position.z = 11
  copy.position.z += 1
  out.push(cube.position.z, +(copy.name === cube.name && copy !== cube))
  scene.updateMatrixWorld()
  out.push(...cube.matrixWorld.elements)
  scene.background = null
  out.push(+(scene.background === null))
  const bare = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1))
  const hex = new THREE.Color(0x336699), named = new THREE.Color('tomato')
  out.push(hex.g, named.r, named.b, 50 + 2, 1, +bare.material.isMeshBasicMaterial, 1)
  out.push(...chains)
  return out
}

function r188LiveMembers() {
  const out = []
  const batch = new THREE.BatchedMesh(4, 24, 36)
  const geometry = new THREE.BoxGeometry(1, 1, 1)
  const geometryId = batch.addGeometry(geometry)
  const instanceId = batch.addInstance(geometryId)
  const matrix = new THREE.Matrix4()
  batch.setMatrixAt(instanceId, matrix)
  batch.setMatrixAt(0, matrix)
  out.push(batch.instanceCount)
  const draco = new ReferenceDRACOLoader()
  draco.setDecoderPath('libs/draco/')
  out.push(draco.workerLimit)
  draco.workerLimit = 3
  out.push(draco.workerLimit)
  const ktx = new ReferenceKTX2Loader()
  ktx.setTranscoderPath('libs/basis/')
  out.push(ktx.transcoderPath === 'libs/basis/' ? 1 : 0)
  const file = new THREE.FileLoader()
  file.mimeType = 'text/plain'
  file.responseType = 'arraybuffer'
  out.push(file.mimeType === 'text/plain' ? 1 : 0, file.responseType === 'arraybuffer' ? 1 : 0)
  const tube = new THREE.TubeGeometry()
  out.push(tube.tangents[0].x, tube.normals[0].x, tube.binormals[0].x)
  const volume = new Storage3DTexture()
  volume.is3DTexture = false
  out.push(+volume.is3DTexture)
  out.push(1.5)
  return out
}
