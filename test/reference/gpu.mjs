import assert from 'node:assert/strict'
import {browser} from './browser.mjs'

// Ordinary frames must reuse GPU buffers, Wasm memory and the single frame call. The cube turns, so each frame uploads
// its row, one time for all passes: the world matrix and four numbers. The camera stays.
export async function budget(cwd,passes=1) {
  await browser(cwd + '/dist', async page => {
    await ready(page)
    const result = await page.evaluate(async () => {
      // The first frame waits for its pipelines.
      await window.tick(0)
      const before = {...window.stats}, memory = window.wasm.memory.buffer
      for (let i = 1; i <= 600; i++) window.tick(i * 16)
      const spent = Object.fromEntries(Object.keys(before).map(key => [key, window.stats[key] - before[key]]))
      return {...spent, imports: window.stats.imports, grew: window.wasm.memory.buffer !== memory}
    })
    assert.equal(await page.locator('p').textContent(), '')
    assert.deepEqual(result, {calls:600, buffers:0, uploadBytes:600 * 80, draws:600 * passes, imports:0, grew:false})
    const adapter = await page.evaluate(async () => {
      const {info} = await navigator.gpu.requestAdapter()
      return {vendor:info.vendor, architecture:info.architecture, fallback:!!info.isFallbackAdapter}
    })
    assert.equal(adapter.fallback, false)
    console.log('600 frames', JSON.stringify(result), JSON.stringify(adapter))
  }, hook)
}

export async function ready(page) {
  await page.waitForFunction(() => !!window.tick || document.querySelector('p').textContent, null, {polling:50, timeout:6000})
  assert.equal(await page.locator('p').textContent(), '')
}

export function hook(page) { return page.addInitScript(() => {
  window.stats = {calls:0, buffers:0, uploadBytes:0, draws:0, imports:0}
  window.contexts = []
  const raf = window.requestAnimationFrame
  window.requestAnimationFrame = callback => {
    if (callback.name === 'tick') { window.tick = callback; return 1 }
    return raf.call(window, callback)
  }
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    window.contexts.push(type)
    return getContext.call(this, type, ...rest)
  }
  const instantiate = WebAssembly.instantiate
  WebAssembly.instantiate = async (module, ...rest) => {
    window.stats.imports += WebAssembly.Module.imports(module).length
    const instance = await instantiate(module, ...rest)
    window.wasm = instance.exports
    const counted = {...instance.exports}
    for (const key of ['start', 'frame', 'resize']) {
      counted[key] = (...args) => { window.stats.calls++; return instance.exports[key](...args) }
    }
    return {exports: counted}
  }
  if (!window.GPUDevice) return
  const {createBuffer} = GPUDevice.prototype, {writeBuffer} = GPUQueue.prototype
  GPUDevice.prototype.createBuffer = function (...args) { window.stats.buffers++; return createBuffer.apply(this, args) }
  GPUQueue.prototype.writeBuffer = function (...args) { window.stats.uploadBytes += args[4]; return writeBuffer.apply(this, args) }
  // One draw can hold several objects.
  window.objects = 0
  for (const name of ['draw', 'drawIndexed']) {
    const draw = GPURenderPassEncoder.prototype[name]
    GPURenderPassEncoder.prototype[name] = function (...args) { window.stats.draws++; window.objects += args[1] ?? 1; return draw.apply(this, args) }
  }
}) }
