import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three'
import { named } from '../host/web/gpu/trap.js'
const { Object3D, Group, Scene, Mesh, BoxGeometry, MeshBasicMaterial, PerspectiveCamera, Vector3, Quaternion, Matrix4, Euler, EventDispatcher } = THREE

const temp = mkdtempSync(join(tmpdir(), 'threeblood-scene-'))
let module
try {
  const wasm = join(temp, 'scene.wasm')
  execFileSync('tools/runtime/build', ['test/scene', 'scene_test.root', wasm], { stdio: 'inherit' })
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
const vector = v => t.push(v.x, v.y, v.z)
const turn = q => t.push(q.x, q.y, q.z, q.w)
const matrix = m => t.push(...m.elements)

// The same programs as test/scene/main.blood, in the same order.
const programs = {
  handles() {
    const scene = new Scene(), left = new Group(), right = new Group()
    const cube = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x00ff00 }))
    left.position.set(5, 0, 0)
    right.position.set(-6, 1, 0)
    right.rotation.y = 0.5
    scene.add(left, right)
    left.add(cube)
    cube.position.x = 12
    cube.rotation.z += 0.25
    scene.updateMatrixWorld()
    matrix(cube.matrixWorld)
    right.add(cube)
    cube.position.y -= 2
    scene.updateMatrixWorld()
    matrix(cube.matrixWorld)
    number(left.children.length)
    flag(right.children[0] === cube && cube.parent === right)
    left.attach(cube)
    matrix(cube.matrix)
    matrix(cube.matrixWorld)
    scene.updateMatrixWorld()
    matrix(cube.matrixWorld)
    left.remove(cube)
    flag(cube.parent === null)
    number(left.children.length)
    cube.position.z = 3
    cube.updateMatrixWorld()
    matrix(cube.matrixWorld)
    scene.add(cube)
    cube.removeFromParent()
    cube.dispose()
    const next = new Object3D()
    vector(next.position)
    flag(next === cube)
  },
  updates() {
    const scene = new Object3D(), group = new Group(), mesh = new Object3D()
    group.position.x = 5
    mesh.position.y = 7
    group.add(mesh)
    scene.add(group)
    mesh.position.x = 12
    scene.updateMatrixWorld(false)
    matrix(mesh.matrixWorld)
    flag(mesh.matrixAutoUpdate && mesh.matrixWorldAutoUpdate)
    flag(mesh.matrixWorldNeedsUpdate)
    scene.matrixAutoUpdate = group.matrixAutoUpdate = mesh.matrixAutoUpdate = false
    group.matrix.elements[12] = 20
    scene.updateMatrixWorld(false)
    number(mesh.matrixWorld.elements[12])
    scene.updateMatrixWorld(true)
    number(mesh.matrixWorld.elements[12])
    group.matrixWorldNeedsUpdate = true
    group.matrix.elements[12] = 21
    scene.updateMatrixWorld()
    number(mesh.matrixWorld.elements[12])
    group.matrixWorldAutoUpdate = false
    group.matrixWorld.elements[12] = 33
    scene.updateMatrixWorld(true)
    number(mesh.matrixWorld.elements[12])
    const a = new Object3D(), b = new Object3D(), c = new Object3D()
    a.add(b)
    b.add(c)
    a.position.set(1, 2, 3)
    b.position.set(4, 5, 6)
    c.position.set(7, 8, 9)
    b.updateWorldMatrix(false, false)
    matrix(b.matrixWorld)
    b.updateWorldMatrix(true, false)
    matrix(b.matrixWorld)
    matrix(c.matrixWorld)
    b.updateWorldMatrix(true, true)
    matrix(c.matrixWorld)
    b.pivot = new Vector3(1, 0, 2)
    b.rotation.y = 0.7
    b.updateMatrix()
    matrix(b.matrix)
    b.pivot = null
    flag(b.pivot === null)
    a.static = true
    flag(a.static)
    a.occlusionTest = true
    flag(a.occlusionTest)
    matrix(a.modelViewMatrix)
    t.push(...a.normalMatrix.elements)
  },
  transforms() {
    const parent = new Object3D(), o = new Object3D()
    parent.add(o)
    parent.position.set(3, -1, 2)
    parent.rotation.set(0.1, 0.2, 0.3)
    parent.scale.set(2, 2, 2)
    o.position.set(1, 2, 3)
    const m = new Matrix4()
    m.elements[12] = 5
    m.elements[0] = 2
    o.applyMatrix4(m)
    vector(o.position)
    vector(o.scale)
    const half = new Quaternion(0, 0.6, 0, 0.8)
    o.applyQuaternion(half)
    turn(o.quaternion)
    const axis = new Vector3(0.6, 0.8, 0)
    o.setRotationFromAxisAngle(axis, 0.7)
    turn(o.quaternion)
    o.setRotationFromEuler(new Euler(0.3, -0.2, 1.1))
    turn(o.quaternion)
    parent.updateMatrix()
    const turned = new Object3D()
    turned.rotation.set(0.4, 0.5, 0.6)
    turned.updateMatrix()
    o.setRotationFromMatrix(turned.matrix)
    turn(o.quaternion)
    o.setRotationFromQuaternion(half)
    turn(o.quaternion)
    o.rotateOnAxis(axis, 0.3)
    o.rotateOnWorldAxis(axis, -0.4)
    o.rotateX(0.1).rotateY(0.2)
    o.rotateZ(0.3)
    turn(o.quaternion)
    vector(o.rotation)
    o.translateOnAxis(axis, 2)
    o.translateX(1)
    o.translateY(2).translateZ(3)
    vector(o.position)
    o.scale.set(1, 2, 0.5)
    const flat = new Matrix4()
    flat.elements[0] = 0
    flat.decompose(turned.position, turned.quaternion, turned.scale)
    turn(turned.quaternion)
    vector(turned.scale)
    const v = new Vector3(1, 2, 3)
    o.localToWorld(v)
    vector(v)
    o.worldToLocal(v)
    vector(v)
    o.getWorldPosition(v)
    vector(v)
    o.getWorldScale(v)
    vector(v)
    o.getWorldDirection(v)
    vector(v)
    turn(o.getWorldQuaternion(new Quaternion()))
    o.up.set(0, 0, 1)
    vector(o.up)
    o.lookAt(4, 5, 6)
    turn(o.quaternion)
    o.lookAt(new Vector3(-4, 5, 6))
    turn(o.quaternion)
    const camera = new PerspectiveCamera(60, 1.5, 0.1, 100)
    camera.position.set(1, 2, 3)
    camera.lookAt(0, 0, 0)
    turn(camera.quaternion)
    const rig = new Group()
    rig.position.x = 10
    rig.scale.set(2, 2, 2)
    rig.add(camera)
    rig.updateMatrixWorld()
    matrix(camera.matrixWorldInverse)
    matrix(camera.projectionMatrix)
    camera.zoom = 1.75
    camera.aspect = 9 / 16
    camera.fov = 43
    camera.updateProjectionMatrix()
    matrix(camera.projectionMatrix)
    matrix(camera.projectionMatrixInverse)
  },
  trees() {
    const root = new Object3D(), a = new Group(), b = new Object3D(), c = new Object3D(), d = new Object3D()
    a.name = 'a'
    b.name = c.name = 'twin'
    d.name = 'd'
    root.add(a, b)
    a.add(c, d)
    b.visible = false
    a.renderOrder = 7
    text(a.name)
    text(a.type)
    text(root.type)
    flag(a.isGroup && a.isObject3D && !root.isGroup)
    number(d.id - a.id)
    number(a.uuid.length)
    flag(a.uuid === a.uuid && a.uuid !== b.uuid)
    b.type = 'Special'
    text(b.type)
    let order = 0
    const visit = node => { order = order * 10 + node.id - root.id + 1 }
    root.traverse(visit)
    number(order)
    order = 0
    root.traverseVisible(visit)
    number(order)
    order = 0
    d.traverseAncestors(visit)
    number(order)
    flag(root.getObjectById(d.id) === d)
    flag(root.getObjectByName('twin') === c)
    flag(root.getObjectByName('none') === undefined)
    flag(root.getObjectByProperty('visible', false) === b)
    flag(root.getObjectByProperty('renderOrder', 7) === a)
    let twins = root.getObjectsByProperty('name', 'twin')
    number(twins.length)
    flag(twins[1] === b)
    twins = root.getObjectsByProperty('name', 'd', twins)
    number(twins.length)
    number(a.children.indexOf(d))
    a.remove(c, d)
    number(a.children.length)
    a.add(c, d, b)
    a.add(c)
    number(a.children[2].id - root.id)
    number(root.children.length)
    a.clear()
    number(a.children.length)
    flag(c.parent === null)
    for (let i = 0; i < 40; i++) {
      const child = new Object3D()
      child.position.y = i
      a.add(child)
    }
    a.remove(a.children[3])
    number(a.children.reduce((sum, child) => sum * 1.5 + child.position.y, 0))
  },
  copies() {
    const source = new Object3D(), child = new Object3D()
    for (const order of ['XYZ', 'YZX', 'ZXY', 'XZY', 'YXZ', 'ZYX']) {
      child.rotation.set(0.4, -0.7, 1.1, order)
      turn(child.quaternion)
      child.rotation.set(0, 0.5, 0, order)
      turn(child.quaternion)
    }
    child.rotation.set(0, 0, 0, 'XYZ')
    source.add(child)
    child.position.x = 4
    source.name = 'source'
    source.up.set(1, 0, 0)
    source.position.set(1, 2, 3)
    source.rotation.order = 'ZYX'
    source.rotation.set(0.1, 0.2, 0.3)
    source.scale.set(4, 5, 6)
    source.pivot = new Vector3(1, 1, 1)
    source.updateMatrixWorld()
    source.matrixAutoUpdate = source.matrixWorldAutoUpdate = false
    source.matrixWorldNeedsUpdate = true
    source.layers.mask = 6
    source.visible = false
    source.castShadow = source.receiveShadow = true
    source.frustumCulled = false
    source.renderOrder = 9
    source.static = true
    source.userData = true
    const one = source.clone(), two = new Object3D()
    two.copy(source, false)
    source.position.x = 100
    child.position.x = 100
    for (const o of [one, two]) {
      text(o.name)
      vector(o.up)
      vector(o.position)
      turn(o.quaternion)
      text(o.rotation.order)
      vector(o.scale)
      vector(o.pivot)
      matrix(o.matrix)
      matrix(o.matrixWorld)
      flag(o.matrixAutoUpdate)
      flag(o.matrixWorldAutoUpdate)
      flag(o.matrixWorldNeedsUpdate)
      number(o.layers.mask)
      flag(o.visible)
      flag(o.castShadow)
      flag(o.receiveShadow)
      flag(o.frustumCulled)
      number(o.renderOrder)
      flag(o.static)
      flag(o.userData === true)
      number(o.children.length)
    }
    number(one.children[0].position.x)
    one.position.x = 50
    number(two.position.x)
    number(one.animations.length)
    one.animations = [new THREE.AnimationClip('walk', 2, [])]
    number(one.clone().animations[0].duration)
  },
  events() {
    const parent = new Group()
    const onNext = ({ target }) => { target.position.x = target.position.x * 10 + 3 }
    const onAdd = ({ target, child }) => {
      target.position.x = target.position.x * 10 + 1
      target.removeEventListener('childadded', onNext)
      target.remove(child)
    }
    parent.addEventListener('childadded', onAdd)
    parent.addEventListener('childadded', onAdd)
    parent.addEventListener('childadded', onNext)
    parent.addEventListener('childremoved', ({ target }) => { target.position.x = target.position.x * 10 + 2 })
    parent.add(new Object3D())
    number(parent.position.x)
    number(parent.children.length)
    parent.add(new Object3D())
    number(parent.position.x)
    const child = new Object3D()
    child.addEventListener('added', ({ target }) => { target.renderOrder = target.renderOrder * 10 + 1 })
    child.addEventListener('removed', ({ target }) => { target.renderOrder = target.renderOrder * 10 + 2 })
    child.addEventListener('dispose', ({ target }) => { target.renderOrder = target.renderOrder * 10 + 3 })
    const other = new Group()
    other.add(child)
    parent.removeEventListener('childadded', onAdd)
    parent.attach(child)
    child.dispose()
    number(child.renderOrder)
    const dispatcher = Object.assign(new EventDispatcher(), { position: new Vector3() })
    flag(dispatcher.hasEventListener('start', onNext))
    dispatcher.addEventListener('start', onNext)
    flag(dispatcher.hasEventListener('start', onNext))
    flag(dispatcher.hasEventListener('start', onAdd))
    dispatcher.dispatchEvent({ type: 'start' })
    dispatcher.dispatchEvent({ type: 'end' })
    number(dispatcher.position.x)
    dispatcher.removeEventListener('start', onNext)
    flag(dispatcher.hasEventListener('start', onNext))
  },
  layers() {
    const o = new Object3D(), other = new THREE.Layers()
    o.layers.set(2)
    o.layers.enable(4)
    o.layers.toggle(2)
    o.layers.enable(7)
    o.layers.disable(7)
    number(o.layers.mask)
    number(other.mask)
    flag(o.layers.test(other))
    other.enable(4)
    flag(o.layers.test(other))
    flag(other.isEnabled(4))
    flag(o.layers.isEnabled(1))
    o.layers.enableAll()
    flag(o.layers.isEnabled(31))
    o.layers.disableAll()
    number(o.layers.mask)
  },
  scenes() {
    const scene = new Scene()
    text(scene.type)
    flag(scene.isScene)
    flag(scene.background === null)
    flag(scene.overrideMaterial === null)
    number(scene.backgroundBlurriness)
    number(scene.backgroundIntensity)
    number(scene.environmentIntensity)
    scene.background = new THREE.Color(0.25, 0.5, 0.75)
    scene.backgroundBlurriness = 0.4
    scene.backgroundIntensity *= 3
    scene.backgroundRotation.y = 0.6
    scene.environmentIntensity += 0.5
    scene.environmentRotation.set(1, 2, 3, 'XZY')
    scene.overrideMaterial = new MeshBasicMaterial({ color: 0x0000ff })
    const copy = scene.clone()
    scene.background.r = 1
    scene.overrideMaterial.color.setHex(0xffffff)
    number(copy.background.r)
    number(copy.background.b)
    number(copy.backgroundBlurriness)
    number(copy.backgroundIntensity)
    number(copy.backgroundRotation.y)
    number(copy.environmentIntensity)
    number(copy.environmentRotation.z)
    text(copy.environmentRotation.order)
    number(copy.overrideMaterial.color.r)
    number(copy.overrideMaterial.color.b)
  },
  meshes() {
    const geometry = new BoxGeometry(2, 2, 2), material = new MeshBasicMaterial({ color: 0xff0000 })
    const mesh = new Mesh(geometry, material)
    text(mesh.type)
    flag(mesh.isMesh && !mesh.isInstancedMesh)
    flag(mesh.material === material)
    number(mesh.count)
    flag(mesh.morphTargetInfluences === undefined && mesh.morphTargetDictionary === undefined)
    mesh.morphTargetInfluences = [0.25, 0.5]
    mesh.morphTargetDictionary = { smile: 1 }
    const copy = mesh.clone()
    copy.material.color.g = 0.5
    number(mesh.material.color.g)
    number(copy.morphTargetInfluences[1])
    number(copy.morphTargetDictionary.smile)
    flag(mesh.customDepthMaterial === undefined && mesh.customDistanceMaterial === undefined)
    mesh.customDepthMaterial = mesh.customDistanceMaterial = material
    flag(mesh.customDepthMaterial === material && mesh.customDistanceMaterial === material)
    const many = new THREE.InstancedMesh(geometry, material, 3)
    text(many.type)
    flag(many.isInstancedMesh && many.isMesh)
    number(many.count)
    const m = new Matrix4()
    many.getMatrixAt(2, m)
    matrix(m)
    for (let i = 0; i < 3; i++) {
      m.elements[12] = i * 10
      m.elements[5] = 1.1
      many.setMatrixAt(i, m)
    }
    many.getMatrixAt(2, m)
    matrix(m)
    number(many.instanceMatrix.array[44])
    number(many.instanceMatrix.count)
    many.instanceMatrix.needsUpdate = true
    flag(many.instanceColor === null)
    const color = new THREE.Color(0.1, 0.2, 0.3)
    many.setColorAt(1, color)
    color.r = 0.9
    many.getColorAt(0, color)
    number(color.r)
    many.getColorAt(1, color)
    number(color.b)
    number(many.instanceColor.array.length)
    flag(many.boundingBox === null)
    many.computeBoundingBox()
    many.geometry = new BoxGeometry(4, 2, 2)
    many.computeBoundingBox()
    vector(many.boundingBox.min)
    vector(many.boundingBox.max)
    many.setMorphAt(1, mesh)
    const read = new Mesh(geometry, material)
    read.morphTargetInfluences = [0, 0]
    many.getMorphAt(1, read)
    t.push(...read.morphTargetInfluences)
    const twin = many.clone()
    m.elements[12] = -5
    many.setMatrixAt(2, m)
    twin.getMatrixAt(2, m)
    number(m.elements[12])
    number(twin.count)
  },
  levels() {
    const lod = new THREE.LOD(), camera = new PerspectiveCamera()
    const high = new Object3D(), mid = new Object3D(), low = new Object3D()
    text(lod.type)
    flag(lod.isLOD && lod.autoUpdate && !lod.transition)
    flag(lod.getObjectForDistance(5) === null)
    lod.addLevel(low, 50, 0.1)
    lod.addLevel(high, 5)
    lod.addLevel(mid, -25, 0.05)
    number(lod.levels.length)
    for (const level of lod.levels) t.push(level.distance, level.hysteresis)
    flag(lod.levels[1].object === mid && lod.children.length === 3)
    for (const distance of [0, 10, 24, 25, 46, 60]) number(lod.getObjectForDistance(distance).id - lod.id)
    for (const transition of [false, true]) {
      lod.transition = transition
      for (const z of [0, 24.5, 30, 47, 60, 46, 44, 20]) {
        camera.position.z = z
        camera.updateMatrixWorld()
        lod.update(camera)
        number(lod.getCurrentLevel())
        number(lod.getTransitionProgress())
        flag(high.visible)
        flag(mid.visible)
        flag(low.visible)
      }
    }
    lod.autoUpdate = false
    const copy = lod.clone()
    number(copy.levels.length)
    flag(copy.autoUpdate)
    flag(lod.removeLevel(25))
    flag(lod.removeLevel(26))
    number(lod.levels.length)
    number(lod.children.length)
  },
  hooks() {
    const renderer = {}, scene = new Scene(), camera = new PerspectiveCamera()
    const material = new MeshBasicMaterial(), geometry = new BoxGeometry(1, 1, 1), mesh = new Mesh(geometry, material)
    scene.add(camera)
    const log = value => { scene.renderOrder = scene.renderOrder * 10 + value }
    const draw = () => {
      mesh.onBeforeShadow(renderer, scene, camera, camera, geometry, material, null)
      mesh.onAfterShadow(renderer, scene, camera, camera, geometry, material, null)
      mesh.onBeforeRender(renderer, scene, camera, geometry, material, null)
      mesh.onAfterRender(renderer, scene, camera, geometry, material, null)
    }
    draw()
    mesh.onBeforeRender = (renderer, scene, camera, geometry, material) => log(material.opacity)
    mesh.onAfterRender = (renderer, scene, camera) => { if (camera === scene.children[0]) log(2) }
    mesh.onBeforeShadow = (renderer, scene, camera, shadowCamera) => { if (shadowCamera === camera) log(3) }
    mesh.onAfterShadow = (renderer, scene, camera, shadowCamera, geometry, depthMaterial, group) => { if (group === null) log(4) }
    draw()
    number(scene.renderOrder)
  }
}

let total = 0
Object.entries(programs).forEach(([name, program]) => { programs[name] = () => { t = []; program(); return t } })
const e = await engine()
const output = e.blood_alloc(8192, 16)
for (const [part, [name, program]] of Object.entries(programs).entries()) {
  const expected = program()
  const length = Number(e.sample(output, 1024, part))
  const actual = [...new Float64Array(e.memory.buffer, output, length)]
  expected.forEach((x, i) => assert(Object.is(x, actual[i]) || Math.abs(x - actual[i]) <= 1e-10 * (1 + Math.abs(x)), `${name} ${i}: r188 ${x}, Blood ${actual[i]}`))
  assert.equal(length, expected.length, name)
  total += length
}

// A use of a disposed object stops the app, as a use of null is a TypeError in r188. The web host names the cause.
for (let use = 0; use < 6; use++) {
  const e = await engine()
  assert.throws(() => e.stale(use), /ThreeBlood: the app used a disposed object, or a property that is null/, `stale use ${use}`)
}
for (let use = 0; use < 25; use++) {
  const e = await engine()
  assert.throws(() => e.stale_view(use), /ThreeBlood: the app used a disposed object/, `saved property ${use}`)
}
{
  const e = await engine()
  const saved = e.save()
  assert.throws(() => e.write_saved(saved), /ThreeBlood: the app used a disposed object/)
  assert.equal(e.replacement(saved), 0, 'A saved property moved the new node')
}
console.log(total, 'scene values matched r188, and 32 uses of a disposed or missing object stopped with a clear error')
