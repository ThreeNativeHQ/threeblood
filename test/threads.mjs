import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { inflateSync } from 'node:zlib'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { disposePage } from '../host/web/gpu/app.js'

// A failed Wasm teardown must not strand the executor or the device on pagehide.
{
  const closed = []
  const trap = new WebAssembly.RuntimeError('unreachable')
  assert.throws(() => disposePage(
    { dispose() { throw trap } },
    { dispose() { closed.push('executor') } },
    { destroy() { closed.push('device') } }
  ), error => error === trap)
  assert.deepEqual(closed, ['executor', 'device'])
}

function decodePNG(path) {
  const data = readFileSync(path)
  let pos = 8
  let width = 0, height = 0, channels = 0
  const idat = []
  while (pos < data.length) {
    const length = data.readUInt32BE(pos)
    const type = data.toString('ascii', pos + 4, pos + 8)
    const body = data.subarray(pos + 8, pos + 8 + length)
    pos += 12 + length
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      assert.equal(body[8], 8)
      assert.equal(body[12], 0)
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0
      assert(channels, 'Unsupported PNG color type ' + body[9])
    } else if (type === 'IDAT') idat.push(body)
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const out = Buffer.alloc(width * height * 4)
  let previous = Buffer.alloc(stride)
  let at = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[at++]
    const line = Buffer.from(raw.subarray(at, at + stride))
    at += stride
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? line[x - channels] : 0
      const b = previous[x]
      const c = x >= channels ? previous[x - channels] : 0
      let value = line[x]
      if (filter === 1) value = (value + a) & 255
      else if (filter === 2) value = (value + b) & 255
      else if (filter === 3) value = (value + ((a + b) >> 1)) & 255
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        value = (value + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255
      } else assert.equal(filter, 0)
      line[x] = value
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      const i = x * channels
      out[o] = line[i]
      out[o + 1] = line[i + 1]
      out[o + 2] = line[i + 2]
      out[o + 3] = channels === 4 ? line[i + 3] : 255
    }
    previous = line
  }
  return { width, height, data: out }
}

function share(actual, golden) {
  const a = decodePNG(actual), b = decodePNG(golden)
  assert.equal(a.width, b.width)
  assert.equal(a.height, b.height)
  let same = 0
  for (let i = 0; i < a.data.length; i += 4) {
    let worst = 0
    for (let j = 0; j < 4; j++) worst = Math.max(worst, Math.abs(a.data[i + j] - b.data[i + j]))
    if (worst <= 8) same++
  }
  return same / (a.width * a.height)
}

function capture(dist, out, seconds, view) {
  execFileSync(process.execPath, [resolve('test/reference/arm.mjs'), 'threeblood'], {
    stdio: 'inherit',
    timeout: 120000,
    env: {
      ...process.env,
      STRESS_DIST: dist,
      STRESS_MODE: 'capture',
      STRESS_OUT: out,
      STRESS_FREEZE: String(seconds),
      STRESS_VIEW: view,
      STRESS_THREADS: '2',
    },
  })
}

function build(root, app) {
  execFileSync(resolve('tools/web/build'), [app], { cwd: root, stdio: 'inherit' })
}

async function runPage(root, run, before) {
  const server = createServer(async (req, res) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    let pathname
    try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname) } catch { return res.writeHead(400).end() }
    const file = resolve(root, '.' + pathname)
    try {
      if (!file.startsWith(resolve(root) + sep)) throw Error()
      const data = await readFile(file)
      res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' :
        file.endsWith('.html') ? 'text/html' : file.endsWith('.json') ? 'application/json' : 'text/javascript')
      res.end(data)
    } catch {
      res.writeHead(404).end()
    }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  let chrome
  try {
    chrome = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'] })
    const page = await chrome.newPage()
    page.on('pageerror', error => console.error(error))
    page.on('console', message => { if (message.type() === 'error') console.error(message.text()) })
    await before?.(page)
    await page.goto('http://127.0.0.1:' + server.address().port + '/index.html?threads=2')
    await run(page)
  } finally {
    await chrome?.close()
    server.close()
  }
}

// The callback of a device loss runs in the worker, and no GPU work follows the loss.
async function losesDevice(work) {
  cpSync('test/threads', join(work, 'loss/app'), { recursive: true })
  build(join(work, 'loss'), 'app')
  await runPage(join(work, 'loss/dist'), async page => {
    await page.waitForFunction(() => window.__loss.frames.length > 5, null, { timeout: 60000 })
    const { before, widths, encoders } = await page.evaluate(async () => {
      const loss = window.__loss, wait = () => new Promise(done => setTimeout(done, 300))
      loss.device.destroy()
      await loss.device.lost
      const encoders = loss.encoders, before = loss.frames.at(-1)
      await wait()
      // The page has stopped. One more frame of the app shows what the callback counted.
      const count = loss.frames.length
      loss.worker.postMessage({ type: 'frame', time: performance.now() })
      await wait()
      return { before, widths: loss.frames.slice(count), encoders: loss.encoders - encoders }
    })
    assert.equal(before, 100)
    assert.deepEqual(widths, [101], 'the callback of the device loss runs once before the page stops')
    assert.equal(encoders, 0, 'GPU work after the device loss')
    console.log('the app in the worker sees the device loss once')
  }, page => page.addInitScript(() => {
    const loss = window.__loss = { frames: [], encoders: 0 }
    const requestDevice = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (...args) { return loss.device = await requestDevice.apply(this, args) }
    const createCommandEncoder = GPUDevice.prototype.createCommandEncoder
    GPUDevice.prototype.createCommandEncoder = function (...args) { loss.encoders++; return createCommandEncoder.apply(this, args) }
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        loss.worker = this
        this.addEventListener('message', ({ data }) => {
          if (data.type === 'frame') loss.frames.push(new Uint32Array(data.packet)[4])
        })
      }
    }
  }))
}

const work = mkdtempSync(join(tmpdir(), 'threads-'))
try {
  mkdirSync(join(work, 'loss'))
  await losesDevice(work)
  cpSync('examples/stress', join(work, 'app'), { recursive: true })
  build(work, 'app')
  const dist = join(work, 'dist')
  const shots = [
    ['crowd-t00', 0, 'orbit'],
    ['crowd-t10', 10, 'orbit'],
    ['crowd-t25', 25, 'orbit'],
    ['close-t10', 10, 'close'],
    ['close-t25', 25, 'close'],
  ]
  for (const [name, seconds, view] of shots) {
    const out = join(work, name + '.png')
    capture(dist, out, seconds, view)
    const matched = share(out, join('test/stress/golden', name + '.png'))
    console.log(name, (matched * 100).toFixed(2) + '%')
    assert(matched >= 0.99, name + ' differs from r188')
  }

  await runPage(dist, async page => {
    await page.waitForFunction(
      () => window.__threadStats?.drawn.length >= 300 || document.querySelector('p')?.textContent,
      null, { timeout: 120000 }
    )
    const result = await page.evaluate(() => ({
      error: document.querySelector('p').textContent,
      stats: window.__threadStats,
    }))
    assert.equal(result.error, '')
    const { drawn, requests } = result.stats
    assert(drawn.length >= 300, 'fewer than 300 drawn frames')
    const times = drawn.slice(0, 300)
    assert.equal(new Set(times).size, 300, 'drawn frame times are not all different')
    for (let i = 1; i < 300; i++) assert(times[i] > times[i - 1], 'drawn frame times are not increasing')
    for (let i = 0; i < 300; i++) assert.equal(requests[i], times[i], 'drawn frame did not use its request time')
    console.log('300 drawn frames have 300 different, increasing times')
  }, async page => {
    await page.addInitScript(() => {
      const stats = { drawn: [], requests: [], responses: [] }
      window.__threadStats = stats
      let inCallback = false, callbackDrew = false
      const raf = window.requestAnimationFrame
      window.requestAnimationFrame = function (callback) {
        return raf.call(window, function (time) {
          inCallback = true
          callbackDrew = false
          try {
            callback(time)
          } finally {
            inCallback = false
          }
          if (callbackDrew) stats.drawn.push(stats.responses[stats.drawn.length] ?? null)
        })
      }
      if (globalThis.GPUCommandEncoder) {
        const beginRenderPass = GPUCommandEncoder.prototype.beginRenderPass
        GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
          if (inCallback) callbackDrew = true
          return beginRenderPass.call(this, descriptor)
        }
      }
      const NativeWorker = window.Worker
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args)
          this.addEventListener('message', event => {
            if (event.data?.type === 'frame')
              stats.responses.push(stats.requests[stats.responses.length] ?? null)
          })
        }
        postMessage(message, ...rest) {
          if (message?.type === 'frame') stats.requests.push(message.time)
          return super.postMessage(message, ...rest)
        }
      }
    })
  })
} finally {
  rmSync(work, { recursive: true, force: true })
}
