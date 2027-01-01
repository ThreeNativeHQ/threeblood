import { browser } from './reference/browser.mjs'
// LightProbeGridHelper and LightProbeGridVoxelBaker values of PRD-019, compared with three r188.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three/webgpu'
import { LightProbeGrid } from 'three/examples/jsm/lighting/LightProbeGrid.js'
import { LightProbeGridVoxelBaker } from 'three/examples/jsm/lighting/LightProbeGridVoxelBaker.js'
import { LightProbeGridHelper } from 'three/examples/jsm/helpers/LightProbeGridHelper.js'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-probes-'))
process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
function nativePicture(kind) {
  const game = join(temp, 'game')
  const native = join(temp, 'native')
  mkdirSync(game, { recursive: true })
  writeFileSync(join(game, 'package.blood'), readFileSync('test/probes/package.blood', 'utf8').replace('probes-test', 'probes_test').replace('probes_test.root', 'probes_test.start').replace(/    ffi:.*/, ''))
  writeFileSync(join(game, 'main.blood'), readFileSync('test/probes/picture.blood', 'utf8').split('@export')[0])
  if (!kind) execFileSync('tools/native/build', [game, native], { stdio: 'inherit', timeout: 600000 })
  const out = join(temp, 'native.png')
  execFileSync(join(native, 'threeblood-host'), [], {
    env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: '2', STRESS_OUT: out }, timeout: 60000
  })
  return readFileSync(out)
}

// A native-only run can reuse the reference captured on the WebGPU test machine.
if (process.env.PROBE_REFERENCE) {
  for (const kind of [0, 1, 2]) {
    const png = nativePicture(kind)
    execFileSync('python3', ['-c', `
from PIL import Image
import io, sys
a = Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGB')
b = Image.open(sys.argv[1]).convert('RGB')
assert a.size == b.size == (128,96)
share = sum(max(abs(x-y) for x,y in zip(p,q)) <= 2 for p,q in zip(a.getdata(),b.getdata())) / (128*96)
print('native', share)
assert share >= .999
`, process.env.PROBE_REFERENCE + kind + '.png'], { input: png, stdio: ['pipe','inherit','inherit'] })
  }
  process.exit(0)
}
execFileSync('tools/runtime/build', ['test/probes', 'probes_test.root', join(temp, 'app.wasm')], { stdio: 'inherit' })
const module = await WebAssembly.compile(readFileSync(join(temp, 'app.wasm')))
const { exports } = await WebAssembly.instantiate(module)
exports.__wasm_call_ctors()
const e = exports
const ROOM = 1 << 20
const output = e.blood_alloc(ROOM * 8, 16)

const enc = new TextEncoder()
const made = Number(e.many_renders())
assert(made < 400, `300 renders in one frame made ${made} GPU objects`)
console.log(`300 renders in one frame made ${made} GPU objects`)
assert.equal(Number(e.bake_group()), 1, 'the bake of a group')
assert.equal(Number(e.helper_grow()), 1, 'a growing helper kept the rows buffer of its old count')
class Trace {
  constructor() { this.v = [] }
  number(x) { assert.equal(typeof x, 'number'); this.v.push(x) }
  flag(x) { this.v.push(x ? 1 : 0) }
  text(s) { const b = enc.encode(s); this.number(b.length); for (const c of b) this.number(c) }
  vector(v) { this.number(v.x); this.number(v.y); this.number(v.z) }
}
function putTyped(t, a) { t.text(a.constructor.name); t.number(a.length); for (const x of a) t.number(x) }

function readGeometry(t, g) {
  t.text(g.type)
  for (const name of ['position', 'normal', 'uv']) {
    const attr = g.getAttribute(name)
    t.text(name)
    t.text(attr.array.constructor.name)
    t.number(attr.itemSize)
    t.number(attr.count)
    t.flag(attr.normalized)
    t.number(attr.array.length)
    for (const x of attr.array) t.number(x)
  }
  if (g.index) {
    t.flag(true)
    t.text(g.index.array.constructor.name)
    t.number(g.index.itemSize)
    t.number(g.index.count)
    for (const x of g.index.array) t.number(x)
  } else t.flag(false)
}

function readHelper(t, probes, helper) {
  t.text(helper.type)
  t.flag(helper.probes === probes)
  t.number(helper.count)
  readGeometry(t, helper.geometry)
  const m = helper.material
  t.text(m.type)
  t.flag(m.isNodeMaterial === true)
  t.flag(m.colorNode !== null && m.colorNode !== undefined)
  t.flag(m.depthTest)
  t.flag(m.depthWrite)
  t.number(m.blending)
  t.number(m.side)
  t.flag(m.transparent)
  t.number(m.opacity)
  t.flag(m.visible)
  t.number(helper.instanceMatrix.count)
  t.number(helper.instanceMatrix.itemSize)
  t.number(helper.instanceMatrix.array.length)
  for (const x of helper.instanceMatrix.array) t.number(x)
  const uvw = helper.geometry.getAttribute('instanceUVW')
  t.flag(uvw.isInstancedBufferAttribute === true)
  t.number(uvw.itemSize)
  t.number(uvw.count)
  t.number(uvw.meshPerAttribute)
  t.number(uvw.array.length)
  for (const x of uvw.array) t.number(x)
}

function helperValues() {
  const t = new Trace()
  const g = new LightProbeGrid(4, 3, 2, 2, 2, 2)
  g.position.set(0.5, -1, 2)
  g.updateBoundingBox()
  const h = new LightProbeGridHelper(g, 0.2)
  readHelper(t, g, h)
  g.position.set(-1, 0.5, 0.25)
  g.resolution.x = 3
  g.resolution.z = 1
  h.update()
  readHelper(t, g, h)
  const g2 = new LightProbeGrid(2, 2, 2, 2, 1, 2)
  g2.position.set(1, 2, 3)
  g2.updateBoundingBox()
  h.probes = g2
  t.flag(h.probes === g2)
  readHelper(t, g2, h)
  h.update()
  readHelper(t, g2, h)
  const plain = new LightProbeGridHelper(g)
  t.number(plain.count)
  readGeometry(t, plain.geometry)
  h.dispose()
  plain.dispose()
  return t.v
}

function readTexture(t, tex) {
  t.flag(tex.isTexture === true)
  t.flag(tex.isData3DTexture === true)
  t.number(tex.width)
  t.number(tex.height)
  t.number(tex.depth)
  t.number(tex.format)
  t.number(tex.type)
  t.number(tex.minFilter)
  t.number(tex.magFilter)
  t.number(tex.wrapS)
  t.number(tex.wrapT)
  t.number(tex.wrapR)
  t.number(tex.unpackAlignment)
  t.flag(tex.generateMipmaps)
  t.flag(tex.flipY)
  t.text(tex.colorSpace ?? '')
}

function readBaker(t, g, b) {
  t.flag(b.grid === g)
  t.number(b.voxelSize)
  t.number(b.rays)
  t.number(b.bounces)
  t.number(b.layersPerFrame)
  if (b.seeds === null) t.flag(true)
  else {
    t.flag(false)
    t.number(b.seeds.length)
    for (const s of b.seeds) { t.number(s.length); for (const x of s) t.number(x) }
  }
  t.number(b.voxels.length)
  readTexture(t, b.voxelTexture)
  t.text(b.state)
  t.number(b.stats.voxels)
  t.number(b.stats.probes)
  t.number(b.stats.validProbes)
  t.number(b.stats.triangles)
  t.number(b.progress)
  t.vector(g.boundingBox.min)
  t.vector(g.boundingBox.max)
}

function bakerValues() {
  const t = new Trace()
  const g = new LightProbeGrid(1, 0.5, 0.25, 1, 1, 1)
  g.position.set(2, -1, 0.5)
  const a = new LightProbeGridVoxelBaker(g)
  readBaker(t, g, a)
  t.number(a.voxels[0])
  t.number(a.voxels[1])
  a.voxels[0] = 12
  a.voxels[5] = 255
  t.number(a.voxels[0])
  t.number(a.voxels[5])
  t.number(a.voxels[7])
  a.voxels.fill(7)
  t.number(a.voxels[0])
  t.number(a.voxels[3])
  g.position.set(-2, 3, 1)
  g.width = 2
  a.updateBounds()
  t.vector(g.boundingBox.min)
  t.vector(g.boundingBox.max)
  a.bounces = 3
  a.layersPerFrame = 4
  t.number(a.bounces)
  t.number(a.layersPerFrame)
  t.number(a.progress)
  a.dispose()
  a.dispose()
  readBaker(t, g, a)
  a.dispose()

  const options = {
    voxelSize: 0.5,
    rays: 48,
    bounces: 1,
    layersPerFrame: 2,
    seeds: [[0, 0, 0], [0.5, 0.25, -0.5]],
  }
  const g2 = new LightProbeGrid(4, 2, 2, 2, 1, 2)
  const b = new LightProbeGridVoxelBaker(g2, options)
  readBaker(t, g2, b)
  t.number(b.voxels[0])
  t.number(b.voxels[b.voxels.length - 1])
  b.seeds = null
  t.flag(b.seeds === null)
  b.seeds = [[1, 2, 3]]
  t.number(b.seeds.length)
  for (const s of b.seeds) for (const x of s) t.number(x)
  b.voxelizeBoxes([{ x: 0, y: 0, z: 0, w: 0.1, h: 3, d: 3, color: new THREE.Color(0x4060ff) }])
  readBaker(t, g2, b)
  for (const x of b.voxels) t.number(x)
  b.seeds = null
  b.updateProbeValidity()
  readBaker(t, g2, b)
  const scene = new THREE.Scene()
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 0.9), new THREE.MeshStandardMaterial({ color: 0xff6040, metalness: 0.3 }))
  box.position.set(0.3, 0.2, 0)
  scene.add(box)
  b.voxelizeScene(scene)
  readBaker(t, g2, b)
  for (const x of b.voxels) t.number(x)
  b.dispose()
  readBaker(t, g2, b)
  return t.v
}

let total = 0
for (const [name, build] of [['helper', helperValues], ['baker', bakerValues]]) {
  const want = build()
  const count = Number(e[name](output, ROOM))
  const actual = new Float64Array(e.memory.buffer, output, count)
  assert.equal(count, want.length, `${name}: trace length ${count} != ${want.length}`)
  for (let i = 0; i < want.length; i++) {
    const got = actual[i], ref = want[i]
    assert(Object.is(got, ref) || Math.abs(got - ref) <= 1e-10 * (1 + Math.abs(ref)), `${name} ${i}: r188 ${ref}, Blood ${got}`)
  }
  total += count
  console.log(`${name}: ${count} values match r188`)
}
console.log(`${total} helper and baker values matched r188`)

if (process.env.ONLY === "values") process.exit(0)
symlinkSync(resolve('host'), join(temp, 'host'))
symlinkSync(resolve('node_modules'), join(temp, 'node_modules'))
await browser(temp, async page => {
  const build = '/node_modules/three/build/three.webgpu.js'
  await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
  for (const kind of [0, 1, 2]) {
    const result = await page.evaluate(async kind => {
      const T = await import('three/webgpu')
      const { LightProbeGrid } = await import('/node_modules/three/examples/jsm/lighting/LightProbeGrid.js')
      const { executor } = await import('/host/web/gpu/exec.js')
      const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
      e.__wasm_call_ctors()
      const adapter = await navigator.gpu.requestAdapter()
      const device = await adapter.requestDevice({ requiredFeatures: ['float32-filterable'].filter(name => adapter.features.has(name)) })
      const errors = []
      device.onuncapturederror = event => errors.push(event.error.message)
      const create = device.createTexture.bind(device)
      let atlas
      device.createTexture = desc => {
        const t = create(desc)
        if (!atlas && t.dimension === '3d' && t.depthOrArrayLayers === 28) atlas = t
        return t
      }
      async function read(d, t) {
        const size = 256 * t.height * t.depthOrArrayLayers
        const buffer = d.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
        const cmd = d.createCommandEncoder()
        cmd.copyTextureToBuffer({ texture: t }, { buffer, bytesPerRow: 256, rowsPerImage: t.height }, [t.width, t.height, t.depthOrArrayLayers])
        d.queue.submit([cmd.finish()])
        await buffer.mapAsync(GPUMapMode.READ)
        const values = Array.from(new Uint16Array(buffer.getMappedRange())).filter((_, i) => i % 128 < t.width * 4).map(T.DataUtils.fromHalfFloat)
        buffer.destroy()
        return values
      }
      const canvas = document.createElement('canvas')
      const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(text))
      const out = e.blood_alloc(4096, 16)
      if (e.picture(kind, out, 4096) !== 16) throw Error('bad frame')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
      const blood = canvas.toDataURL()
      await device.queue.onSubmittedWorkDone()
      if (errors.length) throw Error(errors[0])
      const actual = await read(device, atlas)
      exec.dispose()
      device.destroy()
      const renderer = new T.WebGPURenderer()
      await renderer.init()
      renderer.setSize(128, 96)
      const grid = new LightProbeGrid(4, 4, 4, 2, 2, 2)
      const scene = new T.Scene()
      scene.add(grid)
      renderer.setClearColor(0x4070b0)
      const texture = grid.texture
      if (kind === 2) {
        const wall = new T.Mesh(new T.BoxGeometry(4, 3, 0.25), new T.MeshBasicMaterial({ color: 0xe04830 }))
        wall.position.set(0.5, 0.25, 2.5)
        scene.add(wall)
        scene.background = new T.Color(0x308050)
        grid.bake(renderer, scene, { count: 3 })
        grid.bake(renderer, scene, { start: 3 })
        scene.remove(wall)
        scene.background = null
      } else if (!kind) grid.bake(renderer, scene, { bounces: 1 })
      else {
        const { LightProbeGridVoxelBaker } = await import('/node_modules/three/examples/jsm/lighting/LightProbeGridVoxelBaker.js')
        const baker = new LightProbeGridVoxelBaker(grid, { voxelSize: 0.5, rays: 32, layersPerFrame: 1, bounces: 1 })
        baker.voxelizeBoxes([{ x: 0, y: -1.9, z: 0, w: 5, h: 0.2, d: 5, color: new T.Color(0x906050), emissive: new T.Color(0x309050) }])
        const sun = new T.DirectionalLight(0xffffff, 2)
        scene.add(sun)
        baker.startBake(renderer, scene)
        if (baker.state !== 'baking') throw Error(baker.state)
        for (let i = 0; i < 4; i++) {
          baker.step(renderer)
          if (baker.progress !== (i+1)/4) throw Error('bad progress')
        }
        if (baker.state !== 'done') throw Error(baker.state)
        baker.dispose()
        scene.remove(sun)
      }
      if (!texture || grid.texture !== texture) throw Error('changed atlas')
      const expected = await read(renderer.backend.device, renderer.backend.get(grid.texture).texture)
      renderer.setClearColor(0x101010)
      scene.add(new T.Mesh(new T.SphereGeometry(1.25, 32, 24), new T.MeshStandardMaterial()))
      const camera = new T.PerspectiveCamera(50, 128 / 96, 0.1, 20)
      camera.position.z = 5
      renderer.render(scene, camera)
      const reference = renderer.domElement.toDataURL()
      grid.dispose()
      renderer.dispose()
      return { blood, reference, actual, expected, errors }
    }, kind)
    assert.deepEqual(result.errors, [])
    const { actual, expected, blood, reference } = result
    assert.equal(actual.length, 448)
    assert.equal(actual.length, expected.length)
    assert.ok(expected.some(x => x > 0.01))
    const share = await page.evaluate(match, [blood.split(',')[1], reference])
    const errors = actual.map((x, i) => Math.abs(x - expected[i]))
    console.log(['capture', 'voxel', 'ranged'][kind], 'browser', share, 'atlas channels', actual.length, 'max delta', Math.max(...errors))
    for (let i = 0; i < actual.length; i++) assert.ok(Math.abs(actual[i] - expected[i]) <= Math.max(1e-6, Math.abs(expected[i])*1e-3), 'atlas '+i+' '+actual[i]+' vs '+expected[i])
    assert.ok(share >= 0.999)
    if (process.env.ONLY === 'reference') writeFileSync(`probe-ref-${kind}.png`, Buffer.from(reference.split(',')[1], 'base64'))
    if (!process.env.WEB) {
      const native = await page.evaluate(match, [nativePicture(kind).toString('base64'), reference])
      console.log('native', native)
      assert.ok(native >= 0.999)
    }
  }
})
async function match([png, url]) {
  const pixels = async source => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 96
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, 128, 96).data
  }
  const a = await pixels('data:image/png;base64,' + png), b = await pixels(url)
  // The window shows premultiplied colors.
  let same = 0
  for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].every(k => Math.abs(a[i + k] - b[i + k] * b[i + 3] / 255) <= 2)) same++
  return same * 4 / a.length
}
