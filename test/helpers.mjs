import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three'
import { LineSegments2 } from 'three/addons/lines/webgpu/LineSegments2.js'
import { Line2 } from 'three/addons/lines/webgpu/Line2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { Line2NodeMaterial } from 'three/webgpu'
import { named } from '../host/web/gpu/trap.js'
import { browser } from './reference/browser.mjs'
import { CASES, nativeApp, pictures } from './helpers/pictures.mjs'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-helpers-'))
process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
execFileSync('tools/runtime/build', ['test/helpers', 'helpers_test.root', join(temp, 'app.wasm')], { stdio: 'inherit' })
const module = await WebAssembly.compile(readFileSync(join(temp, 'app.wasm')))
async function engine() {
  const { exports } = await WebAssembly.instantiate(module)
  exports.__wasm_call_ctors()
  return named(exports)
}

let t
const number = x => t.push(x)
const flag = x => t.push(+!!x)
const vector = v => t.push(v.x, v.y, v.z)
const matrix = m => t.push(...m.elements)
function attribute(geometry, name) {
  const a = geometry.getAttribute(name)
  if (!a) return number(-1)
  number(a.count)
  for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) number(a.getComponent(i, k))
}
function dump(o) {
  matrix(o.matrixWorld)
  if (o.isMesh || o.isLine) {
    const g = o.geometry, m = o.material
    flag(o.isLineSegments)
    attribute(g, 'position')
    attribute(g, 'color')
    if (g.index) t.push(g.index.count, ...g.index.array)
    else number(-1)
    number(m.color.getHex())
    for (const key of ['vertexColors', 'toneMapped', 'fog', 'wireframe', 'transparent', 'depthTest', 'depthWrite']) flag(m[key])
    number(m.opacity)
  }
  number(o.children.length)
  for (const child of o.children) dump(child)
}
const shown = (scene, helper) => { scene.updateMatrixWorld(); dump(helper) }
const zigzag = count => new THREE.BufferGeometry().setFromPoints(Array.from({ length: count }, (_, i) => new THREE.Vector3(i - 3, i % 2 ? 1 : -1, i * 0.1)))
function hits(list, wide) {
  number(list.length)
  for (const hit of list) {
    number(hit.distance)
    vector(hit.point)
    if (wide) { number(hit.faceIndex); vector(hit.pointOnLine) } else t.push(hit.index, hit.distanceToRay ?? 0)
  }
}
const V = (x, y, z) => new THREE.Vector3(x, y, z)

// The same programs as test/helpers/main.blood, in the same order.
const programs = {
  grids() {
    const scene = new THREE.Scene(), holder = new THREE.Group()
    holder.position.set(1, 2, 3)
    holder.rotation.y = 0.4
    scene.add(holder)
    const list = [new THREE.GridHelper(), new THREE.GridHelper(8, 5, 0xff0000, 'blue'), new THREE.PolarGridHelper(), new THREE.PolarGridHelper(3, 5, 4, 12, 0x112233, 0x998877), new THREE.AxesHelper(), new THREE.AxesHelper(2.5)]
    for (const helper of list) { holder.add(helper); shown(scene, helper) }
    list[5].setColors(0x111111, 'red', 0x333333)
    dump(list[5])
  },
  arrows() {
    const scene = new THREE.Scene()
    const arrow = new THREE.ArrowHelper(), other = new THREE.ArrowHelper(V(1, 0, 0), V(0, 1, 0), 3, 0x00ff88, 0.7, 0.3)
    scene.add(arrow, other)
    shown(scene, arrow)
    shown(scene, other)
    arrow.setDirection(V(0, -1, 0))
    other.setDirection(V(1, 2, 3).normalize())
    arrow.setLength(2)
    other.setLength(5, 1, 0.5)
    arrow.setColor('orange')
    shown(scene, arrow)
    shown(scene, other)
    flag(arrow.line === arrow.children[0] && arrow.cone === arrow.children[1])
  },
  boxes() {
    const scene = new THREE.Scene(), holder = new THREE.Group()
    const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3)), ball = new THREE.Mesh(new THREE.SphereGeometry(0.5))
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0, 0, 0), V(4, 1, -1)]))
    ball.position.set(-2, 1, 0)
    cube.rotation.set(0.3, 0.5, 0.1)
    holder.add(cube, ball, line)
    scene.add(holder)
    const helper = new THREE.BoxHelper(holder, 0x00ffff)
    scene.add(helper)
    shown(scene, helper)
    holder.position.x = 3
    holder.rotation.z = 0.7
    ball.scale.set(2, 2, 2)
    helper.update()
    shown(scene, helper)
    helper.setFromObject(ball)
    shown(scene, helper)
    const boxHelper = new THREE.Box3Helper(new THREE.Box3(V(-1, 0, 2), V(3, 5, 2.5)), 0x123456)
    scene.add(boxHelper)
    shown(scene, boxHelper)
    boxHelper.box = new THREE.Box3(V(0, 0, 0), V(1, 5, 9))
    shown(scene, boxHelper)
    boxHelper.box = new THREE.Box3()
    shown(scene, boxHelper)
    const plane = new THREE.PlaneHelper(new THREE.Plane(V(1, 1, 0.2).normalize(), 3), 2, 0xff00ff)
    scene.add(plane)
    shown(scene, plane)
    plane.plane = new THREE.Plane(V(0, 0, -1), -1)
    plane.size = 4
    shown(scene, plane)
  },
  cameras() {
    const scene = new THREE.Scene(), holder = new THREE.Group()
    holder.position.y = 2
    scene.add(holder)
    const eye = new THREE.PerspectiveCamera(50, 1.5, 0.5, 20), flat = new THREE.OrthographicCamera(-2, 3, 1, -1, 0.1, 10)
    holder.add(eye)
    scene.add(flat)
    for (const camera of [eye, flat]) {
      const helper = new THREE.CameraHelper(camera)
      scene.add(helper)
      shown(scene, helper)
      camera.position.set(1, 2, 3)
      camera.lookAt(0, 0, 0)
      camera.zoom = 1.5
      camera.updateProjectionMatrix()
      helper.update()
      shown(scene, helper)
      const color = c => new THREE.Color(c)
      helper.setColors(color(0x010203), color('red'), color(0x040506), color('lime'), color(0x070809))
      shown(scene, helper)
      for (const name of ['c', 'p', 'n1', 't', 'u3', 'cf4', 'cn2']) t.push(helper.pointMap[name].length, ...helper.pointMap[name])
    }
  },
  lamps() {
    const scene = new THREE.Scene(), holder = new THREE.Group()
    holder.position.set(1, 0, 0)
    holder.rotation.y = 0.3
    scene.add(holder)
    const sun = new THREE.DirectionalLight(0xffeecc, 2), bulb = new THREE.PointLight(0x88ff88), sky = new THREE.HemisphereLight(0x3366ff, 0x442200)
    const spot = new THREE.SpotLight(0xff8800, 1, 12, 0.5), far = new THREE.SpotLight(0xffffff)
    sun.position.set(3, 4, 5)
    bulb.position.set(-1, 2, 0)
    spot.position.set(0, 6, 1)
    holder.add(sun, bulb, sky, spot, far)
    holder.add(sun.target, spot.target)
    const helpers = [
      new THREE.DirectionalLightHelper(sun), new THREE.DirectionalLightHelper(sun, 3, 0x00ff00),
      new THREE.PointLightHelper(bulb), new THREE.PointLightHelper(bulb, 0.5, 'red'),
      new THREE.HemisphereLightHelper(sky, 2), new THREE.HemisphereLightHelper(sky, 1, 0x123456),
      new THREE.SpotLightHelper(spot), new THREE.SpotLightHelper(spot, 0x654321), new THREE.SpotLightHelper(far)
    ]
    for (const helper of helpers) { scene.add(helper); shown(scene, helper) }
    sun.position.x = -3
    sun.target.position.set(1, 1, 0)
    sun.color.set(0x010101)
    bulb.position.z = 4
    bulb.color.set('navy')
    sky.position.set(2, 3, 4)
    sky.color.set(0xffffff)
    spot.target.position.set(-2, 0, 0)
    spot.angle = 0.8
    spot.distance = 0
    for (const helper of helpers) { helper.update(); shown(scene, helper) }
    holder.add(helpers[6])
    helpers[6].update()
    shown(scene, helpers[6])
  },
  bones() {
    const scene = new THREE.Scene(), body = new THREE.Group()
    body.position.x = 2
    const [hip, knee, foot, arm] = [0, 0, 0, 0].map(() => new THREE.Bone())
    knee.position.y = 1
    foot.position.set(0.2, 1, 0)
    arm.position.x = -1
    hip.add(knee, arm)
    knee.add(foot)
    body.add(hip)
    scene.add(body)
    const helper = new THREE.SkeletonHelper(body)
    scene.add(helper)
    shown(scene, helper)
    knee.rotation.z = 0.5
    body.rotation.y = 1.1
    shown(scene, helper)
    helper.setColors(new THREE.Color(0xff0000), new THREE.Color('yellow'))
    shown(scene, helper)
    flag(helper.root === body)
    number(helper.bones.length)
    flag(helper.bones[2] === foot)
  },
  rays() {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
    camera.position.set(0.5, 0.3, 8)
    camera.updateMatrixWorld()
    const indexed = zigzag(7), part = zigzag(7), even = zigzag(8)
    indexed.setIndex([0, 3, 1, 5, 6, 2])
    part.setDrawRange(1, 4)
    even.setDrawRange(2, 5)
    const list = [new THREE.Line(zigzag(7)), new THREE.LineSegments(zigzag(8)), new THREE.LineLoop(zigzag(7)), new THREE.Line(indexed), new THREE.LineLoop(part), new THREE.LineSegments(even)]
    const dots = [new THREE.Points(zigzag(7)), new THREE.Points(indexed), new THREE.Points(part)]
    // r188 warns that an indexed line gets no distances.
    const warn = console.warn
    console.warn = () => {}
    for (const o of list) {
      scene.add(o)
      o.rotation.z = 0.2
      o.scale.set(1.5, 1, 1)
      o.computeLineDistances()
      attribute(o.geometry, 'lineDistance')
    }
    console.warn = warn
    for (const o of dots) scene.add(o)
    const sprite = new THREE.Sprite(), turned = new THREE.Sprite(new THREE.SpriteMaterial({ rotation: 0.7 })), fixed = new THREE.Sprite(new THREE.SpriteMaterial({ sizeAttenuation: false }))
    turned.center.set(0.1, 0.9)
    turned.scale.set(3, 2, 1)
    turned.position.set(1, 0, -2)
    fixed.scale.set(0.2, 0.3, 1)
    scene.add(sprite, turned, fixed)
    scene.updateMatrixWorld()
    const found = new Map([...list, ...dots, sprite, turned, fixed].map(o => [o, 0]))
    for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
      const caster = new THREE.Raycaster()
      caster.setFromCamera(new THREE.Vector2(x / 4 - 1, y / 4 - 1), camera)
      caster.params.Line.threshold = 0.3
      caster.params.Points.threshold = 0.6
      const cast = o => { const all = caster.intersectObject(o); found.set(o, found.get(o) + all.length); return all }
      for (const o of [...list, ...dots]) hits(cast(o), false)
      for (const o of [sprite, turned, fixed]) {
        const all = cast(o)
        number(all.length)
        for (const hit of all) { number(hit.distance); vector(hit.point); t.push(hit.uv.x, hit.uv.y) }
      }
    }
    for (const [o, n] of found) assert(n > 0, `no ray hits the ${o.type} ${[...found.keys()].indexOf(o)}`)
  },
  wide() {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
    camera.position.set(0.5, 0.3, 8)
    camera.updateMatrixWorld()
    const segments = new LineSegments2(new LineSegmentsGeometry().setPositions([-3, -1, 0, 0, 2, 0, 0, 2, 0, 3, -1, 1]), new Line2NodeMaterial({ worldUnits: true, linewidth: 0.8 }))
    const line = new Line2(new LineGeometry().setPositions([-3, -1, 0, 0, 2, 0, 3, -1, 1]), new Line2NodeMaterial({ worldUnits: true, linewidth: 0.4 }))
    scene.add(segments, line)
    line.rotation.z = 0.3
    scene.updateMatrixWorld()
    for (const o of [segments, line]) {
      o.computeLineDistances()
      for (const name of ['instanceStart', 'instanceEnd', 'instanceDistanceStart', 'instanceDistanceEnd']) attribute(o.geometry, name)
    }
    let found = 0
    for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
      const caster = new THREE.Raycaster()
      caster.setFromCamera(new THREE.Vector2(x / 4 - 1, y / 4 - 1), camera)
      for (const o of [segments, line]) { const all = caster.intersectObject(o); found += all.length; hits(all, true) }
      caster.params.Line2 = { threshold: 0.5 }
      for (const o of [segments, line]) hits(caster.intersectObject(o), true)
    }
    assert(found > 5, 'no ray hits a wide line')
  },
  members() {
    const morphed = () => {
      const g = zigzag(3), smile = new THREE.Float32BufferAttribute(new Array(9).fill(0), 3)
      smile.name = 'smile'
      g.morphAttributes.position = [smile, new THREE.Float32BufferAttribute(new Array(9).fill(1), 3)]
      return g
    }
    const kinds = o => { for (const key of ['isLine', 'isLineSegments', 'isLineLoop', 'isPoints', 'isSprite', 'isSkeletonHelper']) flag(o[key]) }
    const geometry = zigzag(3)
    const first = [new THREE.Line(geometry), new THREE.LineSegments(geometry), new THREE.LineLoop(geometry), new THREE.Points(geometry)]
    const empty = [new THREE.Line(), new THREE.LineSegments(), new THREE.LineLoop(), new THREE.Points()]
    for (const [i, o] of first.entries()) {
      kinds(o)
      flag(o.geometry === geometry)
      number(o.material.color.getHex())
      flag(o.morphTargetInfluences === undefined && o.morphTargetDictionary === undefined)
      attribute(empty[i].geometry, 'position')
      o.geometry = morphed()
      flag(o.geometry === geometry)
      o.updateMorphTargets()
      t.push(o.morphTargetInfluences.length, o.morphTargetInfluences[0], o.morphTargetDictionary.smile, o.morphTargetDictionary['1'])
      const next = i === 3 ? new THREE.PointsMaterial({ color: 0x123456 }) : new THREE.LineBasicMaterial({ color: 0x123456 })
      o.material = next
      flag(o.material === next)
      number(o.material.color.getHex())
    }
    const made = new THREE.Line(morphed())
    number(made.morphTargetInfluences.length)
    const sprite = new THREE.Sprite(), look = new THREE.SpriteMaterial({ color: 0x00ff00 })
    kinds(sprite)
    t.push(sprite.center.x, sprite.center.y)
    sprite.center.set(0.25, 1)
    t.push(sprite.center.x, sprite.center.y)
    attribute(sprite.geometry, 'position')
    attribute(sprite.geometry, 'uv')
    flag(sprite.geometry === new THREE.Sprite().geometry)
    number(sprite.material.color.getHex())
    sprite.material = look
    flag(sprite.material === look)
    const sun = new THREE.DirectionalLight(0x111111), bulb = new THREE.PointLight(0x222222), sky = new THREE.HemisphereLight(0x333333), spot = new THREE.SpotLight(0x444444)
    const helpers = [new THREE.DirectionalLightHelper(sun, 1, 0xff0000), new THREE.PointLightHelper(bulb, 1, 0x00ff00), new THREE.HemisphereLightHelper(sky, 1, 0x0000ff), new THREE.SpotLightHelper(spot, 0xffff00)]
    const lights = [sun, bulb, sky, spot]
    const drawn = helper => (helper.isMesh ? helper : helper.children[0]).material.color.getHex()
    for (const [i, helper] of helpers.entries()) {
      flag(helper.light === lights[i])
      number(new THREE.Color(helper.color).getHex())
      number(drawn(helper))
      helper.color = 'teal'
      helper.update()
      number(drawn(helper))
    }
    flag(helpers[0].lightPlane === helpers[0].children[0] && helpers[0].targetLine === helpers[0].children[1])
    flag(helpers[2].material === helpers[2].children[0].material)
    flag(helpers[3].cone === helpers[3].children[0])
    const eye = new THREE.PerspectiveCamera(), cube = new THREE.Mesh(new THREE.BoxGeometry())
    flag(new THREE.CameraHelper(eye).camera === eye)
    const box = new THREE.BoxHelper(cube)
    flag(box.object === cube)
    box.setFromObject(sprite)
    flag(box.object === sprite)
    // The box of a turned mesh with a morph target, of points and of instances, from the bounds and from each vertex.
    const shape = new THREE.BoxGeometry(1, 2, 3), moved = shape.getAttribute('position').clone()
    for (let i = 0; i < moved.count; i++) moved.setX(i, 4 + i)
    shape.morphAttributes.position = [moved]
    const bent = new THREE.Mesh(shape)
    bent.morphTargetInfluences[0] = 0.5
    const many = new THREE.InstancedMesh(new THREE.BoxGeometry(), undefined, 2)
    many.setMatrixAt(0, new THREE.Matrix4().makeTranslation(5, 0, 0))
    many.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-3, 1, 0))
    for (const object of [bent, new THREE.Points(new THREE.BoxGeometry(1, 2, 3)), many]) {
      object.rotation.z = 0.7
      for (const precise of [false, true]) {
        const { min, max } = new THREE.Box3().setFromObject(object, precise)
        t.push(...min.toArray(), ...max.toArray())
      }
    }
    const plane = new THREE.PlaneHelper(new THREE.Plane(V(0, 1, 0), 2), 3)
    t.push(plane.size, plane.plane.constant, new THREE.Box3Helper(new THREE.Box3(V(0, 1, 2), V(3, 4, 5))).box.max.z)
    kinds(new THREE.SkeletonHelper(new THREE.Bone()))
  }
}

const room = 65536
let total = 0
for (const [part, [name, program]] of Object.entries(programs).entries()) {
  t = []
  program()
  const e = await engine(), output = e.blood_alloc(room * 8, 16)
  const length = Number(e.sample(output, room, part)), actual = new Float64Array(e.memory.buffer, output, length)
  // Vertices are 32-bit floats, and the sine and cosine of the two languages can differ in the last bit.
  t.forEach((x, i) => assert(Object.is(x, actual[i]) || Math.abs(x - actual[i]) <= 1e-6 * (1 + Math.abs(x)), `${name} ${i}: r188 ${x}, Blood ${actual[i]}`))
  assert.equal(length, t.length, name)
  total += length
}
console.log(total, 'values of the helpers, line distances and rays match r188')

for (let kind = 0; kind < 13; kind++) {
  const e = await engine()
  assert.equal(e.ended(kind), 0, `helper ${kind} keeps its geometry after dispose()`)
}
console.log('13 helpers give the memory of their geometry back with dispose()')

for (const name of ['host', 'node_modules']) symlinkSync(resolve(name), join(temp, name))
nativeApp(temp)
await browser(temp, page => pictures(page, temp))
console.log(`${CASES.length} pictures of lines, points, sprites, helpers and fog match r188 in the browser and on the native host`)
