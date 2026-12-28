import { replay } from './replay.js'
import { named } from './trap.js'
import { executor } from './exec.js'
import { input } from './input.js'
import { assets } from './assets/index.js'

// ponytail: fixed 1 MiB frame, about 12,000 draws. Grow it when a scene needs more.
const capacity = 1 << 18
const INPUT_MARK = 0x4e494254 // src/gpu/stream.blood

// tsl compute shaders use subgroups when the adapter has them, as in r188.
async function openDevice() {
  const adapter = await navigator.gpu?.requestAdapter()
  const requiredFeatures = ['subgroups'].filter(name => adapter?.features.has(name))
  const device = await adapter?.requestDevice({ requiredFeatures }).catch(() => null)
  if (!device) throw Error('WebGPU unavailable. Enable hardware acceleration in a WebGPU browser.')
  return device
}
async function start() {
  const device = await openDevice()
  const canvas = document.querySelector('canvas')
  let stopped = false
  function fail(error) {
    stopped = true
    document.querySelector('p').textContent = error.message
  }
  // Executor errors go to the app with the next frame input. The old path stops here.
  let exec
  device.lost.then(info => { if (!stopped && !exec) fail(Error('WebGPU device lost. ' + info.message)) })
  device.onuncapturederror = event => exec ? exec.fault(event.error) : fail(event.error)
  const draw = await replay(device, canvas)

  const module = await WebAssembly.compileStreaming(fetch('./app.wasm'))
  if (WebAssembly.Module.imports(module).length) throw Error('Unexpected Wasm import')
  const wasm = named((await WebAssembly.instantiate(module)).exports)
  wasm.__wasm_call_ctors()
  const seed = new Uint32Array(4)
  crypto.getRandomValues(seed)
  wasm.seed_math(seed[0], seed[1], seed[2], seed[3])
  const output = wasm.blood_alloc(capacity * 4, 16) >>> 0
  if (!output) throw Error('Frame allocation failed')
  let app
  if (typeof wasm.report === 'function') {
    const names = await fetch('./assets.json').then(r => {
      if (!r.ok) throw Error('Missing assets.json')
      return r.json()
    })
    const files = await Promise.all(names.map(async name => {
      const response = await fetch('./assets/' + name)
      if (!response.ok) throw Error('Missing asset ' + name)
      return new Uint8Array(await response.arrayBuffer())
    }))
    let bytes = 4
    for (const file of files) bytes += 4 + ((file.length + 3) & ~3)
    const pointer = wasm.blood_alloc(bytes, 16) >>> 0
    if (!pointer) throw Error('Asset allocation failed')
    const view = new DataView(wasm.memory.buffer, pointer, bytes)
    view.setUint32(0, files.length, true)
    let at = 4
    for (const file of files) {
      view.setUint32(at, file.length, true)
      at += 4
      new Uint8Array(wasm.memory.buffer, pointer + at, file.length).set(file)
      at += (file.length + 3) & ~3
    }
    const close = new URLSearchParams(location.search).get('view') === 'close' ? 1 : 0
    app = wasm.start(innerWidth, innerHeight, pointer, bytes, close)
    wasm.blood_free(pointer, bytes)
    if (!app) throw Error('Stress scene initialization failed')
    const reportPointer = wasm.blood_alloc(6 * 4, 16) >>> 0
    if (!reportPointer) throw Error('Report allocation failed')
    const count = wasm.report(app, reportPointer, 6)
    if (count !== 6) throw Error('Invalid stress report')
    const report = new Uint32Array(wasm.memory.buffer, reportPointer, 6)
    window.stress = {
      built: { trees: report[0], rocks: report[1], houses: report[2], props: report[3], crowd: report[4] },
      randomState: report[5]
    }
    wasm.blood_free(reportPointer, 24)
  } else {
    app = wasm.start(innerWidth, innerHeight)
  }
  let words, floats, resized = false
  function views() {
    if (words?.buffer === wasm.memory.buffer) return
    words = new Uint32Array(wasm.memory.buffer, output, capacity)
    floats = new Float32Array(wasm.memory.buffer, output, capacity)
  }
  let records = []
  const push = (kind, payload) => { records.push(Uint32Array.of(kind, payload.length + 2, ...payload)) }
  // The output buffer carries the input into the frame call, so a frame stays one host call.
  function feed() {
    if (!records.length) return
    views()
    let at = 2, sent = 0
    for (; sent < records.length && at + records[sent].length <= capacity; sent++) {
      words.set(records[sent], at)
      at += records[sent].length
    }
    words[0] = INPUT_MARK
    words[1] = at
    records = records.slice(sent)
  }
  function show(text) {
    const line = document.querySelector('p')
    line.textContent ||= text
    console.warn(text)
  }
  input(canvas, push)
  const loader = assets(push, wasm.memory, device)
  addEventListener('resize', () => { resized = true })

  addEventListener('pagehide', event => {
    if (event.persisted) return
    stopped = true
    wasm.dispose(app)
    wasm.blood_free(output, capacity * 4)
    draw.dispose()
    exec?.dispose()
    device.destroy()
  })

  async function tick(time) {
    if (stopped) return
    try {
      if (resized) wasm.resize(app, innerWidth, innerHeight)
      resized = false
      const lost = exec?.lost()
      feed()
      const count = wasm.frame(app, time, output, capacity)
      // The app saw the device loss in this frame. It cannot draw again.
      if (lost) { stopped = true; return }
      views()
      if (words[0] === 4 && count) {
        exec ??= executor(device, canvas, wasm.memory, push, show, loader.request)
        const waiting = exec.execute(words.subarray(0, count))
        if (waiting) await waiting
        if (!stopped) requestAnimationFrame(tick)
        return
      }
      // The first lit frame waits for its pipelines. Its uploads live in Wasm memory until then.
      await draw(words, floats, count)
    } catch (error) {
      return stopped || fail(error)
    }
    if (!stopped) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
async function startThreads() {
  const device = await openDevice()
  const canvas = document.querySelector('canvas')
  let stopped = false
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  function fail(error) {
    stopped = true
    document.querySelector('p').textContent = error.message
  }
  device.lost.then(info => { if (!stopped) fail(Error('WebGPU device lost. ' + info.message)) })
  device.onuncapturederror = event => fail(event.error)
  const draw = await replay(device, canvas)

  let views, ready = null, outstanding = false, resized = false, initialized = false, busy = false, scheduled = false
  let settle
  const waiting = new Promise((resolve, reject) => { settle = { resolve, reject } })
  worker.onmessage = event => {
    const message = event.data
    if (message.type === 'ready') {
      views = message.packets.map(buffer => ({
        words: new Uint32Array(buffer),
        floats: new Float32Array(buffer)
      }))
      if (message.stress) window.stress = message.stress
      initialized = true
      settle.resolve()
    } else if (message.type === 'frame') {
      outstanding = false
      ready = message
      schedule()
    } else if (message.type === 'error') {
      const error = Error(message.message)
      if (!initialized) settle.reject(error)
      else if (!stopped) fail(error)
    }
  }
  worker.onerror = event => {
    const error = Error(event.message || 'Worker error')
    if (!initialized) settle.reject(error)
    else if (!stopped) fail(error)
  }
  worker.postMessage({
    type: 'init', width: innerWidth, height: innerHeight,
    close: new URLSearchParams(location.search).get('view') === 'close' ? 1 : 0
  })
  await waiting
  addEventListener('resize', () => { resized = true })

  addEventListener('pagehide', event => {
    if (event.persisted) return
    stopped = true
    worker.terminate()
    draw.dispose()
    device.destroy()
  })

  function request(time) {
    outstanding = true
    const resize = resized
    resized = false
    worker.postMessage({ type: 'frame', time, width: innerWidth, height: innerHeight, resized: resize })
  }

  function schedule() {
    if (stopped || busy || scheduled) return
    scheduled = true
    requestAnimationFrame(tick)
  }

  async function tick(time) {
    scheduled = false
    if (stopped) return
    busy = true
    try {
      if (ready) {
        const frame = ready
        ready = null
        request(time)
        const view = views[frame.slot]
        await draw(view.words, view.floats, frame.count)
        worker.postMessage({ type: 'return', slot: frame.slot })
      } else if (!outstanding) {
        request(time)
      }
    } catch (error) {
      busy = false
      return stopped || fail(error)
    }
    busy = false
    if (ready) schedule()
  }
  schedule()
}

const startApp = new URLSearchParams(location.search).get('threads') === '2' ? startThreads : start
startApp().catch(error => { document.querySelector('p').textContent = error.message })
