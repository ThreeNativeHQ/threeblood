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
  },
  edits() {
    for (let way = 0; way < 4; way++) {
      const parent = new Object3D(), child = new Object3D(), below = new Object3D()
      parent.add(child)
      child.add(below)
      parent.updateMatrixWorld()
      parent.matrixWorld.elements[12] = 5
      if (way === 0) child.updateMatrixWorld(true)
      else if (way === 1) child.updateMatrixWorld()
      else if (way === 2) child.updateWorldMatrix(false, true)
      else { child.updateWorldMatrix(false, false); below.updateMatrixWorld() }
      matrix(child.matrixWorld)
      matrix(below.matrixWorld)
      parent.updateMatrixWorld()
      matrix(below.matrixWorld)
    }
  },
  endings() {
    const onNext = ({ target }) => { target.position.x = target.position.x * 10 + 3 }
    const onLeave = ({ target }) => target.dispatchEvent({ type: 'dispose' })
    const parent = new Object3D()
    parent.addEventListener('childremoved', ({ target, child }) => { target.position.x = target.position.x * 10 + child.position.x })
    for (let x = 1; x < 4; x++) {
      const child = new Object3D()
      child.position.x = x
      child.addEventListener('removed', onLeave)
      child.addEventListener('removed', onNext)
      parent.add(child)
    }
    parent.remove(parent.children[1])
    number(parent.position.x)
    parent.clear()
    number(parent.position.x)
    number(parent.children.length)
    const other = new Object3D(), moved = new Object3D()
    moved.addEventListener('removed', onLeave)
    parent.add(moved)
    other.add(moved)
    number(other.children.length)
    moved.position.x = 7
    number(other.children[0].position.x)
    const root = new Object3D()
    for (let i = 0; i < 3; i++) root.add(new Object3D().add(new Object3D()))
    const group = new Object3D(), first = new Object3D(), second = new Object3D(), above = new Object3D()
    group.add(first)
    group.updateMatrixWorld()
    above.add(group)
    group.remove(first)
    group.add(second)
    group.removeFromParent()
    second.position.x = 4
    group.position.y = 2
    group.updateMatrixWorld()
    matrix(second.matrixWorld)
    matrix(first.matrixWorld)
    let visited = 0
    root.traverse(() => { visited++ })
    number(visited)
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

// Seeded random operations on one tree. Every matrix of every node must match after each step.
let seed = 188
const random = () => (seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0) >>> 0
let steps = 0
for (let round = 0; round < 400; round++) {
  const nodes = Array.from({ length: 12 }, (_, i) => i % 4 === 3 ? new PerspectiveCamera() : new Object3D())
  const ops = [], expected = []
  for (let step = 0; step < 100; step++) {
    const kind = random() % 21, i = random() % 12, j = random() % 12, v = (random() % 41 - 20) / 8, on = random() % 2
    const a = nodes[i], b = nodes[j]
    // A cycle overflows the stack in r188. A copy of a node to itself is not compared: r188 normalizes its quaternion.
    let above = a
    while (above && above !== b) above = above.parent
    if ((kind === 0 || kind === 2) && above || kind === 19 && (a === b || a.isCamera !== b.isCamera)) continue
    ops.push(kind, i, j, v, on)
    if (kind === 0) a.add(b)
    else if (kind === 1) a.removeFromParent()
    else if (kind === 2) a.attach(b)
    else if (kind === 3) a.position.x = v
    else if (kind === 4) a.rotation.y = v
    else if (kind === 5) a.quaternion.set(0.6, 0, 0.8, 0)
    else if (kind === 6) a.scale.z = 1 + v * v
    else if (kind === 7) a.matrixAutoUpdate = !!on
    else if (kind === 8) a.matrixWorldAutoUpdate = !!on
    else if (kind === 9) a.matrixWorldNeedsUpdate = !!on
    else if (kind === 10) a.matrix.elements[12] = v
    else if (kind === 11) a.matrixWorld.elements[13] = v
    else if (kind === 12) a.updateMatrix()
    else if (kind === 13) a.updateMatrixWorld(!!on)
    else if (kind === 14) a.updateWorldMatrix(!!on, v > 0)
    else if (kind === 15) a.updateWorldMatrix(!!on, v > 0, true)
    else if (kind === 16) a.lookAt(v, 1, 2)
    else if (kind === 17) a.position.y = a.position.z = v
    else if (kind === 18) { a.removeFromParent().clear(); nodes[i] = new Object3D() }
    else if (kind === 19) a.copy(b, false)
    else a.pivot = on ? new Vector3(v, 1, 0) : null
    for (const n of nodes) expected.push(...n.matrix.elements, ...n.matrixWorld.elements, n.quaternion.y, n.rotation.y, n.position.x, n.isCamera ? n.matrixWorldInverse.elements[12] : 0)
  }
  const e = await engine(), input = e.blood_alloc(ops.length * 8, 16), out = e.blood_alloc(expected.length * 8, 16)
  new Float64Array(e.memory.buffer, input, ops.length).set(ops)
  assert.equal(Number(e.shuffle(input, ops.length, out, expected.length)), expected.length)
  const actual = new Float64Array(e.memory.buffer, out, expected.length)
  for (let i = 0; i < expected.length; i++) {
    const x = expected[i], y = actual[i]
    if (Object.is(x, y) || Math.abs(x - y) <= 1e-7 * (1 + Math.abs(x)) || Number.isNaN(x) && Number.isNaN(y)) continue
    const step = Math.floor(i / 432)
    assert.fail(`round ${round}, step ${step} (${ops.slice(step * 5, step * 5 + 5)}), node ${Math.floor(i % 432 / 36)}, value ${i % 36}: r188 ${x}, Blood ${y}`)
  }
  steps += ops.length / 5
}
console.log(steps, 'random tree operations matched r188 in every matrix')

// What render() of r188 updates: the scene and the camera by their flags, and a LOD that the camera sees.
// The last value is a child of the camera.
for (let use = 0; use < 16; use++) {
  const e = await engine(), out = e.blood_alloc(64, 16)
  assert.equal(Number(e.rendered(use, out, 8)), 6)
  const z = use & 4 ? 0 : 9
  assert.deepEqual([...new Float64Array(e.memory.buffer, out, 6)], [use & 2 ? 0 : 3, z, -z, z && !(use & 8) ? 1 : 0, use & 1 ? 3 : 2, use & 4 ? 0 : 2].map(x => x + 0), `render ${use}`)
}

// The new objects and the buffer writes of a frame, see src/gpu/stream.blood.
function decode(e, out) {
  const words = new Uint32Array(e.memory.buffer), header = words.slice(out / 4, out / 4 + 16)
  assert.equal(header[0], 4)
  const stream = at => words.slice(header[at] / 4, header[at] / 4 + header[at + 2]), created = [], writes = []
  for (let list = stream(7), at = 0; at < list.length; at += list[at] >>> 8)
    created.push({ code: list[at] & 255, id: list[at + 1], usage: list[at + 3] })
  for (let list = stream(10), at = 0; at < list.length; at += list[at] >>> 8)
    if ((list[at] & 255) === 16) writes.push({ id: list[at + 1], data: words.slice(list[at + 3] / 4, (list[at + 3] + list[at + 5]) / 4) })
  return { created, writes }
}

// A light on a layer that the camera does not see gives the lit frame of a scene without lights.
const litFrame = async lights => {
  const e = await engine(), out = e.blood_alloc(65536, 16)
  assert.equal(e.lit_words(lights, out, 16384), 16)
  const { created, writes } = decode(e, out)
  // The lights are in a uniform buffer, the materials in a storage buffer.
  const uniforms = new Set(created.filter(o => o.code === 1 && o.usage & (64 | 128)).map(o => o.id))
  const values = writes.filter(w => uniforms.has(w.id)).map(w => [...w.data])
  assert(values.length >= 2, 'No uniforms in the lit frame')
  return values
}
const [dark, seen, hidden] = [await litFrame(0), await litFrame(1), await litFrame(2)]
assert.notDeepEqual(seen, dark)
assert.deepEqual(hidden, dark)

// A copy of an object to itself keeps its data. Small counts give matrices and colors blocks of one size.
for (let count = 1; count <= 12; count++) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), count), matrix = new THREE.Matrix4(), color = new THREE.Color(0)
  mesh.setMatrixAt(count - 1, matrix.makeTranslation(7, 0, 0))
  mesh.setColorAt(count - 1, new THREE.Color(0x00ff00))
  mesh.copy(mesh, false)
  mesh.getMatrixAt(count - 1, matrix)
  mesh.getColorAt(count - 1, color)
  const expected = [matrix.elements[12], color.g]
  mesh.getMatrixAt(0, matrix)
  mesh.getColorAt(0, color)
  expected.push(...matrix.elements.slice(0, 4), color.r, color.g)
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.shadow.bias = 0.25
  sun.copy(sun, false)
  const e = await engine(), out = e.blood_alloc(256, 16), n = Number(e.self_copy(count, out, 32))
  assert.deepEqual([...new Float64Array(e.memory.buffer, out, n)], [...expected, sun.shadow.bias, sun.intensity], `A copy of ${count} instances to themselves`)
}

// A copy into a drawn instanced mesh uploads new matrices into the same GPU buffer.
{
  const e = await engine(), out = e.blood_alloc(65536, 16)
  assert.equal(e.copied_batch(out, 16384), 16)
  const { created, writes } = decode(e, out)
  assert.deepEqual(created, [], 'Each copy made new GPU objects')
  assert.deepEqual(writes.map(w => w.data.length), [32], 'The copied matrices are the only upload')
  assert(new Float32Array(writes[0].data.buffer).includes(0.75), 'The upload has old matrices')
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
