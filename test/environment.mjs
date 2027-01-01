// PRD-022: environments, reflections and backgrounds against r188 on one adapter, and the same pictures in the native host.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const NAMES = ['environment', 'environment intensity and rotation', 'fromScene()', 'envMap of a standard material', 'envMap reflection', 'envMap refraction, mix, add', 'physical layers', 'envNode', 'environmentNode texture',
  'background', 'background blur', 'background intensity, rotation', 'background 2D', 'background cube target', 'backgroundNode', 'background orthographic', 'background and environment', 'new environment', 'environmentNode graph', 'fromEquirectangular()', 'background wide blur', 'background PMREM', 'normals of back faces', 'HDRLoader', 'HDRCubeTextureLoader', 'RoomEnvironment', 'SkyMesh', 'SkyMesh uniforms', 'sky()', 'UltraHDRLoader', 'fromCubemap() and fromEquirectangularAsync()', 'CubeCamera.update()', 'background with mipmaps']
const FRAMES = 4

// ---------- .hdr files ----------
// Texels in RGBE. With rle each channel of a row has runs and literal bytes, as the files of HDR tools have.
function hdr(width, height, texel, rle = true, head = '#?RADIANCE\n# made by a test\nGAMMA=1.5\n EXPOSURE = 2 \nFORMAT=32-bit_rle_rgbe\n') {
  const out = [...Buffer.from(`${head}\n-Y ${height} +X ${width}\n`)]
  for (let y = 0; y < height; y++) {
    const row = Array.from({ length: width }, (_, x) => {
      const c = texel(x, y), most = Math.max(...c)
      if (most < 1e-32) return [0, 0, 0, 0]
      const e = Math.ceil(Math.log2(most))
      return [...c.map(v => Math.min(255, Math.floor(v / 2 ** e * 256))), e + 128]
    })
    if (!rle) { out.push(...row.flat()); continue }
    out.push(2, 2, width >> 8, width & 255)
    for (let c = 0; c < 4; c++) for (let x = 0; x < width;) {
      let run = 1
      while (run < 127 && x + run < width && row[x + run][c] === row[x][c]) run++
      if (run > 2) { out.push(128 + run, row[x][c]); x += run; continue }
      const from = x
      while (x < width && x - from < 128 && !(x + 2 < width && row[x][c] === row[x + 1][c] && row[x][c] === row[x + 2][c])) x++
      out.push(x - from, ...row.slice(from, x).map(t => t[c]))
    }
  }
  return Buffer.from(out)
}
const sky = (x, y) => { const sun = x >= 20 && x < 23 && y >= 7 && y < 10 ? 40 : 0; return [0.2 + 0.6 * x / 63 + sun, 0.8 - 0.5 * y / 31 + sun, ((x >> 3) + (y >> 3)) % 2 ? 0.2 : 0.9] }
const face = f => (x, y) => [[2, 0.1, 0.1], [0.1, 2, 0.1], [0.3, 0.6, 3], [0.2, 0.2, 0.1], [1, 0.9, 0.2], [0.2, 0.9, 1]][f].map((v, c) => v * (1 + (x * (c + 1) + y >> 2) % 3))

// An UltraHDR file: the metadata of the gain map is in the second picture, and the first one has the places of both.
const XMP = attributes => `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" ${attributes}/></rdf:RDF></x:xmpmeta>`
const GAIN = 'hdrgm:Version="1.0" hdrgm:GainMapMin="0.25" hdrgm:GainMapMax="3.5" hdrgm:Gamma="1.4" hdrgm:OffsetSDR="0.015625" hdrgm:OffsetHDR="0.01" hdrgm:HDRCapacityMin="0" hdrgm:HDRCapacityMax="3.5"'
function ultraHDR(sdr, map, attributes = GAIN) {
  const segment = (marker, data) => Buffer.concat([Buffer.from([0xff, marker, data.length + 2 >> 8, data.length + 2 & 255]), data])
  const gain = Buffer.concat([map.subarray(0, 2), segment(0xe1, Buffer.from(XMP(attributes))), map.subarray(2)])
  const mpf = Buffer.alloc(88)
  mpf.write('MPF\0MM\0*', 'latin1')
  const length = sdr.length + mpf.length + 4
  // The places count from the byte order mark of this segment. r188 reads the numbers from byte 58 of it.
  mpf.writeUInt32BE(length, 58)
  mpf.writeUInt32BE(gain.length, 74)
  mpf.writeUInt32BE(length - 10, 78)
  return Buffer.concat([sdr.subarray(0, 2), segment(0xe2, mpf), sdr.subarray(2), gain])
}
// Runs in the page. The two pictures, as JPEG.
async function jpegs() {
  const make = async (width, height, texel) => {
    const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d'), image = context.createImageData(width, height)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) image.data.set([...texel(x, y), 255], (y * width + x) * 4)
    context.putImageData(image, 0, 0)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 1 })).arrayBuffer())]
  }
  return [await make(64, 32, (x, y) => [80 + x * 2, 200 - y * 3, (x >> 3) + (y >> 3) & 1 ? 90 : 210]), await make(16, 8, (x, y) => [x * 16, 255 - y * 30, x === 5 && y === 2 ? 255 : 60])]
}

// The texels, the header values and the errors of HDRLoader against r188.
async function decoding(wasm) {
  const { HDRLoader } = await import('three/examples/jsm/loaders/HDRLoader.js')
  const { HalfFloatType, FloatType, UnsignedByteType, LinearSRGBColorSpace } = await import('three')
  const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(wasm))
  e.__wasm_call_ctors()
  const input = e.blood_alloc(65536, 16) >>> 0, numbers = e.blood_alloc(256, 16) >>> 0, bytes = e.blood_alloc(131072, 16) >>> 0
  const put = file => new Uint8Array(e.memory.buffer, input, file.length).set(file)
  const mine = (file, type) => {
    put(file)
    const length = e.decode(input, file.length, type, numbers, 32, bytes, 131072)
    return { values: [...new Float64Array(e.memory.buffer, numbers, 5)], data: Buffer.from(new Uint8Array(e.memory.buffer, bytes, length)) }
  }
  const array = file => file.buffer.slice(file.byteOffset, file.byteOffset + file.length)
  const wide = (x, y) => [x * 1e-3, y * 700, x * y * 90]
  const files = { rle: hdr(64, 32, sky), flat: hdr(64, 32, sky, false), narrow: hdr(5, 3, sky, false), wide: hdr(300, 9, wide), 'no gamma': hdr(9, 2, sky, true, '#?RGBE\nFORMAT=32-bit_rle_rgbe\nGAMMA=x\n') }
  for (const [name, file] of Object.entries(files)) for (const type of [HalfFloatType, FloatType]) {
    const ours = mine(file, type), theirs = new HDRLoader().setDataType(type).parse(array(file))
    assert.deepEqual(ours.values, [theirs.width, theirs.height, theirs.gamma, theirs.exposure, theirs.header.length], name)
    assert.ok(ours.data.equals(Buffer.from(theirs.data.buffer)), `${name}: the texels differ`)
  }
  const text = (file, type = HalfFloatType) => { const { values, data } = mine(file, type); return values[0] === -1 ? data.toString() : 'no error' }
  const bad = { 'no line': Buffer.from('#?RADIANCE'), 'no token': hdr(9, 2, sky, true, 'RADIANCE\nFORMAT=a\n'), 'no format': hdr(9, 2, sky, true, '#?RADIANCE\n'),
    'no size': Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n'), 'wrong width': Buffer.from(files.rle).fill(65, files.rle.indexOf('+X') + 9, files.rle.indexOf('+X') + 10) }
  bad['bad count'] = Buffer.from(files.rle)
  bad['bad count'][files.rle.indexOf('+X 64') + 10] = 0
  for (const [name, file] of Object.entries(bad)) {
    let theirs = 'no error'
    try { new HDRLoader().parse(array(file)) } catch (error) { theirs = error.message }
    assert.notEqual(theirs, 'no error', name)
    assert.equal(text(file), theirs, name)
  }
  assert.equal(text(files.rle, UnsignedByteType), 'THREE.HDRLoader: Unsupported type: 1009')
  // r188 gives a black rest for a short file. Every cut of the file must be an error here.
  for (let cut = 0; cut < files.rle.length; cut += 7) assert.match(text(files.rle.subarray(0, cut)), /^THREE\.HDRLoader: /, `cut at ${cut}`)
  assert.match(text(files.flat.subarray(0, files.flat.length - 1)), /too short/)
  put(files.rle)
  assert.equal(e.dataTexture(input, files.rle.length, numbers, 32), 14)
  const t = new HDRLoader().createDataTexture(array(files.rle))
  assert.deepEqual([...new Float64Array(e.memory.buffer, numbers, 14)], [t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.anisotropy, t.format, t.type, t.version, t.mapping, +t.flipY, +t.generateMipmaps,
    +(t.colorSpace === LinearSRGBColorSpace), t.image.width, t.image.height])
  // The errors of UltraHDRLoader come before the host has a part in it.
  const ultra = file => { put(file); const length = e.ultra(input, file.length, bytes, 131072); return Buffer.from(new Uint8Array(e.memory.buffer, bytes, length)).toString() }
  const small = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])
  assert.equal(ultra(ultraHDR(small, small)), '')
  assert.equal(ultra(small), 'THREE.UltraHDRLoader: Not a valid UltraHDR image')
  assert.equal(ultra(ultraHDR(small, small, 'hdrgm:Gamma="1"')), 'THREE.UltraHDRLoader: Not a valid UltraHDR image')
  const whole = ultraHDR(small, small)
  for (let cut = 0; cut < whole.length; cut++) assert.match(ultra(whole.subarray(0, cut)), /^THREE\.UltraHDRLoader: /, `cut at ${cut}`)
  console.log('HDRLoader: 5 files in two types, 6 bad files and every cut')
}
const root = mkdtempSync(join(tmpdir(), 'environment-'))
try {
  const app = join(root, 'app')
  mkdirSync(app)
  const source = readFileSync('test/environment/main.blood', 'utf8')
  execFileSync('tools/runtime/build', ['test/environment', 'environment_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  await decoding(join(root, 'app.wasm'))
  const files = join(root, 'assets')
  mkdirSync(files)
  writeFileSync(join(files, 'sky.hdr'), hdr(64, 32, sky))
  for (let f = 0; f < 6; f++) writeFileSync(join(files, f + '.hdr'), hdr(16, 16, face(f)))
  if (!process.env.WEB) {
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.start"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace environment_test', 'namespace pictures') + `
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
    const [sdr, gain] = await page.evaluate(jpegs)
    writeFileSync(join(root, 'assets', 'sky.jpg'), ultraHDR(Buffer.from(sdr), Buffer.from(gain)))
    const failures = [], only = process.env.KIND?.split(',').map(Number)
    for (const [kind, name] of NAMES.entries()) {
      if (only && !only.includes(kind)) continue
      const { shares, live, made, passes, colors, errors, images } = await page.evaluate(compare, [kind, FRAMES]).catch(error => ({ shares: [0], live: 0, made: 0, passes: 0, colors: 9, errors: [error.message], images: [] }))
      let native = ''
      if (!process.env.WEB && images.length) {
        const out = join(root, 'native', 'out.png')
        const run = spawnSync(join(root, 'native', 'threeblood-host'), [files], { encoding: 'utf8', timeout: 60000,
          env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: String(kind > 22 ? FRAMES + 6 : FRAMES), STRESS_OUT: out } })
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
      if (colors < 8) failures.push(`${name}: the picture has ${colors} colors`)
      // The scene and the output. A filter has a pass for each face and level.
      // CubeCamera: six faces with six smaller mipmaps each, the scene and the output.
      if (kind === 31 ? passes !== 44 : passes < 1 || passes > 2) failures.push(`${name}: the last frame has ${passes} render passes, so it filters again`)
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

// Runs in the page. The share of the pixels that are within four levels in each frame.
async function compare([kind, FRAMES]) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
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
  let records = [], made = 0, passes = 0
  const begin = GPUCommandEncoder.prototype.beginRenderPass
  GPUCommandEncoder.prototype.beginRenderPass = function (...args) { passes++; return begin.apply(this, args) }
  const { assets } = await import('/host/web/assets/index.js')
  const push = (code, payload, bytes) => {
    const data = new Uint8Array(Math.ceil((bytes?.length ?? 0) / 4) * 4)
    if (bytes) { data.set(bytes); payload = [...payload, 0, ...new Uint32Array(data.buffer)] }
    records.push([code, payload.length + 2, ...payload])
  }
  const words = e.blood_alloc(1 << 20, 16), loader = assets(push, e.memory, device)
  const exec = executor(device, canvas, e.memory, push, text => errors.push(text), undefined, loader.request)
  const app = e.make(kind)
  // The frames until the files are here are not in the comparison.
  for (let i = 0; i < 300 && e.waits(app); i++) {
    if (e.step(app, out, 4096) !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    await new Promise(done => setTimeout(done, 20))
    const flat = [0x4e494254, 0, ...records.flat()]
    flat[1] = flat.length
    records = []
    new Uint32Array(e.memory.buffer, words, flat.length).set(flat)
    e.receive(words, flat.length)
  }
  for (let i = 0; i < FRAMES; i++) {
    const before = created
    passes = 0
    if (e.step(app, out, 4096) !== 16) throw Error('The frame does not fit')
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    pictures.push(read(canvas, i === FRAMES - 1))
    made = created - before
    await device.queue.onSubmittedWorkDone()
  }
  GPUCommandEncoder.prototype.beginRenderPass = begin
  e.finish(app, out, 4096)
  await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
  const live = exec.live()
  exec.dispose()
  device.destroy()

  const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas'), antialias: false })
  await renderer.init()
  renderer.setSize(128, 96)
  renderer.setClearColor(0x204060, 1)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  const scene = new THREE.Scene(), camera = kind === 15 ? new THREE.OrthographicCamera(-3, 3, 2.25, -2.25, 0.5, 20) : new THREE.PerspectiveCamera(50, 128 / 96, 0.5, 20)
  camera.position.set(0.4, 0.6, 5)
  camera.lookAt(0, kind > 25 && kind < 29 ? 2 : 0, 0)
  const sun = new THREE.DirectionalLight(0xffffff, 1)
  sun.position.set(2, 3, 4)
  scene.add(sun)
  const skyMap = tint => {
    const data = new Uint16Array(64 * 32 * 4)
    for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
      const sun = x >= 20 && x < 23 && y >= 22 && y < 25 ? 40 : 0
      const texel = [0.2 + 0.6 * x / 63 + sun, 0.3 + 0.5 * y / 31 * tint + sun, ((x >> 3) + (y >> 3)) % 2 ? 0.2 : 0.9, 1]
      texel.forEach((v, k) => { data[(y * 64 + x) * 4 + k] = THREE.DataUtils.toHalfFloat(v) })
    }
    const map = new THREE.DataTexture(data, 64, 32, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping)
    map.magFilter = map.minFilter = THREE.LinearFilter
    map.needsUpdate = true
    return map
  }
  const map = skyMap(1)
  const surface = i => {
    if (kind === 4 || kind === 5) {
      const made = new [THREE.MeshBasicMaterial, THREE.MeshLambertMaterial, THREE.MeshPhongMaterial][i % 3]({ color: 0xffc080 })
      made.envMap = map
      if (kind === 5) {
        if (i < 3) { made.envMap = skyMap(1); made.envMap.mapping = THREE.EquirectangularRefractionMapping }
        made.combine = i < 3 ? THREE.MixOperation : THREE.AddOperation
        made.refractionRatio = 0.8
      }
      made.reflectivity = 0.7
      made.envMapRotation.set(0, 0.5, 0)
      return made
    }
    if (kind === 6) return new THREE.MeshPhysicalMaterial({ color: 0xc08060, roughness: 0.4, metalness: 0.5, ...[{ clearcoat: 1, clearcoatRoughness: 0.1 }, { anisotropy: 0.8 },
      { sheen: 1, sheenRoughness: 0.4, sheenColor: 0x80a0ff }, { iridescence: 1 }, { ior: 2, metalness: 0 }, { specularIntensity: 0.4, metalness: 0 }][i] })
    if (kind === 22) {
      const made = new THREE.MeshStandardNodeMaterial({ side: [THREE.BackSide, THREE.DoubleSide, THREE.FrontSide][i % 3] })
      if (i > 2) made.flatShading = true
      made.fragmentNode = T.vec4((i % 2 ? T.normalView : T.normalWorld).mul(0.5).add(0.5), 1)
      return made
    }
    if (kind === 7) {
      const made = new THREE.MeshStandardNodeMaterial({ roughness: i / 5, metalness: 1 })
      made.envNode = i < 3 ? T.pmremTexture(map) : T.texture(map)
      return made
    }
    const made = new THREE.MeshStandardMaterial({ color: 0xe0d0c0, roughness: i / 5, metalness: i % 2 ? 0 : 1 })
    if (kind === 3) { made.envMap = map; made.envMapIntensity = 0.7; made.envMapRotation.set(0, 0.8, 0.3) }
    return made
  }
  const balls = Array.from({ length: 6 }, (_, i) => {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.62, 32, 24, 0, kind === 22 ? 4 : Math.PI * 2), surface(i))
    ball.position.set(i % 3 * 1.4 - 1.4, (i / 3 | 0) * -1.4 + 0.7, 0)
    ball.rotation.set(0.3, 0.2 * i, 0)
    scene.add(ball)
    return ball
  })
  if ([0, 1, 6, 16, 17].includes(kind)) scene.environment = map
  if (kind === 1) { scene.environmentIntensity = 0.6; scene.environmentRotation.set(0.3, 1.1, 0.2) }
  if (kind === 2) {
    const room = new THREE.Scene()
    for (let i = 0; i < 3; i++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial({ color: [0xff8040, 0x40a0ff, 0xffffff][i] }))
      box.position.set(i * 3 - 3, 1, -4 + i * 3)
      room.add(box)
    }
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(room, 0.04).texture
  }
  if (kind === 19) scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(map).texture
  if (kind === 30) {
    const generator = renderer.getPMREMGenerator()
    scene.environment = generator.fromCubemap(new THREE.CubeRenderTarget(32).fromEquirectangularTexture(renderer, map).texture).texture
    scene.background = generator.fromEquirectangular(map).texture
    const cube = new THREE.CubeRenderTarget(32).fromEquirectangularTexture(renderer, map), clear = new THREE.CubeRenderTarget(8)
    clear.clear(renderer, true, true, true)
    ;[T.cubeTexture(cube.texture, T.normalWorld), T.cubeTexture(cube.texture), T.cubeTexture(clear.texture)].forEach((node, i) => {
      balls[i].material = new THREE.MeshBasicNodeMaterial()
      balls[i].material.colorNode = node
    })
  }
  if (kind === 8) scene.environmentNode = T.texture(map)
  if ([9, 10, 11, 15, 16, 20].includes(kind)) scene.background = map
  if (kind === 10) scene.backgroundBlurriness = 0.4
  if (kind === 20) scene.backgroundBlurriness = 0.9
  if (kind === 21) { scene.background = new THREE.PMREMGenerator(renderer).fromEquirectangular(map).texture; scene.backgroundBlurriness = 0.3 }
  if (kind === 11) { scene.backgroundIntensity = 0.5; scene.backgroundRotation.set(0.2, 0.9, 0.1) }
  if (kind === 12) { scene.background = skyMap(0.5); scene.background.mapping = THREE.UVMapping }
  if (kind === 32) {
    const image = new ImageData(256, 256)
    for (let i = 0; i < 65536; i++) image.data.set([(i & 255 ^ i >> 8) & 2 ? 255 : 0, i & 255, i >> 8, 255], i * 4)
    const faces = Array.from({ length: 6 }, () => { const face = new OffscreenCanvas(256, 256); face.getContext('2d').putImageData(image, 0, 0); return face })
    scene.background = new THREE.CubeTexture(faces)
    scene.background.needsUpdate = true
  }
  if (kind === 13) scene.background = new THREE.CubeRenderTarget(32).fromEquirectangularTexture(renderer, map).texture
  let eye
  if (kind === 31) {
    scene.background = map
    const cube = new THREE.CubeRenderTarget(64, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    eye = new THREE.CubeCamera(0.1, 50, cube)
    eye.position.copy(balls[1].position)
    scene.add(eye)
    balls[1].material = new THREE.MeshBasicMaterial({ envMap: cube.texture })
  }
  if (kind === 14) scene.backgroundNode = T.vec4(T.normalWorld.xyz.mul(0.5).add(0.5), 1)
  if (kind === 29) {
    const { UltraHDRLoader } = await import('/node_modules/three/examples/jsm/loaders/UltraHDRLoader.js')
    const file = await new UltraHDRLoader().loadAsync('./assets/sky.jpg')
    file.mapping = THREE.EquirectangularReflectionMapping
    scene.environment = scene.background = file
  }
  if (kind === 23 || kind === 24) {
    const { HDRLoader } = await import('/node_modules/three/examples/jsm/loaders/HDRLoader.js')
    const { HDRCubeTextureLoader } = await import('/node_modules/three/examples/jsm/loaders/HDRCubeTextureLoader.js')
    const loader = kind === 23 ? new HDRLoader() : new HDRCubeTextureLoader()
    const file = await loader.loadAsync(kind === 23 ? './assets/sky.hdr' : [0, 1, 2, 3, 4, 5].map(f => `./assets/${f}.hdr`))
    if (kind === 23) file.mapping = THREE.EquirectangularReflectionMapping
    scene.environment = scene.background = file
  }
  if (kind > 25 && kind < 29) {
    const { SkyMesh, sky: skyNode } = await import('/node_modules/three/examples/jsm/objects/SkyMesh.js')
    const sky = kind === 28 ? skyNode(T.normalWorld) : new SkyMesh()
    sky.sunPosition.value.set(0.3, kind === 28 ? 0.6 : 0.25, -1)
    sky.cloudSpeed.value = 0
    if (kind === 27) {
      const values = { turbidity: 6, rayleigh: 2, mieCoefficient: 0.01, mieDirectionalG: 0.7, mieDirectionalGSpread: 0.1, absorptionScale: 1.5, sunSize: 5, cloudScale: 0.0004, cloudCoverage: 0.7, cloudDensity: 0.6, cloudElevation: 0.3, showSunDisc: 0 }
      for (const [name, value] of Object.entries(values)) sky[name].value = value
      sky.mieColor.value.setRGB(0.6, 0.8, 0.9)
      sky.mieAlbedo.value.setRGB(0.9, 0.8, 0.7)
      sky.absorptionColor.value.setRGB(0.4, 0.9, 0.1)
    }
    if (kind === 28) scene.backgroundNode = sky
    else { sky.scale.setScalar(15); scene.add(sky) }
    renderer.toneMappingExposure = 0.3
  }
  if (kind === 25) {
    const { RoomEnvironment } = await import('/node_modules/three/examples/jsm/environments/RoomEnvironment.js')
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
    scene.add(new RoomEnvironment())
  }
  const shares = []
  let colors = 0
  for (let i = 0; i < FRAMES; i++) {
    await new Promise(requestAnimationFrame)
    for (const ball of balls) ball.rotation.x = 0.2 * (i + 1)
    if (kind === 18 && i === 1) scene.environmentNode = T.pmremTexture(map).mul(T.vec3(1, 0.5, 0.3)).mul(T.uniform(0.8))
    if (kind === 17 && i === 2) scene.environment = skyMap(0.2)
    if (eye) {
      balls[1].visible = false
      eye.update(renderer, scene)
      balls[1].visible = true
    }
    renderer.render(scene, camera)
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
  return { shares, live, made, passes, colors, errors, images }
}
