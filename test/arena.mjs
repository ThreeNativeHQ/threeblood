// Tests the Sunspire arena (examples/arena) on the public API of threeblood:
//  - the rules replay the same scripted fight (W and Space win, idle loses),
//  - clean builds in a temporary folder outside the repository (web and native),
//  - the scripted fight spawn -> win -> restart -> defeat -> restart in Chromium and in the native host,
//  - the r188 mirror test/arena/r188.html and the picture comparison at three moments of the fight,
//  - a warmed frame with 0 new GPU objects (web and native), a flat Wasm memory on the web page, 0 errors,
//  - no arena code in host/ or src/,
//  - BENCH=1: frame times of Blood and r188 at 1920x1080 without a display limit, p50 and p95 of 600 frames.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const WEB = process.env.WEB === '1'
const BENCH = process.env.BENCH === '1'
const SHOTS = process.env.SHOTS ? resolve(process.env.SHOTS) : null
const blood = [process.env.BLOOD, join(root, '.tools/blood')]
  .filter(Boolean).map(p => resolve(p)).find(existsSync)
if (!blood) throw new Error('Set BLOOD to the pinned compiler')

const WIDTH = 1280, HEIGHT = 720, START = 1000, STEP = 16
const LEVELS = 8, SHARE = 0.99, BENCH_FRAMES = 600, BENCH_WARM = 150
const HOLD = ['KeyW', 'Space']

// The HUD is 0.5 in front of the camera: project a view position to a pixel of the canvas.
const F = 1 / Math.tan(52 * Math.PI / 360)
function at(x, y, width = WIDTH, height = HEIGHT) {
  const aspect = width / height
  return [
    Math.round((x * F / (0.5 * aspect) + 1) * width / 2),
    Math.round((1 - y * F / 0.5) * height / 2),
  ]
}
const BANNER = at(-0.265, 0.196)
const PIP0 = at(-3.5 * 0.032, -0.17)
const PIP7 = at(3.5 * 0.032, -0.17)
const HERO_RIGHT = at(-0.29 + 0.58 * 0.985, -0.205)
const HERO_CENTER = [640, 430]
const COLORS = {
  play: [79, 128, 208], win: [255, 201, 74], lose: [217, 67, 58],
  pipOn: [255, 201, 74], pipOff: [38, 51, 80],
  teal: [85, 230, 196], back: [20, 28, 46],
}

if (BENCH && !process.env.BENCH_LOCKED) {
  const run = spawnSync('flock', ['/tmp/threeblood-gpu.lock', process.execPath, fileURLToPath(import.meta.url)], {
    stdio: 'inherit', env: { ...process.env, BENCH_LOCKED: '1' },
  })
  process.exit(run.status ?? 1)
}

const work = mkdtempSync(join(tmpdir(), 'threeblood-arena-'))
let server, chrome, host, xvfb
try {
  // --- no arena code in host/ or src/ ---
  const scan = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.name === 'target' || entry.name === 'node_modules' || entry.name === '.git') return []
    const path = join(dir, entry.name)
    return entry.isDirectory() ? scan(path) : [path]
  })
  const arenaNames = /\b(warden|sunspire)\b|examples\/arena|host\/web\/arena|arena\.(Game|Fighter|Court|App)\b/i
  for (const file of [...scan(join(root, 'host')), ...scan(join(root, 'src'))]) {
    if (!/\.(blood|js|mjs|rs|html|json|toml)$/.test(file)) continue
    const hit = readFileSync(file, 'utf8').match(arenaNames)
    assert(!hit, `${relative(root, file)} holds arena code: ${hit?.[0]}`)
  }
  console.log('host/ and src/ hold no arena code')

  // --- the rules module: the same script against the same seeded fight ---
  const rulesDir = join(work, 'rules')
  mkdirSync(rulesDir)
  execFileSync('cp', [join(root, 'examples/arena/game.blood'), join(rulesDir, 'game.blood')])
  writeFileSync(join(rulesDir, 'package.blood'), `Package {
    name: "arena"
    src: "."
    entry: "arena.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
    ffi: Ffi { symbols: ["snapshot", "script"] }
}
`)
  writeFileSync(join(rulesDir, 'main.blood'), String.raw`
namespace arena

pub fn root() {}

// Fills out with the arena after frames steps of step_ms milliseconds: status, kills, hurt,
// hero (hp, x, z, yaw, clip, time), the camera yaw, then each enemy (hp, x, z, yaw, clip, time).
@export("snapshot")
pub fn snapshot(input: [f64], mut out: [f64]) -> u32 {
    let g = Game.new()
    let dt = input[1] / 1000.0
    for _ in 0..input[0].to_u64() { g.step(dt, 0) }
    out[0] = g.status.to_f64()
    out[1] = g.kills.to_f64()
    out[2] = if g.hero.hurt > 0.0 { 1.0 } else { 0.0 }
    out[3] = g.hero.hp
    out[4] = g.hero.position.x
    out[5] = g.hero.position.z
    out[6] = g.hero.yaw
    out[7] = g.hero.clip.to_f64()
    out[8] = g.hero.time
    out[9] = g.yaw
    let i: u64 = 10u64
    for e in g.enemies {
        out[i] = e.hp
        out[i + 1] = e.position.x
        out[i + 2] = e.position.z
        out[i + 3] = e.yaw
        out[i + 4] = e.clip.to_f64()
        out[i + 5] = e.time
        i += 6u64
    }
    i.to_u32()
}

// Holds keys until the fight ends: out gets status, kills, hero hp and frames.
@export("script")
pub fn script(input: [f64], mut out: [f64]) -> u32 {
    let dt = input[0] / 1000.0
    let cap = input[1].to_u64()
    let keys = input[2].to_u32()
    let g = Game.new()
    let f: u64 = 0
    while g.status == 0 && f < cap {
        g.step(dt, keys)
        f += 1u64
    }
    out[0] = g.status.to_f64()
    out[1] = g.kills.to_f64()
    out[2] = g.hero.hp
    out[3] = f.to_f64()
    4u32
}
`)
  const rulesWasm = join(work, 'rules.wasm')
  execFileSync(resolve(root, 'tools/runtime/build'), [rulesDir, 'arena.root', rulesWasm], { stdio: 'inherit' })
  const rulesModule = await WebAssembly.compile(readFileSync(rulesWasm))
  const { exports: r } = await WebAssembly.instantiate(rulesModule)
  r.__wasm_call_ctors()
  const inPtr = r.blood_alloc(8 * 8, 16) >>> 0
  const outPtr = r.blood_alloc(128 * 8, 16) >>> 0
  const call = (name, input) => {
    new Float64Array(r.memory.buffer, inPtr, input.length).set(input)
    const count = r[name](inPtr, input.length, outPtr, 128)
    return Array.from(new Float64Array(r.memory.buffer, outPtr, count))
  }
  const idleFight = call('script', [STEP, 3000, 0])
  assert.equal(idleFight[0], 2, 'idle fight ends in defeat')
  assert.equal(idleFight[1], 0, 'idle fight kills nobody')
  const winFight = call('script', [STEP, 3000, 1 | 16])
  assert.deepEqual(winFight.slice(0, 3), [1, 8, 100], 'holding W and Space wins 8 of 8 at full health')
  console.log(`rules: W+Space wins in ${winFight[3]} frames, idle loses in ${idleFight[3]} frames`)
  const raw = frames => {
    const v = call('snapshot', [frames, STEP])
    const fighters = [{ x: v[4], z: v[5], yaw: v[6], clip: v[7], time: v[8], hp: v[3] }]
    for (let i = 0; i < 8; i++) {
      const k = 10 + i * 6
      fighters.push({ x: v[k + 1], z: v[k + 2], yaw: v[k + 3], clip: v[k + 4], time: v[k + 5], hp: v[k] })
    }
    return { status: v[0], kills: v[1], hurt: v[2] !== 0, fighters, heroHp: v[3], raw: v }
  }
  // The first hit on an idle hero tells where the fight comes alive.
  let lo = 0, hi = idleFight[3]
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (raw(mid).heroHp < 100) hi = mid
    else lo = mid + 1
  }
  const hitFrame = lo
  const MOMENTS = [
    { label: 'approach', frames: 150 },
    { label: 'combat', frames: hitFrame + 150 },
    { label: 'defeat', frames: idleFight[3] + 60 },
  ]
  for (const m of MOMENTS) {
    const pose = raw(m.frames)
    m.pose = { status: pose.status, kills: pose.kills, hurt: pose.hurt, yaw: pose.raw[9], fighters: pose.fighters }
    m.hp = pose.fighters.map(f => f.hp)
    m.clips = pose.fighters.map(f => f.clip)
  }
  console.log(`moments: ${MOMENTS.map(m => `${m.label}@${m.frames} hp ${m.hp.join(',')} clips ${m.clips.join(',')}`).join(' | ')}`)

  // --- clean builds in the temporary folder ---
  const webDir = join(work, 'web')
  mkdirSync(webDir)
  execFileSync(resolve(root, 'tools/web/build'), [resolve(root, 'examples/arena')], { cwd: webDir, stdio: 'inherit' })
  assert(existsSync(join(webDir, 'dist/app.wasm')), 'web build made app.wasm')
  console.log('clean web build in', webDir)
  let nativeDir = null
  if (!WEB && !BENCH) {
    nativeDir = join(work, 'native')
    execFileSync(resolve(root, 'tools/native/build'), [resolve(root, 'examples/arena'), nativeDir], {
      stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '8' },
    })
    assert(existsSync(join(nativeDir, 'threeblood-host')), 'native build made the program')
    console.log('clean native build in', nativeDir)
  }

  // --- the server: the r188 mirror at /, the built app at /app/, r188 and the Warden at their paths ---
  const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm',
    '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png',
  }
  server = createServer((request, response) => {
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    let path
    try { path = decodeURIComponent(new URL(request.url, 'http://x').pathname) } catch { return response.writeHead(400).end() }
    if (path === '/favicon.ico') return response.writeHead(204).end()
    if (path === '/' || path === '/blank') {
      const file = path === '/' ? join(root, 'test/arena/r188.html') : null
      if (!file) return response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>judge</title>')
      return response.writeHead(200, { 'Content-Type': 'text/html' }).end(readFileSync(file))
    }
    let file = null
    if (path.startsWith('/app/')) file = resolve(webDir, 'dist', path.slice(5))
    else if (path.startsWith('/node_modules/')) file = resolve(root, path.slice(1))
    else if (path.startsWith('/examples/arena/assets/')) file = resolve(root, path.slice(1))
    if (!file || !file.startsWith(resolve(work) + sep) && !file.startsWith(resolve(root) + sep)) return response.writeHead(404).end()
    try {
      const data = readFileSync(file)
      response.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }).end(data)
    } catch { response.writeHead(404).end() }
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const origin = `http://127.0.0.1:${server.address().port}`

  const guard = (promise, label, ms = 180000) => {
    let timer
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms)
      timer.unref?.()
    })
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
  }

  // Poses the r188 mirror and renders one frame.
  async function r188Pictures(posesList, width = WIDTH, height = HEIGHT) {
    const context = await chrome.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.goto(origin + '/')
    await guard(page.waitForFunction(() => window.ready === true || window.errors?.length > 0, null, { timeout: 60000 }), 'r188 page')
    const pageErrors = await page.evaluate(() => window.errors)
    if (pageErrors.length || errors.length) throw new Error('r188 page: ' + [...pageErrors, ...errors][0])
    const shots = []
    for (const pose of posesList) {
      const url = await guard(page.evaluate(async p => { await window.apply(p); return window.shoot() }, pose), 'r188 apply')
      shots.push(url)
    }
    await context.close()
    return shots
  }

  // The official picture comparison: share of pixels within levels, and the largest difference.
  async function compare(judge, a, b, label) {
    const { share, most } = await judge.evaluate(async ([a, b, levels]) => {
      const read = async url => {
        const image = new Image()
        image.src = url
        await image.decode()
        const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')
        c.drawImage(image, 0, 0)
        return c.getImageData(0, 0, image.width, image.height)
      }
      const [x, y] = [await read(a), await read(b)]
      if (x.width !== y.width || x.height !== y.height) return { share: 0, most: 255 }
      let good = 0, most = 0
      for (let i = 0; i < x.data.length; i += 4) {
        const d = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2]))
        if (d <= levels) good++
        if (d > most) most = d
      }
      return { share: good * 4 / x.data.length, most }
    }, [a, b, LEVELS])
    console.log(`picture ${label}: ${(share * 100).toFixed(2)}% within ${LEVELS} levels, largest ${most}`)
    assert(share >= SHARE, `${label}: ${(share * 100).toFixed(3)}% of pixels within ${LEVELS} levels, need ${SHARE * 100}%`)
    return share
  }

  // A page driven by a fake clock: every frame the app asks for is run by window.stepFrames(n).
  // Keys arrive as ordinary keyboard events on window; the picture of the frame is copied at submit.
  function controlHook([start, step]) {
    let now = start, queue = [], id = 0, frames = 0, taken = null, work = null, shot = null
    performance.now = () => now
    Date.now = () => now
    window.requestAnimationFrame = f => { queue.push([++id, f]); return id }
    window.cancelAnimationFrame = n => { queue = queue.filter(([i]) => i !== n) }
    crypto.getRandomValues = array => { array.fill(1); return array }
    const M = (1n << 64n) - 1n
    let hi = 1n, lo = 1n
    const mix = z => {
      const a = (z ^ z >> 30n) * 0xBF58476D1CE4E5B9n & M
      const b = (a ^ a >> 27n) * 0x94D049BB133111EBn & M
      return b ^ b >> 31n
    }
    Math.random = () => {
      hi = hi + 0x9E3779B97F4A7C15n & M
      lo = lo + 0xBF58476D1CE4E5B9n & M
      return Number((mix(hi) ^ mix(lo)) >> 11n) / 2 ** 53
    }
    window.errors = []
    window.gpuMade = 0
    window.disposals = 0
    window.device = null
    addEventListener('error', event => window.errors.push(event.message))
    addEventListener('unhandledrejection', event => window.errors.push(String(event.reason?.stack ?? event.reason)))
    const take = GPUCanvasContext.prototype.getCurrentTexture, submit = GPUQueue.prototype.submit
    GPUCanvasContext.prototype.getCurrentTexture = function () { taken = this.canvas; return take.call(this) }
    GPUQueue.prototype.submit = function (list) {
      submit.call(this, list)
      work = this
      if (!taken) return
      const copy = document.createElement('canvas')
      copy.width = taken.width
      copy.height = taken.height
      const c = copy.getContext('2d', { willReadFrequently: true })
      c.drawImage(taken, 0, 0)
      shot = copy
    }
    const requestDevice = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const info = this.info || {}
      const text = [info.vendor, info.architecture, info.device, info.description].join(' ')
      if (info.isFallbackAdapter || this.isFallbackAdapter || /swiftshader|llvmpipe|lavapipe|software/i.test(text)) {
        throw Error('software WebGPU adapter: ' + text)
      }
      const device = await requestDevice.apply(this, args)
      window.device = device
      for (const name of ['createTexture', 'createBuffer', 'createBindGroup', 'createRenderPipeline', 'createShaderModule', 'createSampler']) {
        const make = device[name]
        if (!make) continue
        device[name] = function (...a) { window.gpuMade++; return make.apply(this, a) }
      }
      device.addEventListener('uncapturederror', event => window.errors.push('WebGPU: ' + (event.error?.message || event.error)))
      device.lost.then(info => window.errors.push('device lost: ' + (info.message || info.reason)))
      return device
    }
    const instantiate = WebAssembly.instantiate
    WebAssembly.instantiate = async (...args) => {
      const instance = await instantiate(...args)
      const e = instance?.exports
      if (!e || typeof e.frame !== 'function') return instance
      window.wasm = e
      return { exports: Object.assign({}, e, { dispose(p) { window.disposals++; return e.dispose(p) } }) }
    }
    const names = { Space: ' ', KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyR: 'r' }
    window.held = new Set()
    window.hold = codes => {
      for (const code of [...window.held]) if (!codes.includes(code)) {
        window.held.delete(code)
        dispatchEvent(new KeyboardEvent('keyup', { code, key: names[code] || code, bubbles: true }))
      }
      for (const code of codes) if (!window.held.has(code)) {
        window.held.add(code)
        dispatchEvent(new KeyboardEvent('keydown', { code, key: names[code] || code, bubbles: true }))
      }
    }
    window.queued = () => queue.length
    // The game starts when its model and the pictures of the model are there. The clock stands still until then, so that a
    // moment does not depend on the time of the load.
    let busy = 0, settled = false
    const waits = make => function (...args) { busy++; const answer = make.apply(this, args), done = () => { busy-- }; answer.then(done, done); return answer }
    window.fetch = waits(window.fetch)
    window.createImageBitmap = waits(window.createImageBitmap)
    GPUBuffer.prototype.mapAsync = waits(GPUBuffer.prototype.mapAsync)
    const spin = () => new Promise(done => setTimeout(done, 0))
    const play = async () => {
      if (window.errors.length) throw Error(window.errors[0])
      let wait = 0
      while (!queue.length) {
        if (++wait > 30000) throw Error('the app did not ask for the next frame')
        await spin()
      }
      const list = queue
      queue = []
      taken = null
      for (const [, f] of list) f(now)
      wait = 0
      while (!queue.length) {
        if (window.errors.length) throw Error(window.errors[0])
        if (++wait > 30000) throw Error('the app did not finish the frame')
        await spin()
      }
      await work?.onSubmittedWorkDone()
      await spin()
    }
    window.stepFrames = async count => {
      if (!settled) for (let quiet = 0; quiet < 5;) { await play(); quiet = busy ? 0 : quiet + 1 }
      settled = true
      for (let n = 0; n < count; n++) {
        await play()
        frames++
        now += step
      }
      if (window.errors.length) throw Error(window.errors[0])
      return frames
    }
    window.probeAt = (x, y) => {
      const d = shot.getContext('2d').getImageData(x, y, 1, 1).data
      return [d[0], d[1], d[2]]
    }
    window.snap = () => shot.toDataURL('image/png')
    window.size = () => [shot.width, shot.height]
    window.memorySize = () => window.wasm.memory.buffer.byteLength
  }

  const launch = () => chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'] })

  const near = (got, want, tol = 8) => got.every((v, i) => Math.abs(v - want[i]) <= tol)
  const expectColor = (label, got, want, tol = 8) =>
    assert(near(got, want, tol), `${label}: (${got}) is not (${want}) within ${tol}`)

  if (BENCH) {
    // --- BENCH=1: Blood and r188 at 1920x1080, no display limit, p50 and p95 of 600 frames ---
    const args = ['--ozone-platform=x11', '--enable-unsafe-webgpu', '--use-angle=vulkan',
      '--enable-features=Vulkan', '--enable-webgpu-developer-features',
      '--disable-frame-rate-limit', '--disable-gpu-vsync']
    let executablePath
    if (!existsSync(chromium.executablePath())) {
      const cache = join(process.env.HOME || '', '.cache/ms-playwright')
      if (existsSync(cache)) {
        executablePath = readdirSync(cache).filter(n => /^chromium-\d+$/.test(n))
          .sort((a, b) => b.slice(9) - a.slice(9)).map(n => join(cache, n, 'chrome-linux64/chrome')).find(existsSync)
      }
    }
    const launchOptions = { headless: false, args }
    if (executablePath) launchOptions.executablePath = executablePath
    chrome = await chromium.launch(launchOptions)
    const poses = MOMENTS[1].pose
    const frozenFrame = MOMENTS[1].frames

    function benchHook([step]) {
      window.errors = []
      addEventListener('error', event => window.errors.push(event.message))
      addEventListener('unhandledrejection', event => window.errors.push(String(event.reason?.stack ?? event.reason)))
      const raf = window.requestAnimationFrame.bind(window)
      window.tickFn = null
      window.requestAnimationFrame = cb => {
        if (cb.name === 'tick') { window.tickFn = cb; return 1 }
        return raf(cb)
      }
      const requestDevice = GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const info = this.info || {}
        window.adapter = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ')
        if (info.isFallbackAdapter || this.isFallbackAdapter) throw Error('fallback WebGPU adapter: ' + window.adapter)
        const device = await requestDevice.apply(this, args)
        window.device = device
        return device
      }
      window.runSteps = async (count, stepMs) => {
        let time = 0
        for (let n = 0; n < count; n++) {
          await window.tickFn(time)
          await window.device.queue.onSubmittedWorkDone()
          time += stepMs
        }
        return time - stepMs
      }
      window.measureFrames = ({ frozen, warm, count }) => new Promise((resolve, reject) => {
        const samples = []
        let prev = null, first = null, seen = 0
        if (window.errors.length) return reject(Error(window.errors[0]))
        const frame = ts => {
          try {
            if (window.errors.length) return reject(Error(window.errors[0]))
            if (prev !== null) {
              if (seen >= warm) samples.push(ts - prev)
              seen++
            }
            prev = ts
            // The fight goes on in real time: a frozen clock would let the shadow cache skip the animated enemies.
            if (first === null) first = ts
            window.tickFn(frozen + ts - first)
            if (samples.length >= count) return resolve(samples)
            raf(frame)
          } catch (error) { reject(error) }
        }
        raf(frame)
      })
    }
    const summary = times => {
      const sorted = [...times].sort((a, b) => a - b)
      const pick = q => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]
      return { p50: pick(0.5), p95: pick(0.95), min: sorted[0], max: sorted[sorted.length - 1] }
    }

    // Blood: step to the middle of the fight, then measure the presented frames while it goes on.
    let context = await chrome.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
    let page = await context.newPage()
    await page.addInitScript(benchHook, [STEP])
    await page.goto(origin + '/app/index.html')
    await guard(page.waitForFunction(() => window.tickFn !== null || window.errors?.length > 0 || document.querySelector('p')?.textContent, null, { timeout: 60000, polling: 50 }), 'bench Blood page')
    const benchOpened = await page.evaluate(() => ({ notice: document.querySelector('p')?.textContent || '', errors: window.errors }))
    if (benchOpened.notice) throw new Error('bench Blood page: ' + benchOpened.notice)
    if (benchOpened.errors.length) throw new Error('bench Blood page: ' + benchOpened.errors[0])
    let errors = benchOpened.errors
    const frozen = await guard(page.evaluate(async ([frames, step]) => {
      // Freeze time at frame 0 while the Warden asset arrives, so the fight starts on the first step.
      for (let n = 0; n < 20; n++) {
        await window.tickFn(0)
        await window.device.queue.onSubmittedWorkDone()
      }
      return await window.runSteps(frames + 1, step)
    }, [frozenFrame, STEP]), 'bench Blood steps')
    const bloodTimes = await guard(page.evaluate(([frozen, warm, count]) => window.measureFrames({ frozen, warm, count }), [frozen, BENCH_WARM, BENCH_FRAMES]), 'bench Blood frames')
    const bloodInfo = await page.evaluate(() => ({ adapter: window.adapter, viewport: `${innerWidth}x${innerHeight}`, scale: devicePixelRatio, errors: window.errors }))
    errors = bloodInfo.errors
    if (errors.length) throw new Error('bench Blood page: ' + errors[0])
    await context.close()

    // r188: the same start poses and animation time, the same uncapped rAF loop around renderer.render.
    context = await chrome.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
    page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.goto(origin + '/')
    await guard(page.waitForFunction(() => window.ready === true || window.errors?.length > 0, null, { timeout: 60000 }), 'bench r188 page')
    const r188Errors = await page.evaluate(() => window.errors)
    if (r188Errors.length || pageErrors.length) throw new Error('bench r188 page: ' + [...r188Errors, ...pageErrors][0])
    await guard(page.evaluate(async p => { await window.apply(p) }, poses), 'bench r188 apply')
    const r188Times = await guard(page.evaluate(([warm, count]) => new Promise((resolve, reject) => {
      const samples = []
      let prev = null, seen = 0
      const raf = window.requestAnimationFrame.bind(window)
      const frame = ts => {
        try {
          if (window.errors?.length) return reject(Error(window.errors[0]))
          if (prev !== null) {
            if (seen >= warm) samples.push(ts - prev)
            seen++
          }
          const step = prev === null ? 0 : (ts - prev) / 1000
          prev = ts
          window.renderOnce(step)
          if (samples.length >= count) return resolve(samples)
          raf(frame)
        } catch (error) { reject(error) }
      }
      raf(frame)
    }), [BENCH_WARM, BENCH_FRAMES]), 'bench r188 frames')
    const r188Info = await page.evaluate(() => ({ adapter: window.adapter || '', viewport: `${innerWidth}x${innerHeight}`, scale: devicePixelRatio, errors: window.errors }))
    if (r188Info.errors.length) throw new Error('bench r188 page: ' + r188Info.errors[0])
    await context.close()

    const b = summary(bloodTimes), t = summary(r188Times)
    const load = readFileSync('/proc/loadavg', 'utf8').split(' ').slice(0, 3).join(' ')
    console.log(`BENCH 1920x1080, 600 frames, load ${load}, adapter ${bloodInfo.adapter || r188Info.adapter}, viewport ${bloodInfo.viewport} x${bloodInfo.scale}`)
    console.log(`Blood p50 ${b.p50.toFixed(2)} ms p95 ${b.p95.toFixed(2)} ms (min ${b.min.toFixed(2)}, max ${b.max.toFixed(2)})`)
    console.log(`r188  p50 ${t.p50.toFixed(2)} ms p95 ${t.p95.toFixed(2)} ms (min ${t.min.toFixed(2)}, max ${t.max.toFixed(2)})`)
    for (const ms of [...bloodTimes, ...r188Times]) assert(Number.isFinite(ms) && ms > 0 && ms < 1000, 'frame time out of range: ' + ms)
    assert.equal(bloodInfo.viewport, '1920x1080', 'Blood viewport')
    assert.equal(r188Info.viewport, '1920x1080', 'r188 viewport')
  } else {
    chrome = await launch()
    const judgeContext = await chrome.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })
    const judge = await judgeContext.newPage()
    await judge.goto(origin + '/blank')

    // --- the r188 mirror at the three moments ---
    const r188 = await r188Pictures(MOMENTS.map(m => m.pose))
    for (const [i, m] of MOMENTS.entries()) {
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true })
        writeFileSync(join(SHOTS, `arena-${m.label}-r188.png`), Buffer.from(r188[i].split(',')[1], 'base64'))
      }
    }

    // --- the browser: pictures at three moments, then the scripted fight and the warmed frame ---
    {
      const context = await chrome.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })
      const page = await context.newPage()
      const pageErrors = []
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()) })
      await page.addInitScript(controlHook, [START, STEP])
      await page.goto(origin + '/app/index.html')
      await guard(page.waitForFunction(() => window.queued?.() > 0 || window.errors?.length > 0 || document.querySelector('p')?.textContent, null, { timeout: 30000, polling: 50 }), 'arena Blood page')
      const opened = await page.evaluate(() => ({ queued: window.queued?.(), errors: window.errors, notice: document.querySelector('p')?.textContent || '' }))
      if (opened.errors?.length) throw new Error('arena Blood page: ' + opened.errors[0])
      if (opened.notice) throw new Error('arena Blood page: ' + opened.notice)
      if (pageErrors.length) throw new Error('arena Blood page: ' + pageErrors[0])

      // Pictures at the same three moments as the r188 mirror.
      let stepped = 0
      const bloodShots = []
      for (const [i, m] of MOMENTS.entries()) {
        await guard(page.evaluate(n => window.stepFrames(n), m.frames + 1 - stepped), `Blood frames to ${m.frames}`)
        stepped = m.frames + 1
        const url = await page.evaluate(() => window.snap())
        bloodShots.push(url)
        if (SHOTS) writeFileSync(join(SHOTS, `arena-${m.label}-blood.png`), Buffer.from(url.split(',')[1], 'base64'))
        await compare(judge, url, r188[i], `${m.label} Blood vs r188`)
      }
      const afterPictures = await page.evaluate(() => ({ errors: window.errors, shots: window.size() }))
      if (afterPictures.errors.length) throw new Error('arena Blood page: ' + afterPictures.errors[0])
      assert.deepEqual(afterPictures.shots, [WIDTH, HEIGHT], 'canvas size')
      await context.close()
    }

    // The scripted fight in the browser: spawn -> win -> restart -> defeat -> restart.
    const scripted = []
    {
      const context = await chrome.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 })
      const page = await context.newPage()
      const pageErrors = []
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()) })
      await page.addInitScript(controlHook, [START, STEP])
      await page.goto(origin + '/app/index.html')
      await guard(page.waitForFunction(() => window.queued?.() > 0 || window.errors?.length > 0 || document.querySelector('p')?.textContent, null, { timeout: 30000, polling: 50 }), 'fight Blood page')
      const opened = await page.evaluate(() => ({ errors: window.errors, notice: document.querySelector('p')?.textContent || '' }))
      if (opened.errors?.length) throw new Error('fight Blood page: ' + opened.errors[0])
      if (opened.notice) throw new Error('fight Blood page: ' + opened.notice)
      const step = count => guard(page.evaluate(n => window.stepFrames(n), count), 'step frames')
      const hold = codes => page.evaluate(c => window.hold(c), codes)
      const rgb = point => page.evaluate(([x, y]) => window.probeAt(x, y), point)
      const expectHud = async (label, { banner, pip0, bar }) => {
        const got = await Promise.all([rgb(BANNER), rgb(PIP0), rgb(PIP7), rgb(HERO_RIGHT)])
        expectColor(label + ' banner', got[0], COLORS[banner])
        if (pip0) { expectColor(label + ' pip0', got[1], COLORS[pip0]); expectColor(label + ' pip7', got[2], COLORS[pip0]) }
        expectColor(label + ' hero bar', got[3], COLORS[bar])
        return got
      }
      const waitHud = async (label, pick, maxFrames) => {
        let used = 0
        while (used <= maxFrames) {
          await step(30)
          used += 30
          const got = await rgb(BANNER)
          if (pick(got)) return used
        }
        const got = await rgb(BANNER)
        throw new Error(`browser ${label} did not happen in ${maxFrames} frames: banner (${got})`)
      }
      // 1. spawn
      await step(1)
      await expectHud('spawn', { banner: 'play', pip0: 'pipOff', bar: 'teal' })
      scripted.push('spawn')
      // 2. hold W and Space to victory
      await hold(HOLD)
      const winFrames = await waitHud('victory', c => near(c, COLORS.win), 1800)
      await expectHud('victory', { banner: 'win', pip0: 'pipOn', bar: 'teal' })
      scripted.push(`win in ${winFrames} frames`)
      // 3. release, tap R: back to play with full health and no kills
      await hold([])
      await step(1)
      await hold(['KeyR'])
      await step(1)
      await hold([])
      await step(1)
      await expectHud('restart after victory', { banner: 'play', pip0: 'pipOff', bar: 'teal' })
      scripted.push('restart')
      // 4. stand still to defeat
      const loseFrames = await waitHud('defeat', c => near(c, COLORS.lose), 1800)
      await expectHud('defeat', { banner: 'lose', pip0: 'pipOff', bar: 'back' })
      scripted.push(`defeat in ${loseFrames} frames`)
      // 5. tap R: back to play with full health
      await hold(['KeyR'])
      await step(1)
      await hold([])
      await step(1)
      await expectHud('restart after defeat', { banner: 'play', pip0: 'pipOff', bar: 'teal' })
      scripted.push('restart')

      // Resize follows the canvas: 960x540 and back to 1280x720.
      await page.setViewportSize({ width: 960, height: 540 })
      await step(4)
      assert.deepEqual(await page.evaluate(() => window.size()), [960, 540], 'canvas after resize to 960x540')
      expectColor('resized banner', await page.evaluate(([x, y]) => window.probeAt(x, y), at(-0.265, 0.196, 960, 540)), COLORS.play)
      await page.setViewportSize({ width: WIDTH, height: HEIGHT })
      await step(4)
      assert.deepEqual(await page.evaluate(() => window.size()), [WIDTH, HEIGHT], 'canvas after resize back')
      expectColor('restored banner', await rgb(BANNER), COLORS.play)

      // 6. a warmed frame: hold W and Space, warm the attack, then 60 frames make no GPU object and no more memory.
      await hold(HOLD)
      await step(45)
      const before = await page.evaluate(() => ({ gpu: window.gpuMade, memory: window.memorySize() }))
      await step(60)
      const after = await page.evaluate(() => ({ gpu: window.gpuMade, memory: window.memorySize(), errors: window.errors }))
      await hold([])
      if (after.errors.length) throw new Error('arena Blood page: ' + after.errors[0])
      assert.equal(after.gpu, before.gpu, `warmed frames made ${after.gpu - before.gpu} GPU objects`)
      assert.equal(after.memory, before.memory, `warmed frames grew the Wasm memory from ${before.memory} to ${after.memory}`)
      console.log(`browser: ${scripted.join(' -> ')}; warmed 60 frames made 0 GPU objects (${after.gpu} made in total), Wasm memory flat at ${after.memory} bytes`)

      // 7. the page closes cleanly: pagehide disposes the app once.
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')))
      const dispositions = await page.evaluate(() => ({ disposals: window.disposals, notice: document.querySelector('p')?.textContent || '' }))
      assert.equal(dispositions.disposals, 1, 'pagehide disposes the app once')
      assert.equal(dispositions.notice, '', 'page shows no error: ' + dispositions.notice)
      if (pageErrors.length) throw new Error('arena Blood page: ' + pageErrors[0])
      await context.close()
    }

    if (!WEB) {
      // --- the native host: pictures at the same three moments, then the same scripted fight and warmed frames ---
      const hostPath = join(nativeDir, 'threeblood-host')
      const assets = join(nativeDir, 'assets')
      const capture = (frames, label) => {
        const out = join(work, `native-${label}.png`)
        const run = spawnSync(hostPath, [assets], {
          env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '1.0', STRESS_STEP: String(STEP), STRESS_FRAMES: String(frames), STRESS_HOLD: '20', STRESS_LATE: '1', STRESS_OUT: out },
          encoding: 'utf8', timeout: 120000,
        })
        assert.equal(run.status, 0, `native capture ${label} failed: ${run.stderr}`)
        const objs = run.stderr.match(/(\d+) live GPU objects/)
        assert(objs, 'native capture printed live GPU objects: ' + run.stderr)
        return { png: out, live: Number(objs[1]) }
      }
      for (const [i, m] of MOMENTS.entries()) {
        const { png, live } = capture(m.frames + 1, m.label)
        const url = 'data:image/png;base64,' + readFileSync(png).toString('base64')
        if (SHOTS) writeFileSync(join(SHOTS, `arena-${m.label}-native.png`), readFileSync(png))
        console.log(`native ${m.label}: ${live} live GPU objects`)
        await compare(judge, url, r188[i], `${m.label} native vs r188`)
      }
      // The warmed native frames make no new GPU object either.
      const warmA = Math.max(MOMENTS[2].frames + 40, 320)
      const first = capture(warmA + 1, 'warm-a')
      const second = capture(warmA + 61, 'warm-b')
      assert.equal(second.live, first.live, `native warm loop grew from ${first.live} to ${second.live} live GPU objects`)
      console.log(`native: three pictures match r188; warm frames ${warmA} and ${warmA + 60} hold ${first.live} live GPU objects`)

      // The scripted fight in the real native host window with X11 key events and screen pixels.
      let displayNumber = 150 + (process.pid % 100)
      while (existsSync('/tmp/.X11-unix/X' + displayNumber)) displayNumber++
      const display = ':' + displayNumber
      const env = { ...process.env, DISPLAY: display, WAYLAND_DISPLAY: '' }
      const delay = ms => new Promise(done => setTimeout(done, ms))
      xvfb = spawn('Xvfb', [display, '-screen', '0', '1280x800x24', '-nolisten', 'tcp'], { stdio: 'ignore' })
      try {
        const limit = Date.now() + 5000
        while (!existsSync('/tmp/.X11-unix/X' + displayNumber)) {
          if (xvfb.exitCode !== null) assert.fail('Xvfb did not start')
          assert(Date.now() < limit, 'Xvfb did not start')
          await delay(50)
        }
        host = spawn(hostPath, [assets], { env, stdio: ['ignore', 'ignore', 'pipe'] })
        let hostError = ''
        host.stderr.on('data', chunk => { hostError += chunk })
        const windowId = async () => {
          const end = Date.now() + 15000
          while (Date.now() < end) {
            if (host.exitCode !== null) assert.fail('native host exited: ' + hostError)
            try {
              return execFileSync('xdotool', ['search', '--name', 'threeblood-host'], { env, encoding: 'utf8', timeout: 2000 }).trim().split('\n')[0]
            } catch { await delay(50) }
          }
          assert.fail('native host window did not open: ' + hostError)
        }
        const id = await windowId()
        execFileSync('xdotool', ['windowfocus', '--sync', id], { env, stdio: 'ignore', timeout: 5000 })
        const geometry = Object.fromEntries(execFileSync('xdotool', ['getwindowgeometry', '--shell', id], { env, encoding: 'utf8', timeout: 5000 })
          .trim().split('\n').map(line => line.split('=')))
        const ox = Number(geometry.X), oy = Number(geometry.Y)
        assert.equal(Number(geometry.WIDTH), WIDTH, 'native window width')
        assert.equal(Number(geometry.HEIGHT), HEIGHT, 'native window height')
        const magick = existsSync('/usr/bin/magick') ? 'magick' : 'convert'
        const shot = join(work, 'native-screen.png')
        const points = [BANNER, PIP0, PIP7, HERO_RIGHT, HERO_CENTER]
        const probe = () => {
          execFileSync('import', ['-window', 'root', shot], { env, stdio: 'ignore', timeout: 5000 })
          const format = points.map(([x, y]) => `%[pixel:p{${ox + x},${oy + y}}]`).join('|')
          const text = execFileSync(magick, [shot, '-format', format, 'info:'], { env, encoding: 'utf8', timeout: 5000 })
          return text.split('|').map(part => {
            const m = part.match(/(\d+),(\d+),(\d+)/)
            return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]
          })
        }
        const tap = async key => {
          execFileSync('xdotool', ['keydown', key], { env, stdio: 'ignore', timeout: 5000 })
          await delay(70)
          execFileSync('xdotool', ['keyup', key], { env, stdio: 'ignore', timeout: 5000 })
        }
        const waitFor = async (pick, label, ms) => {
          const end = Date.now() + ms
          let got = null
          while (Date.now() < end) {
            if (host.exitCode !== null) assert.fail('native host exited: ' + hostError)
            got = probe()
            if (pick(got)) return got
            await delay(50)
          }
          assert.fail(`native ${label} timed out: ${JSON.stringify(got)}`)
        }
        const expectHud = (label, got, { banner, pip0, bar }) => {
          expectColor('native ' + label + ' banner', got[0], COLORS[banner])
          if (pip0) { expectColor('native ' + label + ' pip0', got[1], COLORS[pip0]); expectColor('native ' + label + ' pip7', got[2], COLORS[pip0]) }
          expectColor('native ' + label + ' hero bar', got[3], COLORS[bar])
        }
        // Hero drawn once the Warden asset is loaded: the torso covers the tan floor at (640, 430).
        const boot = await waitFor(got => near(got[0], COLORS.play) && near(got[4], [112, 69, 88], 25), 'hero loaded', 15000)
        expectHud('spawn', boot, { banner: 'play', pip0: 'pipOff', bar: 'teal' })
        scripted.push('native spawn')
        execFileSync('xdotool', ['keydown', 'w', 'keydown', 'space'], { env, stdio: 'ignore', timeout: 5000 })
        const winAt = await waitFor(got => near(got[0], COLORS.win), 'victory', 35000)
        expectHud('victory', winAt, { banner: 'win', pip0: 'pipOn', bar: 'teal' })
        execFileSync('xdotool', ['keyup', 'w', 'keyup', 'space'], { env, stdio: 'ignore', timeout: 5000 })
        await delay(150)
        await tap('r')
        const restarted = await waitFor(got => near(got[0], COLORS.play), 'restart after victory', 3000)
        expectHud('restart after victory', restarted, { banner: 'play', pip0: 'pipOff', bar: 'teal' })
        const lostAt = await waitFor(got => near(got[0], COLORS.lose), 'defeat', 35000)
        expectHud('defeat', lostAt, { banner: 'lose', pip0: 'pipOff', bar: 'back' })
        await tap('r')
        const again = await waitFor(got => near(got[0], COLORS.play), 'restart after defeat', 3000)
        expectHud('restart after defeat', again, { banner: 'play', pip0: 'pipOff', bar: 'teal' })
        console.log('native scripted fight passed:', scripted.join(' -> '))
        host.kill('SIGTERM')
        host = null
      } finally {
        if (host) host.kill('SIGTERM')
        xvfb.kill('SIGTERM')
        xvfb = null
      }
    }
  }
} finally {
  if (host) host.kill('SIGTERM')
  if (xvfb) xvfb.kill('SIGTERM')
  if (chrome) await chrome.close().catch(() => {})
  if (server) server.close()
  if (process.env.KEEP) console.log('kept', work)
  else rmSync(work, { recursive: true, force: true })
}
