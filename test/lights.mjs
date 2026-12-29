// Compares the lights and shadows of PRD-019 with three r188: the data classes first, then pictures.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'
import { nativeApp, pictures } from './lights/pictures.mjs'
import * as THREE from 'three/webgpu'
import { SunLight } from 'three/examples/jsm/lights/SunLight.js'
import { LightProbeGrid } from 'three/examples/jsm/lighting/LightProbeGrid.js'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-lights-'))
process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
execFileSync('tools/runtime/build', ['test/lights', 'lights_test.root', join(temp, 'app.wasm')], { stdio: 'inherit' })
const module = await WebAssembly.compile(readFileSync(join(temp, 'app.wasm')))
const engine = async () => {
  const { exports } = await WebAssembly.instantiate(module)
  exports.__wasm_call_ctors()
  return exports
}
const e = await engine()
const ROOM = 1 << 16
const output = e.blood_alloc(ROOM * 8, 16), input = e.blood_alloc(80, 16)

let t
const number = x => { assert.equal(typeof x, 'number'); t.push(x) }
const flag = x => t.push(x ? 1 : 0)
const text = s => t.push(s.length, ...Buffer.from(s))
const color = c => t.push(c.r, c.g, c.b)
const vector = v => t.push(v.x, v.y, v.z)
const matrix = m => t.push(...m.elements)
const frustum = f => { for (const p of f.planes) { vector(p.normal); number(p.constant) } }
const view = v => t.push(v.x, v.y, v.z, v.w)

function describe(l) {
  text(l.type)
  for (const k of ['isLight', 'isAmbientLight', 'isHemisphereLight', 'isDirectionalLight', 'isPointLight', 'isSpotLight', 'isRectAreaLight', 'isSunLight', 'isLightProbe']) flag(l[k])
  color(l.color); number(l.intensity); vector(l.position); matrix(l.matrix)
  if (l.isHemisphereLight) color(l.groundColor)
  if (l.isPointLight || l.isSpotLight) { number(l.distance); number(l.decay); number(l.power) }
  if (l.isSpotLight) { number(l.angle); number(l.penumbra) }
  if (l.isSpotLight || l.isDirectionalLight) vector(l.target.position)
  if (l.isRectAreaLight) { number(l.width); number(l.height); number(l.power) }
  if (l.isLightProbe) l.sh.coefficients.forEach(vector)
  if (l.shadow) shadow(l.shadow)
}
function shadow(s) {
  for (const k of ['isDirectionalLightShadow', 'isSpotLightShadow', 'isPointLightShadow', 'isSunLightShadow']) flag(s[k])
  for (const k of ['intensity', 'bias', 'normalBias', 'radius', 'blurSamples']) number(s[k])
  number(s.mapSize.x); number(s.mapSize.y); number(s.mapSize.width); number(s.mapSize.height); number(s.mapType)
  flag(s.autoUpdate); flag(s.needsUpdate); flag(s.shadowNode === null)
  if (s.isSpotLightShadow) { number(s.focus); number(s.aspect) }
  text(s.camera.type); number(s.camera.near); number(s.camera.far); matrix(s.camera.projectionMatrix)
  matrix(s.matrix)
  number(s.getViewportCount()); number(s.getFrameExtents().x); number(s.getFrameExtents().y)
  for (let i = 0; i < s.getViewportCount(); i++) view(s.getViewport(i))
  text(s.getCamera(0).type)
  frustum(s.getFrustum())
}
function lights() {
  const sh = new THREE.SphericalHarmonics3()
  sh.coefficients[2].set(0.25, 0.5, 0.75)
  return [
    new THREE.Light(), new THREE.Light(0x336699, 0.5),
    new THREE.AmbientLight(), new THREE.AmbientLight('tomato', 2),
    new THREE.HemisphereLight(), new THREE.HemisphereLight(0x8899ff, 0x332211, 1.5),
    new THREE.DirectionalLight(), new THREE.DirectionalLight(0xffeedd, 3),
    new THREE.PointLight(), new THREE.PointLight(0xff8800, 20, 12, 1.5),
    new THREE.SpotLight(), new THREE.SpotLight(0x00ff88, 30, 40, 0.6, 0.25, 1),
    new THREE.ProjectorLight(), new THREE.ProjectorLight(0x8800ff, 5, 9, 0.4, 0.5, 1.25),
    new THREE.IESSpotLight(), new THREE.IESSpotLight(0x2288ff, 6, 8, 0.3, 0.2, 1.5),
    new THREE.RectAreaLight(), new THREE.RectAreaLight(0x112233, 4, 3, 2),
    new SunLight(), new SunLight(0xfff0e0, 2.5),
    new THREE.LightProbe(), new THREE.LightProbe(sh, 0.75)
  ]
}
function change(l) {
  l.name = 'changed'
  l.color.setHex(0x445566)
  l.intensity = 0.125
  l.position.set(3, 4, 5)
  if (l.isHemisphereLight) l.groundColor.setHex(0x665544)
  if (l.isPointLight || l.isSpotLight) { l.distance = 11; l.decay = 0.5 }
  if (l.isSpotLight) { l.angle = 0.2; l.penumbra = 0.1 }
  if (l.isSpotLight || l.isDirectionalLight) l.target.position.set(7, 8, 9)
  if (l.isRectAreaLight) { l.width = 6; l.height = 7 }
  if (l.shadow) { l.shadow.bias = 0.5; l.shadow.radius = 3; l.shadow.camera.near = 2; l.shadow.mapSize.set(64, 32) }
}
const place = [0.4, 1.2, -0.7, 0.3, -0.5, 0.2, 5, 9, 3, 25], sky = [4, 9, 3, 6, 5, 12, 0, 1, 0]
const programs = {
  classes() {
    lights().forEach(describe)
    flag(new THREE.Object3D().isLight); flag(new THREE.Object3D().isPointLight)
  },
  values() {
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x000000)
    hemisphere.groundColor.setHex(0x123456)
    hemisphere.groundColor.r = 0.5
    describe(hemisphere)
    const point = new THREE.PointLight(0xffffff, 100)
    number(point.power)
    point.intensity = 40
    number(point.power)
    point.power = 100
    point.distance = 7
    point.decay = 1
    describe(point)
    const spot = new THREE.SpotLight(0xffffff, 100)
    number(spot.power)
    spot.power = 100
    spot.angle = 0.3
    spot.penumbra = 0.75
    spot.distance = 9
    spot.decay = 0
    spot.color.setHex(0x223344)
    spot.target.position.set(1, 2, 3)
    const aim = new THREE.Object3D()
    aim.position.x = 4
    describe(spot)
    spot.target = aim
    flag(spot.target === aim)
    describe(spot)
    const rect = new THREE.RectAreaLight(0xffffff, 1, 2, 3)
    rect.width = 4
    rect.height = 5
    rect.power = 100
    describe(rect)
    const lamp = new THREE.IESSpotLight()
    flag(lamp.map === null)
    flag(lamp.iesMap === null)
    lamp.map = new THREE.Texture()
    lamp.iesMap = new THREE.Texture()
    const twin = lamp.clone()
    flag(twin.map === lamp.map)
    flag(twin.iesMap === lamp.iesMap)
    flag(twin.map === twin.iesMap)
    lamp.map = null
    flag(lamp.map === null)
    const projector = new THREE.ProjectorLight()
    flag(projector.aspect === null)
    projector.aspect = 1.5
    number(projector.aspect)
    const scene = new THREE.Scene()
    scene.add(point)
    flag(scene.getObjectByProperty('isLight', true) === point)
    flag(scene.getObjectByProperty('isPointLight', true) === point)
    flag(scene.getObjectByProperty('isSpotLight', true) === undefined)
  },
  copies() {
    for (const l of lights()) {
      const same = l.clone()
      change(l)
      describe(same)
      const other = l.clone()
      describe(other)
      same.copy(l)
      describe(same)
      text(same.name)
      change(other)
      l.intensity = 9
      describe(same)
      if (l.target) flag(same.target === l.target)
    }
  },
  grids() {
    const read = g => {
      text(g.type); flag(g.isLight); flag(g.isLightProbeGrid); flag(g.isRectAreaLight); color(g.color); number(g.intensity)
      number(g.width); number(g.height); number(g.depth); number(g.priority); vector(g.resolution); vector(g.boundingBox.min); vector(g.boundingBox.max)
      const target = new THREE.Vector3()
      flag(g.getProbePosition(0, 1, 2, target) === target)
      vector(target)
    }
    const scene = new THREE.Scene()
    for (const g of [new LightProbeGrid(), new LightProbeGrid(10, 4.5, 0.2), new LightProbeGrid(3, 5, 7, 6, 2, 4)]) {
      scene.add(g)
      read(g)
      g.position.set(1, -2, 3)
      g.intensity = 0.5
      g.priority = 2
      g.width = 8
      g.height = 9
      g.depth = 10
      g.resolution.x = 3
      read(g)
      g.updateBoundingBox()
      read(g)
      const same = g.clone()
      read(same)
      g.color.setHex(0x336699)
      same.priority = 5
      same.copy(g)
      read(same)
    }
    flag(scene.getObjectByProperty('isLightProbeGrid', true) === scene.children[0])
    flag(new THREE.WebGPURenderer({ canvas: { addEventListener() {}, style: {} } }).lighting.enabled)
  },
  shadows() {
    const a = new THREE.LightShadow(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.5, 500))
    const b = new THREE.LightShadow(new THREE.OrthographicCamera(-3, 3, 3, -3, 0.3, 300))
    shadow(a)
    const c = new THREE.LightShadow(a.camera).copy(a) // r188 clone() calls the constructor without a camera, then copy()
    c.mapSize.set(256, 128)
    shadow(a); shadow(b); shadow(c)
    b.copy(a)
    flag(b.camera === a.camera)
    b.mapSize.width = 1024
    b.mapSize.height = 2048
    b.mapSize.x = 512
    Object.assign(b, { intensity: 0.5, bias: -0.001, normalBias: 0.02, radius: 4, blurSamples: 25, mapType: THREE.HalfFloatType, autoUpdate: false, needsUpdate: true })
    shadow(a); shadow(b)
    b.mapSize = new THREE.Vector2(16, 8)
    const camera = new THREE.PerspectiveCamera(40, 2, 1, 9)
    b.camera = camera
    flag(b.camera === camera)
    shadow(b)
    const spot = new THREE.SpotLight().shadow
    spot.focus = 0.5
    spot.aspect = 2
    const next = spot.clone()
    spot.focus = 0.25
    shadow(spot); shadow(next)
    for (const s of [b, spot, new THREE.PointLight().shadow, new THREE.DirectionalLight().shadow, new SunLight().shadow]) {
      const json = s.toJSON()
      for (const k of ['intensity', 'bias', 'normalBias', 'radius', 'blurSamples', 'mapType']) number(json[k])
      for (const k of ['fov', 'zoom', 'near', 'far', 'focus', 'aspect', 'filmGauge', 'filmOffset', 'left', 'right', 'top', 'bottom', 'layers', 'renderOrder']) number(json.camera[k] ?? -1)
      number(json.focus ?? -1); number(json.aspect ?? -1)
      json.mapSize.forEach(number); flag(json.autoUpdate); json.camera.up.forEach(number); text(JSON.stringify(json.camera.type))
      flag(json.camera.uuid !== undefined); flag(json.camera.matrix !== undefined)
    }
  },
  matrices(d) {
    for (const l of [new THREE.DirectionalLight(), new THREE.SpotLight(0xffffff, 1, d[9], 0.7), new THREE.SpotLight()]) {
      const group = new THREE.Group()
      group.position.set(d[0], d[1], d[2])
      group.rotation.set(d[3], d[4], d[5])
      l.position.set(d[6], d[7], d[8])
      l.target.position.set(d[5], d[4], d[3])
      group.add(l, l.target)
      group.updateMatrixWorld()
      l.shadow.mapSize.set(1024, 512)
      for (const system of [THREE.WebGLCoordinateSystem, THREE.WebGPUCoordinateSystem]) {
        l.shadow.camera.coordinateSystem = system
        l.shadow.camera.updateProjectionMatrix()
        l.shadow.updateMatrices(l)
        shadow(l.shadow)
        matrix(l.shadow.camera.matrixWorld)
      }
    }
  },
  sun(d) {
    for (const wide of [false, true]) {
      const l = new SunLight()
      l.position.set(d[0], d[1], d[2])
      l.updateMatrixWorld()
      const camera = wide ? new THREE.OrthographicCamera(-8, 8, 6, -6, 0.5, 90) : new THREE.PerspectiveCamera(55, 1.6, 0.2, 700)
      camera.coordinateSystem = THREE.WebGPUCoordinateSystem
      camera.updateProjectionMatrix()
      camera.position.set(d[3], d[4], d[5])
      camera.lookAt(d[6], d[7], d[8])
      camera.updateMatrixWorld()
      l.shadow.camera.coordinateSystem = THREE.WebGPUCoordinateSystem
      l.shadow.updateMatrices(l, camera)
      for (const i of [0, 1]) {
        matrix(l.shadow.getMatrix(i)); matrix(l.shadow.getCamera(i).projectionMatrix); matrix(l.shadow.getCamera(i).matrixWorld)
        frustum(l.shadow.getFrustum(i)); view(l.shadow.getViewport(i))
      }
    }
  }
}
let total = 0
for (const [name, program] of Object.entries(programs)) for (const values of name === 'sun' ? [sky, [0, 5, 0, 1, 2, 3, 9, 2, -4]] : [place]) {
  t = []
  program(values)
  new Float64Array(e.memory.buffer, input, 10).set(values)
  const length = Number(program.length ? e[name](input, values.length, output, ROOM) : e[name](output, ROOM))
  const actual = new Float64Array(e.memory.buffer, output, ROOM)
  t.forEach((x, i) => assert(Object.is(x, actual[i]) || Math.abs(x - actual[i]) <= 1e-10 * (1 + Math.abs(x)), `${name} ${i}: r188 ${x}, Blood ${actual[i]}`))
  assert.equal(length, t.length, name)
  total += length
}
e.life(20)
const bytes = e.memory.buffer.byteLength
e.life(3000)
assert.equal(e.memory.buffer.byteLength, bytes, 'lights grow the memory')
for (const what of [0, 1, 2, 3, 4, 5]) assert.throws(() => e.stale(what), WebAssembly.RuntimeError, 'use of a light value that is gone ' + what)
assert.equal(e.stale(6), 1)
console.log(`${total} light and shadow values matched r188, and 3000 cycles of ${lights().length * 2} lights keep the memory flat`)

symlinkSync(resolve('host'), join(temp, 'host'))
symlinkSync(resolve('node_modules'), join(temp, 'node_modules'))
if (!process.env.WEB) nativeApp(temp)
await browser(temp, async page => console.log(`${await pictures(page, temp)} light and shadow cases match r188 in each of 9 frames${process.env.WEB ? '' : ', and in 2 frames of the native host'}`))
