import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, cpSync, readdirSync, symlinkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

// Two times at the first size, then one after a resize.
const shots = [[1000, 800, 600], [2600, 800, 600], [2600, 500, 700]]
const cwd = mkdtempSync(tmpdir() + '/threeblood-')

try {
  // Build outside the repository with no node or npm on PATH.
  cpSync('examples/cube', cwd + '/cube', {recursive:true})
  assert.deepEqual(readdirSync(cwd + '/cube').sort(), ['main.blood','package.blood'])
  mkdirSync(cwd + '/bin')
  for (const cmd of ['dirname','grep','sed','mktemp','mkdir','rm','cp','clang','clang-23','wasm-ld','ld.lld','lld']) {
    symlinkSync('/usr/bin/' + cmd, cwd + '/bin/' + cmd)
  }
  build()
  await compare('cube', false)
  await budget()
  for (const failure of ['gpu', 'adapter', 'device']) await unsupported(failure)

  // One flat color cannot show occlusion or culling errors. Intersect a second box.
  const file = cwd + '/cube/main.blood', source = readFileSync(file, 'utf8')
  const edited = source.replace('    App { scene,', `    let other = three.Mesh.new(three.BoxGeometry.new(1.5, 0.5, 0.75), three.MeshBasicMaterial.new(color: 0xcc3311))
    other.position.set(0.4, 0.3, 0.2)
    other.rotation.y = 0.5
    scene.add(move other)
    App { scene,`)
  assert.notEqual(edited, source)
  writeFileSync(file, edited)
  build()
  await compare('overlap', true)
} finally {
  rmSync(cwd, {recursive:true})
}

function build() {
  execFileSync(resolve('tools/web/build'), ['cube'], {cwd, env:{PATH:cwd + '/bin', HOME:process.env.HOME}})
}

async function compare(name, overlap) {
  const blood = [], reference = []
  await browser(cwd + '/dist', async page => {
    await ready(page)
    for (const [time, width, height] of shots) {
      await size(page, width, height)
      await page.evaluate(time => window.tick(time), time)
      assert.equal(await page.locator('p').textContent(), '')
      blood.push(await capture(page, width, height, name + '-blood-' + blood.length))
    }
  }, hook)
  await browser('node_modules/three/build', async page => {
    await page.evaluate(setup, overlap)
    for (const [time, width, height] of shots) {
      await size(page, width, height)
      await page.evaluate(time => window.show(time), time)
      reference.push(await capture(page, width, height, name + '-r188-' + reference.length))
    }
    for (let i = 0; i < shots.length; i++) {
      const result = await page.evaluate(difference, [blood[i], reference[i]])
      console.log(name, shots[i].join(' '), JSON.stringify(result))
      assert(result.covered > 0.02 && result.covered < 0.9, 'Reference frame is blank')
      assert(result.within >= 0.999, 'Frame differs from r188')
    }
    const moved = await page.evaluate(difference, [blood[0], blood[1]])
    assert(moved.within < 0.999, 'Cube did not rotate')
  })
}

async function setup(overlap) {
  const THREE = await import('/three.webgpu.js')
  document.body.style.margin = 0
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 1000)
  camera.position.z = 2
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({color:0x44aa88}))
  scene.add(cube)
  if (overlap) {
    const other = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.75), new THREE.MeshBasicMaterial({color:0xcc3311}))
    other.position.set(0.4, 0.3, 0.2)
    other.rotation.y = 0.5
    scene.add(other)
  }
  const renderer = new THREE.WebGPURenderer()
  renderer.setClearColor(0x101820, 1)
  await renderer.init()
  if (!renderer.backend.isWebGPUBackend) throw Error('Reference fell back from WebGPU')
  renderer.domElement.style.display = 'block'
  document.body.append(renderer.domElement)
  window.show = time => {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight)
    cube.rotation.x = time / 2000
    cube.rotation.y = time / 1000
    renderer.render(scene, camera)
  }
}

async function difference(images) {
  const [a, b] = await Promise.all(images.map(async base64 => {
    const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + base64)).blob())
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, bitmap.width, bitmap.height)
  }))
  if (a.width !== b.width || a.height !== b.height) throw Error('Sizes differ')
  let same = 0, covered = 0, worst = 0
  for (let i = 0; i < a.data.length; i += 4) {
    let delta = 0, background = 0
    for (let j = i; j < i + 4; j++) {
      delta = Math.max(delta, Math.abs(a.data[j] - b.data[j]))
      background = Math.max(background, Math.abs(b.data[j] - b.data[j % 4]))
    }
    worst = Math.max(worst, delta)
    if (delta <= 2) same++
    if (background > 2) covered++
  }
  const pixels = a.width * a.height
  return {within: same / pixels, differing: pixels - same, worst, covered: covered / pixels}
}

// Ordinary frames must reuse GPU buffers, Wasm memory and the single frame call.
async function budget() {
  await browser(cwd + '/dist', async page => {
    await ready(page)
    const result = await page.evaluate(() => {
      window.tick(0)
      const before = {...window.stats}, memory = window.wasm.memory.buffer
      for (let i = 1; i <= 600; i++) window.tick(i * 16)
      const spent = Object.fromEntries(Object.keys(before).map(key => [key, window.stats[key] - before[key]]))
      return {...spent, imports: window.stats.imports, grew: window.wasm.memory.buffer !== memory}
    })
    assert.equal(await page.locator('p').textContent(), '')
    assert.deepEqual(result, {calls:600, buffers:0, uploadBytes:600 * 80, draws:600, imports:0, grew:false})
    const adapter = await page.evaluate(async () => {
      const {info} = await navigator.gpu.requestAdapter()
      return {vendor:info.vendor, architecture:info.architecture, fallback:!!info.isFallbackAdapter}
    })
    assert.equal(adapter.fallback, false)
    console.log('600 frames', JSON.stringify(result), JSON.stringify(adapter))
  }, hook)
}

async function unsupported(failure) {
  await browser(cwd + '/dist', async page => {
    await page.waitForFunction(() => document.querySelector('p').textContent, null, {polling:50, timeout:6000})
    assert.match(await page.locator('p').textContent(), /^WebGPU unavailable\./)
    assert.deepEqual(await page.evaluate(() => ({...window.stats, contexts:window.contexts, ticking:!!window.tick})),
      {calls:0, buffers:0, uploadBytes:0, draws:0, imports:0, contexts:[], ticking:false})
    console.log('Unsupported', failure, 'shows the error with no context and no draw')
  }, async page => {
    await hook(page)
    await page.addInitScript(failure => {
      if (failure === 'gpu') Object.defineProperty(Navigator.prototype, 'gpu', {get: () => undefined})
      if (failure === 'adapter') GPU.prototype.requestAdapter = async () => null
      if (failure === 'device') GPUAdapter.prototype.requestDevice = async () => { throw Error('denied') }
    }, failure)
  })
}

async function ready(page) {
  await page.waitForFunction(() => !!window.tick || document.querySelector('p').textContent, null, {polling:50, timeout:6000})
  assert.equal(await page.locator('p').textContent(), '')
}

async function size(page, width, height) {
  await page.setViewportSize({width, height})
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], {polling:50, timeout:6000})
  // Let the resize event reach the host before the next frame.
  await page.evaluate(() => new Promise(done => setTimeout(done, 100)))
}

async function capture(page, width, height, name) {
  const canvas = page.locator('canvas')
  assert.deepEqual(await canvas.evaluate(c => [c.width, c.height]), [width, height])
  const path = process.env.CAPTURE && resolve(process.env.CAPTURE, name + '.png')
  return (await canvas.screenshot(path ? {path} : {})).toString('base64')
}

function hook(page) { return page.addInitScript(() => {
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
  const {createBuffer} = GPUDevice.prototype, {writeBuffer} = GPUQueue.prototype, {drawIndexed} = GPURenderPassEncoder.prototype
  GPUDevice.prototype.createBuffer = function (...args) { window.stats.buffers++; return createBuffer.apply(this, args) }
  GPUQueue.prototype.writeBuffer = function (...args) { window.stats.uploadBytes += args[4] * 4; return writeBuffer.apply(this, args) }
  GPURenderPassEncoder.prototype.drawIndexed = function (...args) { window.stats.draws++; return drawIndexed.apply(this, args) }
}) }
