import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { browser } from '../reference/browser.mjs'
import { difference } from '../reference/capture.mjs'
import { handWritten } from './page.js'

export const size = { width: 1280, height: 720 }
const source = readFileSync('test/gpu/app/main.blood', 'utf8')
const shaders = Object.fromEntries([...source.matchAll(/const (\w+): str = r#"([\s\S]*?)"#/g)].map(m => [m[1], m[2]]))
// What the FILL shader writes.
export const cells = Array.from({ length: 64 }, (_, i) => (Math.imul(i, 2654435761) + 188 >>> 0) >>> 8)

const created = ['createBuffer', 'createTexture', 'createSampler', 'createBindGroupLayout', 'createBindGroup',
  'createShaderModule', 'createPipelineLayout', 'createRenderPipelineAsync', 'createComputePipelineAsync', 'createRenderPipeline', 'createComputePipeline']
function hook(created) {
  window.live = 0
  window.stats = { calls: 0, objects: 0, views: 0, imports: 0 }
  window.inputs = []
  const raf = window.requestAnimationFrame
  window.requestAnimationFrame = callback => {
    if (callback.name === 'tick') { window.tick = callback; return 1 }
    return raf.call(window, callback)
  }
  const instantiate = WebAssembly.instantiate
  WebAssembly.instantiate = async (module, ...rest) => {
    window.stats.imports += WebAssembly.Module.imports(module).length
    const { exports } = await instantiate(module, ...rest)
    window.wasm = exports
    const counted = { ...exports }
    for (const key of ['start', 'frame', 'resize']) counted[key] = (...args) => {
      window.stats.calls++
      if (key === 'frame') {
        const words = new Uint32Array(exports.memory.buffer, args[2], args[3])
        if (words[0] === 0x4e494254) for (let at = 2; at < words[1]; at += words[at + 1]) window.inputs.push([...words.subarray(at, at + 3)])
      }
      return exports[key](...args)
    }
    return { exports: counted }
  }
  const request = GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice = async function (...args) { return window.device = await request.apply(this, args) }
  for (const name of created) {
    const make = GPUDevice.prototype[name]
    GPUDevice.prototype[name] = function (...args) { window.stats.objects++; return make.apply(this, args) }
  }
  for (const [name, type] of [['createBuffer', GPUBuffer], ['createTexture', GPUTexture]]) {
    const make = GPUDevice.prototype[name], destroy = type.prototype.destroy
    GPUDevice.prototype[name] = function (...args) { window.live++; return make.apply(this, args) }
    type.prototype.destroy = function () { window.live--; return destroy.call(this) }
  }
  // The canvas texture is new in each frame, and so are its views.
  const view = GPUTexture.prototype.createView
  const canvas = new WeakSet(), current = GPUCanvasContext.prototype.getCurrentTexture
  GPUCanvasContext.prototype.getCurrentTexture = function () { const t = current.call(this); canvas.add(t); return t }
  GPUTexture.prototype.createView = function (...args) { if (!canvas.has(this)) window.stats.views++; return view.apply(this, args) }
}
// Opens the built app. The test calls each frame itself.
export function open(dist, run) {
  return browser(dist, async page => {
    await page.waitForFunction(() => window.tick || document.querySelector('p').textContent, null, { polling: 50, timeout: 10000 })
    assert.equal(await page.locator('p').textContent(), '')
    await run(page)
  }, async page => {
    await page.setViewportSize(size)
    await page.addInitScript(hook, created)
    // The test reads the object count of the executor.
    await page.route('**/main.js', async route => {
      const response = await route.fetch(), text = await response.text()
      assert(text.includes('const exec = executor('))
      await route.fulfill({ response, body: text.replace('const exec = executor(', 'const exec = window.exec = executor(') })
    })
  })
}
// One frame, and then the time that the GPU needs to answer.
export const frame = (page, time) => page.evaluate(async time => {
  await window.tick(time)
  await window.device.queue.onSubmittedWorkDone()
  await new Promise(done => setTimeout(done, 50))
}, time)
export const shot = async page => (await page.locator('canvas').screenshot()).toString('base64')
export const alert = page => page.locator('p').textContent()

// The 64 values that the picture shows in 8 pixel squares.
export const shown = (page, image) => page.evaluate(async image => {
  const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + image)).blob())
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
  context.drawImage(bitmap, 0, 0)
  return Array.from({ length: 64 }, (_, i) => {
    const [r, g, b] = context.getImageData(i % 16 * 8 + 4, Math.floor(i / 16) * 8 + 4, 1, 1).data
    return r | g << 8 | b << 16
  })
}, image)
const pixel = (page, image, x, y) => page.evaluate(async ([image, x, y]) => {
  const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + image)).blob())
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
  context.drawImage(bitmap, 0, 0)
  return [...context.getImageData(x, y, 1, 1).data].slice(0, 3)
}, [image, x, y])
export function compare(page, a, b, name) {
  return page.evaluate(difference, [a, b]).then(result => {
    console.log(name, JSON.stringify(result))
    assert(result.covered > 0.02, 'The picture is blank')
    assert.equal(result.within, 1, name + ' differs')
    return result
  })
}

// Phase 1: the Blood program against the page by hand, the readback bytes and the frame budget.
export async function picture(dist) {
  let blood
  await open(dist, async page => {
    await frame(page, 500)
    await frame(page, 500)
    blood = await shot(page)
    assert.equal(await alert(page), '')
    assert.deepEqual(await shown(page, blood), cells, 'Readback bytes in Chromium')
    const result = await page.evaluate(() => {
      for (let i = 0; i < 10; i++) window.tick(i)
      const before = { ...window.stats }, memory = window.wasm.memory.buffer
      for (let i = 0; i < 600; i++) window.tick(i)
      const spent = Object.fromEntries(Object.keys(before).map(key => [key, window.stats[key] - before[key]]))
      return { ...spent, imports: window.stats.imports, grew: window.wasm.memory.buffer !== memory }
    })
    await page.evaluate(() => window.device.queue.onSubmittedWorkDone())
    assert.equal(await alert(page), '')
    assert.deepEqual(result, { calls: 600, objects: 0, views: 0, imports: 0, grew: false })
    console.log('600 frames', JSON.stringify(result))
  })
  await browser(dist, async page => {
    await page.setViewportSize(size)
    await page.evaluate(handWritten, { shaders, time: 500, cells })
    const reference = await shot(page)
    if (process.env.CAPTURE) {
      writeFileSync(process.env.CAPTURE + '/gpu-blood.png', Buffer.from(blood, 'base64'))
      writeFileSync(process.env.CAPTURE + '/gpu-hand.png', Buffer.from(reference, 'base64'))
    }
    const result = await compare(page, blood, reference, 'Blood against WebGPU by hand')
    assert.equal(result.worst, 0)
  })
  return blood
}

// The times at which the app breaks one object: error kind, its name, time. See test/gpu/app/main.blood.
export const broken = [[1, 'shader', 3000], [2, 'validation', 4000], [2, 'validation', 5000], [2, 'validation', 6000], [2, 'validation', 7000],
  [2, 'validation', 8000], [2, 'validation', 9000]]

// Phase 3: object counts and errors.
export async function failures(dist) {
  await open(dist, async page => {
    await frame(page, 500)
    await frame(page, 500)
    const count = () => page.evaluate(() => [window.exec.live(), window.live])
    const before = await count()
    for (let i = 0; i < 100; i++) await page.evaluate(() => window.tick(2000))
    await frame(page, 500)
    await frame(page, 500)
    assert.equal(await alert(page), '')
    assert.deepEqual(await count(), before)
    assert.deepEqual(await shown(page, await shot(page)), cells, 'Readback bytes after 100 cycles')
    console.log('100 create and destroy cycles keep', before[0], 'live objects,', before[1], 'buffers and textures')
  })
  await open(dist, async page => {
    await frame(page, 500)
    await frame(page, 500)
    // Object 900 is a buffer that dies with a read on the way. Object 901 gets one row without a row length.
    const target = await page.evaluate(async () => {
      const at = window.wasm.blood_alloc(256, 16), words = new Uint32Array(window.wasm.memory.buffer, at, 64)
      const text = value => [value.length, ...new Uint32Array(new TextEncoder().encode(value.padEnd(Math.ceil(value.length / 4) * 4)).buffer)]
      const texture = [901, 1, 1, 1, 1, 1, 2, ...text('2d'), ...text('rgba8unorm')]
      const creates = [4 << 8 | 1, 900, 16, 12, texture.length + 1 << 8 | 2, ...texture]
      const commands = [6 << 8 | 39, 900, 0, 16, at + 192, 0, 14 << 8 | 17, 901, 0, 0, 0, 0, 1, 1, 1, at + 192, 0, 4, 0, 0]
      words.fill(1)
      words.set([...creates, ...commands, 900, 901])
      const end = at + creates.length * 4
      window.exec.execute([4, 16, 1280, 720, 1280, 720, 0, at, 0, creates.length, end, 0, commands.length, end + commands.length * 4, 0, 2])
      await window.device.queue.onSubmittedWorkDone()
      await new Promise(done => setTimeout(done, 100))
      return [...words.subarray(48, 52)]
    })
    assert.equal(await alert(page), '')
    assert.deepEqual(target, [1, 1, 1, 1], 'The app can free the target of a destroyed buffer')
    console.log('destroy cancels a read, and one row needs no row length')
  })
  await open(dist, async page => {
    await frame(page, 500)
    await frame(page, 500)
    // Three reads that the GPU refuses: past the end of buffer 900, from buffer 901 without COPY_SRC, and a good
    // read of 900 in a submit that a wrong copy of buffer 902 breaks. The data of the app must stay.
    const result = await page.evaluate(async () => {
      const at = window.wasm.blood_alloc(256, 16), words = new Uint32Array(window.wasm.memory.buffer, at, 64)
      const run = async (creates, commands, destroys) => {
        words.fill(1)
        words.set([...creates, ...commands, ...destroys])
        const end = at + creates.length * 4
        await window.exec.execute([4, 16, 1280, 720, 1280, 720, 0, at, 0, creates.length, end, 0, commands.length, end + commands.length * 4, 0, destroys.length])
        await window.device.queue.onSubmittedWorkDone()
        await new Promise(done => setTimeout(done, 100))
        await window.tick(500) // The errors and reads arrive with the next frame.
        return [...words.subarray(48, 52)]
      }
      // The app has reads of its own.
      const own = () => window.inputs.map(([kind, , id]) => [kind, id]).filter(([kind, id]) => kind === 2 || id >= 900)
      const read = (id, offset) => [6 << 8 | 39, id, offset, 16, at + 192, 0]
      window.inputs = []
      const targets = [
        await run([4 << 8 | 1, 900, 16, 12, 4 << 8 | 1, 901, 16, 8, 4 << 8 | 1, 902, 16, 12], read(900, 16), []),
        await run([], read(901, 0), []),
        await run([], [...read(900, 0), 6 << 8 | 35, 902, 16, 900, 0, 16], [])
      ]
      const refused = own()
      window.inputs = []
      const good = await run([], read(900, 0), [])
      const inputs = own()
      // The next frame destroys buffer 902 and waits for a new object. The read of 902 lands in that wait.
      window.inputs = []
      const frame = (creates, commands, destroys) => {
        words.set([...creates, ...commands, ...destroys])
        const end = at + creates.length * 4
        return window.exec.execute([4, 16, 1280, 720, 1280, 720, 0, at, 0, creates.length, end, 0, commands.length, end + commands.length * 4, 0, destroys.length])
      }
      words.fill(1)
      frame([], read(902, 0), [])
      const pop = GPUDevice.prototype.popErrorScope
      window.device.popErrorScope = async () => { const error = await pop.call(window.device); await new Promise(done => setTimeout(done, 200)); return error }
      await frame([4 << 8 | 1, 903, 16, 12], [], [902])
      delete window.device.popErrorScope
      await window.tick(500)
      const canceled = [[...words.subarray(48, 52)], own()]
      await run([], [], [900, 901, 903])
      return { targets, refused, good, inputs, canceled }
    })
    assert.deepEqual(result.targets, Array(3).fill([1, 1, 1, 1]), 'A refused read changed the data of the app')
    assert.deepEqual(result.refused.map(([kind]) => kind), [2, 2, 2], 'Each refused read gives one error and no data')
    assert.deepEqual(result.refused.slice(0, 2), [[2, 900], [2, 901]])
    assert.deepEqual([result.good, result.inputs], [[0, 0, 0, 0], [[4, 900]]], 'A good read still arrives')
    assert.deepEqual(result.canceled, [[1, 1, 1, 1], []], 'A read landed after the app destroyed its buffer')
    console.log('refused reads keep the data of the app and report an error')
  })
  for (const [kind, name, time] of broken) {
    await open(dist, async page => {
      await frame(page, time)
      // The clear color of the picture. The frame with the error draws the rest of its work.
      assert.deepEqual(await pixel(page, await shot(page), 640, 650), [39, 48, 63], 'The frame of the ' + name + ' error at ' + time)
      for (let i = 0; i < 3; i++) await frame(page, time)
      const text = await alert(page), id = +text.match(new RegExp(name + ' error, object (\\d+)'))?.[1]
      assert(id > 3, 'No object ID in: ' + text)
      assert.equal((await shown(page, await shot(page)))[0], kind | id << 8, 'The app did not get the ' + name + ' error')
      console.log(name, 'error at', time, 'names object', id)
    })
  }
  await open(dist, async page => {
    await frame(page, 500)
    await page.evaluate(async () => { window.inputs = []; window.device.destroy(); await window.device.lost; await window.tick(600) })
    assert.match(await alert(page), /device lost, object 0/)
    assert.deepEqual(await page.evaluate(() => window.inputs.filter(([kind]) => kind === 3).map(([kind, , id]) => [kind, id])), [[3, 0]])
    const calls = await page.evaluate(async () => { const { calls } = window.stats; await window.tick(700); return window.stats.calls - calls })
    assert.equal(calls, 0)
    console.log('device loss reaches the app once with object 0, then the page stops')
  })
}
