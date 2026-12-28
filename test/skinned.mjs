import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

// PRD-003 AC-11. The bones place a skinned mesh, so they also decide whether a pass draws it. The place of its node does
// not: r188 binds the mesh to the world of its bones.
const root = mkdtempSync(join(tmpdir(), 'skinned-'))
try {
  execFileSync('tools/runtime/build', ['test/skinned', 'skinned_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  copyFileSync('examples/arena/assets/warden.glb', join(root, 'warden.glb'))
  symlinkSync(resolve('host'), join(root, 'host'))
  await browser(root, async page => {
    const views = await page.evaluate(async () => {
      const { executor } = await import('/host/web/gpu/exec.js')
      const device = await (await navigator.gpu.requestAdapter()).requestDevice()
      const errors = [], draws = []
      device.onuncapturederror = event => errors.push(event.error.message)
      for (const name of ['draw', 'drawIndexed']) {
        const run = GPURenderPassEncoder.prototype[name]
        GPURenderPassEncoder.prototype[name] = function (...args) { draws[draws.length - 1] += args[1]; return run.apply(this, args) }
      }
      const begin = GPUCommandEncoder.prototype.beginRenderPass
      GPUCommandEncoder.prototype.beginRenderPass = function (...args) { draws.push(0); return begin.apply(this, args) }
      const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
      e.__wasm_call_ctors()
      const file = new Uint8Array(await (await fetch('/warden.glb')).arrayBuffer())
      const data = e.blood_alloc(file.length, 16), out = e.blood_alloc(64, 16)
      new Uint8Array(e.memory.buffer, data, file.length).set(file)
      const app = e.make(data, file.length)
      if (!app) throw Error('The app did not open')
      const canvas = document.createElement('canvas')
      const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(text))
      const views = {}
      for (const [name, node, bone] of [['home', 0, 0], ['node away', 1000, 0], ['bones away', 0, 1000]]) {
        draws.length = 0
        if (e.draw(app, node, bone, out, 16) !== 16) throw Error('The frame does not fit')
        await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
        const context = new OffscreenCanvas(128, 128).getContext('2d')
        context.drawImage(canvas, 0, 0)
        views[name] = { passes: [...draws], pixels: [...new Uint32Array(context.getImageData(0, 0, 128, 128).data.buffer)] }
      }
      for (const mode of [1, 2]) for (const bound of [0, 1]) {
        const other = e.make(data, file.length)
        e.bind(other, mode, bound)
        draws.length = 0
        if (e.draw(other, .4, 0, out, 16) !== 16) throw Error('The frame does not fit')
        await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
        const context = new OffscreenCanvas(128, 128).getContext('2d')
        context.drawImage(canvas, 0, 0)
        views[(bound ? 'bound ' : 'reference ') + mode] = { passes: [...draws], pixels: [...new Uint32Array(context.getImageData(0, 0, 128, 128).data.buffer)] }
      }
      for (let kind = 0; kind < 5; kind++) {
        const other = e.built(kind)
        if (e.show(other, out, 16) !== 16) throw Error('The frame does not fit')
        await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
        const context = new OffscreenCanvas(128, 128).getContext('2d')
        context.drawImage(canvas, 0, 0)
        views['built ' + kind] = { passes: [], pixels: [...new Uint32Array(context.getImageData(0, 0, 128, 128).data.buffer)] }
      }
      exec.dispose()
      device.destroy()
      if (errors.length) throw Error(errors.join('\n'))
      return views
    })
    const covered = views.home.pixels.filter(p => p !== views.home.pixels[0]).length
    console.log('draws of the shadow passes and the main pass', JSON.stringify(Object.fromEntries(Object.entries(views).map(([k, v]) => [k, v.passes]))), 'pixels', covered)
    assert(covered > 100, 'The mesh is not in the picture')
    // The casters that stay, their copy into the shadow map, and the picture.
    assert.deepEqual(views.home.passes, [1, 1, 1])
    // The bones did not move, so the shadow map keeps its picture.
    assert.deepEqual(views['node away'].passes, [1], 'Culled with the place of the node')
    assert.deepEqual(views['node away'].pixels, views.home.pixels)
    for (const mode of [1, 2]) {
      const seen = views['bound ' + mode].pixels, wanted = views['reference ' + mode].pixels
      const other = seen.filter((p, i) => p !== wanted[i]).length
      console.log('bind mode', mode, 'differing pixels', other, 'against the unbound picture', seen.filter((p, i) => p !== views.home.pixels[i]).length)
      assert(seen.filter((p, i) => p !== views.home.pixels[i]).length > 100, 'The bind matrix changed nothing')
      assert(other <= 2, 'Bind mode ' + mode + ' draws in another place')
    }
    const differ = (a, b) => views['built ' + a].pixels.filter((p, i) => p !== views['built ' + b].pixels[i]).length
    console.log('a skinned mesh from attributes: pixels that differ from the posed positions', differ(0, 1), 'from the rest pose', differ(0, 3), 'after new weights', differ(4, 0), 'and a plain mesh with its geometry', differ(2, 3))
    assert(differ(0, 3) > 100, 'The bones do not move the mesh')
    assert(differ(0, 1) <= 2 && differ(4, 0) === 0 && differ(2, 3) === 0)
    assert.deepEqual(views['bones away'].passes, [0, 1, 0], 'Drawn although the bones are out of view')
  })
} finally { rmSync(root, { recursive: true, force: true }) }
