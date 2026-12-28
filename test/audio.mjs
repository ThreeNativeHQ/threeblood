// Compares every audio member of PRD-006 part a with three r188 in a muted Chromium page:
// AudioContext, AudioListener, Audio, PositionalAudio and AudioAnalyser. The Blood program is a
// Wasm module talking through the command stream; the host module is host/web/gpu/audio.js. No sound
// card is needed: the browser launches with --mute-audio and the contexts render silently.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-audio-'))
const packDir = mkdtempSync(join(tmpdir(), 'threeblood-audio-web-'))
let server, browser, packServer
try {
  execFileSync('tools/runtime/build', ['test/audio', 'audio_test.root', join(temp, 'app.wasm')], { stdio: 'inherit' })
  copyFileSync('node_modules/three/build/three.module.js', join(temp, 'three.module.js'))
  copyFileSync('node_modules/three/build/three.core.js', join(temp, 'three.core.js'))
  copyFileSync('host/web/gpu/audio.js', join(temp, 'audio.js'))
  server = createServer((req, res) => {
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html>')
    const file = resolve(temp, '.' + req.url)
    if (!file.startsWith(resolve(temp) + sep)) return res.writeHead(404).end()
    try {
      const data = readFileSync(file)
      res.writeHead(200, { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' }).end(data)
    } catch (error) { console.error('serve', req.url, error.message); res.writeHead(404).end() }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] })
  const page = await browser.newPage()
  page.on('pageerror', error => console.error('pageerror:', error.message))
  page.on('console', message => { if (message.type() === 'error') console.error('console:', message.text()) })
  await page.goto('http://127.0.0.1:' + server.address().port + '/')
  const log = await page.evaluate(testPage)
  console.log(log.join('\n'))
  await browser.close()
  browser = undefined
  server.close()
  server = undefined

  // The shipped web host under Chromium's default autoplay policy: a sound queued at startup stays
  // silent while its context is suspended, then starts after a trusted pointer gesture.
  const appDir = join(packDir, 'app')
  mkdirSync(appDir, { recursive: true })
  writeFileSync(join(appDir, 'package.blood'), `Package {
    name: "audio_webapp"
    src: "."
    entry: "audio_webapp.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
  writeFileSync(join(appDir, 'main.blood'), `namespace audio_webapp
pub fn root() {}

pub struct Frame {
    width: u32,
    height: u32,
}
pub fn Frame.flush(mut frame: Frame, mut output: [u32]) -> u32 {
    three.gpu.flush(mut output, frame.width, frame.height, frame.width, frame.height)
}
pub struct App {
    renderer: Frame,
    audio: three.Object3D,
    analyser: three.AudioAnalyser,
}
priv fn samples() -> Vec<f32> {
    let samples: Vec<f32> = Vec.with_capacity<f32>(4800)
    let i: u64 = 0
    while i < 4800 {
        let phase = 2.0 * 3.141592653589793 * 440.0 * i.to_f64() / 48000.0
        samples.push(std.f64.sin(phase).to_f32())
        i += 1
    }
    samples
}
pub fn start(width: f64, height: f64) -> App {
    let listener = three.AudioListener.new()
    let audio = three.Audio.new(listener)
    let data = samples()
    let buffer = three.AudioBuffer.new(data.view_of(), 48000.0)
    audio.setBuffer(buffer)
    audio.setLoop(true)
    let analyser = three.AudioAnalyser.new(audio, 512u32)
    audio.play()
    App { renderer: Frame { width: width.to_u32(), height: height.to_u32() }, audio, analyser }
}
pub fn animate(mut app: App, time: f64) {
    let _ = app
    let _ = time
}
pub fn resize(mut app: App, width: f64, height: f64) {
    app.renderer.width = width.to_u32()
    app.renderer.height = height.to_u32()
}
`)
  execFileSync(resolve('tools/web/build'), [appDir], { cwd: packDir, stdio: 'inherit' })
  const dist = join(packDir, 'dist')
  packServer = createServer((req, res) => {
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html>')
    const file = resolve(dist, '.' + req.url)
    if (!file.startsWith(resolve(dist) + sep)) return res.writeHead(404).end()
    try {
      const data = readFileSync(file)
      const type = file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.html') ? 'text/html' :
        file.endsWith('.json') ? 'application/json' : 'text/javascript'
      res.writeHead(200, { 'Content-Type': type }).end(data)
    } catch { res.writeHead(404).end() }
  }).listen(0, '127.0.0.1')
  await once(packServer, 'listening')
  browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio'] })
  const packed = await browser.newPage()
  packed.on('pageerror', error => console.error('packed pageerror:', error.message))
  packed.on('console', message => { if (message.type() === 'error') console.error('packed console:', message.text()) })
  // Do not evaluate script in the page before the queued audio context is created: Playwright's
  // Runtime.evaluate grants user activation, which would hide the browser's autoplay policy.
  const ready = { context: null, analyser: null }
  let wake
  const loaded = new Promise(done => { wake = done })
  await packed.exposeBinding('__audioReady', (_source, kind) => {
    ready[kind] = true
    if (ready.context && ready.analyser) wake()
  })
  await packed.addInitScript(() => {
    window.__audio = { contexts: [], analysers: [] }
    const Native = window.AudioContext
    const createAnalyser = Native.prototype.createAnalyser
    Native.prototype.createAnalyser = function (...args) {
      const node = createAnalyser.apply(this, args)
      window.__audio.analysers.push(node)
      if (window.__audioReady) window.__audioReady('analyser')
      return node
    }
    window.AudioContext = class extends Native {
      constructor(...args) {
        super(...args)
        window.__audio.contexts.push(this)
        if (window.__audioReady) window.__audioReady('context')
      }
    }
  })
  await packed.goto('http://127.0.0.1:' + packServer.address().port + '/index.html')
  await Promise.race([loaded, new Promise((_, reject) => setTimeout(() => reject(Error('packaged host did not create audio nodes')), 60000))])
  const before = await packed.evaluate(() => {
    const context = window.__audio.contexts[0], analyser = window.__audio.analysers[0]
    const data = new Uint8Array(analyser.frequencyBinCount)
    analyser.getByteFrequencyData(data)
    return { error: document.querySelector('p')?.textContent ?? '', state: context.state, sum: data.reduce((a, b) => a + b, 0) }
  })
  assert.equal(before.error, '')
  assert.equal(before.state, 'suspended', 'headless Chromium default autoplay policy did not suspend the context')
  assert.equal(before.sum, 0, 'suspended context already produced analyser data')
  await packed.mouse.click(20, 20)
  await packed.waitForFunction(() => {
    const context = window.__audio.contexts[0]
    if (context.state !== 'running') return false
    const analyser = window.__audio.analysers[0]
    const data = new Uint8Array(analyser.frequencyBinCount)
    analyser.getByteFrequencyData(data)
    return data.some(value => value > 0)
  }, null, { timeout: 15000 })
  console.log('packaged host resumes queued playback from a trusted pointer gesture under the default autoplay policy')
} finally {
  await browser?.close()
  server?.close()
  packServer?.close()
  rmSync(temp, { recursive: true, force: true })
  rmSync(packDir, { recursive: true, force: true })
}

async function testPage() {
  const log = []
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const rawSleep = ms => new Promise(done => setTimeout(done, ms))
  let frameHook = () => {}
  const sleep = async ms => {
    while (ms > 0) {
      const slice = Math.min(ms, 16)
      await rawSleep(slice)
      ms -= slice
      frameHook()
    }
  }
  const THREE = await import('/three.module.js')
  const { audio: makeAudio } = await import('/audio.js')
  const module = await WebAssembly.compile(await (await fetch('/app.wasm')).arrayBuffer())
  check(WebAssembly.Module.imports(module).length === 0, 'audio Wasm has imports')
  const { exports: e } = await WebAssembly.instantiate(module)
  e.__wasm_call_ctors()
  const app = e.setup()

  // ---------- tracing helpers shared by the r188 side ----------
  const number = (t, v) => { check(typeof v === 'number' && Number.isFinite(v), 'bad number ' + v); t.push(v) }
  const flag = (t, v) => t.push(v ? 1 : 0)
  const text = (t, s) => { t.push(s.length); for (let i = 0; i < s.length; i++) t.push(s.charCodeAt(i)) }
  const optional = (t, v) => number(t, v === undefined ? -1 : v)
  const nodeIs = (t, v, expected) => flag(t, v === expected)
  const nodeNone = (t, v) => flag(t, v === null || v === undefined)
  const sumBytes = data => { let sum = 0; for (const v of data) sum += v; return sum }

  // ---------- browser instrumentation ----------
  let label = ''
  const tracked = {
    contexts: { blood: [], ref: [] },
    panners: { blood: [], ref: [] },
    gains: { blood: [], ref: [] },
    sources: { blood: [], ref: [] },
    analysers: { blood: [], ref: [] },
  }
  const OriginalAudioContext = window.AudioContext
  window.AudioContext = class extends OriginalAudioContext {
    constructor(options) {
      super({ sampleRate: 48000, ...(options ?? {}) })
      if (label) tracked.contexts[label].push(this)
    }
  }
  const proto = OriginalAudioContext.prototype
  const labelOf = context => tracked.contexts.blood.includes(context) ? 'blood' : tracked.contexts.ref.includes(context) ? 'ref' : ''
  for (const method of ['createPanner', 'createGain', 'createAnalyser']) {
    const original = proto[method]
    const key = method === 'createPanner' ? 'panners' : method === 'createGain' ? 'gains' : 'analysers'
    proto[method] = function (...args) {
      const node = original.apply(this, args)
      const which = labelOf(this)
      if (which) tracked[key][which].push(node)
      return node
    }
  }
  const originalCreateSource = proto.createBufferSource
  proto.createBufferSource = function (...args) {
    const node = originalCreateSource.apply(this, args)
    const which = labelOf(this)
    if (which) {
      const rec = { node, starts: [], stops: [] }
      const start = node.start
      node.start = function (...a) { rec.starts.push(a); return start.apply(this, a) }
      const stop = node.stop
      node.stop = function (...a) { rec.stops.push(a); return stop.apply(this, a) }
      tracked.sources[which].push(rec)
    }
    return node
  }

  let fakeNow = 1000
  Object.defineProperty(window.performance, 'now', { value: () => fakeNow, configurable: true })
  let time = 1000

  // ---------- Blood host transport ----------
  const flushPtr = e.blood_alloc(64 * 4, 16)
  const f64InPtr = e.blood_alloc(64 * 8, 8)
  const u32InPtr = e.blood_alloc(4096 * 4, 16)
  const outPtr = e.blood_alloc(200000 * 8, 8)
  const outCap = 200000
  const pending = []
  const push = (kind, payload) => pending.push([kind, payload])
  const sound = makeAudio(push)

  function flushHost() {
    const n = Number(e.flush(flushPtr, 64))
    if (!n) return
    const memory = e.memory.buffer
    const header = Array.from(new Uint32Array(memory, flushPtr, n))
    const commandAt = (header[10] + header[11] * 2 ** 32) >>> 2
    const commandCount = header[12]
    if (!commandCount) return
    const words = new Uint32Array(memory)
    const floats = new Float32Array(memory)
    let at = commandAt
    const end = commandAt + commandCount
    label = 'blood'
    try {
      while (at < end) {
        const head = words[at], code = head & 255, next = at + (head >>> 8)
        if (code < 40 || code > 64 || next <= at) throw Error('bad audio command ' + code)
        sound.run(code, words, floats, at + 1)
        at = next
      }
    } finally { label = '' }
  }

  function deliverHost() {
    if (!pending.length) return
    const records = pending.splice(0)
    let total = 2
    for (const [, payload] of records) total += 2 + payload.length
    const words = new Uint32Array(total)
    words[0] = 0x4e494254
    words[1] = total
    let at = 2
    for (const [kind, payload] of records) {
      words[at++] = kind
      words[at++] = payload.length + 2
      for (const value of payload) words[at++] = value
    }
    new Uint32Array(e.memory.buffer, u32InPtr, total).set(words)
    e.deliver(u32InPtr, total)
  }

  function bloodStep(op, values = []) {
    // The host samples registered analysers before delivering the next frame input.
    sound.sample()
    // Keep the r188 reference analysers on the same per-frame sampling cadence.
    for (const node of tracked.analysers.ref) node.getByteFrequencyData(new Uint8Array(node.frequencyBinCount))
    deliverHost()
    fakeNow = time
    const input = [op, time, ...values]
    new Float64Array(e.memory.buffer, f64InPtr, input.length).set(input)
    const length = Number(e.step(app, f64InPtr, input.length, outPtr, outCap))
    const trace = Array.from(new Float64Array(e.memory.buffer, outPtr, length))
    flushHost()
    return trace
  }

  // ---------- r188 reference ----------
  label = 'ref'
  const R = {}
  R.listener = new THREE.AudioListener()
  R.audio = new THREE.Audio(R.listener)
  R.positional = new THREE.PositionalAudio(R.listener)
  R.nodeAudio = new THREE.Audio(R.listener)
  R.autoAudio = new THREE.Audio(R.listener)
  R.filter1 = R.listener.context.createBiquadFilter()
  R.filter1.type = 'lowpass'
  R.filter1.frequency.value = 300
  R.filter1.Q.value = 1
  R.filter2 = R.listener.context.createBiquadFilter()
  R.filter2.type = 'highpass'
  R.filter2.frequency.value = 800
  R.filter2.Q.value = 1
  const samples = new Float32Array(24000)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(2 * Math.PI * 440 * i / 48000)
  R.buffer = R.listener.context.createBuffer(1, 24000, 48000)
  R.buffer.copyToChannel(samples, 0)
  R.analyser = new THREE.AudioAnalyser(R.audio)
  R.smallAnalyser = new THREE.AudioAnalyser(R.audio, 512)
  R.audio.setBuffer(R.buffer)
  R.positional.setBuffer(R.buffer)
  label = ''
  flushHost()
  fakeNow = time

  for (const which of ['blood', 'ref']) {
    check(tracked.contexts[which].length === 1, which + ' context count ' + tracked.contexts[which].length)
    const context = tracked.contexts[which][0]
    if (context.state !== 'running') await context.resume()
    check(context.sampleRate === 48000, which + ' sample rate ' + context.sampleRate)
  }
  check(tracked.gains.blood.length === 6 && tracked.gains.ref.length === 5, 'gain node counts')
  check(tracked.panners.blood.length === 1 && tracked.panners.ref.length === 1, 'panner node counts')
  check(tracked.analysers.blood.length === 2 && tracked.analysers.ref.length === 2, 'analyser node counts')
  frameHook = () => {
    if (!tracked.analysers.blood.length) return
    const before = pending.length
    sound.sample()
    pending.splice(before)
    for (const node of tracked.analysers.ref) node.getByteFrequencyData(new Uint8Array(node.frequencyBinCount))
  }

  function refOp(op, values = []) {
    fakeNow = time
    const t = []
    const listener = R.listener, audio = R.audio, positional = R.positional, node = R.nodeAudio
    const analyser = R.analyser
    label = 'ref'
    try {
      if (op === 0) {
        flag(t, listener.context === THREE.AudioContext.getContext())
        nodeNone(t, listener.filter)
        flag(t, listener.gain === listener.getInput())
        number(t, listener.getMasterVolume())
        number(t, listener.timeDelta)
        flag(t, node.listener === listener)
        flag(t, node.context === listener.context)
        flag(t, node.gain === node.getOutput())
        flag(t, node.autoplay)
        flag(t, node.buffer === null)
        text(t, node.sourceType)
        flag(t, node.hasPlaybackControl)
        flag(t, node.isPlaying)
        flag(t, node.source === null)
        number(t, node.getVolume())
        number(t, node.detune)
        number(t, node.getDetune())
        flag(t, node.loop)
        flag(t, node.getLoop())
        number(t, node.loopStart)
        number(t, node.loopEnd)
        number(t, node.offset)
        optional(t, node.duration)
        number(t, node.playbackRate)
        number(t, node.getPlaybackRate())
        number(t, node.getFilters().length)
        number(t, node.filters.length)
        nodeNone(t, node.getFilter())
        flag(t, positional.panner === positional.getOutput())
        flag(t, positional.panner !== positional.gain)
        number(t, positional.getRefDistance())
        number(t, positional.getMaxDistance())
        number(t, positional.getRolloffFactor())
        text(t, positional.getDistanceModel())
        flag(t, analyser.analyser !== audio.getOutput())
        const data = analyser.data
        number(t, data.length)
        number(t, sumBytes(data))
        number(t, R.smallAnalyser.data.length)
        flag(t, THREE.AudioContext.getContext() === THREE.AudioContext.getContext())
        flag(t, audio.buffer === R.buffer)
        text(t, audio.sourceType)
        flag(t, audio.listener === listener)
        flag(t, audio.context === listener.context)
        flag(t, audio.gain === audio.getOutput())
      } else if (op === 1) {
        audio.setVolume(0.25)
        listener.setMasterVolume(0.5)
      } else if (op === 2) {
        number(t, audio.getVolume())
        number(t, listener.getMasterVolume())
      } else if (op === 3) {
        audio.detune = 1200
        audio.playbackRate = 1.5
        audio.loop = true
        audio.loopStart = 0.05
        audio.loopEnd = 0.30
        audio.offset = 0.02
        audio.duration = 0.15
      } else if (op === 4) {
        number(t, audio.detune)
        number(t, audio.getDetune())
        number(t, audio.playbackRate)
        number(t, audio.getPlaybackRate())
        flag(t, audio.loop)
        flag(t, audio.getLoop())
        number(t, audio.loopStart)
        number(t, audio.loopEnd)
        number(t, audio.offset)
        optional(t, audio.duration)
        flag(t, audio.autoplay)
        text(t, audio.sourceType)
        flag(t, audio.isPlaying)
      } else if (op === 5) {
        audio.setDetune(0)
        audio.setPlaybackRate(1)
        audio.setLoop(false)
        audio.setLoopStart(0)
        audio.setLoopEnd(0)
        audio.offset = 0
        audio.duration = undefined
      } else if (op === 6) {
        const f1 = R.filter1, f2 = R.filter2
        audio.setFilters([f1, f2])
        const list = audio.getFilters()
        number(t, list.length)
        flag(t, list.length === 2 && list[0] === f1 && list[1] === f2)
        nodeIs(t, audio.getFilter(), f1)
        number(t, audio.filters.length)
        audio.setFilters()
        number(t, audio.getFilters().length)
        audio.setFilter(f1)
        nodeIs(t, audio.getFilter(), f1)
        audio.setFilter()
        nodeNone(t, audio.getFilter())
        audio.filters = [f2]
        number(t, audio.filters.length)
        nodeIs(t, audio.getFilter(), f2)
        audio.setFilters()
        number(t, audio.getFilters().length)
      } else if (op === 7) {
        positional.setRefDistance(2.5)
        positional.setMaxDistance(200)
        positional.setRolloffFactor(1.25)
        positional.setDistanceModel('exponential')
        positional.setDirectionalCone(60, 120, 0.25)
        number(t, positional.getRefDistance())
        number(t, positional.getMaxDistance())
        number(t, positional.getRolloffFactor())
        text(t, positional.getDistanceModel())
      } else if (op === 8) {
        const f1 = R.filter1, f2 = R.filter2
        listener.setFilter(f1)
        nodeIs(t, listener.getFilter(), f1)
        nodeIs(t, listener.filter, f1)
        listener.setFilter(f2)
        nodeIs(t, listener.getFilter(), f2)
        listener.removeFilter()
        nodeNone(t, listener.getFilter())
        nodeNone(t, listener.filter)
      } else if (op === 9) {
        node.setNodeSource(R.filter1)
        nodeIs(t, node.source, R.filter1)
        text(t, node.sourceType)
        flag(t, node.hasPlaybackControl)
        flag(t, node.isPlaying)
        flag(t, node.loop)
        flag(t, node.getLoop())
        node.setLoop(true)
        flag(t, node.loop)
        node.play()
        flag(t, node.isPlaying)
        node.setPlaybackRate(2)
        number(t, node.getPlaybackRate())
        node.setDetune(300)
        number(t, node.getDetune())
        node.disconnect()
        node.connect()
        nodeIs(t, node.source, R.filter1)
      } else if (op === 10) {
        const auto = R.autoAudio
        auto.autoplay = true
        flag(t, auto.autoplay)
        auto.setBuffer(R.buffer)
        flag(t, auto.isPlaying)
        flag(t, auto.source !== null)
        text(t, auto.sourceType)
        auto.stop()
        flag(t, auto.isPlaying)
        flag(t, auto.source !== null)
      } else if (op === 11) {
        const delay = values[0]
        if (delay > 0) audio.play(delay); else audio.play()
        flag(t, audio.isPlaying)
        flag(t, audio.source !== null)
        text(t, audio.sourceType)
      } else if (op === 12) {
        audio.pause()
        flag(t, audio.isPlaying)
        flag(t, audio.source !== null)
        text(t, audio.sourceType)
      } else if (op === 13) {
        const delay = values[0]
        if (delay > 0) audio.stop(delay); else audio.stop()
        flag(t, audio.isPlaying)
        flag(t, audio.source !== null)
        text(t, audio.sourceType)
      } else if (op === 14) {
        audio.onEnded()
        flag(t, audio.isPlaying)
        flag(t, audio.source !== null)
        text(t, audio.sourceType)
      } else if (op === 15) {
        flag(t, audio.isPlaying)
        flag(t, audio.source !== null)
        text(t, audio.sourceType)
        flag(t, audio.hasPlaybackControl)
        number(t, audio.getVolume())
        number(t, audio.getPlaybackRate())
        number(t, audio.getDetune())
        flag(t, audio.getLoop())
        flag(t, audio.loop)
        number(t, audio.loopStart)
        number(t, audio.loopEnd)
        number(t, audio.offset)
        optional(t, audio.duration)
        nodeNone(t, audio.getFilter())
        number(t, audio.getFilters().length)
      } else if (op === 16) {
        audio.setPlaybackRate(values[0])
        audio.setDetune(values[1])
        number(t, audio.getPlaybackRate())
        number(t, audio.getDetune())
      } else if (op === 17) {
        audio.setLoop(values[0] !== 0)
        flag(t, audio.getLoop())
        flag(t, audio.loop)
      } else if (op === 18) {
        audio.connect()
        flag(t, audio.isPlaying)
        flag(t, audio.source !== null)
      } else if (op === 19) {
        audio.disconnect()
        flag(t, audio.isPlaying)
        flag(t, audio.source !== null)
      } else if (op === 20) {
        const data = analyser.getFrequencyData()
        number(t, data.length)
        for (let i = 0; i < data.length; i++) number(t, data[i])
        number(t, analyser.getAverageFrequency())
        const live = analyser.data
        number(t, live.length)
        number(t, sumBytes(live))
      } else if (op === 21) {
        const original = THREE.AudioContext.getContext()
        const same = original === THREE.AudioContext.getContext()
        const fresh = new window.AudioContext()
        THREE.AudioContext.setContext(fresh)
        const changed = THREE.AudioContext.getContext() === fresh
        THREE.AudioContext.setContext(original)
        const restored = THREE.AudioContext.getContext() === original
        flag(t, same)
        flag(t, changed)
        flag(t, restored)
      } else if (op === 22) {
        listener.position.set(values[0], values[1], values[2])
        listener.rotation.set(values[3], values[4], values[5])
        listener.updateMatrixWorld()
        number(t, listener.timeDelta)
      } else if (op === 23) {
        positional.position.set(values[0], values[1], values[2])
        positional.rotation.set(values[3], values[4], values[5])
        positional.updateMatrixWorld()
        flag(t, positional.isPlaying)
      } else if (op === 24) {
        positional.setLoop(true)
        positional.play()
        flag(t, positional.isPlaying)
        flag(t, positional.source !== null)
        text(t, positional.sourceType)
      } else if (op === 25) {
        positional.pause()
        flag(t, positional.isPlaying)
        flag(t, positional.source !== null)
      } else if (op === 26) {
        positional.stop()
        flag(t, positional.isPlaying)
        flag(t, positional.source !== null)
      } else if (op === 27) {
        const data = R.smallAnalyser.getFrequencyData()
        number(t, data.length)
        number(t, sumBytes(data))
        flag(t, R.smallAnalyser.analyser !== audio.getOutput())
      } else if (op === 28) {
        audio.setLoop(true)
        audio.setLoopStart(0.05)
        audio.setLoopEnd(0.30)
        audio.offset = 0
        audio.duration = undefined
        audio.setPlaybackRate(1)
        audio.setDetune(0)
        flag(t, audio.getLoop())
        number(t, audio.loopStart)
        number(t, audio.loopEnd)
        number(t, audio.offset)
        optional(t, audio.duration)
        number(t, audio.getPlaybackRate())
        number(t, audio.getDetune())
      } else if (op === 29) {
        audio.setLoop(false)
        audio.setLoopStart(0)
        audio.setLoopEnd(0)
        audio.offset = 0.1
        audio.duration = 0.12
        audio.setPlaybackRate(1)
        audio.setDetune(0)
        flag(t, audio.getLoop())
        number(t, audio.loopStart)
        number(t, audio.loopEnd)
        number(t, audio.offset)
        optional(t, audio.duration)
        number(t, audio.getPlaybackRate())
        number(t, audio.getDetune())
      } else if (op === 30) {
        audio.setLoop(false)
        audio.setLoopStart(0)
        audio.setLoopEnd(0)
        audio.offset = 0
        audio.duration = undefined
        audio.setPlaybackRate(1)
        audio.setDetune(0)
        flag(t, audio.getLoop())
        number(t, audio.loopStart)
        number(t, audio.loopEnd)
        number(t, audio.offset)
        optional(t, audio.duration)
        number(t, audio.getPlaybackRate())
        number(t, audio.getDetune())
      } else if (op === 33) {
        const types = () => {
          flag(t, !!listener.isObject3D)
          flag(t, !!listener.isCamera)
          flag(t, !!listener.isArrayCamera)
          flag(t, !!listener.isOrthographicCamera)
          text(t, listener.type)
          flag(t, !!audio.isObject3D)
          flag(t, !!audio.isCamera)
          flag(t, !!audio.isArrayCamera)
          flag(t, !!audio.isOrthographicCamera)
          text(t, audio.type)
        }
        const array = new THREE.ArrayCamera()
        const cube = new THREE.CubeCamera(0.1, 10, null)
        const ortho = new THREE.OrthographicCamera()
        types()
        for (const camera of [array, cube, ortho]) {
          flag(t, !!camera.isObject3D)
          flag(t, !!camera.isCamera)
          flag(t, !!camera.isArrayCamera)
          flag(t, !!camera.isOrthographicCamera)
        }
        const kept = new THREE.OrthographicCamera()
        new THREE.Audio(listener)
        flag(t, !!kept.isObject3D)
        flag(t, !!kept.isCamera)
        flag(t, !!kept.isOrthographicCamera)
        types()
      } else throw Error('unknown op ' + op)
    } finally { label = '' }
    return t
  }

  function compare(name, a, b, tol = 1e-9) {
    if (a.length !== b.length) throw Error(`${name}: length blood=${a.length} ref=${b.length}`)
    for (let i = 0; i < a.length; i++) {
      const diff = Math.abs(a[i] - b[i])
      if (!(diff <= tol * (1 + Math.abs(b[i])))) throw Error(`${name}[${i}]: blood=${a[i]} ref=${b[i]} (diff ${diff})`)
    }
  }
  function compareWithAbs(name, a, b, tol, abs) {
    if (a.length !== b.length) throw Error(`${name}: length blood=${a.length} ref=${b.length}`)
    let worst = 0
    for (let i = 0; i < a.length; i++) {
      const diff = Math.abs(a[i] - b[i])
      worst = Math.max(worst, diff)
      if (!(diff <= abs + tol * Math.abs(b[i]))) throw Error(`${name}[${i}]: blood=${a[i]} ref=${b[i]} (diff ${diff})`)
    }
    return worst
  }
  function both(op, values = [], tol = 1e-9) {
    const a = bloodStep(op, values)
    const b = refOp(op, values)
    compare('op ' + op, a, b, tol)
    return a
  }
  function compareNativePanner() {
    const a = tracked.panners.blood[0], b = tracked.panners.ref[0]
    for (const key of ['refDistance', 'maxDistance', 'rolloffFactor', 'coneInnerAngle', 'coneOuterAngle', 'coneOuterGain']) {
      check(Math.abs(a[key] - b[key]) < 1e-4, `panner ${key}: blood=${a[key]} ref=${b[key]}`)
    }
    check(a.distanceModel === b.distanceModel, `panner distanceModel: blood=${a.distanceModel} ref=${b.distanceModel}`)
  }
  function compareNativePosition() {
    const ca = tracked.contexts.blood[0], cb = tracked.contexts.ref[0]
    const la = ca.listener, lb = cb.listener
    for (const key of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']) {
      const diff = Math.abs(la[key].value - lb[key].value)
      check(diff < 2e-3, `listener ${key}: blood=${la[key].value} ref=${lb[key].value}`)
    }
    const pa = tracked.panners.blood[0], pb = tracked.panners.ref[0]
    for (const key of ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ']) {
      const diff = Math.abs(pa[key].value - pb[key].value)
      check(diff < 2e-3, `panner ${key}: blood=${pa[key].value} ref=${pb[key].value}`)
    }
  }
  function sourceArgs(side, index) { return tracked.sources[side][index] }

  // ---------- defaults and field properties ----------
  both(0)
  log.push('defaults match r188')
  both(1)
  await sleep(250)
  compareWithAbs('volumes', bloodStep(2), refOp(2), 1e-3, 1e-3)
  const gainA = tracked.gains.blood[0].gain.value, gainB = tracked.gains.ref[0].gain.value
  const volA = tracked.gains.blood[1].gain.value, volB = tracked.gains.ref[1].gain.value
  check(Math.abs(gainA - 0.5) < 2e-3 && Math.abs(gainB - 0.5) < 2e-3, `master gain ${gainA} ${gainB}`)
  check(Math.abs(volA - 0.25) < 2e-3 && Math.abs(volB - 0.25) < 2e-3, `audio gain ${volA} ${volB}`)
  log.push('gain and listener master volume match r188')
  both(3)
  both(4)
  both(5)
  both(6)
  both(7)
  await sleep(20)
  compareNativePanner()
  both(8)
  both(9)
  both(10)
  await sleep(30)
  const autoA = sourceArgs('blood', tracked.sources.blood.length - 1), autoB = sourceArgs('ref', tracked.sources.ref.length - 1)
  check(autoA.node.loop === autoB.node.loop && autoA.starts.length === 1 && autoB.starts.length === 1, 'autoplay source')
  log.push('listener, audio properties, filters and node source match r188')
  both(21)
  log.push('AudioContext getContext, new and setContext match r188')

  // ---------- listener and positional transforms ----------
  time = 1050
  let aTransform = both(22, [1, 2, 3, 0.2, 0.3, 0.4])
  await sleep(200)
  compareNativePosition()
  time = 1100
  both(22, [-2, 1, 0.5, -0.2, 0.5, -0.3])
  await sleep(200)
  compareNativePosition()
  both(24)
  await sleep(120)
  time = 1150
  both(22, [0, 0, 0, 0, 0, 0])
  both(23, [3, 1, -2, -0.3, 0.6, 0.2])
  await sleep(200)
  compareNativePosition()
  time = 1200
  both(22, [0, 0, 0, 0, 0, 0])
  both(23, [4, 2, 1, 0.4, -0.2, 0.5])
  await sleep(200)
  compareNativePosition()
  both(25)
  await sleep(60)
  time = 1250
  both(22, [0, 0, 0, 0, 0, 0])
  both(23, [-1, -2, -3, 0, 0, 0])
  await sleep(200)
  compareNativePosition()
  both(26)
  log.push('listener timeDelta, listener position and positional panner position match r188')

  // ---------- main audio play, pause, resume, stop ----------
  time = 1300
  both(11, [0])
  await sleep(180)
  const firstA = tracked.sources.blood.at(-1), firstB = tracked.sources.ref.at(-1)
  check(firstA.starts.length === 1 && firstB.starts.length === 1, 'first play start')
  check(Math.abs(firstA.starts[0][1] - 0) < 1e-6 && Math.abs(firstB.starts[0][1] - 0) < 1e-6, 'first play offset')
  check(firstA.starts[0][2] === firstB.starts[0][2], 'first play duration arg')
  both(12)
  await sleep(60)
  const beforeResumeA = tracked.sources.blood.length, beforeResumeB = tracked.sources.ref.length
  both(11, [0])
  await sleep(40)
  check(tracked.sources.blood.length === beforeResumeA + 1 && tracked.sources.ref.length === beforeResumeB + 1, 'resume source')
  const resumeA = tracked.sources.blood.at(-1), resumeB = tracked.sources.ref.at(-1)
  const offA = resumeA.starts[0][1], offB = resumeB.starts[0][1]
  check(offA > 0.08 && offB > 0.08 && Math.abs(offA - offB) < 0.05, `resume offset blood=${offA} ref=${offB}`)
  both(13, [0])
  await sleep(40)
  const ctxA = tracked.contexts.blood[0], ctxB = tracked.contexts.ref[0]
  const beforeDelayA = ctxA.currentTime, beforeDelayB = ctxB.currentTime
  both(11, [0.05])
  const delayedA = tracked.sources.blood.at(-1), delayedB = tracked.sources.ref.at(-1)
  check(delayedA.starts.length === 1 && delayedB.starts.length === 1, 'delayed play')
  const delayA = delayedA.starts[0][0] - beforeDelayA
  const delayB = delayedB.starts[0][0] - beforeDelayB
  check(delayA > 0.04 && delayA < 0.12 && delayB > 0.04 && delayB < 0.12 && Math.abs(delayA - delayB) < 0.05, `play delay blood=${delayA} ref=${delayB}`)
  await sleep(60)
  both(13, [0.05])
  await sleep(60)
  check(delayedA.stops.length === 1 && delayedB.stops.length === 1, 'delayed stop')
  both(13, [0])
  log.push('play, pause, resume, stop and their optional delays match r188')

  // ---------- loop, duration, offset, playbackRate, detune ----------
  both(28)
  both(11, [0])
  await sleep(40)
  const loopA = tracked.sources.blood.at(-1), loopB = tracked.sources.ref.at(-1)
  check(loopA.node.loop === true && loopB.node.loop === true, 'loop flag on source')
  check(Math.abs(loopA.node.loopStart - 0.05) < 1e-6 && Math.abs(loopB.node.loopStart - 0.05) < 1e-6, 'loopStart on source')
  check(Math.abs(loopA.node.loopEnd - 0.30) < 1e-6 && Math.abs(loopB.node.loopEnd - 0.30) < 1e-6, 'loopEnd on source')
  await sleep(560)
  const looping = both(15)
  check(looping[0] === 1, 'looped audio stopped early')
  both(17, [0])
  await sleep(700)
  const endedLoop = both(15)
  check(endedLoop[0] === 0, 'unlooped audio did not end')
  both(13, [0])
  await sleep(40)

  both(29)
  both(11, [0])
  await sleep(40)
  const durA = tracked.sources.blood.at(-1), durB = tracked.sources.ref.at(-1)
  check(durA.starts.length === 1 && durB.starts.length === 1, 'duration play')
  check(Math.abs(durA.starts[0][1] - 0.1) < 1e-6 && Math.abs(durB.starts[0][1] - 0.1) < 1e-6, 'offset start arg')
  check(Math.abs(durA.starts[0][2] - 0.12) < 1e-6 && Math.abs(durB.starts[0][2] - 0.12) < 1e-6, 'duration start arg')
  await sleep(300)
  const endedDuration = both(15)
  check(endedDuration[0] === 0, 'duration audio did not end')
  both(13, [0])
  await sleep(30)

  both(30)
  both(11, [0])
  await sleep(50)
  const rateA = tracked.sources.blood.at(-1), rateB = tracked.sources.ref.at(-1)
  both(16, [2, 400])
  await sleep(150)
  check(Math.abs(rateA.node.playbackRate.value - 2) < 0.05 && Math.abs(rateB.node.playbackRate.value - 2) < 0.05, `playbackRate param ${rateA.node.playbackRate.value} ${rateB.node.playbackRate.value}`)
  check(Math.abs(rateA.node.detune.value - 400) < 10 && Math.abs(rateB.node.detune.value - 400) < 10, `detune param ${rateA.node.detune.value} ${rateB.node.detune.value}`)
  both(13, [0])
  await sleep(30)
  both(30)
  both(11, [0])
  await sleep(100)
  both(14)
  both(13, [0])
  log.push('loop, offset, duration, playbackRate and detune match r188')
  await sleep(120)

  // ---------- AudioAnalyser frequency bins, connect and disconnect ----------
  both(28)
  both(11, [0])
  await sleep(450)
  const binsBlood = bloodStep(20)
  const binsRef = refOp(20)
  check(binsBlood.length === binsRef.length, 'analyser trace length')
  const nBins = binsBlood[0]
  const avgIndex = 1 + nBins
  check(nBins === 1024 && binsRef[0] === 1024, 'analyser bin count')
  let maxBinDiff = 0, totalDiff = 0, peakBlood = 0, peakRef = 0
  for (let i = 0; i < nBins; i++) {
    const a = binsBlood[1 + i], b = binsRef[1 + i]
    const d = Math.abs(a - b)
    maxBinDiff = Math.max(maxBinDiff, d)
    totalDiff += d
    if (a > binsBlood[1 + peakBlood]) peakBlood = i
    if (b > binsRef[1 + peakRef]) peakRef = i
  }
  const meanBinDiff = totalDiff / nBins
  check(peakBlood === peakRef, `analyser peak bin blood=${peakBlood} ref=${peakRef}`)
  check(Math.abs(peakBlood - 19) <= 1, 'analyser peak is not 440 Hz')
  check(meanBinDiff < 6, `analyser mean bin diff ${meanBinDiff}`)
  check(Math.abs(binsBlood[avgIndex] - binsRef[avgIndex]) < 6, `average frequency blood=${binsBlood[avgIndex]} ref=${binsRef[avgIndex]}`)
  check(binsBlood[avgIndex] > 0.5, `analyser saw silence blood avg=${binsBlood[avgIndex]} ref avg=${binsRef[avgIndex]}`)
  check(binsBlood[avgIndex + 1] === 1024 && binsRef[avgIndex + 1] === 1024, 'analyser data length')
  log.push(`analyser bins match r188 (peak ${peakBlood}, mean diff ${meanBinDiff.toFixed(2)}, max ${maxBinDiff})`)
  const smallA = bloodStep(27), smallB = refOp(27)
  check(smallA[0] === 256 && smallB[0] === 256, 'small analyser bin count')
  check(Math.abs(smallA[1] - smallB[1]) < 256 * 8, `small analyser sum blood=${smallA[1]} ref=${smallB[1]}`)
  check(smallA[2] === 1 && smallB[2] === 1, 'analyser node identity')

  both(19)
  await sleep(1500)
  const muteA = bloodStep(20), muteB = refOp(20)
  check(muteA[avgIndex] < 3 && muteB[avgIndex] < 3, `disconnected analyser was not silent ${muteA[avgIndex]} ${muteB[avgIndex]}`)
  both(18)
  await sleep(450)
  const backA = bloodStep(20), backB = refOp(20)
  check(Math.abs(backA[avgIndex] - backB[avgIndex]) < 8 && backA[avgIndex] > 0.5, `reconnected analyser blood=${backA[avgIndex]} ref=${backB[avgIndex]}`)
  both(13, [0])
  log.push('connect, disconnect and the analyser reflect the audio graph')

  // ---------- disposal and replay release host records ----------
  await sleep(30)
  const base = sound.live()
  const playedTrace = bloodStep(31)
  check(playedTrace[0] === 1, 'disposable audio did not start')
  const played = tracked.sources.blood.at(-1)
  const withSource = sound.live()
  check(withSource.nodes === base.nodes + 1 && withSource.audios === base.audios, `disposable play nodes=${withSource.nodes} base=${base.nodes}`)
  bloodStep(32)
  const disposed = sound.live()
  check(disposed.nodes === base.nodes - 1, `disposed nodes=${disposed.nodes} base=${base.nodes}`)
  check(disposed.audios === base.audios - 1, `disposed audios=${disposed.audios} base=${base.audios}`)
  check(played.stops.length >= 1, 'disposed looping source was not stopped')
  const replayBefore = sound.live().nodes
  bloodStep(11, [0])
  const afterFirstPlay = sound.live().nodes
  bloodStep(13, [0])
  bloodStep(11, [0])
  const afterReplay = sound.live().nodes
  check(afterFirstPlay === replayBefore + 1 && afterReplay === replayBefore + 1, `replay leaked sources before=${replayBefore} first=${afterFirstPlay} replay=${afterReplay}`)
  bloodStep(13, [0])
  log.push('disposal stops looping sources, disconnects and releases host records; replay retires old sources')
  await sleep(30)

  // ---------- camera/audio type bits and repeated load/unload resource counts ----------
  both(33)
  log.push('camera disposal and audio type checks stay separate')
  const cycleBase = sound.live()
  for (let round = 0; round < 3; round++) {
    const started = bloodStep(34)
    check(started[0] === 1 && started[1] === 1024, `cycle load trace ${started}`)
    const loaded = sound.live()
    check(loaded.audios === cycleBase.audios + 1 && loaded.buffers === cycleBase.buffers + 1 && loaded.analysers === cycleBase.analysers + 1 && loaded.nodes === cycleBase.nodes + 3, `cycle load counts ${JSON.stringify(loaded)} base ${JSON.stringify(cycleBase)}`)
    if (round % 2 === 0) {
      const released = bloodStep(35)
      check(released[0] === 1, 'cycle buffer release failed')
      const held = sound.live()
      check(held.buffers === cycleBase.buffers + 1, `buffer released while audio still owns it ${JSON.stringify(held)}`)
      const disposed = bloodStep(36)
      check(disposed[0] === 1 && disposed[1] === 0, `cycle audio dispose trace ${disposed}`)
    } else {
      const disposed = bloodStep(36)
      check(disposed[0] === 1 && disposed[1] === 0, `cycle audio dispose trace ${disposed}`)
      const held = sound.live()
      check(held.buffers === cycleBase.buffers + 1 && held.audios === cycleBase.audios && held.analysers === cycleBase.analysers, `audio dispose freed a live buffer or left an analyser ${JSON.stringify(held)}`)
      const released = bloodStep(35)
      check(released[0] === 1, 'cycle buffer release failed')
    }
    const back = sound.live()
    check(JSON.stringify(back) === JSON.stringify(cycleBase), `cycle counts ${JSON.stringify(back)} base ${JSON.stringify(cycleBase)}`)
  }
  log.push('repeated load and unload cycles release buffers and analyser records to baseline')
  await sleep(30)

  // ---------- a listener goes before its sounds ----------
  const gone = bloodStep(37)
  check(gone[0] === 1 && gone[1] === 0, `sound of a disposed listener ${gone}`)
  const orphan = sound.live()
  check(tracked.sources.blood.at(-1).stops.length >= 1, 'the sound of a disposed listener still plays')
  check(orphan.listeners === cycleBase.listeners && orphan.audios === cycleBase.audios + 1 && orphan.nodes === cycleBase.nodes + 2, `disposed listener ${JSON.stringify(orphan)}`)
  bloodStep(38)
  check(JSON.stringify(sound.live()) === JSON.stringify(cycleBase), `the sound of a disposed listener kept host records ${JSON.stringify(sound.live())} base ${JSON.stringify(cycleBase)}`)
  log.push('a looping positional sound outlives its listener')

  // ---------- filters and replaced contexts go with their last user ----------
  for (let round = 0; round < 3; round++) {
    const loaded = bloodStep(39)
    check(loaded[0] === 1 && loaded[1] === 1, `context swap ${loaded}`)
    const held = sound.live()
    check(held.contexts === cycleBase.contexts + 1 && held.nodes === cycleBase.nodes + 5, `a used filter or context went ${JSON.stringify(held)} base ${JSON.stringify(cycleBase)}`)
    bloodStep(38)
    check(JSON.stringify(sound.live()) === JSON.stringify(cycleBase), `filters and contexts ${JSON.stringify(sound.live())} base ${JSON.stringify(cycleBase)}`)
  }
  log.push('filters and replaced contexts return to baseline')

  // ---------- a source that ended or stopped lets its samples go ----------
  {
    const events = [], host = makeAudio((kind, payload) => events.push([kind, payload]))
    const send = (code, ...values) => {
      // A number in a list is a float.
      const words = new Uint32Array(values.length), floats = new Float32Array(words.buffer)
      values.forEach((v, i) => { if (Array.isArray(v)) floats[i] = v[0]; else words[i] = v })
      label = 'blood'
      try { host.run(code, words, floats, 0) } finally { label = '' }
    }
    const play = (source, buffer, loop) => {
      send(46, 20, source, buffer, [0], [0], 0, [0], loop, [0], [0], [0], [1])
      send(49, 20)
    }
    send(40, 1)
    send(41, 10, 1, 11)
    send(42, 20, 10, 21, 0)
    for (const from of [0, 2400]) send(43, 1, 1, [48000], 4800, from, 2400, ...Array.from({ length: 2400 }, (_, i) => [(from + i) / 4800]))
    const { nodes } = host.live()
    play(60, 1, 0)
    const samples = tracked.sources.blood.at(-1)?.node.buffer?.getChannelData(0)
    check(samples?.every((v, i) => Math.abs(v - i / 4800) < 1e-6), 'a clip in two parts')
    send(45, 20, 0)
    send(60, 4, 1)
    check(host.live().buffers === 1, 'a playing source lost its samples')
    await sleep(400)
    check(events.filter(([kind]) => kind === 6).length === 1, 'the clip did not end')
    check(host.live().buffers === 0 && host.live().nodes === nodes, `an ended source stays ${JSON.stringify(host.live())}`)
    send(43, 2, 1, [48000], 1, 0, 1, [0])
    play(61, 2, 1)
    send(48, 20, [0.1])
    check(host.live().nodes === nodes + 1, 'the source goes before its stop time')
    await sleep(400)
    check(host.live().nodes === nodes, 'a source with a late stop stays')
    play(62, 2, 1)
    send(47, 20)
    check(host.live().nodes === nodes, 'a paused source stays')
    check(events.filter(([kind]) => kind === 6).length === 1, 'stop() and pause() report an end')
    send(60, 6, 1)
    send(60, 2, 20)
    send(60, 1, 10)
    log.push('ended, stopped and paused sources let their samples go')
  }

  // ---------- the records of Blood stay at the live sounds ----------
  const live = bloodStep(40, [1])[0]
  check(bloodStep(40, [500])[0] === live, 'Blood keeps records of disposed sounds')
  log.push('500 sounds and analysers leave no record')
  return log
}
