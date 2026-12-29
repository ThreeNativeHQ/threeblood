// PRD-020 part b: the effects against r188 on one adapter. ReprojectedBeauty, TRAA, SMAA and SSR are compared pixel by
// pixel, and the members that no picture shows are compared as values in Node. The native host draws the last frame again.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three/webgpu'
import * as T from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import { ssr } from 'three/addons/tsl/display/SSRNode.js'
import { reprojectedBeauty } from 'three/addons/tsl/display/ReprojectedBeautyNode.js'
import { browser } from './reference/browser.mjs'

const NAMES = ['bloom highPassFn', 'reprojectedBeauty', 'smaa', 'traa', 'ssr mirror', 'ssr stochastic', 'ssr hit distance']
const FRAMES = [4, 8, 3, 8, 4, 4, 3]
const fnv = text => { let h = 2166136261; for (const b of Buffer.from(text, 'utf8')) h = Math.imul(h ^ b, 16777619) >>> 0; return h }

const root = mkdtempSync(join(tmpdir(), 'effects-'))
try {
  const app = join(root, 'app')
  mkdirSync(app)
  execFileSync('tools/runtime/build', ['test/effects', 'effects_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  const bytes = readFileSync(join(root, 'app.wasm'))
  if (!process.env.WEB) {
    const source = readFileSync('test/effects/main.blood', 'utf8')
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.start"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export("make")')).replace('@export("values")\n', '').replace('namespace effects_test', 'namespace pictures') + `
pub fn start(width: f64, height: f64) -> App { let _ = width+height; openPicture(0) }
pub fn resize(mut app: App, width: f64, height: f64) { let _ = width+height; app.renderer.setSize(128.0, 96.0) }
pub fn animate(mut app: App, time: f64) {
    let kind = (time/1000.0).to_u32()
    if app.frames == 0 && kind != app.kind { app = openPicture(kind) }
    step(mut app)
}
`)
    execFileSync('tools/native/build', [app, join(root, 'native')], { stdio: 'inherit', timeout: 600000 })
  }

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
    const rbScene = new THREE.Scene(), rbCam = new THREE.PerspectiveCamera(50, 1, 0.5, 20)
    const rbPass = T.pass(rbScene, rbCam)
    const rb = reprojectedBeauty(rbPass, rbPass)
    add('reprojected isReprojectedBeautyNode', rb.isReprojectedBeautyNode === true)
    add('reprojected beautyPass', rb.beautyPass === rbPass)
    add('reprojected prePass', rb.prePass === rbPass)
    rb.dispose()
    rbPass.dispose()
    const ssrCam = new THREE.PerspectiveCamera(50, 1, 0.5, 20)
    const map2 = T.texture(new THREE.Texture())
    const rough = T.float(0.35)
    const plain = ssr(map2, map2, map2, { camera: ssrCam })
    add('ssr stochastic', plain.stochastic)
    add('ssr colorNode', plain.colorNode === map2)
    add('ssr depthNode', plain.depthNode === map2)
    add('ssr normalNode', plain.normalNode === map2)
    add('ssr metalnessNode', plain.metalnessNode === null)
    add('ssr roughnessNode', plain.roughnessNode === null)
    add('ssr reflectNonMetals', plain.reflectNonMetals)
    add('ssr resolutionScale', plain.resolutionScale)
    add('ssr maxDistance', plain.maxDistance.value)
    add('ssr thickness', plain.thickness.value)
    add('ssr intensity', plain.intensity.value)
    add('ssr screenEdgeFade', plain.screenEdgeFade.value)
    add('ssr maxLuminance', plain.maxLuminance.value)
    add('ssr quality', plain.quality.value)
    add('ssr mirrorBias', plain.mirrorBias.value)
    add('ssr blurQuality', plain.blurQuality)
    add('ssr stepExponent', plain.stepExponent)
    add('ssr binaryRefine', plain.binaryRefine)
    add('ssr camera', plain.camera === ssrCam)
    add('ssr target textures', plain.getRenderTarget().textures.length)
    add('ssr textureNode is target', plain.getTextureNode().value === plain.getRenderTarget().texture)
    add('ssr hitDistance null', plain.getHitDistanceNode() === null)
    plain.reflectNonMetals = true
    plain.binaryRefine = true
    plain.stepExponent = 3
    plain.blurQuality = 1
    plain.resolutionScale = 0.5
    add('ssr reflectNonMetals set', plain.reflectNonMetals)
    add('ssr binaryRefine set', plain.binaryRefine)
    add('ssr stepExponent set', plain.stepExponent)
    add('ssr blurQuality set', plain.blurQuality)
    add('ssr resolutionScale set', plain.resolutionScale)
    plain.maxDistance.value = 2
    add('ssr maxDistance set', plain.maxDistance.value)
    plain.setSize(64, 48)
    add('ssr setSize width', plain.getRenderTarget().width)
    add('ssr setSize height', plain.getRenderTarget().height)
    plain.dispose()
    const infScene = new THREE.Scene(), passCam = new THREE.PerspectiveCamera(50, 1, 0.5, 20)
    const infPass = T.pass(infScene, passCam)
    const inferred = ssr(infPass.getTextureNode(), map2, map2, {})
    add('ssr inferred camera', inferred.camera === passCam)
    inferred.dispose()
    infPass.dispose()
    const wide = ssr(map2, map2, map2, { stochastic: true, camera: ssrCam, roughnessNode: rough })
    add('ssr wide stochastic', wide.stochastic)
    add('ssr wide textures', wide.getRenderTarget().textures.length)
    add('ssr wide hitDistance', wide.getHitDistanceNode() !== null)
    add('ssr wide hitDistance texture', wide.getHitDistanceNode().value === wide.getRenderTarget().textures[1])
    add('ssr wide textureNode is target', wide.getTextureNode().value === wide.getRenderTarget().texture)
    wide.dispose()
    const soft = ssr(map2, map2, map2, { camera: ssrCam, roughnessNode: rough })
    add('ssr soft textureNode is blurred', soft.getTextureNode().value !== soft.getRenderTarget().texture)
    soft.setSize(64, 48)
    add('ssr soft blurred width', soft.getTextureNode().value.image.width)
    add('ssr soft blurred height', soft.getTextureNode().value.image.height)
    add('ssr blurred texture', soft.getBlurredTextureNode(rough).value === soft.getTextureNode().value)
    soft.dispose()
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
      const { shares, live, made, colors, errors, facts, image } = await page.evaluate(compare, [kind, FRAMES[kind]]).catch(error => ({ shares: [0], live: 0, made: 0, colors: 9, errors: [error.message], facts: [] }))
      let native = ''
      if (!process.env.WEB && image) {
        const png = join(root, 'native', 'out.png')
        const run = spawnSync(join(root, 'native', 'threeblood-host'), [join(root, 'native', 'app.so')], { encoding: 'utf8', timeout: 60000,
          env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: String(FRAMES[kind]), STRESS_OUT: png } })
        const share = run.status === 0 && !/error/i.test(run.stderr) ? await page.evaluate(match, [readFileSync(png).toString('base64'), image]) : 0
        native = `  native ${(share * 100).toFixed(2)}%`
        if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, `${kind}-native.png`), readFileSync(png)); writeFileSync(join(process.env.SHOTS, `${kind}-blood.png`), Buffer.from(image.split(',')[1], 'base64')) }
        if (share < 0.995) failures.push(`${name}: native ${share} ${run.stderr.slice(0, 1500)}`)
      }
      console.log(`${String(kind).padStart(2)} ${name.padEnd(30)} ${shares.map(s => (s * 100).toFixed(2) + '%').join(' ')}${native}`)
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

// Runs in the page. The share of pixels of the native picture that are within four levels.
async function match([png, url]) {
  const pixels = async source => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 96
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, 128, 96).data
  }
  const a = await pixels('data:image/png;base64,' + png), b = await pixels(url)
  let near = 0
  for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].every(k => Math.abs(a[i + k] - b[i + k]) <= 4)) near++
  return near / (a.length / 4)
}
// Runs in the page. The share of pixels of each frame that are within four levels.
async function compare([kind, FRAMES]) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const effects = Object.assign({}, ...await Promise.all(['display/BloomNode', 'display/ReprojectedBeautyNode', 'display/TRAANode', 'display/SMAANode', 'display/SSRNode'].map(name => import(`/node_modules/three/examples/jsm/tsl/${name}.js`))))
  let ssrEffect = null
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const errors = [], out = e.blood_alloc(4096, 16)
  const adapter = await navigator.gpu.requestAdapter()
  const device = await adapter.requestDevice({ requiredFeatures: ['float32-filterable'].filter(name => adapter.features.has(name)) })
  device.onuncapturederror = event => errors.push(event.error.message)
  let created = 0, image = ''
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
    image = copy.toDataURL()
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
  const facts = [], last = image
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
    const pipeline = new THREE.RenderPipeline(renderer, T.vec4(beautyPass.getTextureNode('output').rgb.mul(0).add(beauty.rgb).add(beauty.a).mul(0.5), 1))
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
  } else if (kind >= 4) {
    const pass = T.pass(scene, camera)
    pass.setMRT(T.mrt({ output: T.output, normal: T.normalView }))
    const beauty = pass.getTextureNode('output')
    const effect = kind === 4
      ? effects.ssr(beauty, pass.getTextureNode('depth'), pass.getTextureNode('normal'), { roughnessNode: T.float(0.35), metalnessNode: T.float(0.0) })
      : kind === 5
        ? effects.ssr(beauty, pass.getTextureNode('depth'), pass.getTextureNode('normal'), { stochastic: true, roughnessNode: T.float(0.35), camera })
        : effects.ssr(beauty, pass.getTextureNode('depth'), pass.getTextureNode('normal'), { stochastic: true, camera })
    ssrEffect = effect
    const reflection = effect.getTextureNode()
    const out = kind === 6
      ? T.vec4(effect.getHitDistanceNode().r, 0, 0, 1)
      : T.vec4(beauty.rgb.mul(reflection.a.oneMinus()).add(reflection.rgb), 1)
    const pipeline = new THREE.RenderPipeline(renderer, out)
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
    if (kind === 4) {
      if (t === 2) ssrEffect.reflectNonMetals = true
      if (t === 3) { ssrEffect.binaryRefine = true; ssrEffect.blurQuality = 1 }
    } else if (kind === 5) {
      if (t === 2) ssrEffect.stepExponent = 3
      if (t === 3) { ssrEffect.mirrorBias.value = 0.5; ssrEffect.intensity.value = 1.5 }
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
  return { shares, live, made, colors, errors, facts, image: last }
}
