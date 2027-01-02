// PRD-020: tone mapping, RenderPipeline, passes and effects against r188 on one adapter, and the same pictures in the native host.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const NAMES = ['ACES', 'Reinhard', 'Cineon', 'AgX', 'Neutral', 'Linear with exposure', 'dithering', 'clear alpha', 'viewport and scissor', 'tone mapping with samples',
  'pass', 'pass with ACES', 'pass with MRT', 'linear depth', 'view z', 'renderOutput() in the graph', 'depthPass', 'resolution scale', 'rtt', 'previous texture', 'pass with samples',
  'override material', 'layers', 'output render target', 'QuadMesh', 'orthographic depth', 'reversed depth', 'pass on a mesh', 'new tone mapping', 'pass scissor', 'depth with samples',
  'gaussianBlur', 'gaussianBlur with options', 'bloom', 'fxaa', 'hashBlur', 'RaymarchingBox', 'textureSize', 'bloom and fxaa', 'model and camera nodes',
  'viewportTexture', 'viewportMipTexture', 'viewportSharedTexture', 'viewport depth', 'viewportSafeUV', 'viewportTexture with samples', 'viewport depth with samples', 'viewportOpaqueMipTexture',
  'copyFramebufferToTexture', 'copyFramebufferToTexture of a region', 'context of a pass', 'context of a pass and the renderer', 'mrtNode of a material', 'lut3D', 'texture3D', 'storage textures', 'mirrors that show each other', 'reflector with depth', 'toonOutlinePass', 'toonOutlinePass with alpha', 'viewportDepthTexture', 'logarithmic depth of a pass', 'logarithmic viewport depth', 'lighting of a pass', 'passTexture', 'highPrecision far away', 'renderOutput() in the MRT of a pass', '8 bits for a texture of a pass']
const FRAMES = 4
const root = mkdtempSync(join(tmpdir(), 'post-'))
try {
  const app = join(root, 'app')
  mkdirSync(app)
  const source = readFileSync('test/post/main.blood', 'utf8')
  execFileSync('tools/runtime/build', ['test/post', 'post_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  if (!process.env.WEB) {
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.start"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace post_test', 'namespace pictures') + `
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
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  await browser(root, async page => {
    const build = '/node_modules/three/build/three.webgpu.js'
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
    const failures = [], only = process.env.KIND?.split(',').map(Number)
    if (!only || only.includes(68)) {
      const quads = await page.evaluate(outputQuads).catch(error => ({ error: error.message }))
      if (quads.error) failures.push(`output quads: ${quads.error}`)
      else {
        const names = ['createRenderPipeline', 'createRenderPipelineAsync', 'createBuffer']
        console.log('output quads 200 frames, resize at 100: ' + names.map(n => `${n} ${quads.after5[n]} -> ${quads.final[n]}`).join(', ') + `, picture ${(quads.share * 100).toFixed(2)}% ${quads.size} of ${quads.rsize}`)
        for (const name of names) if (quads.final[name] !== quads.after5[name]) failures.push(`output quads: ${name} grows after 5 frames: ${quads.after5[name]} -> ${quads.final[name]}`)
        if (quads.size[0] !== 96 || quads.size[1] !== 72) failures.push(`output quads: size ${quads.size}`)
        if (quads.share < 0.99) failures.push(`output quads: picture ${quads.share}`)
        if (quads.errors.length) failures.push(`output quads: ${quads.errors.slice(0, 2).join('\n').slice(0, 1500)}`)
        if (quads.live !== 0) failures.push(`output quads: ${quads.live} GPU objects after dispose()`)
      }
    }
    // r188 keeps the reversed depth in the camera of all its quads, so that case is the last one of all.
    for (const [kind, name] of [...NAMES.entries()].sort(([a], [b]) => (a === 26) - (b === 26))) {
      if (only && !only.includes(kind)) continue
      const { shares, live, made, colors, errors, images } = await page.evaluate(compare, [kind, FRAMES]).catch(error => ({ shares: [0], live: 0, made: 0, colors: 9, errors: [error.message], images: [] }))
      let native = ''
      if (!process.env.WEB && images.length) {
        const out = join(root, 'native', 'out.png')
        const run = spawnSync(join(root, 'native', 'threeblood-host'), [], { encoding: 'utf8', timeout: 60000,
          env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: String(FRAMES), STRESS_OUT: out } })
        if (run.status !== 0 || /error/i.test(run.stderr)) failures.push(`${name}: native ${run.stderr.slice(0, 1500) || run.signal}`)
        else {
          if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, `${kind}-native.png`), readFileSync(out)) }
          const share = await page.evaluate(match, [readFileSync(out).toString('base64'), images[0]])
          native = `  native ${(share * 100).toFixed(2)}%`
          if (share < 0.995) failures.push(`${name}: native ${share}`)
        }
      }
      console.log(`${String(kind).padStart(2)} ${name.padEnd(30)} ${shares.map(s => (s * 100).toFixed(2) + '%').join(' ')}${native}`)
      if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); images.forEach((url, i) => writeFileSync(join(process.env.SHOTS, `${kind}-${i ? 'r188' : 'blood'}.png`), Buffer.from(url.split(',')[1], 'base64'))) }
      if (errors.length) failures.push(`${name}: ${errors.slice(0, 2).join('\n').slice(0, 1500)}`)
      if (Math.min(...shares) < 0.99) failures.push(`${name}: ${shares.join(' ')}`)
      // The light is not in the layer of case 22.
      if (colors < (kind === 22 ? 2 : kind === 63 ? 4 : 8)) failures.push(`${name}: the picture has ${colors} colors`)
      if (made !== 0) failures.push(`${name}: the last frame makes ${made} GPU objects`)
      if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
    }
    assert.deepEqual(failures, [])
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// Runs in the page. The share of the pixels of the native picture that are within four levels.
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
  // The window shows premultiplied colors.
  let same = 0
  for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].every(k => Math.abs(a[i + k] - b[i + k] * b[i + 3] / 255) <= 4)) same++
  return same * 4 / a.length
}

// Runs in the page: two output states in each frame for 200 frames, with a resize at frame 100.
async function outputQuads() {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const errors = [], out = e.blood_alloc(4096, 16)
  const adapter = await navigator.gpu.requestAdapter()
  const device = await adapter.requestDevice({ requiredFeatures: ['float32-filterable'].filter(name => adapter.features.has(name)) })
  device.onuncapturederror = event => errors.push(event.error.message)
  const counts = { createRenderPipeline: 0, createRenderPipelineAsync: 0, createBuffer: 0 }
  for (const name of Object.keys(counts)) {
    const make = device[name]
    device[name] = function (...args) { counts[name]++; return make.apply(this, args) }
  }
  const canvas = document.createElement('canvas')
  const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(text))
  const app = e.make(68)
  let after5 = null, after99 = null, after100 = null
  for (let i = 1; i <= 200; i++) {
    if (e.step(app, out, 4096) !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    if (i < 200) await device.queue.onSubmittedWorkDone()
    if (i === 5) after5 = { ...counts }
    if (i === 99) after99 = { ...counts }
    if (i === 100) after100 = { ...counts }
  }
  // Read in the same task as the last draw: the browser can empty a canvas outside the page after that.
  const size = [canvas.width, canvas.height]
  const copy = document.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  const context = copy.getContext('2d', { willReadFrequently: true })
  context.drawImage(canvas, 0, 0)
  const pixels = context.getImageData(0, 0, copy.width, copy.height).data
  e.finish(app, out, 4096)
  await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
  const live = exec.live()
  exec.dispose()
  device.destroy()

  const rc = document.createElement('canvas')
  const renderer = new THREE.WebGPURenderer({ canvas: rc })
  await renderer.init()
  renderer.setSize(128, 96)
  renderer.setClearColor(0x204060, 1)
  const camera = new THREE.PerspectiveCamera(50, 128 / 96, 0.5, 20)
  camera.position.set(0, 0.6, 5)
  const scene = new THREE.Scene()
  const sun = new THREE.DirectionalLight(0xffffff, 6)
  sun.position.set(2, 3, 4)
  scene.add(sun, new THREE.AmbientLight(0x8090a0, 0.8))
  const boxes = [0xff8040, 0x40a0ff, 0x60ff60, 0xffffff].map((color, i) => {
    const node = new THREE.Mesh(i % 2 ? new THREE.SphereGeometry(0.7, 24, 16) : new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }))
    node.position.set(i * 1.2 - 1.8, i % 2 * 0.8 - 0.4, i * -0.9)
    scene.add(node)
    return node
  })
  const other = new THREE.Scene()
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 0.2), new THREE.MeshBasicMaterial({ color: 0x60c0ff }))
  box.position.set(0, 0.6, 0.5)
  other.add(box)
  for (let i = 1; i <= 200; i++) {
    await new Promise(requestAnimationFrame)
    boxes.forEach((b, k) => b.rotation.set(0.2 * i, 0.4 * k, 0))
    if (i === 100) renderer.setSize(96, 72)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.dithering = false
    renderer.autoClear = true
    renderer.render(scene, camera)
    renderer.toneMapping = THREE.NoToneMapping
    renderer.dithering = true
    renderer.autoClear = false
    renderer.render(other, camera)
  }
  const ref = document.createElement('canvas')
  ref.width = rc.width
  ref.height = rc.height
  const refContext = ref.getContext('2d', { willReadFrequently: true })
  refContext.drawImage(rc, 0, 0)
  const want = refContext.getImageData(0, 0, ref.width, ref.height).data
  const used = renderer.backend.device
  await renderer.dispose()
  used.destroy()
  let near = 0, total = 0
  if (want.length === pixels.length) {
    for (let i = 0; i < pixels.length; i += 4) {
      total++
      if ([0, 1, 2, 3].every(c => Math.abs(pixels[i + c] - want[i + c]) <= 4)) near++
    }
  }
  return { after5, after99, after100, final: { ...counts }, errors, live, size, rsize: [ref.width, ref.height], share: near / Math.max(total, 1) }
}

// Runs in the page. The share of the pixels that are within four levels in each frame.
async function compare([kind, FRAMES]) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const effects = Object.assign({}, ...await Promise.all(['display/GaussianBlurNode', 'display/BloomNode', 'display/FXAANode', 'display/hashBlur', 'display/Lut3DNode', 'utils/Raymarching'].map(name => import(`/node_modules/three/examples/jsm/tsl/${name}.js`))))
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
  const images = []
  const read = (canvas, keep) => {
    const copy = document.createElement('canvas')
    copy.width = 128
    copy.height = 96
    const context = copy.getContext('2d', { willReadFrequently: true })
    context.drawImage(canvas, 0, 0)
    if (keep) images.push(copy.toDataURL())
    return context.getImageData(0, 0, 128, 96).data
  }
  const canvas = document.createElement('canvas'), pictures = []
  let records = [], made = 0
  const exec = executor(device, canvas, e.memory, (code, payload) => records.push([code, payload.length + 2, ...payload]), text => errors.push(text))
  const app = e.make(kind)
  for (let i = 0; i < FRAMES; i++) {
    const before = created
    if (e.step(app, out, 4096) !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    pictures.push(read(canvas, i === FRAMES - 1))
    made = created - before
    await device.queue.onSubmittedWorkDone()
  }
  e.finish(app, out, 4096)
  await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
  const live = exec.live()
  exec.dispose()
  device.destroy()

  const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas'), antialias: [9, 20, 30, 45, 46].includes(kind), reversedDepthBuffer: kind === 26, logarithmicDepthBuffer: kind === 61 || kind === 62 })
  await renderer.init()
  renderer.setSize(128, 96)
  renderer.setClearColor(0x204060, kind === 7 ? 0.5 : 1)
  const scene = new THREE.Scene(), camera = kind === 25 ? new THREE.OrthographicCamera(-3, 3, 2.25, -2.25, 0.5, 20) : new THREE.PerspectiveCamera(50, 128 / 96, 0.5, 20)
  camera.position.set(0, 0.6, 5)
  const sun = new THREE.DirectionalLight(0xffffff, 6)
  sun.position.set(2, 3, 4)
  scene.add(sun, new THREE.AmbientLight(0x8090a0, 0.8))
  const boxes = [0xff8040, 0x40a0ff, 0x60ff60, 0xffffff].map((color, i) => {
    const node = new THREE.Mesh(i % 2 ? new THREE.SphereGeometry(0.7, 24, 16) : new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }))
    node.position.set(i * 1.2 - 1.8, i % 2 * 0.8 - 0.4, i * -0.9)
    if (i === 2) node.layers.enable(3)
    scene.add(node)
    return node
  })
  if (kind === 65) {
    const T = await import('three/tsl')
    scene.position.set(1e7, 2e6, -3e6)
    scene.add(camera)
    renderer.highPrecision = true
    if (!renderer.highPrecision) throw Error('highPrecision')
    boxes[0].material = new THREE.MeshBasicNodeMaterial()
    boxes[0].material.colorNode = T.highpModelViewMatrix.mul(T.vec4(T.positionLocal, 1)).xyz.mul(0.2).abs()
  }
  const tone = [THREE.ACESFilmicToneMapping, THREE.ReinhardToneMapping, THREE.CineonToneMapping, THREE.AgXToneMapping, THREE.NeutralToneMapping, THREE.LinearToneMapping]
  if (kind <= 5) renderer.toneMapping = tone[kind]
  if ([7, 8, 9, 11, 15, 28, 29, 66].includes(kind)) renderer.toneMapping = tone[0]
  if (kind === 5) renderer.toneMappingExposure = 0.6
  if (kind === 6 || kind === 15) renderer.dithering = true
  if (kind === 8) { renderer.setViewport(10, 6, 90, 70); renderer.setScissor(20, 12, 60, 50); renderer.setScissorTest(true) }
  let draw = () => renderer.render(scene, camera)
  if (kind === 24) {
    const material = new THREE.NodeMaterial()
    material.fragmentNode = T.vec4(T.uv(), T.screenUV.x, 1)
    const quad = new THREE.QuadMesh(material)
    draw = () => quad.render(renderer)
  } else if (kind >= 40 && kind <= 47 || kind === 60 || kind === 62) {
    for (let i = 0; i < 2; i++) {
      const material = new THREE.MeshBasicNodeMaterial({ transparent: true }), away = T.screenUV.add(T.vec2(0.05, 0.02))
      if (kind === 40 || kind === 45) material.colorNode = T.viewportTexture(away).rgb.mul(T.vec3(0.6, 1, 0.8))
      if (kind === 41) material.colorNode = T.viewportMipTexture(away, 2).rgb
      if (kind === 42) material.colorNode = T.viewportSharedTexture(away).rgb.mul(0.7)
      if (kind === 43 || kind === 46 || kind === 62) material.colorNode = T.vec3(T.viewportLinearDepth.mul(3), T.linearDepth().mul(3), T.depth)
      if (kind === 60) material.colorNode = T.vec3(T.viewportDepthTexture(away).r.oneMinus().mul(9), T.viewportDepthTexture().r.oneMinus().mul(9), 0.2)
      if (kind === 44) material.colorNode = T.viewportSharedTexture(T.viewportSafeUV(away)).rgb.mul(T.vec3(1, 0.7, 1))
      if (kind === 47) material.colorNode = T.viewportOpaqueMipTexture(away).level(1.5).rgb.mul(0.8)
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.6), material)
      glass.position.set(i - 0.4, i * 0.4 - 0.2, 0.9 - i * 1.6)
      scene.add(glass)
    }
  } else if (kind === 48 || kind === 49) {
    const map = new THREE.FramebufferTexture(48, 40), wall = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.4), new THREE.MeshBasicMaterial({ map }))
    // r188 refuses its own copy from the canvas, and after a draw that reads the texture before the first copy: the formats differ.
    const target = new THREE.RenderTarget(128, 96, { type: THREE.HalfFloatType })
    wall.position.set(-0.6, 0.6, 1.5)
    scene.add(wall)
    draw = () => {
      wall.visible = false
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.copyFramebufferToTexture(map, kind === 48 ? new THREE.Vector2(30, 20) : new THREE.Vector4(50, 24, 30, 20))
      renderer.setRenderTarget(null)
      wall.visible = true
      renderer.render(scene, camera)
    }
  } else if (kind === 39) {
    const nodes = [T.modelScale.mul(0.4), T.modelPosition.mul(0.3).add(0.5), T.modelDirection.mul(0.5).add(0.5), T.modelWorldMatrixInverse.mul(T.vec4(T.cameraPosition, 1)).xyz.mul(0.1).add(0.5)]
    boxes.forEach((box, i) => {
      box.material = new THREE.MeshBasicNodeMaterial()
      const edge = T.vec3(T.modelViewPosition.z.mul(-0.1), T.cameraNear, T.cameraFar.mul(0.03))
      box.material.colorNode = T.select(T.positionLocal.y.greaterThan(0.2), edge, T.select(T.positionLocal.y.lessThan(-0.2), T.highpModelNormalViewMatrix.mul(T.normalLocal).abs(), nodes[i]))
      box.scale.set(1, 0.8 + 0.1 * i, 1.3)
    })
  } else if (kind === 56 || kind === 57) {
    const other = new THREE.Scene(), flat = kind === 57
    other.background = new THREE.Color(0x203040)
    for (let i = 0; i < 3; i++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.MeshBasicMaterial({ color: [0xff8040, 0x40a0ff, 0x60ff60][i] }))
      box.position.set(i * 1.3 - 1.3, 0.1 + i * 0.3, i * -0.5)
      box.rotation.y = 0.5
      other.add(box)
    }
    const ground = flat ? T.reflector({ resolutionScale: 0.5, bounces: false, depth: true, generateMipmaps: true }) : T.reflector()
    ground.target.rotation.x = -THREE.MathUtils.degToRad(90)
    ground.target.position.y = -0.6
    other.add(ground.target)
    const floor = new THREE.MeshBasicNodeMaterial()
    if (flat) {
      const deep = ground.getDepthNode()
      ground.uvNode = ground.uvNode.add(T.uv().mul(20).sin().mul(0.01))
      floor.colorNode = ground.rgb.mul(0.8).add(deep.sample(T.screenUV.flipX()).r.oneMinus().mul(4).mul(0.2)).add(ground.sample(T.screenUV.flipX()).level(2).rgb.mul(0.3))
    } else floor.colorNode = ground.rgb.mul(T.vec3(0.9, 0.7, 0.7))
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), floor)
    plane.rotation.x = -THREE.MathUtils.degToRad(90)
    plane.position.y = -0.6
    other.add(plane)
    if (!flat) {
      const wall = T.reflector({ samples: 4 })
      wall.target.position.z = -2
      wall.target.rotation.y = 0.2
      other.add(wall.target)
      const material = new THREE.MeshBasicNodeMaterial()
      material.colorNode = wall.rgb.mul(T.vec3(0.7, 0.7, 0.9))
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5, 3), material)
      mesh.position.copy(wall.target.position)
      mesh.rotation.copy(wall.target.rotation)
      other.add(mesh)
    }
    draw = () => renderer.render(other, camera)
  } else if (kind === 36) {
    const material = new THREE.NodeMaterial(), other = new THREE.Scene()
    material.side = THREE.BackSide
    material.fragmentNode = T.Fn(() => {
      const sum = T.vec3(0).toVar()
      effects.RaymarchingBox(16, ({ positionRay, stepSize }) => sum.addAssign(positionRay.add(0.5).mul(stepSize)))
      return T.vec4(sum, 1)
    })()
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material)
    box.scale.set(3, 2, 2)
    box.rotation.y = 0.6
    other.add(box)
    draw = () => renderer.render(other, camera)
  } else if (kind >= 10 && kind !== 28 && kind !== 65) {
    const pass = kind === 16 ? T.depthPass(scene, camera) : kind === 58 ? T.toonOutlinePass(scene, camera, new THREE.Color(0.2, 0, 0.6), 0.03) : kind === 59 ? T.toonOutlinePass(scene, camera, new THREE.Color(1, 1, 0), 0.05, 0.5) : T.pass(scene, camera), color = pass.getTextureNode()
    let output = color
    const gray = node => T.vec4(T.vec3(node), 1)
    if (kind === 12) { pass.setMRT(T.mrt({ output: T.output, normal: T.normalView })); output = T.select(T.screenUV.x.greaterThan(0.5), T.vec4(pass.getTextureNode('normal').xyz.mul(0.5).add(0.5), 1), color) }
    if ([13, 25, 26, 30, 61].includes(kind)) output = gray(pass.getLinearDepthNode().mul(3))
    if (kind === 14) output = gray(pass.getViewZNode().mul(-0.1))
    if (kind === 67) { pass.setMRT(T.mrt({ output: T.output, mask: T.normalView.x.mul(0.5).add(0.5).mul(0.04) })); pass.getTexture('mask').type = THREE.UnsignedByteType; output = T.vec4(T.vec3(pass.getTextureNode('mask').x.mul(25)), 1) }
    if (kind === 66) { pass.setMRT(T.mrt({ output: T.output.renderOutput() })); output = T.renderOutput(color) }
    if (kind === 15) output = T.renderOutput(color).mul(T.vec4(1, 0.8, 1, 1))
    if (kind === 16) output = gray(pass.mul(3))
    if (kind === 63) { pass.lighting = new THREE.Lighting(); pass.lighting.enabled = false; boxes[0].material = new THREE.MeshNormalMaterial() }
    if (kind === 64) await pass.compileAsync(renderer)
    if (kind === 64) output = T.vec4(T.passTexture(pass, pass.getTexture('output')).rgb.oneMinus(), 1)
    if (kind === 17) pass.setResolutionScale(0.5)
    if (kind === 52) {
      pass.setMRT(T.mrt({ output: T.output, mask: T.float(0) }))
      boxes[0].material = new THREE.MeshStandardNodeMaterial({ color: 0xffcc40, roughness: 0.5 })
      boxes[0].material.mrtNode = T.mrt({ mask: T.output.add(0.2) })
      boxes[1].material = new THREE.MeshBasicNodeMaterial({ color: 0x4060ff })
      boxes[1].material.mrtNode = T.mrt({ mask: T.normalView.mul(0.5).add(0.5), output: T.vec4(T.uv(), 0, 1) })
      output = T.select(T.screenUV.y.greaterThan(0.5), pass.getTextureNode('mask'), color)
    }
    if (kind === 55) {
      const ping = new THREE.StorageTexture(32, 24), pong = new THREE.StorageTexture(8, 8), volume = new THREE.Storage3DTexture(8, 8, 8), i = T.instanceIndex
      pong.type = THREE.HalfFloatType
      pong.setSize(32, 24)
      volume.generateMipmaps = false
      // The Blood side asserts the same values.
      const layers = new THREE.StorageArrayTexture(4, 4, 2)
      layers.setSize(8, 4, 3)
      volume.setSize(8, 8, 8)
      const facts = [layers.isStorageTexture, layers.isArrayTexture, layers.image.depth === 3, layers.image.width === 8, volume.isStorageTexture, volume.is3DTexture, !volume.isData3DTexture, volume.wrapR === THREE.ClampToEdgeWrapping,
        ping.isStorageTexture, !ping.is3DTexture, ping.minFilter === THREE.LinearFilter, ping.generateMipmaps]
      if (facts.some(fact => fact !== true)) throw Error('storage textures: ' + facts)
      const first = T.Fn(() => {
        const x = i.mod(32), y = i.div(32)
        T.textureStore(ping, T.uvec2(x, y), T.vec4(x.toFloat().div(32), y.toFloat().div(24), x.add(y).mod(4).toFloat().div(4), 1)).toWriteOnly()
      })().compute(768)
      const from = T.storageTexture(ping).toReadOnly(), to = T.storageTexture(pong).setAccess(THREE.NodeAccess.WRITE_ONLY)
      const second = T.Fn(() => {
        const at = T.ivec2(i.mod(32), i.div(32))
        const sum = from.load(at.add(T.ivec2(-1, 1))).add(from.load(at)).add(from.load(at.add(T.ivec2(1, -1))))
        T.textureStore(to, at, T.vec4(sum.rgb.div(2), 1))
      })().compute(768)
      const third = T.Fn(() => {
        const at = T.uvec3(i.mod(8), i.div(8).mod(8), i.div(64))
        T.textureStore(T.storageTexture3D(volume), at, T.vec4(T.vec3(at).div(8).add(T.texture(ping, T.vec2(0.5, 0.5)).level(0).b.mul(0.2)), 1))
      })().compute(512)
      renderer.compute(first)
      renderer.compute([second, third])
      const level = new THREE.StorageTexture(16, 1)
      level.type = THREE.FloatType
      level.format = THREE.RedFormat
      level.minFilter = level.magFilter = THREE.NearestFilter
      level.generateMipmaps = false
      const both = T.storageTexture(level).toReadWrite()
      const fourth = T.Fn(() => { T.textureStore(both, T.uvec2(T.instanceIndex, 0), T.vec4(both.load(T.ivec2(T.instanceIndex, 0)).r.add(T.float(T.instanceIndex).div(20)))) })().compute(16)
      renderer.compute(fourth)
      renderer.compute(fourth)
      const at = T.uv()
      const top = T.select(at.x.greaterThan(0.5), T.texture(ping, at), T.texture(pong, at))
      const low = T.select(at.x.greaterThan(0.5), T.texture3D(volume, T.vec3(at, 0.7)), T.texture(ping, at).level(3))
      output = T.select(at.y.greaterThan(0.9), T.vec4(T.textureLoad(level, T.ivec2(at.x.mul(16), 0)).rgb, 1), T.select(at.y.greaterThan(0.5), top, low))
    }
    if (kind === 53 || kind === 54) {
      const make = more => {
        const bytes = []
        for (let z = 0; z < 4; z++) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) bytes.push(255 - x * 80, 255 - Math.floor(y * y * 28 % 256 / more), (z * 85 + x * 30) % 256, 255)
        const lut = new THREE.Data3DTexture(new Uint8Array(bytes), 4, 4, 4)
        lut.minFilter = lut.magFilter = THREE.LinearFilter
        lut.needsUpdate = true
        return lut
      }
      const first = make(1), second = make(2)
      if (kind === 53) {
        const lut = output = effects.lut3D(color, T.texture3D(first), 2, T.uniform(0.3))
        if (lut.inputNode === undefined) throw Error('inputNode')
        lut.lutNode.value = second
        lut.size.value = 4
        lut.intensityNode.value = 0.8
      } else {
        const at = T.vec3(T.uv(), 0.4), volume = T.texture3D(first, at)
        const left = T.select(T.uv().y.greaterThan(0.5), volume.rgb, T.texture3DLoad(first, T.ivec3(at.mul(4))).rgb)
        const right = T.select(T.uv().y.greaterThan(0.5), T.texture3D(first).normal(at).mul(0.5).add(0.5), T.texture3DLevel(first, at.mul(0.9), T.float(0)).rgb)
        output = T.vec4(T.select(T.uv().x.greaterThan(0.5), left, right), 1)
      }
    }
    if (kind === 50 || kind === 51) {
      const first = T.pass(scene, camera)
      first.setMRT(T.mrt({ output: T.output, normal: T.normalView }))
      const glow = T.builtinIndirectDiffuseContext(T.vec4(T.screenUV.mul(3), 1, 0.5))
      output = first.getTextureNode().mul(0.2).add(color)
      pass.contextNode = T.builtinAOContext(first.getTextureNode('normal').sample(T.screenUV).x.mul(0.5).add(0.5))
      if (kind === 51) renderer.contextNode = glow
    }
    if (kind === 18) { const half = T.rtt(color.mul(0.5)); output = half.add(T.convertToTexture(half).sample(T.uv().add(0.05))) }
    if (kind === 19) output = color.mul(0.5).add(pass.getPreviousTextureNode().mul(0.5))
    if (kind === 21) pass.overrideMaterial = new THREE.MeshNormalMaterial()
    if (kind === 22) { const layers = new THREE.Layers(); layers.set(3); pass.setLayers(layers) }
    if (kind === 58 || kind === 59) {
      scene.background = new THREE.Color(0x305030)
      boxes[0].material = new THREE.MeshToonMaterial({ color: 0xff8040 })
      boxes[1].material = new THREE.MeshToonNodeMaterial({ color: 0x40a0ff })
      boxes[1].material.positionNode = T.positionLocal.mul(T.vec3(1.2, 0.8, 1))
      boxes[3].material = new THREE.MeshToonMaterial({ color: 0x80ff80 })
    }
    if (kind === 29) pass.setScissor(20, 10, 70, 60)
    if (kind === 31) output = effects.gaussianBlur(color)
    if (kind === 32) output = effects.gaussianBlur(color, T.vec2(1.5, 0.5), 3, { resolutionScale: 0.5, premultipliedAlpha: true })
    if (kind === 33) output = color.add(effects.bloom(color, 0.9, 0.4, 0.2))
    if (kind === 34) output = effects.fxaa(color)
    if (kind === 35) output = effects.hashBlur(color, T.float(0.03), { repeats: T.float(20) })
    if (kind === 37) output = T.vec4(T.vec2(T.textureSize(color)).div(200), color.level(0).x, 1)
    if (kind === 38) output = effects.fxaa(T.renderOutput(color.add(effects.bloom(color, 0.9, 0.4, 0.2))))
    const target = new THREE.RenderTarget(80, 60)
    if (kind === 23) output = T.texture(target.texture)
    if (kind === 27) {
      const other = new THREE.Scene(), material = new THREE.MeshBasicNodeMaterial()
      material.colorNode = color
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), material)
      wall.rotation.y = 0.5
      other.add(wall)
      draw = () => renderer.render(other, camera)
    } else {
      const pipeline = new THREE.RenderPipeline(renderer, output)
      if (kind === 15 || kind === 38 || kind === 66) pipeline.outputColorTransform = false
      draw = () => {
        if (kind === 23) {
          renderer.setOutputRenderTarget(target)
          renderer.toneMapping = tone[0]
          renderer.render(scene, camera)
          renderer.toneMapping = THREE.NoToneMapping
          renderer.setOutputRenderTarget(null)
          // r188 leaves the output target as the render target.
          renderer.setRenderTarget(null)
        }
        pipeline.render()
      }
    }
  }
  const shares = []
  let colors = 0
  for (let i = 0; i < FRAMES; i++) {
    await new Promise(requestAnimationFrame)
    boxes.forEach((box, k) => box.rotation.set(0.2 * (i + 1), 0.4 * k, 0))
    if (kind === 28 && i === 2) renderer.toneMapping = THREE.AgXToneMapping
    draw()
    const theirs = read(renderer.domElement, i === FRAMES - 1), ours = pictures[i]
    let same = 0
    const seen = new Set()
    for (let k = 0; k < ours.length; k += 4) {
      if ([0, 1, 2, 3].every(c => Math.abs(ours[k + c] - theirs[k + c]) <= 4)) same++
      seen.add(theirs[k] << 16 | theirs[k + 1] << 8 | theirs[k + 2])
    }
    colors = seen.size
    shares.push(same * 4 / ours.length)
  }
  const used = renderer.backend.device
  await renderer.dispose()
  used.destroy()
  return { shares, live, made, colors, errors, images }
}
