// The official r188 examples against their Blood ports, in the browser and natively.
//   node test/official.mjs              all ports in examples/official
//   ONLY=rtt,mrt WEB=1 SHOTS=dir node test/official.mjs
//   DIST=dir keeps the builds there and takes them again, with the host files of now.
//   WEBGL=1 node test/official.mjs      Blood draws with WebGL2 (PRD-048), in the browser only. A page with compute shaders does not run.
// test/official/<name>.html is the page of three.js r188, unchanged. Both pages run with the same clock, random numbers and window.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process'
import { cpus, tmpdir } from 'node:os'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { chromium } from 'playwright'

const HOLD = 20, WIDTH = 1280, HEIGHT = 720, FRAMES = [1, 2, 20], STEP = 16, START = 1000, SEED = 7, LEVELS = 2, SHARE = 0.999
// r188 waits for a file before its first frame, and Blood draws before it. These pages move by a step for each frame from that
// file on, so their HOLD frames start again after each file. Then both engines make the same number of steps.
const LATE = new Set(['camera_logarithmicdepthbuffer', 'caustics'])
// Why a port has another limit. A name without an entry has the limit above.
const LIMITS = JSON.parse(readFileSync('test/official/limits.json', 'utf8'))
// The models and pictures that a page loads. They come from the r188 tag of three.js and stay out of git.
const FILES = JSON.parse(readFileSync('test/official/files.json', 'utf8')), CACHE = resolve('.tools/official-r188')
// The frames before the comparison. A page whose camera still moves then has a larger number in limits.json.
const holdOf = name => name in FILES ? LIMITS[name]?.hold ?? HOLD : 0
const only = process.env.ONLY?.split(','), WEBGL = !!process.env.WEBGL, WEB = process.env.WEB || WEBGL
// WEBGL=r188 puts the WebGL2 picture of r188 in the place of the one of Blood. It shows what the change of the API alone does.
const OWN = process.env.WEBGL === 'r188'
// WebGL2 has no compute shaders. webglReason in limits.json names another page that cannot run.
const COMPUTE = /\.compute(Async)?\(|[sS]torageTexture|ClusteredLighting/
const skipped = WEBGL ? readdirSync('examples/official').filter(name => LIMITS[name]?.webglReason || COMPUTE.test(readFileSync(`test/official/${name}.html`, 'utf8'))) : []
const names = readdirSync('examples/official').filter(name => (!only || only.includes(name)) && !skipped.includes(name))
if (WEBGL) console.log('Not for WebGL2:', skipped.map(name => LIMITS[name]?.webglReason ? `${name} (${LIMITS[name].webglReason})` : name).join(', '))
for (const name of only ?? []) assert(names.includes(name), `${name} is not in examples/official`)
for (const name of names) assert(existsSync(`test/official/${name}.html`), `${name} has no r188 page`)
const root = process.env.DIST ? resolve(process.env.DIST) : mkdtempSync(join(tmpdir(), 'official-')), three = resolve('node_modules/three')
const run = promisify(execFile), failures = []

// Panels of the examples: they change nothing until a person uses them.
const panel = `const chain = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => 0 : key === 'then' ? undefined : chain, apply: () => chain, construct: () => chain, set: () => true })\n`
const STUBS = {
  '/examples/jsm/inspector/Inspector.js': `import InspectorBase from '/node/src/renderers/common/InspectorBase.js'\n${panel}export class Inspector extends InspectorBase { domElement = document.createElement('div'); createParameters() { return chain } }\n`,
  '/examples/jsm/libs/lil-gui.module.min.js': `${panel}export const GUI = chain\nexport default chain\n`,
  '/examples/jsm/libs/stats.module.js': `${panel}export default class { constructor() { this.dom = document.createElement('div') } begin() {} end() {} update() {} showPanel() {} addPanel() {} }\n`,
}

// Runs before the scripts of a page. A frame of the page is one animation frame that takes a canvas texture.
function control([start, step, seed, wanted, files, late]) {
  let now = start, queue = [], id = 0, frames = 0, taken = null, last = null, work = null
  performance.now = () => now
  Date.now = () => now
  window.requestAnimationFrame = f => { queue.push([++id, f]); return id }
  window.cancelAnimationFrame = n => { queue = queue.filter(([i]) => i !== n) }
  const words = array => { array.fill(seed); return array }
  crypto.getRandomValues = words
  // The generator of MathUtils.random in Blood: two splitmix64 streams.
  const M = (1n << 64n) - 1n
  let hi = BigInt(seed) | BigInt(seed) << 32n, lo = hi
  const mix = z => { const a = (z ^ z >> 30n) * 0xBF58476D1CE4E5B9n & M, b = (a ^ a >> 27n) * 0x94D049BB133111EBn & M; return b ^ b >> 31n }
  Math.random = () => { hi = hi + 0x9E3779B97F4A7C15n & M; lo = lo + 0xBF58476D1CE4E5B9n & M; return Number((mix(hi) ^ mix(lo)) >> 11n) / 2 ** 53 }
  const take = GPUCanvasContext.prototype.getCurrentTexture, submit = GPUQueue.prototype.submit
  GPUCanvasContext.prototype.getCurrentTexture = function () {
    // The centroid page initializes two devices asynchronously. Compare the antialiased canvas on every frame.
    if (location.pathname !== '/examples/webgpu_centroid_sampling.html' || this.canvas.parentElement?.id === 'antialiasing-enabled') taken = this.canvas
    return take.call(this)
  }
  // A page with files draws its first HOLD frames with the clock stopped, and only while no file is on its way.
  // With WebGL2, a picture is ready after the draw to the canvas, or after putImageData for another canvas. Some r188
  // pages have a second canvas with WebGL2 next to the WebGPU one. It does not count.
  const webgl = location.search === '?webgl=1'
  let queries = false
  const gl = WebGL2RenderingContext.prototype, { bindFramebuffer, drawArrays, beginQuery, shaderSource } = gl
  let onCanvas = true
  gl.bindFramebuffer = function (target, handle) { onCanvas = !handle; bindFramebuffer.call(this, target, handle) }
  gl.drawArrays = function (...args) { drawArrays.apply(this, args); if (onCanvas && webgl) { taken = this.canvas; snap() } }
  gl.shaderSource = function (shader, code) { (window.shaders ??= []).push(code); shaderSource.call(this, shader, code) }
  gl.beginQuery = function (...args) { queries = true; beginQuery.apply(this, args) }
  const other = OffscreenCanvasRenderingContext2D.prototype, { putImageData } = other
  other.putImageData = function (...args) { putImageData.apply(this, args); if (webgl) { taken = this.canvas; snap() } }
  let busy = 0
  const hold = files, arrived = () => { busy--; if (files && late) files = hold }
  const waits = make => function (...args) { busy++; const answer = make.apply(this, args); answer.then(arrived, arrived); return answer }
  if (files) {
    window.fetch = waits(window.fetch)
    window.createImageBitmap = waits(window.createImageBitmap)
    // Blood reads the pixels of a picture back. This is a part of the load, but a page can also do it in each frame.
    const map = GPUBuffer.prototype.mapAsync
    GPUBuffer.prototype.mapAsync = function (...args) { busy++; const answer = map.apply(this, args), done = () => { busy-- }; answer.then(done, done); return answer }
    const { set, get } = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
    Object.defineProperty(HTMLImageElement.prototype, 'src', { get, set(url) {
      const done = () => { arrived(); this.removeEventListener('load', done); this.removeEventListener('error', done) }
      busy++
      this.addEventListener('load', done)
      this.addEventListener('error', done)
      set.call(this, url)
    } })
    // The workers of DRACOLoader and KTX2Loader answer these messages, and no others.
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...rest) {
      if (['decode', 'transcode'].includes(message?.type)) {
        const done = () => { arrived(); this.removeEventListener('message', done) }
        busy++
        this.addEventListener('message', done)
      }
      post.call(this, message, ...rest)
    }
    for (const name of ['arrayBuffer', 'blob', 'json', 'text']) Response.prototype[name] = waits(Response.prototype[name])
  }
  window.shots = {}
  window.problems = []
  GPUQueue.prototype.submit = function (list) {
    submit.call(this, list)
    work = this
    if (taken) snap()
  }
  function snap() {
    // The texture of a canvas is gone after the task, so each submit of the frame makes the picture again.
    const copy = document.createElement('canvas')
    copy.width = taken.width
    copy.height = taken.height
    const c = copy.getContext('2d')
    c.fillStyle = '#000'
    c.fillRect(0, 0, copy.width, copy.height)
    c.drawImage(taken, 0, 0)
    last = copy
    if (wanted.includes(frames + 1)) window.shots[frames + 1] = copy
  }
  addEventListener('error', event => window.problems.push(event.message))
  addEventListener('unhandledrejection', event => window.problems.push(String(event.reason?.stack ?? event.reason)))
  const makeModule = GPUDevice.prototype.createShaderModule
  GPUDevice.prototype.createShaderModule = function (descriptor) {
    const module = makeModule.call(this, descriptor);
    (window.shaders ??= []).push(descriptor.code)
    module.getCompilationInfo().then(({ messages }) => {
      for (const m of messages) if (m.type === 'error') console.error(`${m.message}: ${descriptor.code.split('\n')[m.lineNum - 1]}`)
    })
    return module
  }
  window.play = async count => {
    const end = Date.prototype.getTime.call(new Date()) + 60000
    while (frames < count) {
      if (window.problems.length) throw Error(window.problems[0])
      if (new Date().getTime() > end) throw Error(`only ${frames} frames in 60 s: ${document.querySelector('p')?.textContent ?? ''}`)
      if (!queue.length || files && busy) { await new Promise(done => setTimeout(done, 1)); continue }
      const list = queue, held = files > 0
      if (held) files--
      queue = []
      taken = null
      for (const [, f] of list) f(now)
      // A Blood frame can wait for the GPU before it asks for the next one.
      while (!queue.length && !window.problems.length && new Date().getTime() < end) await new Promise(done => setTimeout(done, 1))
      // The answers of the GPU to this frame, such as an occlusion query, arrive before the next one.
      await work?.onSubmittedWorkDone()
      if (queries) await new Promise(done => setTimeout(done, 30))
      await new Promise(done => setTimeout(done, 1))
      // A frame before the first picture does not count: a Blood page asks for frames while it loads, an r188 page waits.
      if (held) { if (!taken && !last) files++; continue }
      // A page without an animation loop (a single render) keeps showing its last picture in the frames after it.
      if (taken) { frames++; now += step }
      else if (last) { frames++; now += step; if (wanted.includes(frames) && !window.shots[frames]) window.shots[frames] = last }
    }
    return Object.entries(window.shots).map(([frame, canvas]) => [Number(frame), canvas.toDataURL()])
  }
}

const server = createServer((request, response) => {
  const path = decodeURIComponent(request.url.split('?')[0])
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
  const send = (type, data) => response.writeHead(200, { 'Content-Type': type }).end(data)
  if (path === '/') return send('text/html', '<!doctype html>')
  // Color Grading uses the Inspector extension to generate the LUT used in the picture.
  const grading = path.endsWith('/Inspector.js') && request.headers.referer?.endsWith('/webgpu_color_grading.html')
  if (STUBS[path] && !grading) return send('text/javascript', STUBS[path])
  const page = path.match(/^\/examples\/webgpu_([\w-]+)\.html$/)
  const file = page ? resolve(`test/official/${page[1]}.html`) : path === '/node/src/renderers/common/InspectorBase.js' ? join(three, path.slice(5))
    : path.startsWith('/build/') || path.startsWith('/examples/jsm/') || path.startsWith('/node/') ? join(three, path.replace('/node/', '/')) : path.startsWith('/blood/') ? join(root, path.slice(7)) : [join(resolve('test/official/files'), path), join(CACHE, path.replace('/examples/', ''))].find(existsSync) ?? ''
  if (!existsSync(file)) return response.writeHead(404).end()
  let data = readFileSync(file)
  // The ids of r188 objects also use Math.random. Blood makes them only when an app reads them.
  if (path === '/build/three.core.js') data = data.toString().replaceAll('Math.random() * 0xffffffff', '( globalThis.ids = ( globalThis.ids ?? 1 ) * 16807 % 2147483647 )').replace('value: _object3DId ++', 'value: globalThis.objects >= 0 ? globalThis.objects ++ : _object3DId ++')
  // range() uses Object3D.id. The first object of an app has the row 0 in Blood, and r188 and its add-ons make some objects of their own before.
  if (page) data = data.toString().replace('<script type="module">', '<script type="module">globalThis.objects = 0;')
  send(file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.html') ? 'text/html' : /\.m?js$/.test(file) ? 'text/javascript' : 'application/octet-stream', data)
}).listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}`

for (const path of new Set(names.flatMap(name => FILES[name] ?? []))) {
  if (existsSync(join(CACHE, path))) continue
  const answer = await fetch(`https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/${path}`)
  if (!answer.ok) throw Error(`${path}: ${answer.status}`)
  mkdirSync(join(CACHE, path, '..'), { recursive: true })
  writeFileSync(join(CACHE, path), Buffer.from(await answer.arrayBuffer()))
}
async function build(name) {
  if (OWN) return true
  const cwd = join(root, name)
  if (process.env.DIST && existsSync(join(cwd, 'dist/app.wasm'))) {
    for (const file of readdirSync('host/web/gpu')) cpSync(join('host/web/gpu', file), join(cwd, 'dist', file))
    await run(resolve('tools/web/shaders/build'), [join(cwd, 'dist')])
    return true
  }
  mkdirSync(cwd, { recursive: true })
  const app = join(cwd, 'app')
  cpSync(resolve('examples/official', name), app, { recursive: true })
  for (const path of FILES[name] ?? []) cpSync(join(CACHE, path), join(app, 'assets', path))
  try {
    await run(resolve('tools/web/build'), [app], { cwd, maxBuffer: 1 << 26 })
    if (!WEB && !LIMITS[name]?.nativeReason) await run(resolve('tools/native/build'), [app, join(cwd, 'native')], { maxBuffer: 1 << 26 })
    return true
  } catch (error) {
    failures.push(`${name}: ${(error.stdout + error.stderr).slice(0, 3000)}`)
    return false
  }
}
// Both engines read only the first level of each texture.
function firstLevel() {
  const { createSampler } = GPUDevice.prototype, gl = WebGL2RenderingContext.prototype, { samplerParameterf } = gl
  GPUDevice.prototype.createSampler = function (options) { return createSampler.call(this, { ...options, lodMaxClamp: 0 }) }
  gl.samplerParameterf = function (sampler, name, value) { samplerParameterf.call(this, sampler, name, name === this.TEXTURE_MAX_LOD ? 0 : value) }
}
async function pictures(chrome, url, hold, late, noMips) {
  const page = await chrome.newPage({ viewport: { width: WIDTH, height: HEIGHT } }), errors = []
  page.on('console', message => { if ((message.type() === 'error' || url.includes('/blood/') && url.endsWith('?webgl=1') && message.type() === 'warning') && !/Failed to load resource|GPU stall due to (ReadPixels|mapping device local buffer)/.test(message.text())) errors.push(message.text()) })
  if (url.includes('/examples/') && url.endsWith('?webgl=1')) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }))
  if (noMips) await page.addInitScript(firstLevel)
  await page.addInitScript(control, [START, STEP, SEED, FRAMES, hold, late])
  try {
    await page.goto(url)
    const shots = await page.evaluate(count => window.play(count), FRAMES.at(-1))
    if (url.endsWith('?webgl=1') && !await page.evaluate(() => window.shaders?.every(code => code.startsWith('#version 300 es')))) errors.push('The page did not draw with WebGL2 only')
    // SHOTS also gets the shaders of both pages.
    if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, `${url.match(/webgpu_(\w+)/)?.[1] ?? url.split('/')[4]}-${url.includes('/blood/') ? 'blood' : 'r188'}.wgsl`), (await page.evaluate(() => window.shaders)).join('\n// ----------\n')) }
    return { shots: new Map(shots), errors }
  } catch (error) {
    return { shots: new Map(), errors: [error.message, ...errors] }
  } finally { await page.close() }
}
// The share of pixels within LEVELS, the largest difference, the number of colors of the first picture, and how many pixels differ from its first pixel.
async function match([a, b, levels]) {
  const read = async url => {
    const image = new Image()
    image.src = url
    await image.decode()
    const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')
    c.drawImage(image, 0, 0)
    return c.getImageData(0, 0, image.width, image.height)
  }
  const [x, y] = [await read(a), await read(b)]
  if (x.width !== y.width || x.height !== y.height) return { share: 0, most: 255, colors: 0, changed: 0, size: [x.width, x.height, y.width, y.height] }
  let good = 0, most = 0, changed = 0, first = -1
  const colors = new Set()
  for (let i = 0; i < x.data.length; i += 4) {
    const d = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2]))
    if (d <= levels) good++
    if (d > most) most = d
    const c = x.data[i] << 16 | x.data[i + 1] << 8 | x.data[i + 2]
    if (first < 0) first = c
    else if (c !== first) changed++
    if (colors.size < 1000) colors.add(c)
  }
  return { share: good * 4 / x.data.length, most, colors: colors.size, changed }
}
const save = (name, url) => { if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, name + '.png'), Buffer.from(url.split(',')[1], 'base64')) } }

let card
try {
  const built = new Set(), waiting = [...names]
  await Promise.all(Array.from({ length: Math.min(Number(process.env.JOBS) || 4, cpus().length) }, async () => { while (waiting.length) { const name = waiting.shift(); if (await build(name)) built.add(name) } }))
  // The builds need no graphics card. With CARD_LOCK=<path>, the test takes its turn at the card only now: <path>.gate, then <path>.lock.
  if (process.env.CARD_LOCK) {
    card = spawn('bash', ['-c', 'exec 6>>"$1.gate" 7>>"$1.lock"; flock 6; flock -s 7; flock -u 6; echo ready; read', 'card', process.env.CARD_LOCK], { stdio: ['pipe', 'pipe', 'inherit'] })
    await once(card.stdout, 'data')
  }
  const chrome = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'] })
  const judge = await chrome.newPage()
  await judge.goto(origin)
  for (const name of names.filter(name => built.has(name))) {
    const { share: limit = SHARE } = { ...LIMITS[name], ...WEBGL && LIMITS[name]?.webgl }
    // The two backends of r188 draw some pages differently. Such a page has "reference": "webgl" in limits.json.
    const other = WEBGL && !OWN && LIMITS[name]?.webgl?.reference === 'webgl'
    const theirs = await pictures(chrome, `${origin}/examples/webgpu_${name}.html${other ? '?webgl=1' : ''}`, holdOf(name), LATE.has(name))
    const ours = await pictures(chrome, OWN ? `${origin}/examples/webgpu_${name}.html?webgl=1` : `${origin}/blood/${name}/dist/index.html${WEBGL ? '?webgl=1' : ''}`, holdOf(name), LATE.has(name))
    // Some r188 pages call render() when their model is there. On a slow machine that is before the page has its GPU device.
    for (const error of theirs.errors) if (!/before the backend is initialized/.test(error)) failures.push(`${name}: r188: ${error.slice(0, 600)}`)
    for (const error of ours.errors) failures.push(`${name}: Blood: ${error.slice(0, 1500)}`)
    const line = []
    let sparse = { colors: 0, changed: 0, frame: 0 }
    for (const frame of FRAMES) {
      const [a, b] = [theirs.shots.get(frame), ours.shots.get(frame)]
      if (a) save(`${name}-${frame}-r188`, a)
      if (b) save(`${name}-${frame}-blood`, b)
      if (!a || !b) { failures.push(`${name}: frame ${frame} has no picture of ${a ? 'Blood' : 'r188'}`); continue }
      const { share, most, colors, changed, size } = await judge.evaluate(match, [a, b, LEVELS])
      line.push(`${(share * 100).toFixed(2)}% (${most})`)
      if (share < limit) failures.push(`${name}: frame ${frame}: ${(share * 100).toFixed(3)}%${size ? ` sizes ${size}` : ''}`)
      if (colors > sparse.colors || changed > sparse.changed) sparse = { colors, changed, frame }
    }
    // A sparse scene has few colors but still draws: compute_points frame 1 has 7 colors in 20 pixels. A first frame can
    // be the plain background before an animation fills it, so only a page that stays blank in every frame is refused.
    if (sparse.colors < 8 && sparse.changed < 16 && !LIMITS[name]?.flat) failures.push(`${name}: frame ${sparse.frame} of r188 has only ${sparse.colors} colors and ${sparse.changed} pixels differ from its first pixel`)
    if (other) line.push('against r188 with WebGL2')
    // A page whose mip level is undefined has a lower limit, and this second check with the normal limit.
    if (WEBGL && !OWN && LIMITS[name]?.webgl?.noMips) {
      const [a, b] = [await pictures(chrome, `${origin}/examples/webgpu_${name}.html`, holdOf(name), LATE.has(name), true), await pictures(chrome, `${origin}/blood/${name}/dist/index.html?webgl=1`, holdOf(name), LATE.has(name), true)]
      for (const error of [...a.errors, ...b.errors]) failures.push(`${name}: without mip levels: ${error.slice(0, 600)}`)
      line.push('without mip levels')
      for (const frame of FRAMES) {
        const share = a.shots.has(frame) && b.shots.has(frame) ? (await judge.evaluate(match, [a.shots.get(frame), b.shots.get(frame), LEVELS])).share : 0
        line.push(`${(share * 100).toFixed(2)}%`)
        if (share < SHARE) failures.push(`${name}: without mip levels: frame ${frame}: ${(share * 100).toFixed(3)}%`)
      }
    }
    if (!WEB && LIMITS[name]?.nativeReason) line.push('native skipped: ' + LIMITS[name].nativeReason)
    else if (!WEB && theirs.shots.has(FRAMES.at(-1))) {
      const at = join(root, name, 'native'), out = join(at, 'out.png')
      const host = spawnSync(join(at, 'threeblood-host'), [...(existsSync(join(at, 'assets')) ? [join(at, 'assets')] : [])], { encoding: 'utf8', timeout: 120000,
        env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(START / 1000), STRESS_STEP: String(STEP), STRESS_SEED: String(SEED), STRESS_FRAMES: String(FRAMES.at(-1)), STRESS_HOLD: String(holdOf(name)), STRESS_LATE: LATE.has(name) ? '1' : '0', STRESS_OUT: out } })
      if (host.status !== 0 || /error/i.test(host.stderr)) failures.push(`${name}: native: ${(host.stderr || String(host.signal)).slice(0, 1500)}`)
      else {
        // control() captures the last submitted canvas. The native host writes extra canvases by element id.
        const picture = name === 'multiple_canvas' ? join(at, 'out-41.png')
          : name === 'reversed_depth_buffer' ? join(at, 'out-3.png')
          : name === 'camera_logarithmicdepthbuffer' ? join(at, 'out-2.png') : out
        // A window is opaque. The alpha of the picture would darken it in the judge.
        execFileSync('python3', ['-c', 'import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert("RGB").save(sys.argv[1])', picture])
        const url = 'data:image/png;base64,' + readFileSync(picture).toString('base64')
        save(`${name}-${FRAMES.at(-1)}-native`, url)
        const { share, most } = await judge.evaluate(match, [theirs.shots.get(FRAMES.at(-1)), url, LEVELS])
        line.push(`native ${(share * 100).toFixed(2)}% (${most})`)
        if (share < limit) failures.push(`${name}: native: ${(share * 100).toFixed(3)}%`)
      }
    }
    console.log(name.padEnd(32), line.join('  '))
  }
  await chrome.close()
} finally {
  card?.stdin.end()
  server.close()
  if (!process.env.DIST) rmSync(root, { recursive: true, force: true })
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log(`${names.length} official examples match r188 in ${FRAMES.length} frames${WEB ? '' : ' and natively'}`)
