#!/usr/bin/env node
// Browser arm for the shared stress gate. Runs r188 or ThreeBlood under the same injected timer.
// r188-batched is r188 with enableBatching of ThreeRT (https://github.com/meshy-dev/ThreeRT, MIT). THREERT_BATCHING names
// its bundle, which bench/threert/run.mjs makes.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { once } from 'node:events'
import { dirname, extname, resolve, sep, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const batched = process.argv[2] === 'r188-batched'
const arm = batched ? 'r188' : process.argv[2]
if (arm !== 'r188' && arm !== 'threeblood') throw new Error('usage: arm.mjs <r188|r188-batched|threeblood>')
if (batched && !process.env.THREERT_BATCHING) throw new Error('stress: r188-batched needs THREERT_BATCHING')

const mode = process.env.STRESS_MODE
if (mode !== 'measure' && mode !== 'capture') throw new Error(`stress: bad STRESS_MODE=${mode}`)
const out = process.env.STRESS_OUT
if (!out) throw new Error('stress: STRESS_OUT is required')
const settle = Number(process.env.STRESS_SETTLE ?? 60)
const profile = Number(process.env.STRESS_PROFILE ?? 15)
const freeze = Number(process.env.STRESS_FREEZE ?? 10)
const view = process.env.STRESS_VIEW || 'orbit'
const uncapped = process.env.STRESS_UNCAPPED === '1'
const crowd = process.env.STRESS_CROWD !== '0'
const shadows = process.env.STRESS_SHADOWS !== '0'
const antialias = process.env.STRESS_AA !== '0'
// The card of the official round. A run on another card needs its name here, and an empty name takes any card.
const card = process.env.STRESS_ADAPTER ?? 'NVIDIA GeForce RTX 2080'
const threads = process.env.STRESS_THREADS === '2' ? 2 : 1
const dist = process.env.STRESS_DIST ? resolve(process.env.STRESS_DIST) : resolve(ROOT, 'dist-stress')

const R188_HTML = `<!doctype html>
<meta charset="utf-8">
<style>html,body{margin:0;overflow:hidden;background:#000}canvas{display:block}</style>
<script type="importmap">{"imports":{
 "three":"/three/build/three.webgpu.js",
 "three/webgpu":"/three/build/three.webgpu.js",
 "three/tsl":"/three/build/three.tsl.js",
 "three/addons/":"/three/examples/jsm/"
}}</script>
<script type="module">
import { stress } from '/test/stress/stress.mjs'
import { STATES } from '/test/stress/layout.mjs'
const q = new URLSearchParams(location.search)
const s = await stress({
  view: q.get('view') || 'orbit',
  crowd: q.get('crowd') !== '0',
  shadows: q.get('shadows') !== '0',
  antialias: q.get('aa') !== '0',
})
${batched ? ";window.__batching = (await import('/batching.js')).enableBatching(s.renderer)" : ''}
document.body.append(s.renderer.domElement)
s.renderer.domElement.style.display = 'block'
window.__r188 = { scene: s.scene, randomState: STATES.crowd }
function frame(time) {
  s.pose(time / 1000)
  s.render()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
</script>`

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm',
  '.json': 'application/json', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.png': 'image/png',
}

function safePath(base, rel) {
  const file = resolve(base, rel)
  return file.startsWith(resolve(base) + sep) ? file : null
}

async function startServer(port = 0) {
  const server = createServer(async (req, res) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    let pathname
    try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname) } catch { return res.writeHead(400).end() }
    if (pathname === '/favicon.ico') return res.writeHead(204).end()
    if (arm === 'r188' && pathname === '/') {
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end(R188_HTML)
    }
    if (batched && pathname === '/batching.js') {
      return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(await readFile(process.env.THREERT_BATCHING))
    }
    let base, rel
    if (arm === 'r188') {
      if (pathname.startsWith('/test/stress/')) { base = resolve(ROOT, 'test/stress'); rel = pathname.slice(13) }
      else if (pathname.startsWith('/three/')) { base = resolve(ROOT, 'node_modules/three'); rel = pathname.slice(7) }
      else if (pathname.startsWith('/fixtures/stress/')) { base = resolve(ROOT, 'rivals/threenative/assets'); rel = pathname.slice(17) }
      else return res.writeHead(404).end()
    } else {
      base = dist
      rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
    }
    const file = safePath(base, rel)
    if (!file) return res.writeHead(404).end()
    try {
      const data = await readFile(file)
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }).end(data)
    } catch {
      res.writeHead(404).end()
    }
  }).listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}

// Installed before page code. Both arms share it so their frame and GPU definitions cannot drift.
function instrument(cfg) {
  const QUERIES = 64, RING = 32
  const state = {
    callbacks: 0, t0: null, prevStart: null, phase: 'settle', profileStart: null,
    rows: [], pending: new Set(), current: null, ring: null, adapter: null,
    errors: [], fatal: null, done: false, result: null,
  }
  window.__stress = state
  const notify = message => { try { window.__stressNotify?.(message) } catch {} }
  const fatal = message => {
    if (state.fatal) return
    state.fatal = String(message)
    state.errors.push(state.fatal)
    notify({ error: state.fatal })
  }
  addEventListener('error', event => {
    const message = event.error?.stack || event.message || 'script error'
    fatal('page error: ' + message)
  })
  addEventListener('unhandledrejection', event => {
    const reason = event.reason
    fatal('unhandled rejection: ' + (reason?.stack || reason?.message || String(reason)))
  })

  const release = slot => { slot.busy = false; slot.used = 0; slot.frame = null }
  const acquire = () => {
    if (!state.ring) return null
    const slot = state.ring.slots.find(s => !s.busy)
    if (!slot) return null
    slot.busy = true; slot.used = 0; slot.frame = state.current
    return slot
  }
  const withTimestamps = descriptor => {
    const frame = state.current
    if (!frame || !state.ring || !descriptor || descriptor.timestampWrites) return descriptor
    if (frame.gpuSlot === undefined) frame.gpuSlot = acquire()
    const slot = frame.gpuSlot
    if (!slot || slot.used + 2 > QUERIES) return descriptor
    const index = slot.used
    slot.used += 2
    return { ...descriptor, timestampWrites: { querySet: slot.querySet, beginningOfPassWriteIndex: index, endOfPassWriteIndex: index + 1 } }
  }
  // A frame counts only when it takes a new canvas texture: that is what reaches the screen.
  if (globalThis.GPUCanvasContext) {
    const original = GPUCanvasContext.prototype.getCurrentTexture
    GPUCanvasContext.prototype.getCurrentTexture = function () {
      if (state.current) state.current.drew = true
      return original.call(this)
    }
  }
  // Draw commands of a frame, with STRESS_DRAWS=1. The count costs time, so the times of such a run are void.
  if (cfg.draws && globalThis.GPURenderPassEncoder) {
    for (const name of ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']) {
      const original = GPURenderPassEncoder.prototype[name]
      GPURenderPassEncoder.prototype[name] = function (...args) {
        const frame = state.current
        if (frame) {
          frame.draws = (frame.draws ?? 0) + 1
          // An indirect draw has its counts on the GPU, so its triangles are missing here.
          if (name.endsWith('Indirect')) frame.indirect = (frame.indirect ?? 0) + 1
          else frame.triangles = (frame.triangles ?? 0) + Math.floor(args[0] / 3) * (args[1] ?? 1)
        }
        return original.apply(this, args)
      }
    }
  }
  if (globalThis.GPUCommandEncoder) {
    for (const name of ['beginRenderPass', 'beginComputePass']) {
      const original = GPUCommandEncoder.prototype[name]
      if (!original) continue
      GPUCommandEncoder.prototype[name] = function (descriptor) {
        return original.call(this, withTimestamps(descriptor))
      }
    }
  }

  const instrumentDevice = device => {
    if (state.device === device) return
    state.device = device
    device.addEventListener('uncapturederror', event => {
      fatal('WebGPU validation error: ' + (event.error?.message || String(event.error)))
    })
    device.lost.then(info => {
      if (!state.done && !state.fatal) fatal(`WebGPU device lost: ${info.message || info.reason}`)
    })
    if (!device.features.has('timestamp-query')) return
    const slots = Array.from({ length: RING }, () => ({
      querySet: device.createQuerySet({ type: 'timestamp', count: QUERIES }),
      resolveBuffer: device.createBuffer({ size: QUERIES * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }),
      readBuffer: device.createBuffer({ size: QUERIES * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
      busy: false, used: 0, frame: null,
    }))
    state.ring = { device, slots }
  }

  if (globalThis.GPUAdapter) {
    const requestDevice = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (options) {
      const info = this.info || {}
      const snapshot = {
        vendor: info.vendor || '', architecture: info.architecture || '',
        device: info.device || '', description: info.description || '',
        isFallbackAdapter: !!(info.isFallbackAdapter || this.isFallbackAdapter),
      }
      state.adapter = snapshot
      const text = [snapshot.vendor, snapshot.architecture, snapshot.device, snapshot.description].join(' ')
      if (snapshot.isFallbackAdapter || /swiftshader|llvmpipe|lavapipe|software|basic render/i.test(text)) {
        const message = `stress: rejecting fallback or software WebGPU adapter: ${JSON.stringify(snapshot)}`
        fatal(message)
        throw Error(message)
      }
      const next = { ...(options || {}) }
      if (this.features.has('timestamp-query')) {
        const features = [...(next.requiredFeatures || [])]
        if (!features.includes('timestamp-query')) features.push('timestamp-query')
        next.requiredFeatures = features
      }
      let device
      try {
        device = await requestDevice.call(this, next)
      } catch (error) {
        fatal('WebGPU requestDevice failed: ' + error.message)
        throw error
      }
      instrumentDevice(device)
      return device
    }
  }

  const finishGpu = frame => {
    const slot = frame.gpuSlot
    if (!slot) return
    if (!slot.used) { release(slot); return }
    const count = slot.used
    const { device } = state.ring
    try {
      const encoder = device.createCommandEncoder()
      encoder.resolveQuerySet(slot.querySet, 0, count, slot.resolveBuffer, 0)
      encoder.copyBufferToBuffer(slot.resolveBuffer, 0, slot.readBuffer, 0, count * 8)
      device.queue.submit([encoder.finish()])
    } catch {
      release(slot)
      return
    }
    let promise
    promise = slot.readBuffer.mapAsync(GPUMapMode.READ, 0, count * 8).then(() => {
      if (count === QUERIES) state.full = (state.full || 0) + 1
      const data = new BigUint64Array(slot.readBuffer.getMappedRange(0, count * 8))
      const passes = []
      for (let i = 0; i < count; i += 2)
        if (data[i] !== 0n && data[i + 1] >= data[i]) passes.push([data[i], data[i + 1]])
      slot.readBuffer.unmap()
      // Time with a pass running. r188 submits many times a frame: the gaps where the GPU waits for the CPU do not count.
      passes.sort((a, b) => a[0] < b[0] ? -1 : 1)
      let busy = 0n, until = 0n
      for (const [start, end] of passes) {
        if (end <= until) continue
        busy += end - (start > until ? start : until)
        until = end
      }
      if (passes.length) frame.gpu = Number(busy) / 1e6
    }).catch(() => {
      try { if (slot.readBuffer.mapState === 'mapped') slot.readBuffer.unmap() } catch {}
    }).finally(() => {
      release(slot)
      state.pending.delete(promise)
    })
    state.pending.add(promise)
  }

  const snapshot = () => {
    const canvas = document.querySelector('canvas')
    if (!canvas) return fatal('stress: no canvas to capture')
    canvas.toBlob(blob => {
      if (!blob) return fatal('stress: canvas.toBlob returned null')
      const reader = new FileReader()
      reader.onerror = () => fatal('stress: could not read canvas PNG')
      reader.onload = () => {
        const base64 = String(reader.result).split(',')[1]
        window.__stressWrite(base64).then(() => {
          state.done = true
          notify({ done: true })
        }, error => fatal('stress: could not write PNG: ' + error.message))
      }
      reader.readAsDataURL(blob)
    }, 'image/png')
  }

  const finalizeMeasure = () => {
    const pending = [...state.pending]
    Promise.allSettled(pending).then(() => {
      if (state.fatal) return
      const missingGpu = state.rows.filter(row => row.gpu === undefined).length
      state.result = {
        missingGpu, full: state.full || 0, skips: state.skips || 0,
        rows: state.rows.map(row => ({
          FrameTime: row.frameTime, CpuTime: row.cpu, GPUTime: row.gpu ?? 0,
        })),
        adapter: state.adapter,
      }
      state.done = true
      notify({ done: true })
    })
  }

  const raf = window.requestAnimationFrame
  window.requestAnimationFrame = function (callback) {
    return raf.call(window, function (time) {
      if (cfg.mode === 'capture' ? state.callbacks >= 30 : state.phase === 'done') return
      const start = performance.now()
      const frame = {
        frameTime: state.prevStart === null ? null : start - state.prevStart,
        cpu: 0, gpu: undefined, gpuSlot: undefined,
      }
      state.prevStart = start
      state.callbacks++
      if (state.t0 === null) state.t0 = start
      state.current = frame
      let thrown = null
      try {
        callback(cfg.mode === 'capture' ? cfg.freeze * 1000 : time)
      } catch (error) {
        thrown = error
        fatal('page error: ' + (error?.stack || error?.message || String(error)))
      }
      const end = performance.now()
      frame.cpu = end - start
      state.current = null
      if (frame.draws) (state.draws ??= []).push([frame.draws, frame.triangles ?? 0, frame.indirect ?? 0])
      if (cfg.mode === 'capture' && state.callbacks === 30 && !thrown) snapshot()
      finishGpu(frame)
      if (cfg.mode === 'measure' && !state.fatal) {
        if (state.phase === 'settle') {
          if (end - state.t0 >= cfg.settle * 1000) {
            state.phase = 'profile'
            state.profileStart = end
          }
        } else if (state.phase === 'profile') {
          if (frame.drew) {
            // An engine may skip drawing in a callback. That time belongs to the next frame on screen.
            frame.frameTime += state.skipped?.frameTime ?? 0
            frame.cpu += state.skipped?.cpu ?? 0
            state.skipped = null
            state.rows.push(frame)
          } else {
            state.skips = (state.skips ?? 0) + 1
            state.skipped = { frameTime: frame.frameTime + (state.skipped?.frameTime ?? 0), cpu: frame.cpu + (state.skipped?.cpu ?? 0) }
          }
          if (end - state.profileStart >= cfg.profile * 1000) {
            state.phase = 'done'
            finalizeMeasure()
          }
        }
      }
      if (thrown) throw thrown
    })
  }
}

async function run() {
  if (arm === 'threeblood' && !existsSync(resolve(dist, 'index.html'))) {
    throw new Error(`stress: ${resolve(dist, 'index.html')} is missing, build it first`)
  }
  const server = await startServer(0)
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`
  const args = ['--ozone-platform=x11', '--enable-unsafe-webgpu', '--use-angle=vulkan',
    '--enable-features=Vulkan', '--enable-webgpu-developer-features']
  if (uncapped) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync')
  const launch = { headless: false, args }
  // Every browser arm needs the same plain Chromium. The "chrome" channel can be a link to another browser.
  if (!existsSync(chromium.executablePath())) {
    const cache = join(homedir(), '.cache/ms-playwright')
    launch.executablePath = readdirSync(cache).filter(n => /^chromium-\d+$/.test(n))
      .sort((a, b) => b.slice(9) - a.slice(9)).map(n => join(cache, n, 'chrome-linux64/chrome')).find(existsSync)
    if (!launch.executablePath) throw new Error('stress: no Chromium, run npx playwright install chromium')
  }

  let chrome, browserFailure = null, signalDone = false, wake = null
  const finished = new Promise(resolve => { wake = resolve })
  const fail = message => { if (!browserFailure) browserFailure = String(message); wake?.() }
  const done = () => { signalDone = true; wake?.() }
  try {
    chrome = await chromium.launch(launch)
    console.log('stress: Chromium', chrome.version())
    const page = await chrome.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
    page.on('pageerror', error => fail('page error: ' + error.message))
    page.on('console', message => {
      if (message.type() === 'error' && /webgpu|validation/i.test(message.text())) {
        fail('WebGPU console error: ' + message.text())
      }
    })
    await page.exposeFunction('__stressWrite', async base64 => {
      await mkdir(dirname(resolve(out)), { recursive: true })
      await writeFile(resolve(out), Buffer.from(base64, 'base64'))
    })
    await page.exposeFunction('__stressNotify', payload => {
      if (payload?.error) fail(payload.error)
      else if (payload?.done) done()
    })
    await page.addInitScript(instrument, { mode, settle, profile, freeze, draws: process.env.STRESS_DRAWS === '1' })

    if (arm === 'r188') {
      const q = new URLSearchParams({
        view, crowd: crowd ? '1' : '0', shadows: shadows ? '1' : '0', aa: antialias ? '1' : '0',
      })
      await page.goto(`${base}/?${q}`)
    } else {
      const query = new URLSearchParams({ view, shadows: shadows ? '1' : '0' })
      if (threads === 2) query.set('threads', '2')
      await page.goto(`${base}/index.html?${query}`)
    }

    const timeoutMs = 120000 + (mode === 'measure' ? (settle + profile) * 1000 : 0)
    const timer = setTimeout(() => fail(`stress: timed out after ${Math.round(timeoutMs / 1000)}s`), timeoutMs)
    await finished
    clearTimeout(timer)
    if (browserFailure) throw new Error(browserFailure)
    if (!signalDone) throw new Error('stress: run stopped without finishing')
    const errors = await page.evaluate(() => window.__stress?.errors || [])
    if (errors.length) throw new Error(errors[0])

    let counts
    if (process.env.STRESS_DRAWS === '1') {
      // The last 100 frames: the first ones fill the caches.
      const frames = await page.evaluate(() => window.__stress.draws.slice(-100))
      const spread = i => { const all = frames.map(f => f[i]).sort((a, b) => a - b); return { median: all[all.length >> 1], lowest: all[0], highest: all.at(-1) } }
      counts = { draws: spread(0), triangles: spread(1), indirect: spread(2) }
      if (batched) counts.batching = await page.evaluate(() => ({ ...window.__batching.stats }))
      console.log('stress: counts of a frame', JSON.stringify(counts))
    }

    if (mode === 'capture') {
      console.log('stress: wrote', resolve(out))
      return
    }

    const result = await page.evaluate(() => window.__stress?.result)
    if (!result) throw new Error('stress: measurement result missing')
    console.log(`stress: ${result.missingGpu} of ${result.rows.length} frames without GPU time, ${result.full} frames with too many passes to time, ${result.skips} callbacks drew nothing`)

    const info = result.adapter
    const adapter = String(info?.description || '').trim()
    if (!adapter) {
      throw new Error(`stress: Chromium gave no WebGPU adapter name: ${JSON.stringify(info)}`)
    }
    if (!adapter.includes(card)) {
      throw new Error(`stress: WebGPU adapter "${adapter}" does not contain "${card}": ${JSON.stringify(info)}`)
    }
    const screen = await page.evaluate(() => ({ viewport: `${innerWidth}x${innerHeight}`, scale: devicePixelRatio }))
    if (screen.viewport !== '1280x720' || screen.scale !== 1) {
      throw new Error(`stress: viewport ${screen.viewport} at scale ${screen.scale}, expected 1280x720 at 1`)
    }

    let built, randomState
    if (arm === 'r188') {
      const counted = await page.evaluate(() => {
        const scene = window.__r188?.scene
        if (!scene) throw Error('stress: r188 scene missing')
        const children = scene.children
        const instanced = children.filter(o => o.isInstancedMesh)
        const meshes = children.filter(o => o.isMesh && !o.isInstancedMesh)
        const groups = children.filter(o => o.isGroup)
        const houses = groups.filter(g => g.children.length === 2 && g.children.every(c => c.isMesh))
        if (instanced.length !== 3) throw Error(`stress: expected 3 instanced meshes, got ${instanced.length}`)
        return {
          built: {
            trees: instanced[0].count,
            rocks: instanced[2].count,
            houses: houses.length,
            props: meshes.length - 1,
            crowd: groups.length - houses.length,
          },
          randomState: window.__r188.randomState,
        }
      })
      built = counted.built
      randomState = counted.randomState
    } else {
      const pageState = await page.evaluate(() => window.stress ? {
        built: window.stress.built, randomState: window.stress.randomState,
      } : null)
      if (!pageState) throw new Error('stress: threeblood page did not set window.stress = {built, randomState}')
      built = pageState.built
      randomState = pageState.randomState
    }

    const target = resolve(out)
    const metaPath = target.slice(0, target.length - extname(target).length) + '.meta.json'
    let csv = 'FrameTime,CpuTime,GPUTime\n'
    for (const row of result.rows) {
      csv += `${row.FrameTime.toFixed(4)},${row.CpuTime.toFixed(4)},${row.GPUTime.toFixed(4)}\n`
    }
    if (page.workers().length !== threads - 1) throw Error(`stress: STRESS_THREADS=${threads} but the page has ${page.workers().length} workers`)
    const meta = { built, randomState, adapter, viewport: screen.viewport }
    Object.assign(meta, counts)
    meta.chromium = chrome.version()
    if (threads === 2) meta.threads = 2
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, csv)
    await writeFile(metaPath, JSON.stringify(meta) + '\n')
    console.log('stress: wrote', target, 'and', metaPath)
  } finally {
    await chrome?.close().catch(() => {})
    server.close()
  }
}

run().catch(error => {
  console.error(error?.stack || String(error))
  process.exit(1)
})
