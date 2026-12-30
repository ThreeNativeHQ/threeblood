import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { browser } from './reference/browser.mjs'

// PRD-003 AC-11. The public bounding sphere of a skinned mesh decides whether a pass draws it and whether a ray tests it. As in
// r188 the first use computes the sphere, and it follows the node but not the bones until the app computes it again.
const STEPS = [['home', 0, 0, false], ['node away', 1000, 0, false], ['bones away', 0, 1000, false], ['bones away, new sphere', 0, 1000, true],
  ['home, old sphere', 0, 0, false], ['home, new sphere', 0, 0, true]]
async function reference() {
  globalThis.self ??= globalThis
  const file = readFileSync('examples/arena/assets/warden.glb')
  const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')
  const mesh = scene.getObjectByName('Armor'), hips = scene.getObjectByName('Hips'), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 50)
  camera.position.set(0, 1, 6)
  camera.updateMatrixWorld()
  const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse))
  return STEPS.map(([, node, bone, again]) => {
    mesh.position.x = node
    hips.position.x = bone
    scene.updateMatrixWorld()
    if (again) mesh.computeBoundingSphere()
    const drawn = +frustum.intersectsObject(mesh), caster = new THREE.Raycaster()
    let hits = 0
    for (let i = 0; i < 80; i++) {
      caster.set(new THREE.Vector3(bone + i % 8 * 0.15 - 0.525, Math.floor(i / 8) * 0.2 + 0.05, 6), new THREE.Vector3(0, 0, -1))
      hits += caster.intersectObject(mesh, false).length
    }
    return { passes: [drawn, drawn], hits }
  })
}
const root = mkdtempSync(join(tmpdir(), 'skinned-'))
try {
  execFileSync('tools/runtime/build', ['test/skinned', 'skinned_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  copyFileSync('examples/arena/assets/warden.glb', join(root, 'warden.glb'))
  copyFileSync('examples/stress/assets/mannequin.glb', join(root, 'mannequin.glb'))
  symlinkSync(resolve('host'), join(root, 'host'))
  await browser(root, async page => {
    const views = await page.evaluate(async steps => {
      const { executor } = await import('/host/web/gpu/exec.js')
      const device = await (await navigator.gpu.requestAdapter()).requestDevice()
      const errors = [], draws = []
      device.onuncapturederror = event => errors.push(event.error.message)
      // The copy of a shadow layer is a draw without an index, and it draws no caster.
      for (const name of ['drawIndexed']) {
        const run = GPURenderPassEncoder.prototype[name]
        GPURenderPassEncoder.prototype[name] = function (...args) { draws[draws.length - 1] += args[1]; return run.apply(this, args) }
      }
      const begin = GPUCommandEncoder.prototype.beginRenderPass
      GPUCommandEncoder.prototype.beginRenderPass = function (...args) { draws.push(0); return begin.apply(this, args) }
      // The shadow passes are the ones whose depth attachment is a depth texture of the shadows.
      const shadowDraws = []
      const shadowViews = new WeakSet(), createView = GPUTexture.prototype.createView
      GPUTexture.prototype.createView = function (...args) { const result = createView.apply(this, args); if (this.format === 'depth32float') shadowViews.add(result); return result }
      const shadowPasses = new WeakSet(), beginShadow = GPUCommandEncoder.prototype.beginRenderPass
      GPUCommandEncoder.prototype.beginRenderPass = function (d) { const pass = beginShadow.call(this, d); if (shadowViews.has(d.depthStencilAttachment?.view)) { shadowPasses.add(pass); shadowDraws.push(0) } return pass }
      for (const name of ['draw', 'drawIndexed']) {
        const draw = GPURenderPassEncoder.prototype[name]
        GPURenderPassEncoder.prototype[name] = function (...args) { if (shadowPasses.has(this)) shadowDraws[shadowDraws.length - 1] += args[1] ?? 1; return draw.apply(this, args) }
      }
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
      for (const [name, node, bone, again] of steps) {
        if (again) e.bound(app)
        draws.length = 0
        if (e.draw(app, node, bone, out, 16) !== 16) throw Error('The frame does not fit')
        await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
        const context = new OffscreenCanvas(128, 128).getContext('2d')
        context.drawImage(canvas, 0, 0)
        views[name] = { passes: [...draws], hits: e.hits(app, bone), pixels: [...new Uint32Array(context.getImageData(0, 0, 128, 128).data.buffer)] }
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
      for (let kind = 0; kind < 7; kind++) {
        const other = e.built(kind)
        draws.length = 0
        if (e.show(other, out, 16) !== 16) throw Error('The frame does not fit')
        await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
        const context = new OffscreenCanvas(128, 128).getContext('2d')
        context.drawImage(canvas, 0, 0)
        views['built ' + kind] = { passes: [...draws], pixels: [...new Uint32Array(context.getImageData(0, 0, 128, 128).data.buffer)] }
      }
      const model = new Uint8Array(await (await fetch('/mannequin.glb')).arrayBuffer())
      const ptr = e.blood_alloc(model.length, 16)
      new Uint8Array(e.memory.buffer, ptr, model.length).set(model)
      const walker = e.walker(ptr, model.length)
      if (!walker) throw Error('The walker did not open')
      for (let i = 0; i < 3; i++) {
        draws.length = 0
        if (e.walk(walker, i, out, 16) !== 16) throw Error('The walker frame does not fit')
        await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
        const context = new OffscreenCanvas(128, 128).getContext('2d')
        context.drawImage(canvas, 0, 0)
        views['walk ' + i] = { passes: [...draws], pixels: [...new Uint32Array(context.getImageData(0, 0, 128, 128).data.buffer)] }
      }
      const behind = e.behind(ptr, model.length)
      if (!behind) throw Error('The behind app did not open')
      for (const [name, step, cast] of [['behind cast', 0, true], ['behind cast', 1, true], ['behind none', 2, false]]) {
        draws.length = 0
        shadowDraws.length = 0
        if (e.behindDraw(behind, step, cast, out, 16) !== 16) throw Error('The behind frame does not fit')
        await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
        const context = new OffscreenCanvas(128, 128).getContext('2d')
        context.drawImage(canvas, 0, 0)
        views[name] = { passes: [...draws], shadows: [...shadowDraws], pixels: [...new Uint32Array(context.getImageData(0, 0, 128, 128).data.buffer)] }
      }
      exec.dispose()
      device.destroy()
      if (errors.length) throw Error(errors.join('\n'))
      return views
    }, STEPS)
    for (const i of [0, 1, 2]) {
      const { passes } = views['walk ' + i]
      const expected = i === 1 ? 0 : 2
      assert.equal(passes.at(-1), expected, 'walker picture ' + i)
      assert.equal(Math.max(...passes.slice(0, -1)), expected, 'walker shadow ' + i)
    }
    assert.notDeepEqual(views['walk 0'].pixels, views['walk 2'].pixels, 'the pose stayed frozen')
    const covered = views.home.pixels.filter(p => p !== views.home.pixels[0]).length
    console.log('draws of the shadow passes and the main pass', JSON.stringify(Object.fromEntries(Object.entries(views).map(([k, v]) => [k, v.passes]))), 'pixels', covered)
    assert(covered > 100, 'The mesh is not in the picture')
    const wanted = await reference()
    console.log('hits of 80 rays', wanted.map(({ hits }) => hits).join(' '))
    assert(wanted[0].hits > 0 && wanted[3].hits > 0 && wanted[2].hits === 0, 'The steps do not show the old sphere')
    // The last pass is the picture. Without a pass before it the shadow map did not change.
    let shadow
    for (const [i, [name]] of STEPS.entries()) {
      const { passes, hits } = views[name]
      if (passes.length > 1) shadow = Math.max(...passes.slice(0, -1))
      assert.deepEqual({ passes: [shadow, passes.at(-1)], hits }, wanted[i], name)
    }
    assert.deepEqual(views['home, new sphere'].pixels, views.home.pixels)
    for (const mode of [1, 2]) {
      const seen = views['bound ' + mode].pixels, wanted = views['reference ' + mode].pixels
      const other = seen.filter((p, i) => p !== wanted[i]).length
      console.log('bind mode', mode, 'differing pixels', other, 'against the unbound picture', seen.filter((p, i) => p !== views.home.pixels[i]).length)
      assert(seen.filter((p, i) => p !== views.home.pixels[i]).length > 100, 'The bind matrix changed nothing')
      assert(other <= 2, 'Bind mode ' + mode + ' draws in another place')
    }
    assert.deepEqual(views['built 5'].passes, [0, 0, 1], 'outside the cascade, picture culling disabled')
    assert.deepEqual(views['built 6'].passes, [1, 0, 1], 'a limb reaches the cascade from outside the rest bounds')
    {
      const { passes, shadows, pixels } = views['behind cast'], none = views['behind none'].pixels
      const shadowed = pixels.filter((p, i) => p !== none[i]).length
      console.log('behind the view: shadow pixels', shadowed, 'passes', JSON.stringify(passes), 'shadow draws', JSON.stringify(shadows))
      assert(shadowed > 20, 'the shadow of the skinned caster in the far cascade is in the picture: ' + shadowed)
      const drawn = shadows.filter(n => n > 0)
      assert(drawn.length >= 1, 'the cascade with the shadow draws the skinned caster: ' + JSON.stringify(shadows))
      assert(drawn.length < shadows.length, 'the near cascades cull the skinned caster: ' + JSON.stringify(shadows))
    }
    const differ = (a, b) => views['built ' + a].pixels.filter((p, i) => p !== views['built ' + b].pixels[i]).length
    console.log('a skinned mesh from attributes: pixels that differ from the posed positions', differ(0, 1), 'from the rest pose', differ(0, 3), 'after new weights', differ(4, 0), 'and a plain mesh with its geometry', differ(2, 3))
    assert(differ(0, 3) > 100, 'The bones do not move the mesh')
    assert(differ(0, 1) <= 2 && differ(4, 0) === 0 && differ(2, 3) === 0)
  })
} finally { rmSync(root, { recursive: true, force: true }) }
