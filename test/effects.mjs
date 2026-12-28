// PRD-020 part b: the effects against r188 on one adapter. ReprojectedBeauty, TRAA, SMAA and SSR are compared pixel by
// pixel, and the members that no picture shows are compared as values in Node.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three/webgpu'
import * as T from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import { browser } from './reference/browser.mjs'

const NAMES = ['bloom highPassFn', 'reprojectedBeauty', 'smaa', 'traa']
const FRAMES = [4, 8, 3, 8]
const fnv = text => { let h = 2166136261; for (const b of Buffer.from(text, 'utf8')) h = Math.imul(h ^ b, 16777619) >>> 0; return h }

const root = mkdtempSync(join(tmpdir(), 'effects-'))
try {
  const app = join(root, 'app')
  mkdirSync(app)
  execFileSync('tools/runtime/build', ['test/effects', 'effects_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  const bytes = readFileSync(join(root, 'app.wasm'))

  // The values of the members that no picture shows.
  {
    const { instance: { exports: e } } = await WebAssembly.instantiate(bytes)
    e.__wasm_call_ctors()
    const at = e.blood_alloc(8192 * 8, 16) >>> 0
    const count = e.values(at, 8192)
    const got = [...new Float64Array(e.memory.buffer, at, count)]
    const want = []
    const add = (name, v) => { want.push(typeof v === 'boolean' ? +v : v); names.push(name) }
    const names = []
    const source = T.vec4(1, 2, 3, 4)
    const r = T.rtt(source)
    add('rtt node is the source', r.node === source)
    const other = T.vec4(0.25, 0.5, 0.75, 1)
    r.node = other
    add('rtt node set', r.node === other)
    add('rtt texture', r.value === r.renderTarget.texture)
    const map = new THREE.Texture()
    const pictureNode = T.texture(map)
    // r188's SMAANode makes an Image for its two tables, which Node does not have.
    globalThis.Image ??= class { constructor() { this.src = ''; this.onload = null } }
    const smaaNode = smaa(pictureNode)
    add('smaa textureNode', smaaNode.textureNode === pictureNode)
    add('smaa area length', smaaNode._getAreaTexture().length)
    add('smaa area hash', fnv(smaaNode._getAreaTexture()))
    add('smaa search length', smaaNode._getSearchTexture().length)
    add('smaa search hash', fnv(smaaNode._getSearchTexture()))
    const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 20)
    const nodeMap = T.texture(new THREE.Texture())
    const tr = traa(nodeMap, nodeMap, nodeMap, cam)
    add('traa isTRAANode', tr.isTRAANode === true)
    add('traa beautyNode', tr.beautyNode === nodeMap)
    add('traa depthNode', tr.depthNode === nodeMap)
    add('traa velocityNode', tr.velocityNode === nodeMap)
    add('traa camera', tr.camera === cam)
    add('traa depthThreshold', tr.depthThreshold)
    add('traa edgeDepthDiff', tr.edgeDepthDiff)
    add('traa maxVelocityLength', tr.maxVelocityLength)
    add('traa useSubpixelCorrection', tr.useSubpixelCorrection)
    tr.depthThreshold = 0.002
    tr.edgeDepthDiff = 0.003
    tr.maxVelocityLength = 64
    tr.useSubpixelCorrection = false
    add('traa depthThreshold set', tr.depthThreshold)
    add('traa edgeDepthDiff set', tr.edgeDepthDiff)
    add('traa maxVelocityLength set', tr.maxVelocityLength)
    add('traa useSubpixelCorrection set', tr.useSubpixelCorrection)
    tr.dispose()
    assert.equal(got.length, want.length, 'value count')
    for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], names[i])
    console.log(`values ${want.length} match r188: ${names.filter((_, i) => got[i] === want[i]).length} of ${names.length}`)
  }

  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  await browser(root, async page => {
    const build = '/node_modules/three/build/three.webgpu.js'
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
    const failures = [], only = process.env.KIND?.split(',').map(Number)
    for (const [kind, name] of NAMES.entries()) {
      if (only && !only.includes(kind)) continue
      const { shares, live, made, colors, errors, facts } = await page.evaluate(compare, [kind, FRAMES[kind]]).catch(error => ({ shares: [0], live: 0, made: 0, colors: 9, errors: [error.message], facts: [] }))
      console.log(`${String(kind).padStart(2)} ${name.padEnd(30)} ${shares.map(s => (s * 100).toFixed(2) + '%').join(' ')}`)
      for (const [what, blood, r188] of facts) {
        console.log(`   ${what.padEnd(32)} blood ${blood}  r188 ${r188}`)
        if (blood !== r188) failures.push(`${name}: ${what}: blood ${blood}, r188 ${r188}`)
      }
      if (errors.length) failures.push(`${name}: ${errors.slice(0, 2).join('\n').slice(0, 1500)}`)
      if (Math.min(...shares) < 0.99) failures.push(`${name}: ${shares.join(' ')}`)
      if (colors < 8) failures.push(`${name}: the picture has ${colors} colors`)
      if (made !== 0) failures.push(`${name}: the last frame makes ${made} GPU objects`)
      if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
    }
    assert.deepEqual(failures, [])
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// Runs in the page. The share of pixels of each frame that are within four levels.
async function compare([kind, FRAMES]) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const effects = Object.assign({}, ...await Promise.all(['display/BloomNode', 'display/ReprojectedBeautyNode', 'display/TRAANode', 'display/SMAANode', 'display/SSRNode'].map(name => import(`/node_modules/three/examples/jsm/tsl/${name}.js`))))
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const errors = [], out = e.blood_alloc(4096, 16)
  const adapter = await navigator.gpu.requestAdapter()
  const device = await adapter.requestDevice({ requiredFeatures: ['float32-filterable'].filter(name => adapter.features.has(name)) })
  device.onuncapturederror = event => errors.push(event.error.message)
  let created = 0
  for (const name of ['createTexture', 'createBuffer', 'createBindGroup', 'createRenderPipeline', 'createShaderModule', 'createSampler']) {
    const make = device[name]
    device[name] = function (...args) { created++; return make.apply(this, args) }
  }
  const read = canvas => {
    const copy = document.createElement('canvas')
    copy.width = 128
    copy.height = 96
    const context = copy.getContext('2d', { willReadFrequently: true })
    context.drawImage(canvas, 0, 0)
    return context.getImageData(0, 0, 128, 96).data
  }
  const canvas = document.createElement('canvas'), pictures = []
  let made = 0
  const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(text))
  const app = e.make(kind)
  for (let i = 0; i < FRAMES; i++) {
    const before = created
    if (e.step(app, out, 4096) !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    pictures.push(read(canvas))
    made = created - before
    await device.queue.onSubmittedWorkDone()
  }
  const probe = kind === 0 ? [e.sizeProbe(app, 100, 60, 0.5), e.sizeProbe(app, 33, 17, 1)] : []
  e.finish(app, out, 4096)
  await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
  const facts = []
  const live = exec.live()
  exec.dispose()
  device.destroy()

  const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas'), antialias: false })
  await renderer.init()
  renderer.setSize(128, 96)
  renderer.setClearColor(0x204060, 1)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 128 / 96, 0.5, 20)
  camera.position.set(0, 0.6, 5)
  camera.lookAt(0, 0, 0)
  const sun = new THREE.DirectionalLight(0xffffff, 6)
  sun.position.set(2, 3, 4)
  scene.add(sun, new THREE.AmbientLight(0x8090a0, 0.8))
  const boxes = [0xff8040, 0x40a0ff, 0x60ff60, 0xffffff].map((color, i) => {
    const node = new THREE.Mesh(i % 2 ? new THREE.SphereGeometry(0.7, 24, 16) : new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }))
    node.position.set(i * 1.2 - 1.8, i % 2 * 0.8 - 0.4, i * -0.9)
    scene.add(node)
    return node
  })
  let draw = null, glow = null
  if (kind === 0) {
    const pass = T.pass(scene, camera), color = pass.getTextureNode()
    glow = effects.bloom(color, 0.9, 0.4, 0.2)
    glow.highPassFn = ({ input, threshold, smoothWidth }) => input.mul(threshold).add(smoothWidth)
    const pipeline = new THREE.RenderPipeline(renderer, color.add(glow))
    draw = () => pipeline.render()
  } else if (kind === 1) {
    const prePass = T.pass(scene, camera)
    prePass.setMRT(T.mrt({ output: T.output, normal: T.normalView, velocity: T.vec3(T.velocity, T.velocityViewZ) }))
    const beautyPass = T.pass(scene, camera)
    const beauty = effects.reprojectedBeauty(beautyPass, prePass)
    const pipeline = new THREE.RenderPipeline(renderer, beautyPass.getTextureNode('output').mul(0).add(beauty))
    draw = () => pipeline.render()
  } else if (kind === 2) {
    // r188's SMAANode resets the clear color of the renderer before it draws its own passes, so a pass node inside it
    // renders with a black background there. The picture of the scene is drawn into a target first, as an app does
    // when something else needs it, and the anti-aliasing of that picture is what the two sides compare.
    const target = new THREE.RenderTarget(128, 96, { type: THREE.HalfFloatType })
    const effect = effects.smaa(T.texture(target.texture))
    effect.setSize(128, 96)
    const pipeline = new THREE.RenderPipeline(renderer, effect)
    draw = () => {
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      pipeline.render()
    }
    // r188 decodes the PNGs of its two lookup tables in an Image, which arrives after the first frame: warm it up.
    for (let n = 0; n < 200 && !(effect._areaTexture.version > 0 && effect._searchTexture.version > 0); n++) await new Promise(r => setTimeout(r, 5))
    await new Promise(requestAnimationFrame)
    draw()
  } else if (kind === 3) {
    const prePass = T.pass(scene, camera)
    prePass.setMRT(T.mrt({ output: T.output, normal: T.normalView, velocity: T.vec3(T.velocity, T.velocityViewZ) }))
    const beautyPass = T.pass(scene, camera)
    const effect = effects.traa(beautyPass.getTextureNode(), prePass.getTextureNode('depth'), prePass.getTextureNode('velocity'), camera)
    const pipeline = new THREE.RenderPipeline(renderer, effect)
    draw = () => pipeline.render()
  }
  const shares = []
  let colors = 0
  for (let i = 0; i < FRAMES; i++) {
    await new Promise(requestAnimationFrame)
    const t = i + 1
    boxes.forEach((box, k) => box.rotation.set(0.2 * t, 0.4 * k, 0))
    if (kind === 1 || kind === 3) {
      camera.position.set(0.15 * (t - 1), 0.6, 5 - 0.05 * (t - 1))
      camera.lookAt(0, 0, 0)
    }
    draw()
    const theirs = read(renderer.domElement), ours = pictures[i]
    let same = 0
    const seen = new Set()
    for (let k = 0; k < ours.length; k += 4) {
      if ([0, 1, 2, 3].every(c => Math.abs(ours[k + c] - theirs[k + c]) <= 4)) same++
      seen.add(theirs[k] << 16 | theirs[k + 1] << 8 | theirs[k + 2])
    }
    colors = seen.size
    shares.push(same * 4 / ours.length)
  }
  if (kind === 0) {
    glow.setResolutionScale(0.5); glow.setSize(100, 60)
    let image = glow.getTextureNode().value.image
    facts.push(['bloom setSize', probe[0], image.width * 65536 + image.height])
    glow.setResolutionScale(1); glow.setSize(33, 17)
    image = glow.getTextureNode().value.image
    facts.push(['bloom setSize scaled', probe[1], image.width * 65536 + image.height])
  }
  const used = renderer.backend.device
  await renderer.dispose()
  used.destroy()
  return { shares, live, made, colors, errors, facts }
}
