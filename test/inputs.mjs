// PRD-021: TSL inputs of the frame, objects, lights, textures and attributes against r188 on one adapter, and the same pictures in the native host.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

// Each case has six balls with a material each. See surface() in test/inputs/main.blood.
const NAMES = ['time, background, triplanar, textureLoad', 'objectPosition ... objectWorldMatrix', 'lightPosition ... lightShadowMatrix', 'range, sample, bayer16, bayerDither', 'matcapUV, varyingProperty, billboarding',
  'bufferAttribute ... setName', 'getNormalFromDepth, bentNormalView, load',
  'velocity, velocityViewZ', 'velocity of instances and bones', 'maxMipLevel, toneMapping, depthToViewZ, cube',
  'contexts of a standard material', 'contexts of other materials', 'lightsNode and receivedShadowNode', 'morph targets', 'buffer', 'normalMap, bumpMap', 'color spaces, bicubic, modelRadius', 'uniform groups', 'builtin, mx_frame, replaceDefaultUV, lodTransitionState, lodTransition, lodDither']
const FRAMES = 4

const root = mkdtempSync(join(tmpdir(), 'inputs-'))
try {
  const app = join(root, 'app')
  mkdirSync(app)
  const source = readFileSync('test/inputs/main.blood', 'utf8')
  execFileSync('tools/runtime/build', ['test/inputs', 'inputs_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  if (!process.env.WEB) {
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.start"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace inputs_test', 'namespace pictures') + `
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
    const failures = [], only = process.env.KIND?.split(',').map(Number)
    for (const [kind, name] of NAMES.entries()) {
      if (only && !only.includes(kind)) continue
      // A new page has new counters for the ids of objects and range().
      await page.reload()
      await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
      const { shares, balls, live, made, colors, errors, images } = await page.evaluate(compare, [kind, FRAMES]).catch(error => ({ shares: [0], balls: [], live: 0, made: 0, colors: 9, errors: [error.message], images: [] }))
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
      console.log(`${kind} ${name.padEnd(42)} ${shares.map(s => (s * 100).toFixed(2) + '%').join(' ')}${native}`)
      if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); images.forEach((url, i) => writeFileSync(join(process.env.SHOTS, `${kind}-${i ? 'r188' : 'blood'}.png`), Buffer.from(url.split(',')[1], 'base64'))) }
      if (errors.length) failures.push(`${name}: ${errors.slice(0, 2).join('\n').slice(0, 1500)}`)
      if (Math.min(...shares) < 0.99) failures.push(`${name}: ${shares.join(' ')}`)
      // A wrong material can hide in the share of the whole picture.
      balls.forEach((share, i) => { if (share < 0.98) failures.push(`${name}: ball ${i} has ${share}`) })
      if (colors < 8) failures.push(`${name}: the picture has ${colors} colors`)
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

// Runs in the page. The share of the pixels that are within four levels: of each frame, and of the region of each ball.
async function compare([kind, FRAMES]) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const errors = [], out = e.blood_alloc(4096, 16)
  const flags = ['clearcoat', 'sheen', 'iridescence', 'anisotropy', 'transmission', 'dispersion', 'retroreflection', 'diffuseRoughness']
  for (let bits = 0; bits <= 256; bits++) {
    const model = bits === 256 ? new THREE.PhysicalLightingModel() : new THREE.PhysicalLightingModel(...flags.map((_, i) => Boolean(bits & (1 << i))))
    const expected = flags.reduce((mask, name, i) => mask | (Number(model[name]) << i), 0)
    if (e.physicalFlags(bits) !== expected) throw Error(`PhysicalLightingModel flags differ for ${bits}`)
  }
  const adapter = await navigator.gpu.requestAdapter()
  const device = await adapter.requestDevice()
  device.onuncapturederror = event => errors.push(event.error.message)
  let created = 0, lists = 0
  for (const name of ['createTexture', 'createBuffer', 'createBindGroup', 'createRenderPipeline', 'createShaderModule', 'createSampler']) {
    const make = device[name]
    device[name] = function (...args) { created++; if (args[0].usage & GPUBufferUsage.INDEX) lists++; return make.apply(this, args) }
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
  let made = 0
  const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(text))
  // The native app opens picture 0 before it knows its number. range() depends on the ids of the objects.
  if (kind) e.make(0)
  const app = e.make(kind), ids = [0, 1, 2, 3, 4, 5].map(i => e.idOf(app, i))
  for (let i = 0; i < FRAMES; i++) {
    const before = created - lists
    if (e.step(app, out, 4096) !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    pictures.push(read(canvas, i === FRAMES - 1))
    made = created - lists - before
    await device.queue.onSubmittedWorkDone()
  }
  // The simplified shadow shapes are index lists. Blood makes those of one geometry in each frame, so they come after the last picture.
  for (let i = 0; i < 9; i++) {
    const before = created
    e.step(app, out, 4096)
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    if (i === 8) made += created - before
  }
  e.finish(app, out, 4096)
  await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
  const live = exec.live()
  exec.dispose()
  device.destroy()

  // range() depends on the id of the object, so the balls of r188 come first and get our ids.
  const many = i => kind === 3 && i < 2 || kind === 5 && (i === 1 || i === 3) || (kind === 8 || kind === 13) && (i === 1 || i === 3)
  const morphs = (geometry, i) => {
    const { position, normal } = geometry.attributes, relative = i === 2 || i === 5, sets = { position: [], normal: [], color: [] }
    for (let t = 0; t < 2; t++) {
      const place = [], turn = [], tint = []
      for (let k = 0; k < position.count; k++) {
        const p = [position.getX(k), position.getY(k), position.getZ(k)], n = [normal.getX(k), normal.getY(k), normal.getZ(k)]
        const to = t ? [p[0], p[1] + 0.3 * p[0], p[2] * 0.5] : [p[0] * 1.6, p[1] * 0.6, p[2]], by = t ? [n[0], n[2], n[1]] : [n[1], n[0], n[2]]
        for (let c = 0; c < 3; c++) { place.push(to[c] - (relative ? p[c] : 0)); turn.push(by[c] - (relative ? n[c] : 0)); tint.push(c === t ? 0.9 : k / 900) }
        if (i === 5) tint.push(0.5)
      }
      sets.position.push(new THREE.Float32BufferAttribute(place, 3))
      sets.normal.push(new THREE.Float32BufferAttribute(turn, 3))
      sets.color.push(new THREE.Float32BufferAttribute(tint, i === 5 ? 4 : 3))
    }
    if (i === 1 || i === 4) geometry.setAttribute('tangent', new THREE.Float32BufferAttribute(Array.from({ length: position.count }, (_, k) => [normal.getZ(k), 0, -normal.getX(k), 1]).flat(), 4))
    geometry.morphAttributes.position = sets.position
    if (i > 1) geometry.morphAttributes.normal = sets.normal
    if (i === 3 || i === 5) {
      geometry.morphAttributes.color = sets.color
      const size = i === 5 ? 4 : 3
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: position.count * size }, (_, k) => k % size === 3 ? 1 : 0.5), size))
    }
    geometry.morphTargetsRelative = relative
  }
  const balls = ids.map((id, i) => {
    if (i === 0) for (let last = -1; last < id - 1;) last = new THREE.Object3D().id
    const geometry = new THREE.SphereGeometry(0.62, 32, 24)
    if (kind === 13) morphs(geometry, i)
    const ball = (kind === 8 || kind === 13) && i > 3 ? new THREE.SkinnedMesh(geometry) : many(i) ? new THREE.InstancedMesh(geometry, undefined, 3) : new THREE.Mesh(geometry)
    if (kind === 3 && ball.id !== id) throw Error(`r188 has the id ${ball.id}, Blood has ${id}`)
    return ball
  })
  const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas'), antialias: false })
  renderer.frameAutoUpdate = false
  await renderer.init()
  renderer.setSize(128, 96)
  renderer.setClearColor(0x204060, 1)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 128 / 96, 0.5, 20)
  camera.position.set(0.4, 0.6, 5)
  camera.lookAt(0, 0, 0)
  const l = new THREE.SpotLight(0xffffff, 40, 0, 0.6)
  l.position.set(1, 3, 4)
  l.target.position.set(0.5, -0.5, 0.2)
  const o = new THREE.Mesh(new THREE.SphereGeometry(0.62, 32, 24), new THREE.MeshBasicMaterial({ color: 0x808080 }))
  o.scale.set(0.3, 0.6, 0.9)
  o.visible = false
  scene.add(l, l.target, o)
  const sky = new THREE.HemisphereLight(0x8899ff, 0x443322, 1.5), sun = new THREE.DirectionalLight(0xffeedd, 1), ambient = new THREE.AmbientLight(0x604020, 1)
  if (kind > 9) {
    renderer.shadowMap.enabled = true
    l.castShadow = true
    sun.position.set(-2, 1, 2)
    scene.add(sky, sun)
    if (kind === 12) scene.add(ambient)
  }
  const picture = seed => {
    const data = new Uint8Array(1024)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) data.set([x * 16, y * 16, (x * seed + y * 3) % 8 * 30, 255], (y * 16 + x) * 4)
    const map = new THREE.DataTexture(data, 16, 16)
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.magFilter = THREE.LinearFilter
    map.offset.set(0.1, 0.2)
    map.repeat.set(1.5, 0.5)
    map.needsUpdate = true
    return map
  }
  const maps = [3, 5, 7].map(picture), changing = []
  if (kind === 16) { maps[0].generateMipmaps = true; maps[0].minFilter = THREE.LinearMipmapLinearFilter }
  scene.backgroundBlurriness = 0.3
  scene.backgroundIntensity = 0.8
  scene.backgroundRotation.set(0.3, 0.9, 0.2)
  scene.backgroundNode = T.vec3(0.1, 0.2, 0.3)
  const list = (Type, count, seed, changes) => {
    const made = new Type(Float32Array.from({ length: count * 3 }, (_, i) => i * seed % 1), 3)
    if (changes) changing.push(made)
    return made
  }
  const cube = new THREE.CubeTexture([0, 1, 2, 3, 4, 5].map(f => {
    const face = new THREE.DataTexture(Uint8Array.from({ length: 64 }, (_, i) => [f * 40, 255 - f * 40, f % 2 * 200, 255][i % 4]), 4, 4)
    face.needsUpdate = true
    return face
  }))
  cube.generateMipmaps = false
  cube.minFilter = THREE.LinearFilter
  cube.needsUpdate = true
  const { bayer16, bayerDither } = await import('/node_modules/three/examples/jsm/tsl/math/Bayer.js')
  const map = T.texture(maps[0]), fit = (v, by) => v.mul(by).add(0.5), count = balls[0].geometry.attributes.position.count
  const target = kind === 6 ? new THREE.RenderTarget(64, 48, { depthTexture: new THREE.DepthTexture(64, 48) }) : null, plain = new THREE.MeshBasicMaterial()
  const color = [
    () => T.vec3(T.time, T.deltaTime.mul(2), T.float(T.frameId).div(8)),
    () => T.vec3(T.backgroundBlurriness, T.backgroundIntensity.mul(0.5), 0),
    () => T.backgroundRotation.element(T.uint(0)).xyz.abs(),
    () => T.triplanarTextures(map, null, null, T.float(1.5)),
    () => T.triplanarTexture(map, T.texture(maps[1]), T.texture(maps[2]), T.float(2), T.positionWorld, T.normalWorld),
    () => T.textureLoad(map, T.ivec2(T.uv().mul(16))),
    () => fit(T.objectPosition(o), 0.2),
    () => T.objectScale(o),
    () => fit(T.objectDirection(o), 0.5),
    () => T.objectViewPosition(o).mul(0.1).add(T.vec3(0.5, 0.5, 0.8)),
    () => T.vec3(T.objectRadius(o)),
    () => fit(T.objectWorldMatrix(o).mul(T.vec4(T.positionLocal, 1)).xyz, 0.3),
    () => fit(T.lightPosition(l), 0.1),
    () => fit(T.lightViewPosition(l), 0.1),
    () => fit(T.lightTargetPosition(l), 0.4),
    () => fit(T.lightTargetDirection(l), 0.5),
    () => T.lightProjectionUV(l),
    () => T.lightShadowMatrix(l).element(T.uint(0)).xyz.abs().mul(0.5),
    () => T.range(new THREE.Color(0.1, 0.2, 0.3), new THREE.Color(0.9, 0.8, 1)),
    () => T.vec3(T.range(0, 1), T.range(0, 0.5), T.range(0.5, 1)),
    () => T.sample(uv => T.texture(maps[1], uv.mul(2)).xyz.mul(0.5)),
    () => T.sample(uv => T.vec3(uv, 0.5)).sample(T.uv().mul(0.5)),
    () => bayer16(T.screenCoordinate),
    () => bayerDither(T.vec3(0.5), T.float(4)),
    () => T.vec3(T.matcapUV, 0),
    made => {
      const passed = T.varyingProperty('vec3', 'vPassed')
      made.positionNode = T.Fn(() => { passed.assign(T.positionLocal.mul(0.8).add(0.5)); return T.positionLocal.mul(0.9) })()
      return passed
    },
    made => { made.vertexNode = T.billboarding(); return T.vec3(T.uv(), 0) },
    made => { made.vertexNode = T.billboarding({ horizontalRotation: true }); return T.vec3(T.uv(), 0) },
    made => { made.vertexNode = T.billboarding({ position: T.vec3(0, -0.7, 0.3), vertical: true }); return T.vec3(T.uv(), 1) },
    () => T.fract(T.textureMatrix(maps[0]).mul(T.vec3(T.uv(), 1))),
    () => T.bufferAttribute(list(THREE.BufferAttribute, count, 0.013)),
    () => T.instancedBufferAttribute(list(THREE.InstancedBufferAttribute, 3, 0.13)),
    () => T.dynamicBufferAttribute(list(THREE.BufferAttribute, count, 0.017, true), 'vec3'),
    () => T.instancedDynamicBufferAttribute(list(THREE.InstancedBufferAttribute, 3, 0.17, true), 'vec3'),
    () => T.setName(T.uniformTexture(maps[2]), 'map'),
    () => T.label(T.uv().mul(0.5), 'half'),
    () => fit(T.getNormalFromDepth(T.screenUV, T.texture(target.depthTexture), T.cameraProjectionMatrixInverse), 0.5),
    null,
    () => T.vec3(T.projectionDepth(T.float(0.3), T.cameraNear, T.cameraFar)),
    () => T.vec3(T.uv().mul(T.vec2(T.textureSize(map)).div(32)), 0),
    () => map.load(T.ivec2(T.uv().mul(8))),
    () => map.x.oneMinus().pow2().smoothstep(0.1, 0.9).mul(T.vec3(1, 0.5, 0.2)),
    ...[0, 1, 2, 3, 4, 5].map(i => () => i % 3 === 2 ? T.vec3(T.velocity.mul(4).add(0.5), T.velocityViewZ.mul(3).add(0.5)) : T.vec3(T.velocity.mul(4).add(0.5), 0)),
    ...[0, 1, 2, 3, 4, 5].map(() => () => null),
    () => T.vec3(T.maxMipLevel(map).div(8)),
    () => T.toneMapping(THREE.ACESFilmicToneMapping, T.toneMappingExposure.mul(1.5), map.xyz),
    () => T.vec3(T.perspectiveDepthToViewZ(T.screenCoordinate.z, T.cameraNear, T.cameraFar).mul(-0.15)),
    () => T.vec3(T.orthographicDepthToViewZ(T.uv().x, T.cameraNear, T.cameraFar).mul(-0.05)),
    () => T.vec3(T.depthToViewZ(T.screenCoordinate.z, T.cameraNear, T.cameraFar, camera).mul(-0.15)),
    () => T.cubeTextureBase(cube, T.normalWorld).xyz.mul(0.5).add(T.uniformCubeTexture(cube).xyz.mul(0.5))
  ]
  const contextual = (at, i) => {
    if (kind === 15) {
      const made = new THREE.MeshBasicNodeMaterial()
      const tex = T.texture(maps[i % 3], T.uv())
      made.colorNode = [
        () => T.normalMap(tex),
        () => T.normalMap(tex, T.vec2(0.4, 0.8)),
        () => T.normalMap(tex.xyz.mul(0.8)),
        () => T.bumpMap(tex),
        () => T.bumpMap(tex.x.mul(0.5).add(tex.y), T.float(0.45)),
        () => T.bumpMap(tex, T.float(1.5), T.normalViewGeometry)
      ][i]().mul(0.5).add(0.5)
      return made
    }
    if (kind === 16) {
      const made = new THREE.MeshBasicNodeMaterial()
      const tex = T.texture(maps[0], T.uv())
      made.colorNode = [
        () => T.convertColorSpace(tex, THREE.SRGBColorSpace, THREE.LinearSRGBColorSpace),
        () => T.colorSpaceToWorking(tex, THREE.SRGBColorSpace),
        () => T.workingToColorSpace(tex, THREE.SRGBColorSpace),
        () => T.textureBicubic(tex, T.float(0.15)),
        () => T.textureBicubicLevel(tex, T.float(1.25)),
        () => T.vec3(T.modelRadius)
      ][i]()
      return made
    }
    if (kind === 17) {
      const made = new THREE.MeshBasicNodeMaterial()
      const group = [T.uniformGroup('tint'), T.sharedUniformGroup('world'), T.renderGroup, T.objectGroup, T.frameGroup, T.uniformGroup('late', 2, 'object')][i]
      made.colorNode = T.vec3(T.uniform((i + 1) / 7).setGroup(group), T.uv())
      return made
    }
    if (kind === 18) {
      const made = new THREE.MeshBasicNodeMaterial()
      const tex = T.texture(maps[0])
      if (i === 0) made.colorNode = T.vec3(T.builtin('0.375'), T.float(T.mx_frame()).div(8), T.uv().x)
      if (i === 1) made.colorNode = T.replaceDefaultUV(T.uv().flipX(), tex)
      if (i === 2) { made.colorNode = tex; made.contextNode = T.replaceDefaultUV(() => T.uv().flipY()) }
      if (i >= 3) {
        const mask = i === 5 ? T.lodDither() : T.lodDither(T.uv().x)
        const color = T.vec3(T.lodTransitionState.mul(0.5).add(0.5), T.lodTransition, mask.select(1, 0))
        made.colorNode = i === 5 ? T.overrideNode(T.lodTransitionState, T.float(-0.35), color) : color
      }
      return made
    }
    if (kind === 14) {
      const made = new THREE.MeshBasicNodeMaterial()
      if (i === 5) {
        const values = T.buffer(new Uint32Array([1, 4, 8, 10]), 'uvec4', 1)
        made.colorNode = T.vec3(values.element(0).xyz).mul(0.1).mul(T.uv().y)
        return made
      }
      made.colorNode = T.buffer(new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]), 'vec4', 2).element(i % 2).xyz.mul(T.uv().x)
      return made
    }
    if (kind === 13) {
      const made = new THREE.MeshStandardNodeMaterial({ color: 0xddccbb, roughness: 0.6, vertexColors: i === 3 || i === 5 })
      if (i === 1 || i === 4) made.outputNode = T.vec4(T.tangentView.mul(0.5).add(0.5), 1)
      return made
    }
    if (kind === 12) {
      const made = i === 4 ? new THREE.MeshLambertNodeMaterial({ color: 0xddccbb }) : new THREE.MeshStandardNodeMaterial({ color: 0xddccbb, roughness: 0.4, metalness: 0.3 })
      if (i === 0) made.lightsNode = T.lights([l])
      if (i === 1) made.lightsNode = T.lights([sky, ambient])
      if (i === 2) made.lightsNode = T.lights()
      if (i === 3) made.receivedShadowNode = shadow => shadow.mix(T.vec3(1, 0.2, 0.1), T.vec3(1))
      if (i === 4) made.lightsNode = T.lights([sun])
      return made
    }
    const made = at === 66 ? new THREE.MeshPhongNodeMaterial({ color: 0xcc8844 })
      : at === 67 ? new THREE.MeshPhysicalNodeMaterial({ color: 0x8899cc, sheen: 1, sheenColor: 0xffaa66, roughness: 0.6 })
      : at === 68 ? new THREE.MeshToonNodeMaterial({ color: 0x66cc88 })
      : at === 69 ? new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.4, transparent: true, opacity: 0.8 })
      : new THREE.MeshStandardNodeMaterial({ color: 0xddccbb, roughness: 0.4, metalness: 0.3 })
    const wave = T.uv().x, glow = T.vec4(T.uv().x, T.uv().y, 0.4, T.uv().y)
    const both = T.builtinAOContext(wave, T.builtinIndirectDiffuseContext(glow))
    made.contextNode = {
      60: () => T.builtinAOContext(wave),
      61: () => T.builtinIndirectDiffuseContext(glow),
      62: () => T.builtinIndirectSpecularContext(glow),
      63: () => T.builtinShadowContext(wave, l),
      64: () => T.overrideNodes([[T.normalView, T.normalView.add(T.vec3(wave.sub(0.5), 0, 0)).normalize()]]),
      65: () => T.context({ ao: wave, indirectSpecular: glow }),
      69: () => T.overrideNodes([[T.modelViewProjection, () => T.cameraProjectionMatrix.mul(T.vec4(T.positionView.add(T.vec3(0.2, 0.1, 0)), 1))], [T.positionViewDirection, () => T.vec3(wave, 0.5, 1).normalize()]], both),
      68: () => T.overrideNode(T.positionWorld, () => T.positionWorld.mul(2), both)
    }[at]?.() ?? both
    if (at === 68) made.emissiveNode = T.positionWorld.abs().mul(0.2)
    return made
  }
  balls.forEach((ball, i) => {
    ball.castShadow = ball.receiveShadow = true
    const at = kind * 6 + i
    if (at === 37) {
      ball.material = new THREE.MeshPhysicalNodeMaterial({ anisotropy: 0.8, roughness: 0.4 })
      ball.material.outputNode = T.vec4(fit(T.bentNormalView, 0.5), 1)
    } else if (kind > 9) {
      ball.material = contextual(at, i)
    } else {
      ball.material = new THREE.MeshBasicNodeMaterial()
      ball.material.colorNode = color[at](ball.material)
    }
    if (many(i)) for (let k = 0; k < 3; k++) ball.setMatrixAt(k, new THREE.Matrix4().makeTranslation(k * 0.4 - 0.4, 0, k * 0.1))
    ball.position.set(i % 3 * 1.4 - 1.4, Math.floor(i / 3) * -1.4 + 0.7, 0)
    ball.rotation.set(0.3, 0.2 * i, 0)
    scene.add(ball)
  })
  if (kind === 18) {
    const lod = new THREE.LOD()
    lod.transition = true
    lod.addLevel(balls[3], 0)
    lod.addLevel(balls[4], 6, 0.6)
    scene.add(lod)
    const paint = new THREE.MeshBasicNodeMaterial()
    paint.outputNode = T.vec4(T.batchColor.rgb.mul(T.uv().y), 1)
    const batch = new THREE.BatchedMesh(3, 4, 6, paint), plane = batch.addGeometry(new THREE.PlaneGeometry(0.5, 0.4))
    for (let k = 0; k < 3; k++) {
      batch.setMatrixAt(batch.addInstance(plane), new THREE.Matrix4().makeTranslation(k * 0.6 - 0.6, 1.5, 0.2))
      batch.setColorAt(k, new THREE.Color(0.2 + 0.3 * k, 0.9 - 0.4 * k, 0.5))
    }
    scene.add(batch)
  }
  const bones = []
  if (kind === 8 || kind === 13) for (const mesh of balls.slice(4)) {
    const position = mesh.geometry.attributes.position, index = [], weight = []
    for (let k = 0; k < position.count; k++) {
      const up = Math.min(Math.max(position.getY(k) + 0.5, 0), 1)
      index.push(0, 1, 0, 0)
      weight.push(1 - up, up, 0, 0)
    }
    mesh.geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4))
    mesh.geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4))
    const low = new THREE.Bone(), high = new THREE.Bone()
    low.add(high)
    mesh.add(low)
    mesh.bind(new THREE.Skeleton([low, high]))
    bones.push(high)
  }
  let pipeline
  if (kind === 8) {
    const pass = T.pass(scene, camera)
    pass.setMRT(T.mrt({ output: T.output, velocity: T.velocity }))
    pipeline = new THREE.RenderPipeline(renderer, T.vec4(pass.getTextureNode('velocity').xy.mul(4).add(0.5), pass.getTextureNode().x, 1))
  }
  // bayer16() loads its picture when its shader is made.
  if (kind === 3) { await renderer.compileAsync(scene, camera); await new Promise(done => setTimeout(done, 500)) }
  const shares = [], near = balls.map(() => [0, 0])
  let colors = 0
  for (let i = 0; i < FRAMES; i++) {
    await new Promise(requestAnimationFrame)
    const t = i + 1
    renderer.updateFrame(i ? 0.25 : 0)
    for (const ball of balls) ball.rotation.x = 0.2 * t
    o.position.set(0.3 * t, -0.2 * t, 0.5)
    o.rotation.y = 0.4 * t
    l.position.x = 0.4 * t
    for (const one of changing) { one.setXYZ(1, 0.2 * t, 0.5, 0.1 * t); one.needsUpdate = true }
    if (target) {
      scene.overrideMaterial = plain
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      scene.overrideMaterial = null
    }
    if (kind === 13) balls.forEach((ball, i) => {
      if (many(i)) {
        const one = new THREE.Mesh(ball.geometry)
        for (let k = 0; k < 3; k++) { one.morphTargetInfluences = [0.2 * t, 0.4 * k]; ball.setMorphAt(k, one) }
        ball.morphTexture.needsUpdate = true
      } else { ball.morphTargetInfluences[0] = 0.2 * t; ball.morphTargetInfluences[1] = 0.1 * i }
    })
    if (kind > 6) {
      camera.position.set(0.4 + 0.1 * t, 0.6, 5 - 0.1 * t * t)
      balls.forEach((ball, i) => { ball.position.z = 0.05 * t * i })
      for (const bone of bones) bone.rotation.z = 0.3 * t
    }
    if (pipeline) pipeline.render()
    else renderer.render(scene, camera)
    const theirs = read(renderer.domElement, i === FRAMES - 1), ours = pictures[i]
    let same = 0
    const seen = new Set()
    for (let k = 0; k < ours.length; k += 4) {
      const equal = [0, 1, 2, 3].every(c => Math.abs(ours[k + c] - theirs[k + c]) <= 4), x = k / 4 % 128, y = Math.floor(k / 4 / 128)
      const part = near[Math.min(2, Math.floor(x * 3 / 128)) + (y < 48 ? 0 : 3)]
      same += equal
      part[0] += equal
      part[1]++
      seen.add(theirs[k] << 16 | theirs[k + 1] << 8 | theirs[k + 2])
    }
    colors = seen.size
    shares.push(same * 4 / ours.length)
  }
  const used = renderer.backend.device
  await renderer.dispose()
  used.destroy()
  return { shares, balls: near.map(([same, all]) => same / all), live, made, colors, errors, images }
}
