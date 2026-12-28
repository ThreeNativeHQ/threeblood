// The pictures of the TransformControls gizmo and plane against r188, in one page and the native host.
// The Blood side of the scenes is ./pictures.blood.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const CASES = ['translate world', 'rotate local axis X', 'scale world XYZ showX off', 'translate local drag helpers', 'ortho rotate axis Z', 'setColors axis XY']
const FRAMES = 2

// The same scenes as an app of the native host. The time of the frame selects the scene.
export function nativeApp(root) {
  const app = join(root, 'pictures'), source = readFileSync('test/controls/pictures.blood', 'utf8')
  mkdirSync(app)
  writeFileSync(join(app, 'package.blood'), `Package {
    name: "pictures"
    src: "."
    entry: "pictures.start"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
  writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace controls_test', 'namespace pictures') + `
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
  const run = spawnSync(join(root, 'native', 'threeblood-host'), [join(root, 'native', 'app.so')], {
    encoding: 'utf8', timeout: 60000,
    env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: String(frames), STRESS_OUT: out },
  })
  assert.equal(run.status, 0, run.stderr || String(run.signal))
  assert.doesNotMatch(run.stderr, /error/i)
  return readFileSync(out).toString('base64')
}

export async function pictures(page, root) {
  const build = '/node_modules/three/build/three.webgpu.js'
  await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
  await page.evaluate(setup)
  const only = process.env.KIND?.split(',').map(Number), failures = []
  for (const [kind, name] of CASES.entries()) {
    if (only && !only.includes(kind)) continue
    const { shares, live, errors, images } = await page.evaluate(([kind, frames, keep]) => window.run(kind, frames, keep), [kind, FRAMES, !!process.env.CAPTURE])
    if (images) {
      mkdirSync(process.env.CAPTURE, { recursive: true })
      images.forEach((url, i) => writeFileSync(resolve(process.env.CAPTURE, `gizmo-${kind}-${Math.floor(i / 2)}-${i % 2 ? 'r188' : 'blood'}.png`), Buffer.from(url.split(',')[1], 'base64')))
    }
    for (let i = 0; i < FRAMES; i++) shares.push(await page.evaluate(([png, frame]) => window.compare(png, frame), [nativePicture(root, kind, i + 1), i]))
    console.log(`${String(kind).padStart(2)} ${name.padEnd(28)} browser ${shares.slice(0, FRAMES).map(s => (s * 100).toFixed(3) + '%').join(' ')}  native ${shares.slice(FRAMES).map(s => (s * 100).toFixed(3) + '%').join(' ')}`)
    if (Math.min(...shares) < 0.999) failures.push(`${name}: ${shares.join(' ')}`)
    if (errors.length) failures.push(`${name}: ${errors.slice(0, 3).join('\n')}`)
    if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
  }
  assert.deepEqual(failures, [])
}

// Runs in the page.
async function setup() {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { TransformControls } = await import('/node_modules/three/examples/jsm/controls/TransformControls.js')
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const out = e.blood_alloc(1024, 16)
  const device = await (await navigator.gpu.requestAdapter()).requestDevice()
  let errors = []
  device.onuncapturederror = event => errors.push(event.error.message)
  const read = (canvas, images) => {
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    const context = copy.getContext('2d', { willReadFrequently: true })
    context.drawImage(canvas, 0, 0)
    images?.push(copy.toDataURL())
    return context.getImageData(0, 0, canvas.width, canvas.height).data
  }
  async function open(kind) {
    const canvas = document.createElement('canvas')
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false })
    await renderer.init()
    renderer.setSize(256, 256)
    renderer.setClearColor(0x101820, 1)
    const scene = new THREE.Scene()
    const camera = kind === 4 ? new THREE.OrthographicCamera(-3, 3, 2.25, -2.25, 0.1, 100) : new THREE.PerspectiveCamera(45, 1, 0.1, 100)
    if (kind === 4) camera.position.set(3, 2.5, 5)
    else camera.position.set(2.8, 2.2, 4.6)
    camera.lookAt(0, 0, 0)
    scene.add(camera)
    const parent = new THREE.Group()
    parent.position.set(0.2, -0.1, 0.1)
    parent.rotation.set(0.1, 0.2, -0.15)
    parent.scale.set(1.0, 0.9, 1.1)
    scene.add(parent)
    const child = new THREE.Object3D()
    child.position.set(0.15, 0.1, -0.05)
    child.rotation.set(0.2, -0.3, 0.25)
    child.scale.set(1.0, 1.1, 0.9)
    parent.add(child)
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), new THREE.MeshBasicMaterial({ color: 0x335577 }))
    child.add(box)
    const controls = new TransformControls(camera, renderer.domElement)
    scene.add(controls.getHelper())
    controls.attach(child)
    if (kind === 1) { controls.mode = 'rotate'; controls.space = 'local'; controls.axis = 'X' }
    else if (kind === 2) { controls.mode = 'scale'; controls.space = 'world'; controls.axis = 'XYZ'; controls.size = 1.4; controls.showX = false }
    else if (kind === 3) { controls.mode = 'translate'; controls.space = 'local'; controls.axis = 'Y' }
    else if (kind === 4) { controls.mode = 'rotate'; controls.space = 'world'; controls.axis = 'Z' }
    else if (kind === 5) { controls.mode = 'translate'; controls.space = 'world'; controls.axis = 'XY'; controls.setColors(0x112233, 'red', 0x445566, 0x778899) }
    else { controls.mode = 'translate'; controls.space = 'world' }
    scene.updateMatrixWorld(true)
    let frames = 0
    return {
      canvas, renderer, controls,
      step() {
        if (frames === 1) {
          if (kind === 0) {
            camera.position.set(-2.2, 1.6, 4.8)
            camera.lookAt(0, 0, 0)
            child.position.x = 0.35
          } else if (kind === 1) {
            controls.axis = 'E'
            controls.showXYZE = false
            camera.position.set(2.2, 2.8, 4.4)
            camera.lookAt(0, 0, 0)
          } else if (kind === 2) {
            controls.axis = 'XY'
            controls.space = 'local'
            controls.showX = true
            controls.showE = false
          } else if (kind === 3) {
            scene.updateMatrixWorld(true)
            controls.pointerDown({ x: 0.0, y: 0.0, button: 0 })
            controls.pointerMove({ x: 0.12, y: 0.08, button: -1 })
          } else if (kind === 4) {
            controls.axis = 'XY'
            controls.size = 1.5
          } else if (kind === 5) {
            controls.setColors('orange', 0x00ff00, 0x0000ff, 0xffff00)
            controls.axis = 'Z'
            controls.size = 1.2
          }
        }
        frames++
        scene.updateMatrixWorld(true)
        renderer.render(scene, camera)
      },
    }
  }

  // The share of pixels that are within 2 levels.
  const share = (a, b) => {
    if (a.length !== b.length) return 0
    let same = 0
    for (let p = 0; p < a.length; p += 4) if (Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]), Math.abs(a[p + 3] - b[p + 3])) <= 2) same++
    return same / (a.length / 4)
  }
  let kept = []
  window.compare = async (png, frame) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    return share(read(image), kept[frame])
  }
  window.run = async (kind, frames, keep) => {
    errors = []
    kept = []
    const canvas = document.createElement('canvas'), exec = executor(device, canvas, e.memory, () => {}, text => errors.push(text))
    const send = async (name, app) => {
      if (e[name](app, out, 16) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    }
    const app = e.make(kind), theirs = await open(kind), shares = [], images = keep ? [] : null
    for (let i = 0; i < frames; i++) {
      await send('step', app)
      const a = read(canvas, images)
      theirs.renderer.info.reset()
      theirs.step()
      const b = read(theirs.canvas, images)
      e.drawn(app, out, 3)
      const parts = [...new Float64Array(e.memory.buffer, out, 3)], { triangles, lines, points } = theirs.renderer.info.render
      // r188 draws one more triangle for its output pass.
      if (parts.some((n, k) => Math.abs(n - [triangles - 1, lines, points][k]) > 0.01)) errors.push(`frame ${i} draws ${parts} triangles, lines and points, and r188 ${[triangles - 1, lines, points]}`)
      kept.push(b)
      let covered = 0
      for (let p = 0; p < b.length; p += 4) if (b[p] !== b[0] || b[p + 1] !== b[1] || b[p + 2] !== b[2]) covered++
      if (covered < 1500) errors.push(`r188 picture ${i} has only ${covered} pixels`)
      shares.push(share(a, b))
    }
    await send('finish', app)
    const live = exec.live()
    exec.dispose()
    await theirs.renderer.dispose()
    theirs.controls.dispose()
    return { shares, live, errors, images }
  }
}
