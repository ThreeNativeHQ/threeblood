// PRD-003 AC-6: isOccluded(), GPUTimer, onError and onDeviceLost against r188 on one adapter.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const root = mkdtempSync(join(tmpdir(), 'queries-'))
try {
  execFileSync('tools/runtime/build', ['test/queries', 'queries_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  await browser(root, async page => {
    const { ours, theirs, plain, plainTheirs, many, views, viewsTheirs } = await page.evaluate(compare)
    assert.deepEqual(ours.before, theirs.before, 'isOccluded() with the wall in front of the box')
    assert.deepEqual(ours.after, theirs.after, 'isOccluded() after the wall moved')
    assert.notDeepEqual(ours.before, ours.after)
    for (const [name, { inner, outer, none }] of Object.entries({ ours: ours.times, r188: theirs.times })) {
      for (const time of [inner, outer]) {
        assert(time.has && time.stamped && time.delta > 0, `${name}: ${JSON.stringify(time)}`)
        assert(Math.abs(time.delta - time.span) < 1e-3, `${name}: delta is end - start`)
      }
      assert(outer.delta >= inner.delta, `${name}: the outer timer has more passes`)
      assert.deepEqual(none, { has: 1, stamped: 0, delta: 0, span: 0 }, `${name}: no passes`)
    }
    assert(ours.alone.has && ours.alone.stamped && ours.alone.delta > 0, 'a timer after the dispose() of another renderer')
    assert.deepEqual(viewsTheirs, [true, false], 'r188 answers for the front and the back')
    assert.deepEqual(views, { views: 0b100, inside: 0b1000, after: 0b10 }, 'the answers of the front, the back and the back in another renderer, and compile() asks for the back too')
    assert.deepEqual(many, { covered: 4100, last: 0, errors: 0, lit: [255, 255, 0] }, 'more tested objects than one query set holds')
    assert.equal(plain.has, 0, 'no timestamps in the device')
    assert.equal(plainTheirs, null)
    assert.deepEqual([ours.errors, ours.losses], [theirs.errors, 1], 'callbacks')
    assert.equal(ours.live, 0, 'GPU objects after dispose()')
    // The inner timer has one dispatch. The outer one has the gaps between the submits too, and r188 submits each pass.
    const text = ({ inner, outer }) => `${inner.delta.toFixed(3)} and ${outer.delta.toFixed(3)} ms`
    console.log(`occlusion matches r188, GPU times ${text(ours.times)}, r188 ${text(theirs.times)}`)
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// Runs in the page.
async function compare() {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const { executor } = await import('/host/web/gpu/exec.js')
  const module = await WebAssembly.compileStreaming(fetch('/app.wasm'))
  const LIMIT = 1024, pause = () => new Promise(done => setTimeout(done, 5))
  const adapter = () => navigator.gpu.requestAdapter()

  async function open(requiredFeatures) {
    const { exports: e } = await WebAssembly.instantiate(module)
    e.__wasm_call_ctors()
    const device = await (await adapter()).requestDevice({ requiredFeatures })
    const out = e.blood_alloc(LIMIT * 4, 16), app = e.make(), canvas = document.createElement('canvas')
    let records = []
    const exec = executor(device, canvas, e.memory, (code, payload) => records.push([code, payload.length + 2, ...payload]), () => {})
    device.onuncapturederror = event => exec.fault(event.error)
    async function draw(what, seen) {
      const input = records.flat()
      records = []
      if (input.length) new Uint32Array(e.memory.buffer, out).set([0x4e494254, input.length + 2, ...input])
      if (e.draw(app, what, out, LIMIT) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
      seen?.(canvas)
      await device.queue.onSubmittedWorkDone()
      await pause()
    }
    const answers = () => {
      const list = [...new Float64Array(e.memory.buffer, out, e.answers(app, out, LIMIT / 2))]
      const time = at => ({ has: list[at], stamped: list[at + 1], delta: list[at + 2], span: list[at + 3] })
      return { occluded: list.slice(0, 3).map(Boolean), inner: time(3), outer: time(7), errors: list[11], losses: list[12], covered: list[13], last: list[14], views: list[15], inside: list[16] }
    }
    const finish = async () => { e.finish(app, out, LIMIT); await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice()) }
    return { device, exec, draw, answers, finish }
  }
  async function ours() {
    const { device, exec, draw, answers, finish } = await open(['timestamp-query'])
    for (let n = 0; n < 8; n++) await draw(0)
    const before = answers().occluded
    for (let n = 0; n < 8; n++) await draw(3)
    const after = answers().occluded
    await draw(1)
    for (let n = 0; n < 8; n++) await draw(0)
    const { inner, outer } = answers()
    await draw(2)
    const none = answers().inner
    await draw(6)
    for (let n = 0; n < 8; n++) await draw(0)
    const alone = answers().inner
    // The object of the broken shader stays, so another app counts the live objects.
    await finish()
    const live = exec.live()
    await draw(4)
    await draw(0)
    const { errors } = answers()
    device.destroy()
    await device.lost
    await pause()
    await draw(0)
    return { before, after, times: { inner, outer, none }, alone, errors, losses: answers().losses, live }
  }
  // A query set holds 4096 queries, so these take two passes. The second pass keeps the picture of the first one.
  async function many() {
    const { device, draw, answers, finish } = await open([])
    await draw(5)
    for (let n = 0; n < 8; n++) await draw(0)
    let lit
    await draw(0, canvas => {
      const context = new OffscreenCanvas(64, 64).getContext('2d')
      context.drawImage(canvas, 0, 0)
      lit = [[14, 32], [44, 32], [2, 2]].map(([x, y]) => context.getImageData(x, y, 1, 1).data[0])
    })
    const { covered, last, errors } = answers()
    await finish()
    device.destroy()
    return { covered, last, errors, lit }
  }
  // Each view has its own answers: covered from the front, and not from the back.
  async function views() {
    const { device, draw, answers, finish } = await open([])
    for (let n = 0; n < 8; n++) await draw(7)
    const { views, inside } = answers()
    await draw(8)
    const after = answers().views
    await draw(9)
    for (let n = 0; n < 8; n++) await draw(0)
    await finish()
    device.destroy()
    return { views, inside, after }
  }
  // r188 keeps the answers for each renderer, but not for each camera, so each view has a renderer here.
  async function viewsTheirs() {
    const scene = new THREE.Scene(), box = (size, x, z) => {
      const node = new THREE.Mesh(new THREE.BoxGeometry(size, size, 0.1), new THREE.MeshBasicMaterial())
      node.position.set(x, 0, z)
      scene.add(node)
      return node
    }
    const behind = box(0.4, -0.8, -1), wall = box(1.5, -0.8, 1), list = []
    behind.occlusionTest = true
    for (const z of [4, -4]) {
      const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas') }), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100)
      renderer.setSize(64, 64)
      await renderer.init()
      camera.position.z = z
      if (z < 0) camera.rotation.y = Math.PI
      list.push({ renderer, camera })
    }
    let inside
    wall.onBeforeRender = renderer => { inside.push(Boolean(renderer.isOccluded(behind))) }
    for (let n = 0; n < 8; n++) {
      inside = []
      for (const { renderer, camera } of list) { renderer.render(scene, camera); await renderer.backend.device.queue.onSubmittedWorkDone(); await pause() }
    }
    for (const { renderer } of list) await renderer.dispose()
    return inside
  }
  async function theirs() {
    const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas') })
    renderer.setSize(64, 64)
    await renderer.init()
    let errors = 0
    renderer.onError = info => { if (info.message) errors++ }
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100)
    camera.position.z = 4
    const box = (size, x, z) => {
      const node = new THREE.Mesh(new THREE.BoxGeometry(size, size, 0.1), new THREE.MeshBasicMaterial())
      node.position.set(x, 0, z)
      scene.add(node)
      return node
    }
    const behind = box(0.4, -0.8, -1), wall = box(1.5, -0.8, 1), beside = box(0.4, 0.9, 0)
    behind.occlusionTest = beside.occlusionTest = true
    // r188 answers only inside of a render call.
    let occluded
    wall.onBeforeRender = () => { occluded = [behind, beside, wall].map(o => Boolean(renderer.isOccluded(o))) }
    const frame = async () => { renderer.render(scene, camera); await renderer.backend.device.queue.onSubmittedWorkDone(); await pause() }
    for (let n = 0; n < 8; n++) await frame()
    const before = occluded
    wall.position.x = 0.9
    for (let n = 0; n < 8; n++) await frame()
    const after = occluded
    const list = T.instancedArray(65536, 'float'), i = T.instanceIndex
    const work = T.Fn(() => {
      const v = i.toFloat().toVar()
      for (let k = 0; k < 200; k++) v.assign(v.sin().add(v.mul(0.5)))
      list.element(i).assign(v)
    })().compute(65536)
    const measure = (renderer, work) => {
      const timer = new THREE.GPUTimer(renderer), all = new THREE.GPUTimer(renderer)
      all.begin()
      renderer.compute(work)
      timer.begin()
      renderer.compute(work)
      const inner = timer.end()
      renderer.render(scene, camera)
      return [inner, all.end(), timer]
    }
    const time = t => ({ has: t ? 1 : 0, stamped: t && t.start !== null ? 1 : 0, delta: t?.delta ?? 0, span: t && t.start !== null ? t.end - t.start : 0 })
    const [first, second, timer] = measure(renderer, work)
    // r188 reads the queries with the next frame.
    let inner, outer
    first.then(t => { inner = time(t) })
    second.then(t => { outer = time(t) })
    while (!inner || !outer) await frame()
    timer.begin()
    const none = time(await timer.end())
    renderer.backend.device.createShaderModule({ code: 'not a shader' })
    await frame()
    await renderer.dispose()
    return { before, after, times: { inner, outer, none }, errors }
  }
  // Devices without timestamps.
  async function plain() {
    const { exec, draw, answers } = await open([])
    await draw(1)
    for (let n = 0; n < 8; n++) await draw(0)
    const time = answers().outer
    exec.dispose()
    return time
  }
  async function plainTheirs() {
    const device = await (await adapter()).requestDevice()
    const renderer = new THREE.WebGPURenderer({ device, canvas: document.createElement('canvas') })
    await renderer.init()
    const timer = new THREE.GPUTimer(renderer)
    timer.begin()
    renderer.render(new THREE.Scene(), new THREE.PerspectiveCamera())
    const time = await timer.end()
    await renderer.dispose()
    return time
  }
  return { ours: await ours(), theirs: await theirs(), plain: await plain(), plainTheirs: await plainTheirs(), many: await many(), views: await views(), viewsTheirs: await viewsTheirs() }
}
