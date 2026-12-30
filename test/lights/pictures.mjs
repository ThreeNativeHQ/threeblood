// The light and shadow pictures against r188, in one page. The Blood side of the scenes is ./pictures.blood.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const LIGHTS = ['ambient', 'hemisphere', 'directional', 'point', 'point decay 1', 'spot', 'spot sharp', 'rectangle', 'projector', 'sun', 'projector wide', 'many', 'in a group', 'layers', 'no lighting', 'empty grid', 'spot map', 'IES spot', 'spot maps and projector']
export const SHADOWS = ['directional', 'spot', 'point', 'cascades', 'sun', 'projector', 'settings', 'several', 'autoUpdate', 'point settings']
export const TYPES = ['pcf', 'basic', 'vsm', 'pcf soft']
// Case 21 with a render call in a callback. r188 has the same picture without it.
const NESTED = 61
// What the lists above do not have: settings that change alone, and mixes of maps.
const MORE = { 61: 'nested call', 62: 'vsm blur settings', 63: 'vsm and a large point', 64: 'pcf sides', 65: 'vsm sides', 66: 'edited geometry', 67: 'pcf frozen maps', 68: 'vsm frozen maps', 69: 'shadow camera layers', 70: 'cascade layers', 71: 'sun frozen maps', 72: 'cascades frozen',
  73: 'instances', 74: 'cascade map size', 75: 'opaque or transparent', 76: 'shadow dispose', 77: 'vsm order', 78: 'geometry in a callback',
  79: 'frozen, off and on', 80: 'sun layers', 81: 'layers of a large point', 82: 'compile', 83: 'many render calls', 84: 'far geometry in a callback', 85: 'frozen and a new type', 86: 'frozen and a new distance',
  87: 'shadow callbacks', 88: 'shadow callbacks, cascades', 89: 'shadow callbacks, vsm', 90: 'shadow callbacks, render', 91: 'spot map and shadow', 92: 'filterNode and biasNode', 93: 'PCFShadowFilter in a filterNode', 94: 'cascades, practical', 95: 'cascades, uniform', 96: 'cascades, logarithmic', 97: 'transmitted point', 98: 'transmitted spot', 99: 'transmitted sun', 100: 'low sun, caster behind the view' }
const FREEZES = [67, 68, 71]
const FRAMES = 9

// The same scenes as an app of the native host. The time of the frame selects the scene.
export function nativeApp(root) {
  const app = join(root, 'pictures')
  mkdirSync(app)
  const source = readFileSync('test/lights/pictures.blood', 'utf8')
  writeFileSync(join(app, 'package.blood'), `Package {
    name: "pictures"
    src: "."
    entry: "pictures.start"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
  writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace lights_test', 'namespace pictures') + `
pub fn start(width: f64, height: f64) -> App { let _ = width+height; openPicture(0) }
pub fn resize(mut app: App, width: f64, height: f64) { app.renderer.setSize(width, height) }
pub fn animate(mut app: App, time: f64) {
    let kind = (time/1000.0).to_u32()
    if app.frames == 0 && kind != app.kind { app = openPicture(kind) }
    step(mut app)
}
`)
  execFileSync('tools/native/build', [app, join(root, 'native')], { stdio: 'inherit', timeout: 600000 })
}
function nativePicture(root, kind, frames) {
  const out = join(root, 'native', 'out.png')
  const run = spawnSync(join(root, 'native', 'threeblood-host'), [join(root, 'native', 'app.so')], { encoding: 'utf8', timeout: 60000,
    env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: String(frames), STRESS_OUT: out } })
  assert.equal(run.status, 0, run.stderr || String(run.signal))
  assert.doesNotMatch(run.stderr, /error/i)
  return readFileSync(out).toString('base64')
}

export async function pictures(page, root) {
  const build = '/node_modules/three/build/three.webgpu.js'
  await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
  await page.evaluate(setup, FREEZES)
  const only = process.env.KIND?.split(',').map(Number)
  const kinds = [...LIGHTS.keys(), ...TYPES.flatMap((_, t) => SHADOWS.map((_, i) => 20 + t * 10 + i)), ...Object.keys(MORE).map(Number)].filter(kind => !only || only.includes(kind))
  const failures = []
  for (const kind of kinds) {
    const name = MORE[kind] ?? (kind < 20 ? LIGHTS[kind] : `${TYPES[Math.floor(kind / 10) - 2]} ${SHADOWS[kind % 10]}`)
    const { shares, draws, live, errors, images, largest, logs } = await page.evaluate(([kind, frames, keep]) => window.run(kind, frames, keep), [kind, FRAMES, !!process.env.CAPTURE])
    // Within 2 levels for the lights, and within 8 levels for the shadows.
    // Case 72 differs by few pixels when the frozen map misses a caster.
    const limit = kind === 72 ? 0.9999 : kind < 20 || kind >= 60 ? 0.999 : 0.99
    const worst = Math.min(...shares)
    console.log(`${String(kind).padStart(2)} ${name.padEnd(24)} ${(worst * 100).toFixed(3)}%  shadow draws ${draws.join(' ')}`)
    if (images) {
      mkdirSync(process.env.CAPTURE, { recursive: true })
      images.forEach((url, i) => writeFileSync(resolve(process.env.CAPTURE, `${kind}-${Math.floor(i / 2)}-${i % 2 ? 'r188' : 'blood'}.png`), Buffer.from(url.split(',')[1], 'base64')))
    }
    // Moving casters over the casters that stay, then the last frame.
    const native = []
    if (!process.env.WEB) for (const frames of [4, FRAMES]) native.push(await page.evaluate(([png, frame, levels]) => window.compare(png, frame, levels), [nativePicture(root, kind, frames), frames - 1, kind < 20 ? 2 : 8]))
    if (native.length) console.log(`   native ${native.map(s => (s * 100).toFixed(3) + '%').join(' ')}`)
    if (Math.min(...native) < limit) failures.push(`${name}: native ${native.join(' ')}`)
    if (errors.length) failures.push(`${name}: ${errors.slice(0, 3).join('\n')}`)
    if (worst < limit) failures.push(`${name}: ${shares.map(s => (s * 100).toFixed(2)).join(' ')}`)
    if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
    if (kind < 20) { if (draws.some(n => n !== 0)) failures.push(`${name}: draws shadows`) }
    else if (![NESTED, ...FREEZES, 78, 79, 82, 84, 87, 88, 89, 90].includes(kind) && (draws[0] === 0 || draws[1] !== 0 || draws[6] !== 0)) failures.push(`${name}: a frame in which nothing moves draws ${draws[1]} and ${draws[6]} casters`)
    // The callbacks of the shadow maps, with their arguments, in the order of r188. A frame has some without a frozen map.
    logs.forEach(([ours, theirs], i) => { if (ours !== theirs) failures.push(`${name}: calls of frame ${i}:\n  ${ours}\n  r188 ${theirs}`) })
    if (kind >= 87 && kind < 91 && !logs[0][1]) failures.push(`${name}: r188 has no calls`)
    // Seven layers of 1024 texels, not of three faces side by side.
    if (kind === 81 && largest > 30e6) failures.push(`${name}: a texture with ${largest} bytes`)
    // The second frame with the same moving caster copies the casters that stay.
    if (kind >= 20 && kind < 60 && kind % 10 !== 8 && draws[3] > draws[2] / 2) failures.push(`${name}: one moving caster draws ${draws[3]} casters`)
    if (kind === 23 && draws[8] <= 6) failures.push(`${name}: a new type of shadow map keeps the casters of the old one`)
    if (kind === 62 && draws.slice(1).some(n => n !== 0)) failures.push(`${name}: a new blur draws the casters again: ${draws.join(' ')}`)
    // Three cascades and one caster that moved: at most one copy and one draw each.
    if (kind >= 20 && kind < 60 && kind % 10 === 3 && draws[7] > 6) failures.push(`${name}: a small move of the camera draws ${draws[7]} casters`)
  }
  assert.deepEqual(failures, [])
  const { counts, grew, errors } = await page.evaluate(() => window.churn(600))
  assert.deepEqual(errors, [])
  assert.equal(grew, 0, 'lights with shadows grow the memory')
  assert.deepEqual([...new Set(counts)], [counts[0]], 'lights with shadows leave GPU objects')
  console.log(`600 frames with a new light and shadow each keep ${counts[0]} live GPU objects`)
  return kinds.length
}

// Runs in the page.
async function setup(freezes) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const addon = path => import('/node_modules/three/examples/jsm/' + path)
  const { CSMShadowNode } = await addon('csm/CSMShadowNode.js')
  const { LightProbeGrid } = await addon('lighting/LightProbeGrid.js')
  const { SunLight } = await addon('lights/SunLight.js')
  const { SunLightNode } = await addon('lights/SunLightNode.js')
  const { RectAreaLightTexturesLib } = await addon('lights/RectAreaLightTexturesLib.js')
  THREE.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init())
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const out = e.blood_alloc(1024, 16), text = e.blood_alloc(1 << 18, 16)
  const device = await (await navigator.gpu.requestAdapter()).requestDevice()
  let errors = []
  device.onuncapturederror = event => errors.push(event.error.message)
  // The bytes of the largest depth texture.
  let largest = 0
  const create = device.createTexture
  device.createTexture = function (d) { const [w, h = 1, n = 1] = d.size.width ? [d.size.width, d.size.height, d.size.depthOrArrayLayers] : d.size; if (d.format === 'depth32float') largest = Math.max(largest, w * h * n * 4); return create.call(this, d) }
  // Transmitted shadows attach color too. Identify the shadow passes by their depth format.
  const shadowViews = new WeakSet(), view = GPUTexture.prototype.createView
  GPUTexture.prototype.createView = function (...args) {
    const result = view.apply(this, args)
    if (this.format === 'depth32float') shadowViews.add(result)
    return result
  }
  let drawn = 0
  const depth = new WeakSet(), begin = GPUCommandEncoder.prototype.beginRenderPass
  GPUCommandEncoder.prototype.beginRenderPass = function (d) { const pass = begin.call(this, d); if (shadowViews.has(d.depthStencilAttachment?.view)) depth.add(pass); return pass }
  for (const name of ['draw', 'drawIndexed']) {
    const draw = GPURenderPassEncoder.prototype[name]
    GPURenderPassEncoder.prototype[name] = function (...args) { if (depth.has(this)) drawn += args[1] ?? 1; return draw.apply(this, args) }
  }
  const read = (canvas, images) => {
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    const context = copy.getContext('2d', { willReadFrequently: true })
    context.drawImage(canvas, 0, 0)
    images?.push(copy.toDataURL())
    return context.getImageData(0, 0, canvas.width, canvas.height).data
  }

  function ball(radius) {
    const positions = [], normals = [], index = []
    for (let j = 0; j < 17; j++) for (let i = 0; i < 25; i++) {
      const a = i / 24 * 2 * Math.PI, b = j / 16 * Math.PI
      for (const v of [-Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b)]) { positions.push(v * radius); normals.push(v) }
      if (i < 24 && j < 16) {
        const k = j * 25 + i
        if (j !== 0) index.push(k + 1, k, k + 26)
        if (j !== 15) index.push(k, k + 25, k + 26)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    g.setIndex(index)
    return g
  }
  const at = (light, x, y, z) => { light.position.set(x, y, z); return light }
  const cast = (light, size) => { light.castShadow = true; light.shadow.mapSize.set(size, size); light.shadow.bias = -0.002; return light }
  const box = (light, size) => { Object.assign(light.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 30 }); return light }
  const directional = () => at(new THREE.DirectionalLight(0xffeedd, 3), 4, 7, 3)
  const point = () => at(new THREE.PointLight(0xffddaa, 40, 12), 1, 3.5, 1.5)
  function picture() {
    const bytes = []
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) bytes.push(x * 16, y * 16, (x >> 2) + (y >> 2) & 1 ? 255 : 40, 255)
    const t = new THREE.DataTexture(new Uint8Array(bytes), 16, 16)
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.magFilter = THREE.LinearFilter
    t.generateMipmaps = true
    t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return t
  }
  // The tilt angle goes along x and the twist along y.
  function profile() {
    const bytes = []
    for (let y = 0; y < 36; y++) for (let x = 0; x < 90; x++) bytes.push(x < 24 ? 255 - x * 6 - (y % 9 < 4 ? 80 : 0) : 0)
    const t = new THREE.DataTexture(new Uint8Array(bytes), 90, 36, THREE.RedFormat)
    t.minFilter = t.magFilter = THREE.LinearFilter
    t.unpackAlignment = 1
    t.needsUpdate = true
    return t
  }
  const spot = penumbra => at(new THREE.SpotLight(0xddeeff, 120, 20, 0.5, penumbra), -3, 6, 3)
  const projector = () => at(new THREE.ProjectorLight(0xddffee, 120, 20, 0.5, 0.4), -3, 6, 3)
  const sun = () => at(new SunLight(0xffeedd, 3), 4, 7, 3)
  const rect = () => { const light = at(new THREE.RectAreaLight(0xffffff, 8, 3, 2), -1, 2.5, 4); light.lookAt(0, 0.5, 0); return light }

  function lights(kind, scene) {
    const add = light => { scene.add(light); return light }
    let l
    if (kind >= 20) {
      add(new THREE.AmbientLight(0xffffff, 0.3))
      if (kind === 63) add(cast(point(), 2048))
      if (freezes.includes(kind)) { add(cast(spot(0.3), 256)); add(cast(point(), 128)) }
      if (kind === 71) { l = add(cast(sun(), 512)); l.shadow.camera.far = 40; return l }
      if (kind === 73) {
        const many = add(new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x8844aa, roughness: 0.7 }), 3))
        for (let i = 0; i < 3; i++) many.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i - 1, 2.6, 0.5))
        many.castShadow = true
        many.frustumCulled = false
      }
      if (kind === 80) { l = add(cast(sun(), 512)); l.shadow.camera.far = 40; return l }
      if (kind === 81) add(cast(point(), 1024))
      if (kind === 87) add(cast(point(), 256))
      if (kind === 92) {
        add(cast(spot(0.3), 256))
        l = add(box(cast(directional(), 512), 8))
        const { Fn, texture, vogelDiskSample, float } = THREE.TSL
        l.shadow.filterNode = Fn(({ depthTexture, shadowCoord, shadow }) => {
          const tap = i => texture(depthTexture, shadowCoord.xy.add(vogelDiskSample(i, 5, 0.7).mul(12 * shadow.radius / shadow.mapSize.x))).compare(shadowCoord.z)
          return tap(0).add(tap(1), tap(2), tap(3), tap(4)).div(5)
        })
        l.shadow.biasNode = float(-0.01)
        return l
      }
      if (kind === 93) {
        l = add(cast(spot(0.3), 512))
        const { Fn, PCFShadowFilter, BasicShadowFilter } = THREE.TSL
        l.shadow.filterNode = Fn(({ depthTexture, shadowCoord, shadow, depthLayer }) => {
          const p = { depthTexture, shadowCoord, shadow, depthLayer }
          return PCFShadowFilter(p).mul(0.5).add(BasicShadowFilter(p).mul(0.25)).add(0.25)
        })
        return l
      }
      if (kind === 97) return add(cast(point(), 256))
      if (kind === 98) return add(cast(spot(0.3), 512))
      if (kind === 99) { l = add(cast(sun(), 512)); l.shadow.camera.far = 40; return l }
      if (kind === 100) { l = add(cast(at(new THREE.DirectionalLight(0xffeedd, 3), 4, 5, 22), 512)); l.shadow.shadowNode = new CSMShadowNode(l, { maxFar: 40 }); return l }
      if (kind >= 94) { l = add(cast(directional(), 512)); l.shadow.shadowNode = new CSMShadowNode(l, kind === 94 ? { maxFar: 40 } : { cascades: 4, maxFar: 40, mode: kind === 95 ? 'uniform' : 'logarithmic' }); return l }
      if (kind === 91) { l = add(cast(spot(0.3), 512)); l.map = picture(); return l }
      if (kind === 89) { l = add(cast(at(new SunLight(0xffeedd, 2), 4, 7, 3), 512)); l.shadow.camera.far = 40; return add(cast(spot(0.3), 256)) }
      if (kind === 86) { l = add(cast(point(), 256)); l.distance = 5; return l }
      if (kind === 82) return add(cast(point(), 256))
      if (kind === 77) add(box(cast(at(new THREE.DirectionalLight(0xaaccff, 2), -4, 7, 2), 512), 8))
      if (kind === 70 || kind === 72 || kind === 74 || kind === 83 || kind === 88) {
        l = add(cast(directional(), kind === 83 ? 128 : 512))
        if (kind === 70) l.shadow.camera.layers.enable(1)
        l.shadow.shadowNode = new CSMShadowNode(l, { cascades: 3, maxFar: 30, mode: 'custom', lightMargin: 20, customSplitsCallback: (n, near, far, target) => target.push(0.15, 0.4, 1) })
        return l
      }
      if (kind >= 62) {
        l = add(box(cast(directional(), 512), 8))
        if (kind === 69) l.shadow.camera.layers.enable(1)
        return l
      }
      switch (kind % 10) {
        case 0: return add(box(cast(directional(), 512), 8))
        case 1: l = add(cast(spot(0.3), 512)); l.shadow.normalBias = 0.02; return l
        case 2: return add(cast(point(), 256))
        case 3: {
          l = add(cast(directional(), 512))
          l.shadow.shadowNode = new CSMShadowNode(l, { cascades: 3, maxFar: 30, mode: 'custom', lightMargin: 20, customSplitsCallback: (n, near, far, target) => target.push(0.15, 0.4, 1) })
          return l
        }
        case 4: l = add(cast(sun(), 512)); l.shadow.camera.far = 40; return l
        case 5: return add(cast(projector(), 512))
        case 6:
          l = add(box(cast(directional(), 512), 8))
          l.shadow.mapSize.set(512, 256)
          Object.assign(l.shadow, { radius: 3, intensity: 0.6, normalBias: 0.05, blurSamples: 5 })
          return l
        case 7:
          add(new THREE.HemisphereLight(0x88aaff, 0x443322, 0.5))
          add(cast(spot(0.3), 256))
          add(new THREE.PointLight(0xff4422, 10))
          add(cast(point(), 128))
          return add(box(cast(directional(), 512), 8))
        case 8: l = add(box(cast(directional(), 512), 8)); l.shadow.autoUpdate = false; l.shadow.needsUpdate = true; return l
        default: l = add(cast(point(), 256)); l.shadow.radius = 4; l.shadow.intensity = 0.5; return l
      }
    }
    switch (kind) {
      case 0: return add(new THREE.AmbientLight(0x8899aa, 2))
      case 1: return add(at(new THREE.HemisphereLight(0x88aaff, 0x664422, 2.5), 0.3, 1, 0.2))
      case 2: return add(directional())
      case 3: return add(point())
      case 4: return add(at(new THREE.PointLight(0xffddaa, 12, 0, 1), 1, 3.5, 1.5))
      case 5: return add(spot(0.3))
      case 6: return add(spot(0))
      case 7: return add(rect())
      case 8: return add(projector())
      case 9: return add(sun())
      case 10: l = add(projector()); l.aspect = 1.7; l.penumbra = 1; return l
      case 11:
        for (let i = 0; i < 20; i++) add(at(new THREE.PointLight(0x446688 + i * 0x0a0400, 3, 6), i % 5 * 2 - 4, 1.2, Math.floor(i / 5) * 2 - 3))
        add(new THREE.LightProbe())
        add(new THREE.AmbientLight(0x112233, 1))
        add(new THREE.HemisphereLight(0x88aaff, 0x664422, 0.5))
        add(at(new THREE.HemisphereLight(0x331100, 0x001133, 1), 1, 0, 0))
        add(rect())
        add(spot(0.5))
        add(new THREE.AmbientLight(0x221100, 1))
        return add(directional())
      case 12: {
        const group = new THREE.Group()
        group.position.set(1, 0.5, 0)
        group.rotation.y = 0.6
        scene.add(group)
        l = spot(0.3)
        l.target.position.set(1, 0, 1)
        group.add(l)
        scene.add(l.target)
        return l
      }
      case 16: l = add(spot(0.3)); l.map = picture(); return l
      case 17: { l = add(at(new THREE.IESSpotLight(0xddeeff, 120, 20, 0.5, 0.3), -3, 6, 3)); l.iesMap = profile(); const plain = add(at(new THREE.IESSpotLight(0xff8844, 60, 20, 0.4, 0.3), 3, 6, 3)); plain.map = picture(); return l }
      case 18: { const p = add(projector()); p.map = picture(); add(point()); l = add(at(new THREE.SpotLight(0xffddaa, 90, 20, 0.45, 0.5), 3, 6, 2)); l.map = picture(); add(at(new THREE.SpotLight(0x88ff88, 40, 20, 0.3, 0.5), 0, 6, 4)); return l }
      case 14: add(directional()); return add(new THREE.AmbientLight(0xffffff, 0.4))
      case 15: add(new LightProbeGrid(6, 4, 6, 2, 2, 2)); return add(directional())
      default:
        add(directional()).layers.set(1)
        add(point()).visible = false
        return add(new THREE.AmbientLight(0xffffff, 0.4))
    }
  }

  async function open(kind) {
    const canvas = document.createElement('canvas')
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false })
    renderer.library.addLight(SunLightNode, SunLight)
    await renderer.init()
    renderer.setSize(256, 256)
    renderer.setClearColor(0x204060, 1)
    renderer.shadowMap.enabled = kind >= 20
    if (kind === 75) renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    renderer.lighting = new THREE.Lighting()
    renderer.lighting.enabled = kind !== 14
    renderer.shadowMap.type = kind < 30 ? THREE.PCFShadowMap : kind < 40 ? THREE.BasicShadowMap : kind < 50 || [62, 63, 65, 68, 77, 89].includes(kind) ? THREE.VSMShadowMap : THREE.PCFSoftShadowMap
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60)
    camera.position.set(4, 4, 7)
    camera.lookAt(0, 0.5, 0)
    const put = (geometry, color, roughness, metalness, x, y, z) => {
      const node = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness, metalness }))
      node.position.set(x, y, z)
      node.castShadow = node.receiveShadow = true
      scene.add(node)
      return node
    }
    const floor = put(new THREE.BoxGeometry(14, 0.2, 14), 0xcccccc, 0.8, 0, 0, -0.1, 0)
    const wall = put(new THREE.BoxGeometry(0.6, 2.4, 1.6), 0xcc4422, 0.6, 0, -1.8, 1.2, -0.6)
    wall.rotation.y = 0.5
    put(ball(0.8), 0xddbb66, 0.25, 1, 1.6, 0.8, -0.8)
    put(ball(0.6), 0x3366cc, 0.4, 0, -0.2, 0.6, 1.6)
    const mover = put(new THREE.BoxGeometry(0.8, 0.8, 0.8), 0x44aa66, 1, 0, 0.4, 1.4, 0)
    if (kind === 100) mover.position.set(1.45, 3.07, 14.5)
    if (kind >= 97 && kind < 100) {
      renderer.shadowMap.transmitted = true
      renderer.shadowMap.type = THREE.PCFShadowMap
      mover.material.castShadowNode = THREE.TSL.vec4(1, 0.1, 0, 0.65)
      wall.material.castShadowNode = THREE.TSL.vec4(0, 1, 0.3, 1)
    }
    if (kind === 69 || kind === 70) mover.layers.set(1)
    if (kind === 64 || kind === 65 || kind === 88) { mover.geometry = new THREE.PlaneGeometry(1.6, 1.6); mover.material.side = THREE.DoubleSide }
    const light = lights(kind, scene)
    if (kind === 75) floor.material.transparent = true
    if (kind === 78) mover.position.set(3.2, 5.6, 2.4)
    if (kind === 84) mover.position.set(-16, 5.6, 2.4)
    if (kind === 80) { mover.layers.set(1); camera.layers.enable(1) }
    if (kind === 72) camera.lookAt(8, 0.5, 0)
    if (kind >= 87 && kind < 91) {
      if (kind === 90) mover.position.y = 1.5
      const spare = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 0.5), new THREE.MeshStandardMaterial())
      const whole = v => String(Math.round(v)).replace(/^-0$/, '0')
      const other = new THREE.Scene()
      other.background = new THREE.Color(0xff0000)
      const place = ({ matrixWorld: { elements: e }, far }) => [e[8] * 9, e[9] * 9, e[10] * 9, e[12], e[13], e[14], far].map(v => ',' + whole(v)).join('')
      if (kind === 87 || kind === 89) {
        scene.children[3].onBeforeRender = (_renderer, _scene, camera, _geometry, material) => { scene.log += 'r' + material.name + place(camera) + ';' }
        scene.children[3].onAfterRender = (_renderer, _scene, camera, _geometry, material) => { scene.log += 'q' + material.name + place(camera) + ';' }
      }
      if (kind === 89) scene.children[1].onBeforeRender = (_renderer, _scene, camera) => camera.far === 60 && renderer.render(other, new THREE.PerspectiveCamera())
      const note = (what, object, same, camera, shadowCamera, geometry, material, group) => {
        scene.log += what + object.name + (same === object ? 'o' : '-') + (camera === shadowCamera ? '=' : '#') + (geometry === object.geometry ? 'g' : '-') + material.name + (group === null ? 'n' : '-') + place(camera) + ';'
      }
      const change = (object, before) => {
        if (object.name === 'M' && kind === 88) object.material.shadowSide = before ? THREE.BackSide : null
        else if (object.name === 'M') [object.geometry, spare.geometry] = [spare.geometry, object.geometry]
        if (object.name === 'S') object.matrixWorld.elements[13] += before ? 0.6 : -0.6
        if (object.name === 'B') {
          // ThreeBlood edits the vertices in place. r188 uploads an attribute one time for each number of info.render.calls, so
          // its picture would keep the vertices of the last shadow map. Here it gets another attribute for the map.
          object.userData.wide ??= object.geometry.attributes.position.clone()
          if (!object.userData.own) {
            object.userData.own = object.geometry.attributes.position
            const { wide } = object.userData
            for (let i = 0; i < wide.count; i++) wide.setX(i, wide.getX(i) * 2)
          }
          object.geometry.setAttribute('position', before ? object.userData.wide : object.userData.own)
        }
        if (object.name === 'W' && before && kind === 90) renderer.render(other, new THREE.PerspectiveCamera())
      }
      scene.children.slice(0, 5).forEach((node, i) => {
        if (i === 0) return
        node.name = 'FWSBM'[i]
        node.onBeforeShadow = function (renderer, object, ...rest) { note('b', this, object, ...rest); change(this, true) }
        node.onAfterShadow = function (renderer, object, ...rest) { note('a', this, object, ...rest); change(this, false) }
      })
    }
    scene.log = ''
    let frames = 0
    return {
      log: () => scene.log,
      canvas, renderer,
      step() {
        if (kind === 62) {
          if (frames === 2) light.shadow.radius = 9
          if (frames === 3) light.shadow.blurSamples = 3
          if (frames === 4) Object.assign(light.shadow, { autoUpdate: false, radius: 1, blurSamples: 12 })
          if (frames === 6) light.shadow.needsUpdate = true
          frames++
          return renderer.render(scene, camera)
        }
        if (kind >= 73 && kind < 97) {
          const added = scene.children[6]
          if (kind === 73 && frames === 2) {
            light.castShadow = false
            added.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0.6, 2.2, 1.8))
            added.instanceMatrix.needsUpdate = true
          }
          if (kind === 73 && frames === 3) light.castShadow = true
          if (kind === 74 && frames === 2) mover.position.x = 1
          if (kind === 74 && frames === 4) for (const { shadow } of [light, ...light.shadow.shadowNode.lights]) shadow.mapSize.set(256, 256)
          if (kind === 75) {
            if (frames === 2) renderer.opaque = false
            if (frames === 3) mover.position.x = 1
            if (frames === 5) { renderer.opaque = true; renderer.transparent = false }
          }
          // r188 reads the destroyed texture in the frame after light.shadow.dispose(), so only the Blood side calls it.
          if (kind === 76 && frames === 5) mover.position.x = 1
          if (kind === 77) {
            if (frames === 2) light.shadow.autoUpdate = false
            if (frames === 3) added.castShadow = false
            if (frames === 4) { mover.position.x = 1.4; light.shadow.needsUpdate = true }
            if (frames === 5) added.castShadow = true
          }
          if (kind === 79) {
            if (frames === 2) light.shadow.autoUpdate = false
            if (frames === 3) light.castShadow = false
            if (frames === 4) { light.castShadow = true; mover.position.x = 1.4 }
            if (frames === 5) mover.position.x = 2
            if (frames === 6) renderer.shadowMap.type = THREE.BasicShadowMap
            if (frames === 7) mover.position.x = 0.4
            if (frames === 8) renderer.shadowMap.type = THREE.VSMShadowMap
          }
          if (kind >= 87 && kind < 91) {
            scene.log = ''
            if (frames === 2) mover.position.x = 1
            if (frames === 7) { mover.position.x = 0.6; camera.position.x = 3 }
            if (kind === 89 && frames === 3) light.shadow.autoUpdate = false
            if (kind === 89 && frames === 5) light.shadow.needsUpdate = true
            if (kind === 90 && frames === 4) camera.lookAt(4, 50, 7.5)
            if (kind === 90 && frames === 5) camera.lookAt(0, 0.5, 0)
            if (kind === 90 && (frames === 6 || frames === 7)) for (const node of scene.children.slice(1, 5)) node.castShadow = frames === 7
          }
          if (kind === 86) {
            if (frames === 2) light.shadow.autoUpdate = false
            if (frames === 3) light.distance = 30
            if (frames === 5) light.shadow.needsUpdate = true
          }
          if (kind === 85) {
            if (frames === 2) light.shadow.autoUpdate = false
            if (frames === 3) renderer.shadowMap.type = THREE.BasicShadowMap
            if (frames === 5) mover.position.x = 1.4
          }
          if (kind === 80 && frames === 4) for (const i of [0, 1]) light.shadow.getCamera(i).layers.enable(1)
          if (kind === 81) {
            if (frames === 2) { added.shadow.autoUpdate = false; mover.position.x = 1.4 }
            if (frames === 4) scene.add(cast(at(new THREE.SpotLight(0xffffff, 40, 20, 0.4, 0.2), 5, 6, 0), 3072))
            if (frames === 5) added.shadow.needsUpdate = true
          }
          if (kind === 82 && frames === 2) light.shadow.autoUpdate = false
          if ((kind === 78 || kind === 84) && frames === 2) for (const node of scene.children) if (node.isMesh) node.onBeforeRender = () => {
            if (mover.name === '') { mover.name = 'new'; mover.geometry = new THREE.BoxGeometry(2.4, 0.3, 0.3); if (kind === 84) mover.geometry.translate(19.2, 0, 0) }
          }
          frames++
          return renderer.render(scene, camera)
        }
        if (kind === 72) {
          // The lights of r188 cascades copy autoUpdate when they start.
          if (frames === 2) for (const { shadow } of light.shadow.shadowNode.lights) shadow.autoUpdate = false
          if (frames === 3) camera.lookAt(0, 0.5, 0)
          frames++
          return renderer.render(scene, camera)
        }
        if (freezes.includes(kind)) {
          const first = scene.children[6], point = scene.children[7]
          if (frames === 2) {
            light.shadow.autoUpdate = point.shadow.autoUpdate = false
            light.position.x = 6.5
            point.position.x = -0.5
            mover.position.x = 1.4
          }
          if (frames === 3) camera.position.x = 3
          if (frames === 4) scene.add(cast(at(new THREE.SpotLight(0xffffff, 40, 20, 0.4, 0.2), 5, 6, 0), 1024))
          if (frames === 5) first.visible = false
          if (frames === 6) light.shadow.needsUpdate = true
          if (frames === 7) { light.position.x = 2; point.shadow.needsUpdate = true }
          if (frames === 8) { first.visible = true; light.shadow.autoUpdate = true }
          frames++
          return renderer.render(scene, camera)
        }
        if (kind === 66 && frames === 7) {
          const { position } = mover.geometry.attributes
          for (let i = 0; i < 24; i++) position.setY(i, position.getY(i) * 2)
          position.needsUpdate = true
        }
        if (kind === 66 && frames === 8) {
          for (let i = 0; i < 18; i++) mover.geometry.index.setX(i, 0)
          mover.geometry.index.needsUpdate = true
        }
        if (kind === 69 && frames === 7) light.shadow.camera.layers.set(1)
        if ((kind === 69 || kind === 70) && frames === 8) mover.layers.set(0)
        if (kind === 64 || kind === 65) {
          if (frames === 2 || frames === 8) mover.material.shadowSide = THREE.BackSide
          if (frames === 7) mover.material.shadowSide = THREE.FrontSide
        }
        if (frames === 2 || frames === 3) { mover.position.x = 0.4 + frames * 0.3; mover.rotation.y = frames * 0.2 }
        if (frames === 4) { wall.visible = false; if (kind % 10 === 8 && kind >= 20) light.shadow.needsUpdate = true }
        if (frames === 5) { light.position.x += 0.7; camera.position.x = 3 }
        if (frames === 7) camera.position.x = 3.01
        if (frames === 8) { camera.position.x = 3.02; if (kind === 23) renderer.shadowMap.type = THREE.VSMShadowMap }
        frames++
        renderer.render(scene, camera)
      }
    }
  }

  // The share of pixels of a PNG that are within `levels` of the r188 picture of a frame of the last run.
  let kept = []
  window.compare = async (png, frame, levels) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    const a = read(image), b = kept[frame]
    if (a.length !== b.length) return 0
    let same = 0
    for (let p = 0; p < a.length; p += 4) if (Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2])) <= levels) same++
    return same / (a.length / 4)
  }
  window.churn = async frames => {
    errors = []
    const exec = executor(device, document.createElement('canvas'), e.memory, () => {}, text => errors.push(text)), app = e.make(60), counts = []
    let bytes = 0
    for (let i = 0; i < frames; i++) {
      if (e.step(app, out, 16) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
      // After four rounds all pipelines and the largest maps exist. A round has 12 lights.
      if (i === 47) bytes = e.memory.buffer.byteLength
      if (i > 47 && i % 12 === 11) counts.push(exec.live())
    }
    const grew = e.memory.buffer.byteLength - bytes
    e.finish(app, out, 16)
    exec.dispose()
    return { counts, grew, errors }
  }
  window.run = async (kind, frames, keep) => {
    errors = []
    const canvas = document.createElement('canvas')
    const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(text))
    const send = async (name, app) => {
      if (e[name](app, out, 16) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    }
    const app = e.make(kind), theirs = await open(kind)
    kept = []
    const shares = [], draws = [], logs = [], images = keep ? [] : null
    largest = 0
    let early = 0
    for (let i = 0; i < frames; i++) {
      drawn = 0
      await send('step', app)
      draws.push(drawn)
      if (i === 3) early = largest
      const a = read(canvas, images)
      // r188 updates a shadow one time for each animation frame, and its own loop counts them.
      theirs.renderer._animation.updateFrame()
      theirs.step()
      const b = read(theirs.canvas, images)
      if (kind >= 87 && kind < 91) logs.push([String.fromCharCode(...new Uint32Array(e.memory.buffer, text, e.notes(app, text, 1 << 16))), theirs.log()])
      kept.push(b)
      let same = 0, colors = new Set()
      for (let p = 0; p < a.length; p += 4) {
        const delta = Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]), Math.abs(a[p + 3] - b[p + 3]))
        if (delta <= (kind < 20 ? 2 : 8)) same++
        colors.add(b[p] << 16 | b[p + 1] << 8 | b[p + 2])
      }
      if (colors.size < 50 && kind !== 14 && !(kind === 72 && i < 3) && !(kind === 90 && i === 4)) errors.push(`r188 picture ${i} has only ${colors.size} colors`)
      shares.push(a.length === b.length ? same / (a.length / 4) : 0)
    }
    await send('finish', app)
    const live = exec.live()
    exec.dispose()
    await theirs.renderer.dispose()
    return { shares, draws, live, errors, images, largest: early, logs }
  }
}
