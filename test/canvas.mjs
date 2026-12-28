// PRD-020: CanvasTarget and the canvas target of WebGPURenderer, against r188. Values in Node, pictures in the
// browser and on the native host, as test/post.mjs does it.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three/webgpu'
import { browser } from './reference/browser.mjs'

const NAMES = ['two canvases', 'viewport, scissor and pixel ratio', 'second canvas target last', 'resize the second canvas', 'dispose and draw again']
const FRAMES = 4
const root = mkdtempSync(join(tmpdir(), 'canvas-'))
try {
  execFileSync('tools/runtime/build', ['test/canvas', 'canvas_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(join(root, 'app.wasm')))
  e.__wasm_call_ctors()
  const at = e.blood_alloc(8192 * 8, 16) >>> 0
  const count = e.facts(at, 8192)
  assert.ok(count, 'the values do not fit')
  const got = [...new Float64Array(e.memory.buffer, at, count)]
  const { want, names } = values()
  const bad = want.flatMap((v, i) => got[i] === v ? [] : [`${names[i]}: ${got[i]}, r188 ${v}`])
  assert.deepEqual(bad.slice(0, 20), [], bad.length + ' values differ')
  assert.equal(got.length, want.length)
  console.log(`CanvasTarget and the canvas target of the renderer: ${want.length} values match r188`)

  if (!process.env.WEB) {
    const app = join(root, 'app')
    mkdirSync(app)
    const source = readFileSync('test/canvas/main.blood', 'utf8')
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.start"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace canvas_test', 'namespace pictures') + `
pub fn start(width: f64, height: f64) -> App { let _ = width+height; openPicture(0) }
pub fn resize(mut app: App, width: f64, height: f64) { let _ = width+height }
pub fn animate(mut app: App, time: f64) {
    let kind = (time/1000.0).to_u32()
    if app.frames == 0 && kind != app.kind { app = openPicture(kind) }
    step(mut app)
}
`)
    execFileSync('tools/native/build', [app, join(root, 'native')], { stdio: 'inherit', timeout: 600000 })
  }
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  await browser(root, async page => {
    const build = '/node_modules/three/build/three.webgpu.js'
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
    const failures = [], only = process.env.KIND?.split(',').map(Number)
    for (const [kind, name] of NAMES.entries()) {
      if (only && !only.includes(kind)) continue
      const { shares, sizes, live, made, colors, errors, images } = await page.evaluate(compare, [kind, FRAMES])
        .catch(error => ({ shares: [[0], [0]], sizes: [], live: 0, made: 0, colors: [0, 0], errors: [error.message], images: { blood: ['', ''], r188: ['', ''] } }))
      let native = ''
      if (!process.env.WEB && images.r188[0]) {
        const out = join(root, 'native', 'out.png'), out2 = join(root, 'native', 'out-2.png')
        const run = spawnSync(join(root, 'native', 'threeblood-host'), [join(root, 'native', 'app.so')], { encoding: 'utf8', timeout: 60000,
          env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: String(FRAMES), STRESS_OUT: out } })
        if (run.status !== 0 || /error/i.test(run.stderr)) failures.push(`${name}: native ${run.stderr.slice(0, 1500) || run.signal}`)
        else {
          if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, `${kind}-native.png`), readFileSync(out)); writeFileSync(join(process.env.SHOTS, `${kind}-2-native.png`), readFileSync(out2)) }
          const one = await page.evaluate(match, [readFileSync(out).toString('base64'), images.r188[0]])
          const two = await page.evaluate(match, [readFileSync(out2).toString('base64'), images.r188[1]])
          native = `  native ${(one * 100).toFixed(3)}% ${(two * 100).toFixed(3)}%`
          if (one < 0.999) failures.push(`${name}: native canvas 1 ${one}`)
          if (two < 0.999) failures.push(`${name}: native canvas 2 ${two}`)
        }
      }
      console.log(`${String(kind).padStart(2)} ${name.padEnd(32)} canvas 1 ${shares[0].map(s => (s * 100).toFixed(3) + '%').join(' ')}  canvas 2 ${shares[1].map(s => (s * 100).toFixed(3) + '%').join(' ')}${native}`)
      if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); for (const side of ['blood', 'r188']) images[side].forEach((url, i) => writeFileSync(join(process.env.SHOTS, `${kind}-${i + 1}-${side}.png`), Buffer.from(url.split(',')[1], 'base64'))) }
      if (errors.length) failures.push(`${name}: ${errors.slice(0, 2).join('\n').slice(0, 1500)}`)
      for (const canvas of [0, 1]) if (Math.min(...shares[canvas]) < 0.999) failures.push(`${name}: canvas ${canvas + 1} ${shares[canvas].join(' ')}`)
      if (sizes.some(size => size[0] !== size[4] || size[1] !== size[5] || size[2] !== size[6] || size[3] !== size[7])) failures.push(`${name}: sizes ${sizes.map(size => size.join(' ')).join('; ')}`)
      if (colors[0] < 8 || colors[1] < 8) failures.push(`${name}: the pictures have ${colors} colors`)
      if (made !== 0) failures.push(`${name}: the last frame makes ${made} GPU objects`)
      if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
    }
    assert.deepEqual(failures, [])
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// The values of a CanvasTarget and of the renderer's canvas target, in the order of test/canvas/main.blood.
function values() {
  globalThis.self ??= globalThis
  const want = [], names = []
  let part = ''
  const add = (name, v) => { want.push(typeof v === 'boolean' ? +v : v); names.push(part + ' ' + name) }
  const picture = (x, framebuffer) => {
    const image = x.image ?? {}
    add('image.width', image.width ?? 1); add('image.height', image.height ?? 1); add('image.depth', image.depth ?? 0)
    for (const k of ['mapping', 'wrapS', 'wrapT', 'magFilter', 'minFilter', 'anisotropy', 'format', 'type']) add(k, x[k])
    add('internalFormat', x.internalFormat !== null); add('colorSpace', x.colorSpace === 'srgb')
    for (const k of ['generateMipmaps', 'mipmapsAutoUpdate', 'flipY', 'isRenderTargetTexture', 'isArrayTexture', 'isCubeTexture', 'isData3DTexture']) add(k, !!x[k])
    add('class', framebuffer ? !!x.isFramebufferTexture : !!x.isDepthTexture)
  }
  const target = (name, c, element) => {
    part = name
    add('domElement', c.domElement === element)
    add('ratio', c.getPixelRatio())
    const two = c.getSize(new THREE.Vector2()); add('size', two.x); add('size', two.y)
    const buffer = c.getDrawingBufferSize(new THREE.Vector2()); add('buffer', buffer.x); add('buffer', buffer.y)
    const view = c.getViewport(new THREE.Vector4()); for (const n of [view.x, view.y, view.z, view.w]) add('view', n)
    const cut = c.getScissor(new THREE.Vector4()); for (const n of [cut.x, cut.y, cut.z, cut.w]) add('cut', n)
    add('scissorTest', c.getScissorTest())
    picture(c.colorTexture, true); add('colorTexture stable', c.colorTexture === c.colorTexture)
    picture(c.depthTexture, false); add('depthTexture stable', c.depthTexture === c.depthTexture)
  }
  const fake = () => ({ width: 300, height: 150, style: {}, addEventListener() {}, removeEventListener() {} })
  const page = fake(), other = fake(), third = fake()
  const ct = new THREE.CanvasTarget(page)
  target('new', ct, page)
  ct.setPixelRatio(2); target('ratio 2', ct, page)
  ct.setSize(40, 30); target('size', ct, page)
  ct.setSize(50, 20, false); target('size no style', ct, page)
  ct.setDrawingBufferSize(20, 10, 3); target('buffer size', ct, page)
  ct.setViewport(1, 2, 3, 4); target('viewport', ct, page)
  ct.setViewport(1, 2, 3, 4, 0.25, 0.75); target('viewport depth', ct, page)
  ct.setScissor(5, 6, 7, 8); target('scissor', ct, page)
  ct.setScissorTest(true); target('scissor test', ct, page)
  ct.setPixelRatio(1); target('ratio 1', ct, page)
  ct.setPixelRatio(1); target('ratio 1 again', ct, page)
  ct.setScissorTest(false); target('scissor test off', ct, page)
  const own = new THREE.FramebufferTexture(4, 3), deep = new THREE.DepthTexture(5, 6)
  ct.colorTexture = own; ct.depthTexture = deep; ct.domElement = third
  target('properties', ct, third)
  add('colorTexture is own', ct.colorTexture === own)
  ct.dispose(); target('dispose', ct, third)

  // r188 reads the size of the canvas element when a CanvasTarget is made. A fresh element has the HTML defaults.
  const home = fake()
  const renderer = new THREE.WebGPURenderer({ canvas: home })
  const first = renderer.getCanvasTarget()
  target('renderer first', first, home)
  const second = new THREE.CanvasTarget(other)
  target('second', second, other)
  second.setPixelRatio(2); second.setSize(80, 60); target('second size', second, other)
  renderer.setCanvasTarget(second)
  add('getCanvasTarget', renderer.getCanvasTarget() === second)
  add('domElement', renderer.domElement === other)
  renderer.setSize(70, 50); renderer.setPixelRatio(1.5); renderer.setDrawingBufferSize(40, 30, 2)
  renderer.setViewport(2, 3, 10, 12, 0.1, 0.9); renderer.setScissor(3, 4, 11, 13); renderer.setScissorTest(true)
  target('renderer writes second', second, other)
  part = 'renderer getters'
  add('ratio', renderer.getPixelRatio())
  const two = renderer.getSize(new THREE.Vector2()); add('size', two.x); add('size', two.y)
  const buffer = renderer.getDrawingBufferSize(new THREE.Vector2()); add('buffer', buffer.x); add('buffer', buffer.y)
  const view = renderer.getViewport(new THREE.Vector4()); for (const n of [view.x, view.y, view.z, view.w]) add('view', n)
  const cut = renderer.getScissor(new THREE.Vector4()); for (const n of [cut.x, cut.y, cut.z, cut.w]) add('cut', n)
  add('scissorTest', renderer.getScissorTest())
  second.setSize(44, 33)
  const size = renderer.getSize(new THREE.Vector2()); add('live size', size.x); add('live size', size.y)
  renderer.setCanvasTarget(first)
  add('getCanvasTarget first', renderer.getCanvasTarget() === first)
  add('domElement first', renderer.domElement === home)
  target('first after switch', first, home)
  return { want, names }
}

// Runs in the page. The share of the pixels of the native picture that are within four levels.
async function match([png, url]) {
  const pixels = async source => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data }
  }
  const a = await pixels('data:image/png;base64,' + png), b = await pixels(url)
  if (a.width !== b.width || a.height !== b.height) return 0
  // The window shows premultiplied colors.
  let same = 0
  for (let i = 0; i < a.data.length; i += 4) if ([0, 1, 2].every(k => Math.abs(a.data[i + k] - b.data[i + k] * b.data[i + 3] / 255) <= 4)) same++
  return same * 4 / a.data.length
}

// Runs in the page. Both pictures of each frame, and the share of pixels that are within four levels of r188.
async function compare([kind, FRAMES]) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const errors = [], out = e.blood_alloc(4096, 16)
  const adapter = await navigator.gpu.requestAdapter()
  const device = await adapter.requestDevice({ requiredFeatures: ['float32-filterable'].filter(name => adapter.features.has(name)) })
  device.onuncapturederror = event => errors.push(event.error.message)
  let created = 0
  for (const name of ['createTexture', 'createBuffer', 'createBindGroup', 'createRenderPipeline', 'createShaderModule', 'createSampler']) {
    const make = device[name]
    device[name] = function (...args) { created++; return make.apply(this, args) }
  }
  const copy = (canvas, keep) => {
    const shot = document.createElement('canvas')
    shot.width = canvas.width
    shot.height = canvas.height
    const context = shot.getContext('2d', { willReadFrequently: true })
    context.drawImage(canvas, 0, 0)
    return { pixels: context.getImageData(0, 0, shot.width, shot.height).data, width: shot.width, height: shot.height, url: keep ? shot.toDataURL() : '' }
  }
  const share = (a, b) => {
    if (a.length !== b.length) return 0
    let same = 0
    for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].every(k => Math.abs(a[i + k] - b[i + k]) <= 4)) same++
    return same * 4 / a.length
  }

  // Blood: the wasm app draws both scenes into the page canvas and the host's second canvas.
  const canvas = document.createElement('canvas'), images = { blood: ['', ''], r188: ['', ''] }
  let records = [], made = 0, live = 0
  const exec = executor(device, canvas, e.memory, (code, payload) => records.push([code, payload.length + 2, ...payload]), text => errors.push(text))
  const app = e.make(kind)
  const ours = []
  for (let frame = 0; frame < FRAMES; frame++) {
    const before = created
    if (e.step(app, out, 4096) !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    await device.queue.onSubmittedWorkDone()
    const shots = [copy(canvas, frame === FRAMES - 1), copy(exec.canvas(2), frame === FRAMES - 1)]
    ours.push(shots)
    if (frame === FRAMES - 1) images.blood = shots.map(shot => shot.url)
    made = created - before
  }
  e.finish(app, out, 4096)
  await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
  live = exec.live()
  exec.dispose()
  device.destroy()

  // r188: the same two scenes and steps, with a CanvasTarget for the second canvas.
  const canvas1 = document.createElement('canvas'), canvas2 = document.createElement('canvas')
  const renderer = new THREE.WebGPURenderer({ canvas: canvas1 })
  await renderer.init()
  renderer.setSize(128, 96)
  renderer.setClearColor(0x204060, 1)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 128 / 96, 0.5, 20)
  camera.position.set(0, 0.6, 5)
  const sun = new THREE.DirectionalLight(0xffffff, 6)
  sun.position.set(2, 3, 4)
  scene.add(sun, new THREE.AmbientLight(0x8090a0, 0.8))
  const boxes = [0xff8040, 0x40a0ff, 0x60ff60, 0xffffff].map((color, i) => {
    const node = new THREE.Mesh(i % 2 ? new THREE.SphereGeometry(0.7, 24, 16) : new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }))
    node.position.set(i * 1.2 - 1.8, i % 2 * 0.8 - 0.4, i * -0.9)
    scene.add(node)
    return node
  })
  const other = new THREE.Scene(), camera2 = new THREE.PerspectiveCamera(50, kind === 1 ? 100 / 70 : 96 / 64, 0.5, 20)
  camera2.position.set(0, 0.3, 4.5)
  const sun2 = new THREE.DirectionalLight(0xfff0d0, 5)
  sun2.position.set(-2, 2, 3)
  other.add(sun2, new THREE.AmbientLight(0x404860, 0.7))
  const shapes = [0x60ffa0, 0xff60a0, 0xffe060].map((color, i) => {
    const node = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 12), new THREE.MeshStandardMaterial({ color, roughness: 0.4 }))
    node.position.set(i * 1.4 - 1.4, i * 0.5 - 0.5, i * -0.7)
    other.add(node)
    return node
  })
  const first = renderer.getCanvasTarget(), second = new THREE.CanvasTarget(canvas2)
  second.setSize(96, 64)
  if (kind === 1) {
    second.setPixelRatio(2)
    second.setSize(100, 70)
    second.setViewport(8, 6, 84, 58)
    second.setScissor(12, 10, 60, 40)
    second.setScissorTest(true)
  }
  const shares = [[], []], sizes = [], colors = [0, 0]
  for (let frame = 1; frame <= FRAMES; frame++) {
    await new Promise(requestAnimationFrame)
    boxes.forEach((box, i) => box.rotation.set(0.2 * frame, 0.4 * i, 0))
    shapes.forEach((shape, i) => shape.rotation.set(0.1 * i, 0.3 * frame, 0))
    if (kind === 3) {
      // r188 frees the cached pass of the canvas target that is current when its size changes.
      renderer.setCanvasTarget(second)
      if (frame === 2) second.setSize(80, 72)
      if (frame === 3) second.setDrawingBufferSize(60, 48, 2)
    }
    if (kind === 4 && frame === 2) { renderer.setCanvasTarget(second); second.dispose() }
    if (kind === 2) {
      renderer.setClearColor(0x204060, 1); renderer.setCanvasTarget(first); renderer.render(scene, camera)
      renderer.setClearColor(0x402818, 1); renderer.setCanvasTarget(second); renderer.render(other, camera2)
    } else {
      renderer.setClearColor(0x402818, 1); renderer.setCanvasTarget(second); renderer.render(other, camera2)
      renderer.setClearColor(0x204060, 1); renderer.setCanvasTarget(first); renderer.render(scene, camera)
    }
    const theirs = [copy(canvas1, frame === FRAMES), copy(canvas2, frame === FRAMES)]
    if (frame === FRAMES) images.r188 = theirs.map(shot => shot.url)
    for (const n of [0, 1]) {
      shares[n].push(share(ours[frame - 1][n].pixels, theirs[n].pixels))
      if (frame === FRAMES) {
        const seen = new Set()
        for (let k = 0; k < theirs[n].pixels.length; k += 4) seen.add(theirs[n].pixels[k] << 16 | theirs[n].pixels[k + 1] << 8 | theirs[n].pixels[k + 2])
        colors[n] = seen.size
      }
    }
    sizes.push([ours[frame - 1][0].width, ours[frame - 1][1].width, ours[frame - 1][0].height, ours[frame - 1][1].height,
      theirs[0].width, theirs[1].width, theirs[0].height, theirs[1].height])
  }
  const used = renderer.backend.device
  await renderer.dispose()
  used.destroy()
  return { shares, sizes, live, made, colors, errors, images }
}
