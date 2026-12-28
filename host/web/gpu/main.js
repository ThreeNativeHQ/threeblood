import { replay } from './replay.js'

// ponytail: fixed 1 MiB frame, about 12,000 draws. Grow it when a scene needs more.
const capacity = 1 << 18

async function start() {
  const adapter = await navigator.gpu?.requestAdapter()
  const device = await adapter?.requestDevice().catch(() => null)
  if (!device) throw Error('WebGPU unavailable. Enable hardware acceleration in a WebGPU browser.')
  const canvas = document.querySelector('canvas')
  let stopped = false
  function fail(error) {
    stopped = true
    document.querySelector('p').textContent = error.message
  }
  device.lost.then(info => { if (!stopped) fail(Error('WebGPU device lost. ' + info.message)) })
  device.onuncapturederror = event => fail(event.error)
  const draw = await replay(device, canvas)

  const module = await WebAssembly.compileStreaming(fetch('./app.wasm'))
  if (WebAssembly.Module.imports(module).length) throw Error('Unexpected Wasm import')
  const { exports: wasm } = await WebAssembly.instantiate(module)
  wasm.__wasm_call_ctors()
  const output = wasm.blood_alloc(capacity * 4, 16) >>> 0
  if (!output) throw Error('Frame allocation failed')
  const app = wasm.start(innerWidth, innerHeight)
  let words, floats, resized = false
  addEventListener('resize', () => { resized = true })

  addEventListener('pagehide', event => {
    if (event.persisted) return
    stopped = true
    wasm.dispose(app)
    wasm.blood_free(output, capacity * 4)
    draw.dispose()
    device.destroy()
  })

  async function tick(time) {
    if (stopped) return
    try {
      if (resized) wasm.resize(app, innerWidth, innerHeight)
      resized = false
      const count = wasm.frame(app, time, output, capacity)
      if (words?.buffer !== wasm.memory.buffer) {
        words = new Uint32Array(wasm.memory.buffer, output, capacity)
        floats = new Float32Array(wasm.memory.buffer, output, capacity)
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
start().catch(error => { document.querySelector('p').textContent = error.message })
