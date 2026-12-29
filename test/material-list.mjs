// PRD-014 part d, round 3: a mesh with several materials against r188.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three'
import { browser } from './reference/browser.mjs'
import { difference } from './reference/capture.mjs'
import { hook, ready } from './reference/gpu.mjs'
import { named } from '../host/web/gpu/trap.js'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/material-list', 'material_list_test.root', 'dist/material-list.wasm'], { stdio: 'inherit' })
const wasmBytes = readFileSync('dist/material-list.wasm')
const { instance: { exports: rawExports } } = await WebAssembly.instantiate(wasmBytes)
const e = named(rawExports)
e.__wasm_call_ctors()

class Trace {
  constructor(view) { this.view = view; this.i = 0 }
  num() { return this.view[this.i++] }
  bool() { return this.num() === 1 }
  str() {
    const n = this.num()
    const bytes = new Uint8Array(n)
    for (let i = 0; i < n; i++) bytes[i] = this.num()
    return new TextDecoder().decode(bytes)
  }
}
function run(name, ...args) {
  const CAPACITY = 200000
  const ptr = e.blood_alloc(CAPACITY * 8, 16)
  const count = e[name](...args, ptr, CAPACITY)
  const view = new Float64Array(e.memory.buffer, ptr, count)
  return new Trace(view)
}

// ---------- the list handle, loaders and raycast against r188 ----------
{
  const t = run('material_list')
  const bool = (want, label) => assert.equal(t.bool(), want, label)
  const num = (want, label) => assert.equal(t.num(), want, label)
  bool(true, 'Material.list is a list')
  num(2, 'list length')
  bool(true, 'at(0)')
  bool(true, 'at(1)')
  bool(true, 'Mesh.new(geometry, [a, b]) makes a list')
  num(2, 'mesh.material.length')
  bool(true, 'mesh.material[0]')
  bool(true, 'mesh.material[1]')
  bool(true, 'mesh.material.at(0)')
  num(2, 'mesh.material = [c, a] length')
  bool(true, 'mesh.material[0] after replace')
  bool(true, 'mesh.material[1] after replace')
  bool(false, 'mesh.material = c is not a list')
  bool(true, 'mesh.material = c stores c')
  bool(true, 'duplicate is a list')
  num(2, 'duplicate length')
  bool(true, 'duplicate shares the entries')
  bool(true, 'duplicate is a new list')
  bool(true, 'InstancedMesh.new accepts a list')
  num(2, 'instanced list length')
  bool(true, 'SkinnedMesh.new accepts a list')
  num(2, 'skinned list length')
  bool(true, 'skinned list entry')
  bool(true, 'dispose of a list leaves a usable')
  bool(true, 'dispose of a list leaves b usable')
  bool(true, 'dispose of a list keeps b transparent')
  bool(true, 'dispose of a list leaves c usable')
  bool(true, 'a new list works after dispose')
  bool(true, 'the new list holds b')

  const toJson = JSON.parse(t.str())
  assert.equal(toJson.materials.length, 2, 'toJSON keeps both materials')
  assert.deepEqual(toJson.materials.map(m => m.name), ['red', 'blue'], 'toJSON material names')
  assert.equal(toJson.object.material.length, 2, 'toJSON keeps the material array')
  assert.deepEqual(toJson.object.material, [toJson.materials[0].uuid, toJson.materials[1].uuid], 'toJSON material uuids')

  bool(true, 'ObjectLoader makes a list')
  num(2, 'ObjectLoader list length')
  assert.equal(t.str(), 'red', 'ObjectLoader first material')
  assert.equal(t.str(), 'blue', 'ObjectLoader second material')

  num(1, 'OBJLoader child count')
  bool(true, 'OBJLoader child has a material list')
  num(2, 'OBJLoader list length')
  assert.equal(t.str(), 'red', 'OBJLoader first material')
  assert.equal(t.str(), 'blue', 'OBJLoader second material')
  num(2, 'OBJLoader group count')
  assert.deepEqual([t.num(), t.num(), t.num()], [0, 3, 0], 'OBJLoader first group')
  assert.deepEqual([t.num(), t.num(), t.num()], [3, 3, 1], 'OBJLoader second group')

  // r188 Mesh.raycast with a list: side of the group material and face.materialIndex.
  const positions = []
  const tri = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0]
  for (const z of [0, -0.5, -1]) for (let i = 0; i < 9; i++) positions.push(i % 3 === 2 ? tri[i] + z : tri[i])
  positions.push(-0.5, -0.5, -1.5, 0.0, 0.5, -1.5, 0.5, -0.5, -1.5)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  geometry.addGroup(0, 3, 0); geometry.addGroup(3, 3, 1); geometry.addGroup(6, 3, 2); geometry.addGroup(9, 3, 3)
  const mesh = new THREE.Mesh(geometry, [
    new THREE.MeshBasicMaterial({ side: THREE.FrontSide }), new THREE.MeshBasicMaterial({ side: THREE.BackSide }),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), new THREE.MeshBasicMaterial({ side: THREE.BackSide })
  ])
  const raycaster = new THREE.Raycaster(new THREE.Vector3(0, -0.1, 5), new THREE.Vector3(0, 0, -1))
  const emit = hits => {
    const values = [hits.length]
    for (const hit of hits) values.push(hit.distance, hit.faceIndex, hit.face.materialIndex)
    return values
  }
  const expected = [...emit(raycaster.intersectObject(mesh)), ...emit((geometry.setDrawRange(0, 9), raycaster.intersectObject(mesh)))]
  const got = [t.num()]
  for (let i = 1; i < got[0] * 3 + 1; i++) got.push(t.num())
  const ranged = [t.num()]
  for (let i = 1; i < ranged[0] * 3 + 1; i++) ranged.push(t.num())
  num(9, 'trace end')
  assert.deepEqual([...got, ...ranged], expected, 'raycast values match r188')
  console.log('Material lists, loaders and raycast match r188:', t.i, 'values')
}

// ---------- the picture against r188 in the browser and in the native host ----------
const STEPS = 4
{
  const cwd = mkdtempSync(join(tmpdir(), 'material-list-'))
  try {
    const app = join(cwd, 'app')
    mkdirSync(app)
    writeFileSync(join(app, 'package.blood'), `Package {
    name: "material_list_pictures"
    src: "."
    entry: "material_list_pictures.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
    writeFileSync(join(app, 'main.blood'), readFileSync('test/material-list/picture.blood', 'utf8'))
    execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })
    const queue = () => {
      const request = GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); window.queue = device.queue; return device }
      const depth = new WeakSet()
      const begin = GPUCommandEncoder.prototype.beginRenderPass
      GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
        const pass = begin.call(this, descriptor)
        if ([...(descriptor.colorAttachments ?? [])].filter(Boolean).length === 0) depth.add(pass)
        return pass
      }
      window.__draws = 0; window.__triangles = 0; window.__shadowDraws = 0
      for (const name of ['drawIndexed', 'draw']) {
        const draw = GPURenderPassEncoder.prototype[name]
        GPURenderPassEncoder.prototype[name] = function (count, instances, ...rest) {
          window.__draws++
          window.__triangles += count / 3 * (instances ?? 1)
          if (depth.has(this)) window.__shadowDraws++
          return draw.call(this, count, instances, ...rest)
        }
      }
    }
    const blood = []
    await browser(cwd + '/dist', async page => {
      await page.setViewportSize({ width: 1280, height: 720 })
      await ready(page)
      for (let i = 0; i < STEPS; i++) {
        await page.evaluate(() => { window.__draws = 0; window.__triangles = 0; window.__shadowDraws = 0 })
        await page.evaluate(time => window.tick(time), i * 1000)
        await page.evaluate(() => window.queue.onSubmittedWorkDone())
        assert.equal(await page.locator('p').textContent(), '', `material list picture step ${i} reported no error`)
        const stats = await page.evaluate(() => ({ draws: window.__draws, triangles: window.__triangles, shadowDraws: window.__shadowDraws }))
        blood.push({ shot: (await page.locator('canvas').screenshot()).toString('base64'), ...stats })
      }
    }, page => { hook(page); return page.addInitScript(queue) })
    assert(blood[0].triangles > 0 && blood[0].shadowDraws > 0, 'the first frame draws the scene and its shadow map')
    assert.equal(blood[1].shadowDraws, 0, 'replacing a material list that casts no shadow keeps the shadow map cached')
    assert.equal(blood[2].shadowDraws, 0, 'going back to one material keeps the shadow map cached')
    assert.equal(blood[3].shadowDraws, 0, 'a callback on a mesh that casts no shadow keeps the shadow map cached')

    const reference = []
    await browser('node_modules/three/build', async page => {
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.evaluate(async () => { window.T = await import('/three.webgpu.js') })
      await page.evaluate(setupMaterialListMirror)
      for (let i = 0; i < STEPS; i++) {
        await page.evaluate(time => window.show(time), i * 1000)
        const shot = (await page.locator('canvas').screenshot()).toString('base64')
        const result = await page.evaluate(difference, [blood[i].shot, shot])
        assert(result.within >= 0.999 && result.covered > 0.02, `material list picture step ${i} differs from r188: ${JSON.stringify(result)}`)
        reference.push(shot)
      }
      for (let i = 1; i < STEPS; i++) {
        const moved = await page.evaluate(difference, [blood[i - 1].shot, blood[i].shot])
        assert(moved.within < 0.999, `material list steps ${i - 1} and ${i} have the same picture`)
      }
      if (!process.env.WEB) {
        const native = join(cwd, 'native')
        execFileSync('tools/native/build', [app, native], { stdio: 'inherit', timeout: 600000 })
        for (let i = 0; i < STEPS; i++) {
          const out = join(native, `step${i}.png`)
          const run = spawnSync(join(native, 'threeblood-host'), [join(native, 'app.so')], { encoding: 'utf8', timeout: 120000,
            env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(i), STRESS_FRAMES: '1', STRESS_OUT: out } })
          assert(run.status === 0 && !/error/i.test(run.stderr), `native material list step ${i}: ${run.stderr.slice(0, 1500) || run.signal}`)
          const share = await page.evaluate(matchPicture, [readFileSync(out).toString('base64'), 'data:image/png;base64,' + reference[i]])
          console.log('Material list native step', i, `matches r188: ${(share * 100).toFixed(2)}%`)
          assert(share >= 0.999, `native material list picture step ${i} differs from r188: ${share}`)
        }
      }
      console.log('Material list pictures match r188 in the browser' + (process.env.WEB ? '' : ' and natively') + `: ${STEPS} steps`)
    })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// ---------- 600 frames with a new list each keep the GPU objects and the memory ----------
{
  const cwd = mkdtempSync(join(tmpdir(), 'material-list-memory-'))
  try {
    const app = join(cwd, 'app')
    mkdirSync(app)
    writeFileSync(join(app, 'package.blood'), `Package {
    name: "material_list_memory"
    src: "."
    entry: "material_list_memory.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
    writeFileSync(join(app, 'main.blood'), readFileSync('test/material-list/memory.blood', 'utf8'))
    execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })
    await browser(cwd + '/dist', async page => {
      const result = await page.evaluate(async () => {
        const { open } = await import('./app.js'), { executor } = await import('./exec.js')
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) throw Error('WebGPU unavailable for material list memory test')
        const device = await adapter.requestDevice()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 64
        const errors = []
        device.onuncapturederror = event => errors.push(event.error.message)
        const app = await open(64, 64, 0)
        const exec = executor(device, canvas, app.memory, app.push, text => errors.push(text))
        const counts = []
        let bytes = 0
        for (let i = 0; i < 600; i++) {
          await exec.execute(app.frame(i * 16))
          if (i === 47) bytes = app.memory.buffer.byteLength
          if (i > 47 && i % 12 === 11) counts.push(exec.live())
        }
        const grew = app.memory.buffer.byteLength - bytes
        app.dispose(); exec.dispose()
        await device.queue.onSubmittedWorkDone()
        device.destroy()
        return { counts, grew, errors, draws: counts.length }
      })
      assert.deepEqual(result.errors, [], 'material list frames pass WebGPU validation')
      assert.equal(result.grew, 0, '600 frames with a new material list grow the memory')
      assert.equal(new Set(result.counts).size, 1, '600 frames with a new material list keep the GPU objects')
      console.log(`600 frames with a new material list keep ${result.counts[0]} live GPU objects`)
    })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// Runs in the r188 page: the share of the pixels of the native picture that are within four levels.
async function matchPicture([png, url]) {
  const pixels = async source => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, canvas.width, canvas.height).data
  }
  const a = await pixels('data:image/png;base64,' + png), b = await pixels(url)
  let same = 0
  for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].every(k => Math.abs(a[i + k] - b[i + k] * b[i + 3] / 255) <= 4)) same++
  return same * 4 / a.length
}

// Runs in the r188 page: the scene of test/material-list/picture.blood with the same steps.
async function setupMaterialListMirror() {
  const T = window.T, TSL = T.TSL
  document.body.style.margin = 0
  const renderer = new T.WebGPURenderer({ antialias: false })
  renderer.setSize(innerWidth, innerHeight)
  renderer.setClearColor(0x101820, 1)
  renderer.outputColorSpace = T.LinearSRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  await renderer.init()
  renderer.domElement.style.display = 'block'
  document.body.append(renderer.domElement)
  const byName = (a, b) => {
    const an = a.material.name, bn = b.material.name
    if (an < bn) return -1
    if (an > bn) return 1
    const ag = a.group ? a.group.start : 0, bg = b.group ? b.group.start : 0
    if (ag < bg) return -1
    if (ag > bg) return 1
    const am = a.group ? a.group.materialIndex : -1, bm = b.group ? b.group.materialIndex : -1
    return am < bm ? -1 : am > bm ? 1 : 0
  }
  renderer.setOpaqueSort(byName)
  renderer.setTransparentSort(byName)
  const camera = new T.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 80)
  camera.position.set(4.2, 4.6, 8.0)
  camera.lookAt(0.0, 1.0, 0.0)
  const scene = new T.Scene()
  const place = (x, y, z, rotY, rotX = 0) => {
    const m = new T.Matrix4().makeRotationY(rotY)
    if (rotX !== 0) m.multiply(new T.Matrix4().makeRotationX(rotX))
    m.elements[12] = x; m.elements[13] = y; m.elements[14] = z
    return m
  }
  const quads = () => {
    const g = new T.BufferGeometry()
    const pos = [], nor = [], uv = []
    const xs = [-1.1, -0.1, -0.1, -1.1, 0.1, 1.1, 1.1, 0.1]
    const ys = [-0.7, -0.7, 0.7, 0.7, -0.7, -0.7, 0.7, 0.7]
    for (let i = 0; i < 8; i++) {
      pos.push(xs[i], ys[i], 0); nor.push(0, 0, 1); uv.push(xs[i] * 0.5 + 0.5, ys[i] * 0.5 + 0.5)
    }
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
    g.addGroup(0, 6, 0); g.addGroup(6, 6, 1)
    return g
  }
  const checker = () => {
    const data = []
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const on = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0
      data.push(on ? 225 : 45, on ? 190 : 85, on ? 120 : 205, on ? 255 : 20)
    }
    const t = new T.DataTexture(new Uint8Array(data), 16, 16)
    t.magFilter = T.LinearFilter; t.minFilter = T.LinearFilter
    t.colorSpace = T.SRGBColorSpace
    t.needsUpdate = true
    return t
  }
  const named = (m, name) => { m.name = name; return m }
  const basic = (color, name) => named(new T.MeshBasicMaterial({ color }), name)
  const standard = (color, name) => named(new T.MeshStandardMaterial({ color, roughness: 0.65 }), name)
  const accent = (_renderer, _scene, _camera, _geometry, material, group) => {
    if (group) {
      if (group.materialIndex === 2) material.color.setHex(0xffffff)
      if (group.materialIndex === 4 && group.start === 24) material.color.setHex(0x00ffff)
    }
    if (material.name === 'swapC') material.color.setHex(0xff00ff)
  }

  const floor = new T.Mesh(new T.BoxGeometry(14, 0.2, 14), new T.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.85 }))
  floor.position.set(0, -0.1, 0); floor.receiveShadow = true; scene.add(floor)

  const box = new T.Mesh(new T.BoxGeometry(1.5, 1.5, 1.5), [
    basic(0xd94a35, 'box0'), standard(0x55b9e6, 'box1'), basic(0x63c75a, 'box2'),
    standard(0xf2c94c, 'box3'), basic(0xb56be0, 'box4'), standard(0xe8803a, 'box5')
  ])
  box.position.set(-2.8, 1.15, -0.2); box.rotation.y = 0.6; box.rotation.x = 0.12; box.castShadow = true; scene.add(box)

  const glass = new T.Mesh(quads(), [
    basic(0x7fdfb0, 'glass0'),
    named(new T.MeshBasicMaterial({ color: 0x4a78ff, transparent: true, opacity: 0.45, side: T.DoubleSide }), 'glass1')
  ])
  glass.position.set(0.1, 1.6, 1.4); glass.rotation.set(-0.2, -0.35, 0.05); glass.castShadow = true; scene.add(glass)
  const behind = new T.Mesh(new T.BoxGeometry(1.2, 1.2, 0.3), basic(0xdd4422, 'behind'))
  behind.position.set(0.2, 1.2, 0.7); behind.rotation.y = -0.25; scene.add(behind)

  const hiddenGeo = new T.BoxGeometry(1.35, 1.35, 1.35)
  hiddenGeo.clearGroups()
  hiddenGeo.addGroup(0, 6, 0); hiddenGeo.addGroup(6, 6, 1); hiddenGeo.addGroup(12, 6, 7)
  hiddenGeo.addGroup(18, 6, 2); hiddenGeo.addGroup(24, 6, 1); hiddenGeo.addGroup(30, 6, 0)
  const unseen = new T.MeshBasicMaterial({ color: 0xcc2222 }); unseen.name = 'unseen'; unseen.visible = false
  const hidden = new T.Mesh(hiddenGeo, [basic(0x38b86a, 'hide0'), unseen, basic(0x3388ee, 'hide2')])
  hidden.position.set(2.85, 1.05, -0.35); hidden.rotation.y = -0.55; hidden.rotation.x = 0.12; hidden.castShadow = true; scene.add(hidden)

  const rangeGeo = quads(); rangeGeo.setDrawRange(3, 6)
  const range = new T.Mesh(rangeGeo, [
    named(new T.MeshBasicMaterial({ color: 0xff4fa3, side: T.DoubleSide }), 'range0'),
    named(new T.MeshBasicMaterial({ color: 0x36d6e8, side: T.DoubleSide }), 'range1')
  ])
  range.position.set(-3.3, 2.65, 0.8); range.rotation.set(-0.1, 0.35, 0); scene.add(range)

  const sides = new T.Mesh(new T.BoxGeometry(1.35, 1.35, 1.35), [
    named(new T.MeshStandardMaterial({ color: 0xd97a3e, side: T.FrontSide, roughness: 0.6 }), 'side0'),
    named(new T.MeshStandardMaterial({ color: 0x4e9bd6, side: T.BackSide, roughness: 0.6 }), 'side1'),
    named(new T.MeshStandardMaterial({ color: 0x58c46a, side: T.DoubleSide, roughness: 0.6 }), 'side2'),
    named(new T.MeshStandardMaterial({ color: 0x9a6ee0, side: T.FrontSide, shadowSide: T.BackSide, roughness: 0.6 }), 'side3'),
    named(new T.MeshStandardMaterial({ color: 0xe6cf4a, side: T.BackSide, shadowSide: T.FrontSide, roughness: 0.6 }), 'side4'),
    named(new T.MeshStandardMaterial({ color: 0xd65a8a, side: T.FrontSide, roughness: 0.6 }), 'side5')
  ])
  sides.position.set(1.35, 1.2, -1.4); sides.rotation.y = 0.75; sides.rotation.x = 0.2; sides.castShadow = true; scene.add(sides)

  const map = checker()
  const cutMap = new T.Mesh(quads(), [
    named(new T.MeshStandardMaterial({ color: 0x9fb8ff, map, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.7 }), 'cutMap0'),
    named(new T.MeshStandardMaterial({ color: 0xd9b36a, side: T.DoubleSide, roughness: 0.7 }), 'cutMap1')
  ])
  cutMap.position.set(-0.9, 1.75, -2.1); cutMap.rotation.set(0, 0.55, 0); cutMap.castShadow = true; scene.add(cutMap)

  const nodeMat = new T.MeshStandardNodeMaterial({ color: 0x66d0c8, roughness: 0.65, side: T.DoubleSide })
  nodeMat.name = 'cutNode0'; nodeMat.alphaTest = 0.5
  nodeMat.castShadowNode = TSL.vec4(TSL.float(0), TSL.float(0), TSL.float(0), TSL.uv().x)
  const cutNode = new T.Mesh(quads(), [nodeMat, standard(0xd08a5a, 'cutNode1')])
  cutNode.position.set(1.2, 1.9, 1.1); cutNode.rotation.set(-0.25, -0.4, 0); cutNode.castShadow = true; scene.add(cutNode)

  const inst = new T.InstancedMesh(new T.BoxGeometry(0.65, 0.65, 0.65), [
    basic(0xee5544, 'inst0'), basic(0x44ccdd, 'inst1'), basic(0x88dd44, 'inst2'),
    basic(0xddcc44, 'inst3'), basic(0xcc44dd, 'inst4'), basic(0xdd8844, 'inst5')
  ], 3)
  const matrices = [place(2.6, 0.5, 1.4, 0.3), place(3.3, 0.5, 0.5, -0.4), place(2.85, 1.15, 0.85, 0.9)]
  for (let i = 0; i < 3; i++) inst.setMatrixAt(i, matrices[i])
  inst.castShadow = true; scene.add(inst)

  const skinGeo = quads()
  skinGeo.setAttribute('skinIndex', new T.Uint16BufferAttribute(new Uint16Array(32), 4))
  const sw = []
  for (let i = 0; i < 8; i++) sw.push(1, 0, 0, 0)
  skinGeo.setAttribute('skinWeight', new T.Float32BufferAttribute(sw, 4))
  const bone = new T.Bone()
  const skeleton = new T.Skeleton([bone], [new T.Matrix4()])
  const skin = new T.SkinnedMesh(skinGeo, [basic(0xff77c8, 'skin0'), basic(0x66e0ff, 'skin1')])
  skin.bind(skeleton, new T.Matrix4())
  skin.add(bone)
  skin.position.set(-2.2, 2.7, 1.7); skin.rotation.set(-0.15, 0.4, 0.15); skin.scale.set(0.75, 0.75, 0.75); scene.add(skin)

  const swap = new T.Mesh(new T.BoxGeometry(1.05, 1.05, 1.05), [
    basic(0xeecc66, 'swapA'), basic(0x66a8ee, 'swapB'), basic(0xee6688, 'swapC'),
    basic(0x88ee88, 'swapD'), basic(0xbb88ee, 'swapE'), basic(0xee9955, 'swapF')
  ])
  swap.position.set(0.1, 0.85, 3.0); swap.rotation.y = 0.45; swap.rotation.x = 0.1; scene.add(swap)

  scene.add(new T.AmbientLight(0xffffff, 0.25))
  const directional = new T.DirectionalLight(0xffeedd, 3.0)
  directional.position.set(4.0, 7.5, 3.5)
  directional.castShadow = true
  directional.shadow.mapSize.set(1024, 1024)
  directional.shadow.bias = -0.002
  const dc = directional.shadow.camera
  dc.left = -8; dc.right = 8; dc.top = 8; dc.bottom = -8; dc.near = 1; dc.far = 30
  dc.updateProjectionMatrix()
  scene.add(directional)

  const advance = step => {
    if (step === 1) {
      swap.material = [
        basic(0x44ddaa, 'alt0'), basic(0xdd8844, 'alt1'), basic(0x88aaff, 'alt2'),
        basic(0xeecc55, 'alt3'), basic(0xdd55cc, 'alt4'), basic(0x55ccdd, 'alt5')
      ]
    } else if (step === 2) {
      swap.material = basic(0xf0f0f0, 'single')
    } else if (step === 3) {
      swap.material = [
        basic(0xeecc66, 'swapA'), basic(0x66a8ee, 'swapB'), basic(0xee6688, 'swapC'),
        basic(0x88ee88, 'swapD'), basic(0xbb88ee, 'swapE'), basic(0xee9955, 'swapF')
      ]
      swap.onBeforeRender = accent
    }
  }
  let applied = 0
  window.show = async time => {
    const step = Math.floor(time / 1000)
    while (applied < step) { applied++; advance(applied) }
    renderer.render(scene, camera)
    await renderer.backend.device.queue.onSubmittedWorkDone()
  }
}
