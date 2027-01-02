// PRD-006 part e: MeshletDrawingPipeline and VisibilityBufferDrawingPipeline against r188: the values of both
// classes, and the picture of a scene with many instances plus the numbers in pipeline.info, in the browser and in the
// native host, as test/post.mjs does it.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const FRAMES = 6
const kinds = process.env.KIND ? process.env.KIND.split(",").map(Number) : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]
const root = mkdtempSync(join(tmpdir(), 'meshlets-'))
try {
  const app = join(root, 'app')
  mkdirSync(app)
  const source = readFileSync('test/meshlets/main.blood', 'utf8')
  execFileSync('tools/runtime/build', ['test/meshlets', 'meshlets_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  if (!process.env.WEB) {
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.start"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace meshlets_test', 'namespace pictures') + `
pub fn start(width: f64, height: f64) -> App { let _ = width+height; openScene((three.time()/1000.0).to_u32()) }
pub fn resize(mut app: App, width: f64, height: f64) { let _ = app; let _ = width+height }
pub fn animate(mut app: App, time: f64) { let _ = time; step(mut app) }
`)
    execFileSync('tools/native/build', [app, join(root, 'native')], { stdio: 'inherit', timeout: 600000 })
  }

  // The API values of both pipelines: the defaults, a parameters struct, the setters and maxRasterSize.
  {
    const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(join(root, 'app.wasm')))
    e.__wasm_call_ctors()
    const out = e.blood_alloc(64 * 8, 16)
    const count = e.api(BigInt(out), 64)
    const mine = Array.from(new Float64Array(e.memory.buffer, out, count))
    const { MeshletDrawingPipeline } = await import('three/addons/pipelines/MeshletDrawingPipeline.js')
    const { VisibilityBufferDrawingPipeline } = await import('three/addons/pipelines/VisibilityBufferDrawingPipeline.js')
    const num = v => v ? 1 : 0
    const d = new MeshletDrawingPipeline()
    const c = new MeshletDrawingPipeline({ lodThreshold: 2.5, lodTransition: 0.4, transitionScreenRadius: 12, shadowLodThreshold: 3, minScreenRadius: 1.5, coarseScreenRadius: 4, debug: true, occlusionCulling: false, depthPrepass: true, impostorTransition: 0.5, dag: true })
    const v = new VisibilityBufferDrawingPipeline()
    const w = new VisibilityBufferDrawingPipeline({ lodThreshold: 2, lodTransition: 0.3, transitionScreenRadius: 9, shadowLodThreshold: 2.5, maxRasterSize: 4, debug: true, occlusionCulling: false, dag: true })
    const wBefore = w.maxRasterSize
    w.maxRasterSize = 16
    const { Mesh, PlaneGeometry } = await import('three/webgpu')
    const { ImpostorAtlas } = await import('three/addons/utils/ImpostorAtlas.js')
    const mesh = new Mesh(new PlaneGeometry())
    const atlas = new ImpostorAtlas(mesh)
    d.setImpostor(mesh, atlas)
    const linked = d.getImpostor(mesh) === atlas
    d.setImpostor(mesh, null)
    const r188 = [
      num(linked), num(d.getImpostor(mesh) === null),
      num(d.isMeshletDrawingPipeline), d.lodThreshold, d.lodTransition, d.transitionScreenRadius, d.shadowLodThreshold, d.minScreenRadius, d.coarseScreenRadius,
      num(d.debug), num(d.occlusionCulling), num(d.depthPrepass), d.impostorTransition, num(d.dag), d.maxInstances,
      d.info.clusters, d.info.triangles, d.info.transitionClusters, d.info.impostors, d.info.lodBias,
      c.lodThreshold, c.lodTransition, c.transitionScreenRadius, c.shadowLodThreshold, c.minScreenRadius, c.coarseScreenRadius,
      num(c.debug), num(c.occlusionCulling), num(c.depthPrepass), c.impostorTransition, num(c.dag),
      7.5, 0.2, 6, 1.5, 0.5, 2, 0, 1, 0, 0.75, 0,
      v.maxRasterSize, wBefore, 16,
    ]
    assert.equal(mine.length, r188.length, 'the API list has another length')
    for (let i = 0; i < mine.length; i++) assert.ok(Object.is(mine[i], r188[i]) || Math.abs(mine[i] - r188[i]) < 1e-9, `api[${i}]: ${mine[i]} != ${r188[i]}`)
    console.log(`api: ${mine.length} values of MeshletDrawingPipeline and VisibilityBufferDrawingPipeline match r188`)
  }

  // The picture and the numbers in info against r188 in the browser, and the same picture in the native host.
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  for (const kind of kinds) await browser(root, async page => {
    const build = '/node_modules/three/build/three.webgpu.js'
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
    const { share, mine, theirs, errors, colors, image, timings } = await page.evaluate(compare, { FRAMES, kind, speed: !!process.env.SPEED })
      .catch(error => ({ share: 0, mine: [], theirs: [], errors: [error.message], colors: 0, image: '' }))
    console.log(`case ${kind} picture ${(share * 100).toFixed(2)}% of the pixels match r188; info blood ${JSON.stringify(mine)} r188 ${JSON.stringify(theirs)}`)
    assert.deepEqual(errors, [])
    if (timings) {
      for (const [name, samples] of Object.entries(timings)) {
        const median = index => samples.map(pair => pair[index]).sort((a, b) => a - b)[samples.length >> 1]
        console.log(name, 'CPU/GPU/completion ms', JSON.stringify(samples), 'median', median(0), median(1), median(2))
      }
    }
    assert.equal(colors >= (kind === 4 ? 1 : kind ? 2 : 8), true, `the picture has ${colors} colors`)
    assert.equal(mine.length, theirs.length)
    for (let i = 0; i < mine.length; i++) assert.ok(Math.abs(mine[i] - theirs[i]) <= (kind && i < 2 ? theirs[i] * 0.05 : 0), `info[${i}] blood ${mine[i]} r188 ${theirs[i]}`)
    assert.ok(kind === 6 ? mine[0] === 1 && mine[3] === 1 : kind === 4 ? mine[0] === 0 : mine[0] > 0, 'unexpected cluster count')
    if (kind === 7) assert.ok(mine[1] >= 20000)
    if (kind === 8) assert.ok(mine[1] <= 384)
    if (kind === 15) assert.ok(mine[2] > 0, "both levels crossfade")
    if (kind === 16) assert.equal(mine[2], 0)
    if (kind === 17) assert.ok(mine[2] === 1 && mine[3] === 2)
    if (kind === 5) assert.equal(mine[0], 1, "only the wall remains visible")
    assert.ok(share >= 0.999, `the picture matches ${share}`)
    if (!process.env.WEB) {
      const out = join(root, 'native', 'out.png')
      const run = spawnSync(join(root, 'native', 'threeblood-host'), [], { encoding: 'utf8', timeout: 60000,
        env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: String(FRAMES), STRESS_OUT: out } })
      assert.equal(run.status, 0, `native: ${run.stderr.slice(0, 1500) || run.signal}`)
      assert.ok(!/error/i.test(run.stderr), run.stderr.slice(0, 1500))
      const native = await page.evaluate(match, [readFileSync(out).toString('base64'), image])
      console.log(`native picture ${(native * 100).toFixed(2)}% of the pixels match r188`)
      assert.ok(native >= 0.999, `the native picture matches ${native}`)
    }
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// Runs in the page. The share of the pixels of the native picture that are within four levels.
async function match([png, url]) {
  const pixels = async source => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 192
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, 256, 192).data
  }
  const a = await pixels('data:image/png;base64,' + png), b = await pixels(url)
  // Native capture stores the premultiplied canvas bytes. The browser PNG
  // stores straight RGB, clamped to 255. Compare the same representable range.
  let same = 0
  for (let i = 0; i < a.length; i += 4) {
    const alpha = a[i + 3], referenceAlpha = b[i + 3]
    if (Math.abs(alpha - referenceAlpha) <= 4 && [0, 1, 2].every(k =>
      Math.abs(Math.min(a[i + k], alpha) - b[i + k] * referenceAlpha / 255) <= 4)) same++
  }
  return same * 4 / a.length
}

// Runs in the page. The Blood app and r188 draw the same scene, and the share of the pixels within four levels, the
// numbers of info and the last r188 picture are returned.
async function compare({ FRAMES, kind, speed }) {
  // Attach the same hardware timestamps to every compute and render pass on both renderers.
  const timings = speed ? {} : null
  async function measure(device, name, draw) {
    if (!speed) return
    if (!device.features.has('timestamp-query')) throw Error('timestamp-query required')
    const querySet = device.createQuerySet({ type: 'timestamp', count: 128 })
    const resolve = device.createBuffer({ size: 1024, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC })
    const read = device.createBuffer({ size: 1024, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
    const proto = GPUCommandEncoder.prototype
    const originals = { beginRenderPass: proto.beginRenderPass, beginComputePass: proto.beginComputePass }
    let count
    for (const [key, begin] of Object.entries(originals)) {
      proto[key] = function (desc) {
        const timestampWrites = { querySet, beginningOfPassWriteIndex: count++, endOfPassWriteIndex: count++ }
        return begin.call(this, { ...desc, timestampWrites })
      }
    }
    const samples = timings[name] = []
    try {
      for (let i = 0; i < 25; i++) {
        count = 0
        const start = performance.now()
        await draw()
        const cpu = performance.now() - start
        await device.queue.onSubmittedWorkDone()
        const completion = performance.now() - start
        if (!count || count > 128) throw Error('unexpected pass count ' + count)
        const encoder = device.createCommandEncoder()
        encoder.resolveQuerySet(querySet, 0, count, resolve, 0)
        encoder.copyBufferToBuffer(resolve, 0, read, 0, count * 8)
        device.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ)
        const ticks = new BigUint64Array(read.getMappedRange())
        let gpu = 0
        for (let k = 0; k < count; k += 2) gpu += Number(ticks[k + 1] - ticks[k]) / 1e6
        read.unmap()
        if (i >= 5) samples.push([+cpu.toFixed(3), +gpu.toFixed(3), +completion.toFixed(3)])
      }
    } finally {
      Object.assign(proto, originals)
      read.destroy()
      resolve.destroy()
      querySet.destroy()
    }
  }
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { MeshletDrawingPipeline } = await import('/node_modules/three/examples/jsm/pipelines/MeshletDrawingPipeline.js')
  const { ready } = await import('/node_modules/three/examples/jsm/utils/MeshletGeometryUtils.js')
  await ready
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const errors = [], out = e.blood_alloc(4096, 16)
  const adapter = await navigator.gpu.requestAdapter()
  const device = await adapter.requestDevice({ requiredFeatures: speed ? ['timestamp-query'] : [] })
  device.onuncapturederror = event => errors.push(event.error.message)
  const read = (canvas, keep) => {
    const copy = document.createElement('canvas')
    copy.width = 256
    copy.height = 192
    const context = copy.getContext('2d', { willReadFrequently: true })
    context.drawImage(canvas, 0, 0)
    if (keep) window.__image = copy.toDataURL()
    return context.getImageData(0, 0, 256, 192).data
  }
  const canvas = document.createElement('canvas')
  const shadowCounts = []
  const indexed = GPURenderPassEncoder.prototype.drawIndexed
  if (kind === 18) GPURenderPassEncoder.prototype.drawIndexed = function (...args) {
    shadowCounts.push(args[0])
    return indexed.apply(this, args)
  }
  let draws = 0
  const indirect = GPURenderPassEncoder.prototype.drawIndirect
  if (kind === 9) GPURenderPassEncoder.prototype.drawIndirect = function (...args) { draws++; return indirect.apply(this, args) }
  const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(text))
  const app = e.make(kind)
  const fadeCard = kind === 17
  if (fadeCard) kind = 6
  const dag = kind >= 12 && kind <= 14
  if (dag) kind -= 11
  let ours = null
  for (let i = 0; i < FRAMES; i++) {
    if (e.step(app, out, 4096) !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    ours = read(canvas, false)
    await device.queue.onSubmittedWorkDone()
  }
  if (kind === 9) {
    GPURenderPassEncoder.prototype.drawIndirect = indirect
    if (draws !== FRAMES * 2) throw Error(`expected depth and color draws, got ${draws}`)
  }
  if (kind === 18) GPURenderPassEncoder.prototype.drawIndexed = indexed
  if (e.info(app, out, 64) !== 5) throw Error('info failed')
  const words = new Uint32Array(e.memory.buffer, out, 5).slice()
  const mine = [words[0], words[1], words[2], words[3], new Float32Array(Uint32Array.of(words[4]).buffer)[0]]
  if (speed) {
    const draw = handle => {
      if (e.step(handle, out, 4096) !== 16) throw Error('The frame does not fit')
      return exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    }
    await measure(device, 'Blood pipeline', () => draw(app))
    const normal = e.make(kind + 100)
    await draw(normal)
    await device.queue.onSubmittedWorkDone()
    await measure(device, 'Blood normal', () => draw(normal))
  }
  e.finish(app, out, 4096)
  exec.dispose()
  device.destroy()

  const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas'), antialias: false })
  await renderer.init()
  renderer.setSize(256, 192)
  renderer.setClearColor(kind === 6 ? 0 : 0x204060, 1)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 64 / 48, 0.1, 60)
  camera.position.set(0, 1.5, kind === 6 ? 18 : 9)
  camera.lookAt(0, 0, 0)
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.position.set(2, 3, 4)
  scene.add(sun, new THREE.AmbientLight(0x8090a0, 0.6))
  const material = kind === 19 ? new THREE.MeshStandardNodeMaterial({ color: 0xff8040, roughness: 0.5, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ color: 0xff8040, roughness: 0.5, side: THREE.DoubleSide })
  const heavy = (kind >= 1 && kind <= 4) || kind >= 7 && kind !== 10 && kind !== 19
  const geometry = heavy ? new THREE.PlaneGeometry(1.1, 1.1, 100, 100) : new THREE.SphereGeometry(0.55, 6, 4)
  for (let i = 0; i < (kind === 19 ? 1 : kind === 10 ? 2 : kind >= 7 ? 1 : heavy ? 1000 : kind === 5 ? 1 : kind === 6 ? 2 : 96); i++) {
    const mesh = new THREE.Mesh(geometry, material)
    const ix = i % 12, iy = Math.floor(i / 12) % 8
    mesh.position.set((ix - 5.5) * 1.3, (iy - 3.5) * 1.3, -Math.floor(i / 96) * 2 - ix % 2 * 0.5)
    if (heavy) mesh.position.set((i % 40 - 19.5) * 1.3, (Math.floor(i / 40) - 12) * 1.3, 0)
    mesh.rotation.set(0.3, i * 0.31, 0.2)
    if (kind >= 7 && kind !== 10) mesh.position.set(0, 0, 0)
    if (kind === 6) mesh.position.set(...(i === 0 ? [-2, 0, 0] : [0.8, 1, fadeCard ? 11.5 : 14]))
    if (kind === 10) mesh.position.set(i ? 12 : -1, 0, 0)
    if (kind === 5) mesh.position.set(0, 0, -4)
    if (kind === 18) mesh.castShadow = true
    scene.add(mesh)
  }
  const pipeline = new MeshletDrawingPipeline({ lodThreshold: 0, occlusionCulling: false, dag })
  if (heavy) {
    camera.position.set(0, 0, kind === 1 || kind >= 7 && kind !== 10 ? 12 : kind === 2 ? 32 : 56)
    camera.lookAt(0, 0, 0)
    if (kind < 7) pipeline.lodThreshold = 1
    if (kind === 8) pipeline.coarseScreenRadius = 20
    if (kind === 4) pipeline.minScreenRadius = 0.01
  }
  if (kind === 6) {
    const { ImpostorAtlas } = await import('/node_modules/three/examples/jsm/utils/ImpostorAtlas.js')
    const atlas = new ImpostorAtlas(new THREE.Mesh(geometry, material))
    atlas.tileWidth = 48
    atlas.azimuths = 6
    for (const mesh of scene.children) if (mesh.isMesh) pipeline.setImpostor(mesh, atlas)
  }
  if (kind === 5) {
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(7, 7), material))
    pipeline.occlusionCulling = true
  }
  if (fadeCard) { pipeline.lodTransition = 0.5; pipeline.impostorTransition = 1 }
  if (kind === 16) pipeline.transitionScreenRadius = 16
  if (kind === 15 || kind === 16) { pipeline.lodThreshold = 0.018; pipeline.lodTransition = 0.5 }
  if (kind === 10) pipeline.debug = true
  if (kind === 9) pipeline.depthPrepass = true
  if (kind === 18) {
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.BasicShadowMap
    sun.castShadow = true
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), material)
    wall.position.z = -1
    wall.receiveShadow = true
    scene.add(wall)
    pipeline.shadowLodThreshold = 0
  }
  renderer.drawingPipeline = pipeline
  await new Promise(requestAnimationFrame)
  renderer.render(scene, camera)
  for (let i = 1; i < FRAMES; i++) {
    if (kind === 10 && i === 2) scene.children.at(-1).position.x = 1
    if (kind === 18 && i === 2) pipeline.shadowLodThreshold = 100
    if (kind === 4 && i === 2) pipeline.minScreenRadius = 4
    await new Promise(requestAnimationFrame)
    renderer.render(scene, camera)
  }
  // The counters of the culling come back some frames later.
  for (let n = 0; n < 120 && kind !== 4 && pipeline.info.clusters + pipeline.info.impostors === 0; n++) { await new Promise(requestAnimationFrame); renderer.render(scene, camera) }
  // Wait for the counter read of the final projection, including the second-frame depth pass.
  await renderer.backend.device.queue.onSubmittedWorkDone()
  await new Promise(requestAnimationFrame)
  if (kind === 5) {
    renderer.render(scene, camera)
    await renderer.backend.device.queue.onSubmittedWorkDone()
    await new Promise(requestAnimationFrame)
  }
  const theirs = read(renderer.domElement, true)
  if (kind === 11) {
    const { VisibilityBufferDrawingPipeline } = await import('/node_modules/three/examples/jsm/pipelines/VisibilityBufferDrawingPipeline.js')
    const visibility = new VisibilityBufferDrawingPipeline({ lodThreshold: 0, occlusionCulling: false })
    renderer.drawingPipeline = visibility
    let hardware
    for (const size of [0, 8, 64]) {
      visibility.maxRasterSize = size
      await new Promise(requestAnimationFrame)
      renderer.render(scene, camera)
      const pixels = read(renderer.domElement, false)
      hardware ??= pixels
      const changed = pixels.reduce((n, value, i) => n + (value !== hardware[i]), 0)
      if (changed) throw Error(`maxRasterSize ${size} changed ${changed} channels`)
      if (!pixels.some((v, i) => i % 4 === 0 && v > 64)) throw Error('empty visibility image')
    }
  }
  if (kind === 18) {
    const { createMeshlets } = await import('/node_modules/three/examples/jsm/utils/MeshletGeometryUtils.js')
    const levels = createMeshlets(geometry).lodOffsetValues
    const expected = [levels[0].y * 3, levels.at(-1).y * 3]
    if (!expected.every(count => shadowCounts.includes(count))) throw Error(`shadow indices ${shadowCounts}, expected ${expected}`)
  }
  const used = renderer.backend.device
  await measure(used, 'r188 pipeline', () => renderer.render(scene, camera))
  await renderer.dispose()
  used.destroy()

  let same = 0
  const seen = new Set()
  for (let k = 0; k < ours.length; k += 4) {
    if ([0, 1, 2, 3].every(c => Math.abs(ours[k + c] - theirs[k + c]) <= 4)) same++
    seen.add(theirs[k] << 16 | theirs[k + 1] << 8 | theirs[k + 2])
  }
  const info = pipeline.info
  return { timings, share: same * 4 / ours.length, colors: seen.size, errors, image: window.__image,
    mine, theirs: [info.clusters, info.triangles, info.transitionClusters, info.impostors, info.lodBias] }
}
