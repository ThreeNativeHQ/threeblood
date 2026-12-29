// PRD-006 part d: ImpostorAtlas against r188 on one adapter: the member values, the baked atlases and the pictures,
// and the same pictures in the native host.
// The pictures cut their edges with the alpha test alone: r188 turns partial canvas alpha into premultiplied sRGB in
// its output quad, while Blood draws to the sRGB canvas without that step, so alphaToCoverage edges differ a little.
// The default material still sets alphaToCoverage (checked in values()). r188 bakes with a black clear color because
// its restore fails (it reads the clear color into a Vector4), so the picture scenes clear to black.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const NAMES = ['default material', 'sampleRow material', 'nearest blend', 'custom output']
const FRAMES = 4
const root = mkdtempSync(join(tmpdir(), 'impostor-'))
try {
  const app = join(root, 'app')
  mkdirSync(app)
  const source = readFileSync('test/impostor/main.blood', 'utf8')
  execFileSync('tools/runtime/build', ['test/impostor', 'impostor_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  if (!process.env.WEB) {
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.start"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace impostor_test', 'namespace pictures') + `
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
    const failures = []
    // The members of the atlas, before any bake.
    const { ours, theirs } = await page.evaluate(values)
    if (ours.length !== theirs.length) failures.push(`values: ${ours.length} values, r188 has ${theirs.length}`)
    else theirs.forEach((value, i) => { if (!(Math.abs(value - ours[i]) < 1e-9)) failures.push(`value ${i} is ${ours[i]}, r188 has ${value}`) })
    console.log(`values: ${theirs.length} values`)

    const only = process.env.KIND?.split(',').map(Number)
    for (const [kind, name] of NAMES.entries()) {
      if (only && !only.includes(kind)) continue
      const { shares, atlases, facts, live, made, errors, images, atlasImages = [] } = await page.evaluate(compare, [kind, FRAMES, !!process.env.SHOTS]).catch(error => ({ shares: [0], atlases: { shares: [], sizes: [] }, facts: { ours: [], theirs: [] }, live: 0, made: 0, errors: [error.message], images: [] }))
      let native = ''
      if (!process.env.WEB && images.length) {
        const out = join(root, 'native', 'out.png')
        const run = spawnSync(join(root, 'native', 'threeblood-host'), [join(root, 'native', 'app.so')], { encoding: 'utf8', timeout: 60000,
          env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: String(FRAMES), STRESS_OUT: out } })
        if (run.status !== 0 || /error/i.test(run.stderr)) failures.push(`${name}: native ${run.stderr.slice(0, 1500) || run.signal}`)
        else {
          if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, `${kind}-native.png`), readFileSync(out)) }
          const share = await page.evaluate(match, [readFileSync(out).toString('base64'), images[0]])
          native = `  native ${(share * 100).toFixed(2)}%`
          if (share < 0.999) failures.push(`${name}: native ${share}`)
        }
      }
      console.log(`${String(kind).padStart(2)} ${name.padEnd(22)} ${shares.map(s => (s * 100).toFixed(2) + '%').join(' ')}${native}`)
      if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); images.forEach((url, i) => writeFileSync(join(process.env.SHOTS, `${kind}-${i ? 'r188' : 'blood'}.png`), Buffer.from(url.split(',')[1], 'base64'))) }
      if (errors.length) failures.push(`${name}: ${errors.slice(0, 3).join('\n').slice(0, 1500)}`)
      if (Math.min(...shares) < 0.999) failures.push(`${name}: ${shares.join(' ')}`)
      if (made !== 0) failures.push(`${name}: the last frame makes ${made} GPU objects`)
      if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
      // The baked atlases and their textures.
      if (facts.ours.length !== facts.theirs.length) failures.push(`${name}: facts ${facts.ours.length}, r188 has ${facts.theirs.length}`)
      else facts.theirs.forEach((value, i) => { if (!(Math.abs(value - facts.ours[i]) < 1e-6)) failures.push(`${name}: bake value ${i} is ${facts.ours[i]}, r188 has ${value}`) })
      if (atlases.sizes.some(([a, b]) => a !== b)) failures.push(`${name}: atlas sizes ${atlases.sizes.join(' ')}`)
      if (atlases.shares.some(s => s < 0.999)) failures.push(`${name}: atlas shares ${atlases.shares.join(' ')}`)
      if (atlases.shares.length) console.log(`   atlases ${atlases.shares.map(s => (s * 100).toFixed(2) + '%').join(' ')}`)
      if (process.env.SHOTS) atlasImages.forEach((url, i) => writeFileSync(join(process.env.SHOTS, `${kind}-atlas-${i}.png`), Buffer.from(url.split(',')[1], 'base64')))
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
  let same = 0
  for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].every(k => Math.abs(a[i + k] - b[i + k] * b[i + 3] / 255) <= 4)) same++
  return same * 4 / a.length
}

// Runs in the page. The values of the members of the atlas before a bake, in the order of test/impostor/main.blood.
async function values() {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const { ImpostorAtlas } = await import('/node_modules/three/examples/jsm/utils/ImpostorAtlas.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const out = e.blood_alloc(65536, 16), count = e.values(out, 4096), ours = [...new Float64Array(e.memory.buffer, out, count)]

  const object = new THREE.Group()
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff8040, roughness: 0.6 }))
  box.position.set(0, 0.5, 0); object.add(box)
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), new THREE.MeshStandardMaterial({ color: 0x40a0ff, roughness: 0.3 }))
  ball.position.set(0.45, 0.35, 0.2); ball.rotation.y = 0.5; object.add(ball)

  const atlas = new ImpostorAtlas(object), t = []
  const num = v => t.push(Number(v)), bool = v => t.push(v ? 1 : 0), str = s => { t.push(s.length); for (let i = 0; i < s.length; i++) t.push(s.charCodeAt(i)) }
  bool(atlas.isImpostorAtlas)
  bool(atlas.object === object)
  num(atlas.azimuths); num(atlas.elevations); num(atlas.maxElevation); num(atlas.tileWidth); num(atlas.samples)
  num(atlas.screenRadius); num(atlas.shadowScreenRadius); num(atlas.alphaTest)
  bool(atlas.needsUpdate)
  num(atlas.center.x); num(atlas.center.y); num(atlas.center.z)
  num(atlas.halfWidth); num(atlas.halfHeights.length)
  num(atlas.tileSize.x); num(atlas.tileSize.y)
  num(atlas.boundingSphere.center.x); num(atlas.boundingSphere.center.y); num(atlas.boundingSphere.center.z); num(atlas.boundingSphere.radius)
  bool(atlas.textures === null)
  num(atlas.uuid.length); bool(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(atlas.uuid))
  num(Object.keys(atlas.outputs).length)

  atlas.azimuths = 5; atlas.elevations = 4; atlas.maxElevation = 0.6; atlas.tileWidth = 64; atlas.samples = 2; atlas.needsUpdate = false
  atlas.screenRadius = 30; atlas.shadowScreenRadius = 8; atlas.alphaTest = 0.3
  const other = new THREE.Group()
  atlas.object = other
  atlas.outputs = { mask: T.vec4(T.float(0.5)), extra: T.vec4(T.float(1), T.float(0), T.float(0), T.float(1)) }
  num(atlas.azimuths); num(atlas.elevations); num(atlas.maxElevation); num(atlas.tileWidth); num(atlas.samples)
  bool(atlas.needsUpdate); num(atlas.screenRadius); num(atlas.shadowScreenRadius); num(atlas.alphaTest)
  bool(atlas.object === other)
  const saved = Object.keys(atlas.outputs)
  num(saved.length)
  for (const name of saved) { str(name); bool(atlas.outputs[name] != null) }

  bool(typeof atlas.impostorBlendNode === 'function')
  const nearest = T.Fn(({ atlas, name }) => { const sample = atlas.sampleRow(name, T.float(0)); return name === 'albedo' ? T.vec4(sample.valueA.rgb, sample.alphaA) : sample.valueA })
  atlas.impostorBlendNode = nearest
  bool(atlas.impostorBlendNode === nearest)

  bool(atlas.sample() != null); bool(atlas.sample('normal') != null); bool(atlas.sample('mask') != null)
  const row = atlas.sampleRow('albedo', T.float(0))
  bool(row.valueA != null); bool(row.valueB != null); bool(row.alphaA != null); bool(row.alphaB != null)

  const material = atlas.material
  str(material.type); bool(material.isNodeMaterial === true)
  num(material.roughness); num(material.metalness); num(material.alphaTest)
  bool(material.alphaToCoverage); bool(material.shadowSide === THREE.DoubleSide)
  bool(material.colorNode != null); bool(material.normalNode != null); bool(material.positionNode != null)

  const custom = new THREE.NodeMaterial()
  atlas.material = custom
  bool(atlas.material === custom); bool(custom.positionNode != null); bool(custom.shadowSide === THREE.DoubleSide)

  const own = new THREE.NodeMaterial()
  own.positionNode = T.positionLocal
  atlas.material = own
  bool(own.positionNode === T.positionLocal); bool(own.shadowSide === THREE.DoubleSide)

  atlas.material = null
  const again = atlas.material
  str(again.type); bool(again === material)

  atlas.dispose()
  bool(atlas.textures === null); bool(atlas.needsUpdate)
  return { ours, theirs: t }
}

// Runs in the page. One picture of the atlas: the app and r188, and the baked atlases of the custom output case.
async function compare([kind, FRAMES, shots]) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const { ImpostorAtlas } = await import('/node_modules/three/examples/jsm/utils/ImpostorAtlas.js')
  const { Impostor } = await import('/node_modules/three/examples/jsm/objects/Impostor.js')
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const LIMIT = 131072, out = e.blood_alloc(LIMIT * 4, 16), fout = e.blood_alloc(65536, 16), errors = []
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
  async function call(make) {
    const input = records.flat()
    records = []
    if (input.length) new Uint32Array(e.memory.buffer, out).set([0x4e494254, input.length + 2, ...input])
    if (make() !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
  }
  const step = draw => call(() => e.step(app, draw, out, LIMIT))
  for (let i = 0; i < FRAMES; i++) {
    const before = created
    await step(1)
    pictures.push(read(canvas, i === FRAMES - 1))
    made = created - before
    await device.queue.onSubmittedWorkDone()
  }

  // The values of the bake, before the finish clears the atlas.
  const bakedCount = e.baked(app, fout, 4096), oursFacts = [...new Float64Array(e.memory.buffer, fout, bakedCount)]

  // The atlases of the custom output case.
  const oursAtlases = [], oursSizes = []
  const atlasImages = []
  const toPng = (bytes, width, height) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d'), image = context.createImageData(width, height)
    image.data.set(bytes)
    context.putImageData(image, 0, 0)
    return canvas.toDataURL()
  }
  if (kind === 3) {
    const width = 6 * 48, height = Math.round(oursFacts[9] * 3)
    for (let which = 0; which < 3; which++) {
      await call(() => e.readAtlas(app, which, 0, 0, width, height, out, LIMIT))
      let count = 0
      for (let n = 0; n < 200 && !count; n++) {
        await device.queue.onSubmittedWorkDone()
        await new Promise(done => setTimeout(done, 5))
        await step(0)
        count = e.words(app, out, LIMIT)
      }
      if (!count) throw Error('No atlas pixels: ' + which + ' ' + errors.slice(0, 2).join('\n'))
      oursSizes.push(count * 4)
      oursAtlases.push(new Uint8Array(e.memory.buffer.slice(out, out + count * 4)))
      if (shots) atlasImages.push(toPng(oursAtlases[oursAtlases.length - 1], width, height))
    }
  }

  await call(() => e.finish(app, out, LIMIT))
  const live = exec.live()
  exec.dispose()
  device.destroy()

  const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas'), antialias: true })
  await renderer.init()
  renderer.setSize(128, 96)
  renderer.setClearColor(0x000000, 1)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 128 / 96, 0.5, 20)
  camera.position.set(2.2, 1.8, 3.4)
  camera.lookAt(0, 0.5, 0)
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.position.set(2, 3, 4)
  scene.add(sun, new THREE.AmbientLight(0x8090a0, 0.6))
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ color: 0x303030, roughness: 1 }))
  ground.rotation.x = -THREE.MathUtils.degToRad(90)
  scene.add(ground)
  const object = new THREE.Group()
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff8040, roughness: 0.6 }))
  box.position.set(0, 0.5, 0); object.add(box)
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), new THREE.MeshStandardMaterial({ color: 0x40a0ff, roughness: 0.3 }))
  ball.position.set(0.45, 0.35, 0.2); ball.rotation.y = 0.5; object.add(ball)
  const atlas = new ImpostorAtlas(object)
  atlas.azimuths = 6; atlas.elevations = 3; atlas.tileWidth = 48
  if (kind === 1) {
    const material = new THREE.MeshBasicNodeMaterial()
    const row = atlas.sampleRow('normal', T.float(0))
    material.colorNode = T.vec4(row.valueA.rgb, row.alphaA)
    material.alphaTest = 0.5
    atlas.material = material
  }
  if (kind === 2) atlas.impostorBlendNode = T.Fn(({ atlas, name }) => { const sample = atlas.sampleRow(name, T.float(0)); return name === 'albedo' ? T.vec4(sample.valueA.rgb, sample.alphaA) : sample.valueA })
  if (kind === 3) {
    atlas.outputs = { mask: T.vec4(T.positionLocal.y.mul(0.5).add(0.5), T.positionLocal.x.mul(0.5).add(0.5), 0.2, 1) }
    const material = new THREE.MeshBasicNodeMaterial()
    material.colorNode = atlas.sample('mask')
    material.alphaTest = 0.5
    atlas.material = material
  }
  if (kind === 0 || kind === 2) { atlas.material.alphaToCoverage = false; atlas.material.needsUpdate = true }
  const spots = [[-1.3, 0.0, 0.2, 1.4], [0.1, 0.0, -0.9, 1.7], [1.4, 0.0, 0.4, 1.1]], turns = [0, 0.6, -0.4]
  for (const [i, [x, y, z, s]] of spots.entries()) {
    const card = new Impostor(atlas)
    card.position.set(x, y, z)
    card.scale.setScalar(s)
    card.rotation.y = turns[i]
    scene.add(card)
  }
  const shares = []
  for (let i = 0; i < FRAMES; i++) {
    await new Promise(requestAnimationFrame)
    if (i === 0) atlas.bake(renderer)
    renderer.render(scene, camera)
    const theirs = read(renderer.domElement, i === FRAMES - 1), ours = pictures[i]
    let same = 0
    for (let k = 0; k < ours.length; k += 4) if ([0, 1, 2, 3].every(c => Math.abs(ours[k + c] - theirs[k + c]) <= 4)) same++
    shares.push(same * 4 / ours.length)
  }

  // The values of the bake and the atlases of r188.
  const facts = []
  const num = v => facts.push(Number(v)), bool = v => facts.push(v ? 1 : 0)
  const str = s => { facts.push(s.length); for (let i = 0; i < s.length; i++) facts.push(s.charCodeAt(i)) }
  num(atlas.center.x); num(atlas.center.y); num(atlas.center.z); num(atlas.halfWidth); num(atlas.halfHeights.length)
  for (const h of atlas.halfHeights) num(h)
  num(atlas.tileSize.x); num(atlas.tileSize.y)
  num(atlas.boundingSphere.center.x); num(atlas.boundingSphere.center.y); num(atlas.boundingSphere.center.z); num(atlas.boundingSphere.radius)
  bool(atlas.needsUpdate)
  bool(atlas.textures !== null)
  const names = Object.keys(atlas.textures)
  num(names.length)
  for (const name of names) {
    const texture = atlas.textures[name]
    str(name); str(texture.name); num(texture.image.width); num(texture.image.height); str(texture.colorSpace)
    num(texture.anisotropy); num(texture.minFilter); num(texture.magFilter); bool(texture.generateMipmaps)
  }
  const atlasShares = [], atlasSizes = []
  if (kind === 3) {
    const width = 6 * 48, height = Math.round(atlas.tileSize.y * 3)
    for (const name of ['albedo', 'normal', 'mask']) {
      const texture = atlas.textures[name]
      const theirs = await renderer.readRenderTargetPixelsAsync(texture.renderTarget, 0, 0, width, height)
      const bytes = new Uint8Array(theirs.buffer, theirs.byteOffset, theirs.byteLength)
      const ours = oursAtlases.shift()
      atlasSizes.push([ours.length, bytes.length])
      if (shots) atlasImages.push(toPng(bytes, width, height))
      let same = 0
      const n = Math.min(ours.length, bytes.length)
      for (let k = 0; k < n; k += 4) if ([0, 1, 2, 3].every(c => Math.abs(ours[k + c] - bytes[k + c]) <= 2)) same++
      atlasShares.push(same * 4 / ours.length)
    }
  }
  const used = renderer.backend.device
  await renderer.dispose()
  used.destroy()
  return { shares, atlases: { shares: atlasShares, sizes: atlasSizes }, facts: { ours: oursFacts, theirs: facts }, live, made, errors, images, atlasImages }
}
