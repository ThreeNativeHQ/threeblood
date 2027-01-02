import { FEATURES, featureBits, open } from './app.js'
import { executor } from './exec.js'
import { input } from './input.js'
import { adapterRecord } from './adapter.js'
import { assets } from './assets/index.js'

const params = new URLSearchParams(location.search)
// Options of the stress scene: bit 0 the close view, bit 1 no shadows.
const close = (params.get('view') === 'close' ? 1 : 0) | (params.get('shadows') === '0' ? 2 : 0)
const canvas = document.querySelector('canvas'), line = document.querySelector('p')
let device, described, stopped = false, resized = false

function fail(error) {
  stopped = true
  line.textContent = error.message
}
// The app also gets the errors of the executor, with its next frame input.
function show(text) {
  line.textContent ||= text
  console.warn(text)
}
// A browser without WebGPU, forceWebGL: true and ?webgl=1 draw with WebGL2. A browser with WebGPU loads nothing for that.
async function openDevice(webgl = params.get('webgl') === '1') {
  let adapter = webgl ? null : await navigator.gpu?.requestAdapter()
  // r188 also asks for all features that the adapter has.
  const requiredFeatures = FEATURES.filter(name => adapter?.features.has(name))
  device = await adapter?.requestDevice({ requiredFeatures }).catch(() => null)
  if (!device) {
    const { openWebGL2 } = await import('./exec-webgl2.js')
    ;({ adapter, device } = await openWebGL2(canvas) ?? {})
  }
  if (!device) throw Error('WebGPU unavailable. Enable hardware acceleration in a WebGPU browser.')
  described = adapterRecord(adapter, device)
}
// The app started with the features of WebGPU and then asked for WebGL2.
async function forceWebGL() {
  if (device.backend) return
  device.destroy()
  await openDevice(true)
}
addEventListener('resize', () => { resized = true })

async function start() {
  await openDevice()
  const app = await open(innerWidth, innerHeight, close, performance.now(), featureBits(device))
  if (app.stress) window.stress = app.stress
  if (app.forceWebGL) { await forceWebGL(); app.features(featureBits(device)) }
  app.push(30, described)
  const loader = assets(app.push, app.memory, device)
  const exec = executor(device, canvas, app.memory, app.push, show, undefined, loader.request)
  device.onuncapturederror = event => exec.fault(event.error)
  const events = input(canvas, app.push)
  addEventListener('pagehide', event => {
    if (event.persisted) return
    stopped = true
    app.dispose()
    exec.dispose()
    device.destroy()
  })
  async function tick(time) {
    if (stopped) return
    if (!exec.due(time)) return requestAnimationFrame(tick)
    try {
      if (resized) app.resize(innerWidth, innerHeight)
      resized = false
      const lost = exec.lost()
      events.poll()
      exec.poll()
      const header = app.frame(time)
      // The app saw the device loss in this frame. It cannot draw again.
      if (lost) { stopped = true; return }
      const waiting = exec.execute(header)
      if (waiting) await waiting
    } catch (error) {
      return stopped || fail(error)
    }
    if (!stopped) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

// The app runs in a worker. Each frame arrives in a shared packet that holds its streams and their data.
async function startThreads() {
  await openDevice()
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  const memory = { buffer: undefined }
  const push = (kind, payload, bytes) => worker.postMessage({ type: 'record', kind, payload: [...payload], bytes }, bytes ? [bytes.buffer] : [])
  let started = false, ready = null, outstanding = false, busy = false, scheduled = false, told = false
  let settle
  const waiting = new Promise((resolve, reject) => { settle = { resolve, reject } })
  worker.onmessage = ({ data: message }) => {
    if (message.type === 'ready') {
      started = true
      if (message.stress) window.stress = message.stress
      settle.resolve(message.forceWebGL)
    } else if (message.type === 'frame') {
      outstanding = false
      ready = message
      schedule()
    } else if (message.type === 'error') worker.onerror(message)
  }
  worker.onerror = event => {
    const error = Error(event.message || 'Worker error')
    if (!started) settle.reject(error)
    else if (!stopped) fail(error)
  }
  worker.postMessage({ type: 'init', width: innerWidth, height: innerHeight, close, time: performance.now(), features: featureBits(device) })
  if (await waiting) { await forceWebGL(); worker.postMessage({ type: 'features', features: featureBits(device) }) }
  const loader = assets(push, memory, device)
  const exec = executor(device, canvas, memory, push, show, (id, ticket, data) => worker.postMessage({ type: 'read', ticket, data }), loader.request)
  device.onuncapturederror = event => exec.fault(event.error)
  push(30, described)
  const events = input(canvas, push)
  addEventListener('pagehide', event => {
    if (event.persisted) return
    stopped = true
    worker.terminate()
    exec.dispose()
    device.destroy()
  })

  function request(time) {
    outstanding = true
    events.poll()
    exec.poll()
    worker.postMessage({ type: 'frame', time, width: innerWidth, height: innerHeight, resized })
    resized = false
  }
  function schedule() {
    if (stopped || busy || scheduled) return
    scheduled = true
    requestAnimationFrame(tick)
  }
  async function tick(time) {
    scheduled = false
    if (stopped) return
    if (!exec.due(time)) return schedule()
    busy = true
    try {
      if (exec.lost()) {
        // The app sees the loss in one more frame. The page drops the GPU work of both frames.
        if (told) { stopped = true; return }
        told = true
        if (ready) worker.postMessage({ type: 'return', slot: ready.slot })
        ready = null
        request(time)
        busy = false
        return
      }
      if (ready) {
        const { slot, packet } = ready
        ready = null
        request(time)
        memory.buffer = packet
        const waiting = exec.execute(new Uint32Array(packet, 0, 16))
        if (waiting) await waiting
        worker.postMessage({ type: 'return', slot })
      } else if (!outstanding) request(time)
    } catch (error) {
      busy = false
      return stopped || fail(error)
    }
    busy = false
    if (ready) schedule()
  }
  schedule()
}

const startApp = params.get('threads') === '2' ? startThreads : start
startApp().catch(error => { line.textContent = error.message })
