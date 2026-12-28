// The pictures of lines, points, sprites, helpers and fog against r188, in one page. The Blood side of the scenes is ./pictures.blood.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const CASES = ['lines', 'dashed lines', 'wide lines', 'wide lines in world units', 'wide dashed lines', 'wide segments behind the camera', 'points', 'sprites', 'grids and axes', 'arrow, boxes and plane', 'light helpers', 'camera and skeleton helpers', 'Fog', 'FogExp2', 'wireframe']
const FRAMES = 2

// The same scenes as an app of the native host. The time of the frame selects the scene.
export function nativeApp(root) {
  const app = join(root, 'pictures'), source = readFileSync('test/helpers/pictures.blood', 'utf8')
  mkdirSync(app)
  writeFileSync(join(app, 'package.blood'), `Package {
    name: "pictures"
    src: "."
    entry: "pictures.start"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
  writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace helpers_test', 'namespace pictures') + `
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
  await page.evaluate(setup)
  const only = process.env.KIND?.split(',').map(Number), failures = []
  for (const [kind, name] of CASES.entries()) {
    if (only && !only.includes(kind)) continue
    const { shares, live, errors, images } = await page.evaluate(([kind, frames, keep]) => window.run(kind, frames, keep), [kind, FRAMES, !!process.env.CAPTURE])
    if (images) {
      mkdirSync(process.env.CAPTURE, { recursive: true })
      images.forEach((url, i) => writeFileSync(resolve(process.env.CAPTURE, `${kind}-${Math.floor(i / 2)}-${i % 2 ? 'r188' : 'blood'}.png`), Buffer.from(url.split(',')[1], 'base64')))
    }
    for (let i = 0; i < FRAMES; i++) shares.push(await page.evaluate(([png, frame]) => window.compare(png, frame), [nativePicture(root, kind, i + 1), i]))
    console.log(`${String(kind).padStart(2)} ${name.padEnd(32)} browser ${shares.slice(0, FRAMES).map(s => (s * 100).toFixed(3) + '%').join(' ')}  native ${shares.slice(FRAMES).map(s => (s * 100).toFixed(3) + '%').join(' ')}`)
    if (Math.min(...shares) < 0.999) failures.push(`${name}: ${shares.join(' ')}`)
    if (errors.length) failures.push(`${name}: ${errors.slice(0, 3).join('\n')}`)
    if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
  }
  assert.deepEqual(failures, [])
}

// Runs in the page.
async function setup() {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const addon = path => import('/node_modules/three/examples/jsm/lines/' + path)
  const { Line2 } = await addon('webgpu/Line2.js'), { LineSegments2 } = await addon('webgpu/LineSegments2.js')
  const { LineGeometry } = await addon('LineGeometry.js'), { LineSegmentsGeometry } = await addon('LineSegmentsGeometry.js')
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

  const wave = (count, lift) => Array.from({ length: count }, (_, i) => i / (count - 1) * 2 - 1).flatMap(x => [x * 2.5, Math.sin(x * 6) * 0.8 + lift, Math.cos(x * 4) * 0.6])
  const rainbow = count => Array.from({ length: count }, (_, i) => i / (count - 1)).flatMap(x => [x, 1 - x, 0.5])
  const shape = (count, lift) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wave(count, lift), 3)).setAttribute('color', new THREE.Float32BufferAttribute(rainbow(count), 3))
  const wideLine = (parameters, lift) => new Line2(new LineGeometry().setPositions(wave(24, lift)).setColors(rainbow(24)), new THREE.Line2NodeMaterial(parameters)).computeLineDistances()
  const sprite = (material, x, y, z) => { const s = new THREE.Sprite(material); s.position.set(x, y, z); return s }
  const V = (x, y, z) => new THREE.Vector3(x, y, z)

  function fill(kind, scene) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x335577 }))
    box.position.set(0.3, -0.4, -0.8)
    scene.add(box)
    switch (kind) {
      case 0:
        scene.add(new THREE.Line(shape(40, 0.6), new THREE.LineBasicMaterial({ color: 0xffcc33 })))
        scene.add(new THREE.LineSegments(shape(40, 0), new THREE.LineBasicMaterial({ vertexColors: true })))
        scene.add(new THREE.Line(shape(12, -0.7), new THREE.LineBasicMaterial({ color: 0xff3366, transparent: true, opacity: 0.4 })))
        break
      case 1:
        for (let i = 0; i < 3; i++) {
          const material = new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.2, gapSize: 0.1, scale: 1 + i, vertexColors: i === 1 })
          scene.add((i === 2 ? new THREE.LineSegments(shape(40, -0.6), material) : new THREE.Line(shape(40, 0.8 - i * 0.7), material)).computeLineDistances())
        }
        break
      case 2: scene.add(wideLine({ color: 0x33ccff, linewidth: 6 }, 0.7), wideLine({ vertexColors: true, linewidth: 12 }, -0.4)); break
      case 3: scene.add(wideLine({ color: 0x33ccff, linewidth: 0.15, worldUnits: true }, 0.7), wideLine({ vertexColors: true, linewidth: 0.3, worldUnits: true }, -0.4)); break
      case 4:
        scene.add(wideLine({ color: 0xffaa22, linewidth: 8, dashed: true, dashSize: 0.3, gapSize: 0.15 }, 0.7))
        scene.add(wideLine({ vertexColors: true, linewidth: 0.2, worldUnits: true, dashed: true, dashSize: 0.3, gapSize: 0.2, dashOffset: 0.1 }, -0.4))
        break
      case 5: scene.add(new LineSegments2(new LineSegmentsGeometry().setPositions([-2, 1, 0, 2, 1.2, -1, -2, -1, 0, 1.5, -0.6, 7, 0, -1.5, 0.5, 0, 1.5, 0.5]), new THREE.Line2NodeMaterial({ color: 0x88ff44, linewidth: 10 }))); break
      case 6:
        scene.add(new THREE.Points(shape(200, 0.5), new THREE.PointsMaterial({ color: 0xffffff })))
        scene.add(new THREE.Points(shape(300, -0.5), new THREE.PointsMaterial({ vertexColors: true })))
        break
      case 7: {
        scene.add(sprite(new THREE.SpriteMaterial({ color: 0xff5533 }), -1.2, 0.8, 0))
        const turned = sprite(new THREE.SpriteMaterial({ color: 0x55ff33, rotation: 0.6 }), 1, 0.6, -0.5)
        turned.center.set(0.1, 0.8)
        turned.scale.set(1.4, 0.7, 1)
        const fixed = sprite(new THREE.SpriteMaterial({ color: 0x3355ff, sizeAttenuation: false, transparent: true, opacity: 0.5 }), 0.2, -0.9, 1)
        fixed.scale.set(0.2, 0.3, 1)
        scene.add(turned, fixed)
        const shared = new THREE.SpriteMaterial({ color: 0xeeee44 })
        for (let i = 0; i < 3; i++) {
          const s = sprite(shared, -1.5 + i * 0.3, -1, 0)
          s.center.set(i * 0.5, 1 - i * 0.5)
          s.scale.setScalar(0.4)
          scene.add(s)
        }
        break
      }
      case 8: scene.add(new THREE.GridHelper(6, 12), new THREE.AxesHelper(2), new THREE.PolarGridHelper(1.5, 8, 4, 32, 0xff8800, 0x0088ff)); break
      case 9: {
        const to = V(1, 1, 0.3).normalize(), helper = new THREE.BoxHelper(box)
        scene.add(new THREE.ArrowHelper(to, V(-1, -0.5, 0), 2, 0x00ffcc, 0.5, 0.3), new THREE.Box3Helper(new THREE.Box3(V(-2, -1, -1), V(-1, 1.5, 0)), 0xff00ff), new THREE.PlaneHelper(new THREE.Plane(to, 0.4), 2, 0xffff00), helper)
        return helper
      }
      case 10: {
        const sun = new THREE.DirectionalLight(0xffeecc, 2), bulb = new THREE.PointLight(0x88ff88), sky = new THREE.HemisphereLight(0x3366ff, 0x884400), spot = new THREE.SpotLight(0xff8800, 1, 2.5, 0.5)
        sun.position.set(-1.5, 1.5, 0.5)
        bulb.position.set(1.5, 1, 0)
        sky.position.set(-1, -1, 0.5)
        spot.position.set(1.5, -1.2, 1)
        scene.add(sun, bulb, sky, spot)
        scene.add(new THREE.DirectionalLightHelper(sun, 0.4), new THREE.PointLightHelper(bulb, 0.4), new THREE.HemisphereLightHelper(sky, 0.5), new THREE.SpotLightHelper(spot))
        break
      }
      case 11: {
        const eye = new THREE.PerspectiveCamera(40, 1.4, 0.5, 2.5)
        eye.position.set(-1, 0.5, 1)
        eye.lookAt(1, 0, -1)
        scene.add(eye, new THREE.CameraHelper(eye))
        const [hip, knee, foot] = [0, 0, 0].map(() => new THREE.Bone())
        hip.position.set(1.5, -1, 0)
        knee.position.y = 1
        foot.position.set(-0.4, 0.8, 0)
        hip.add(knee)
        knee.add(foot)
        scene.add(hip, new THREE.SkeletonHelper(hip))
        break
      }
      case 14: {
        box.material.wireframe = true
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffcc66, wireframe: true }))
        ball.position.x = -1.2
        ball.geometry.setDrawRange(30, 150)
        const many = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshBasicMaterial({ color: 0x66ff99, wireframe: true }), 3)
        for (let i = 0; i < 3; i++) many.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 0.7 - 0.5, 1.1, 0))
        scene.add(ball, many)
        break
      }
      default:
        scene.fog = kind === 12 ? new THREE.Fog(0x204060, 3, 7) : new THREE.FogExp2(0x204060, 0.2)
        for (let i = 0; i < 5; i++) {
          const far = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshBasicMaterial({ color: 0xff8844, fog: i !== 2 }))
          far.position.set(i * 0.8 - 1.6, 0.9, 1 - i * 1.2)
          scene.add(far)
        }
        scene.add(new THREE.Line(shape(40, 0), new THREE.LineBasicMaterial({ color: 0xffffff })), wideLine({ color: 0x33ccff, linewidth: 8 }, -0.6))
        scene.add(sprite(new THREE.SpriteMaterial({ color: 0x55ff33 }), 1.4, -1, -1), new THREE.Points(shape(200, -1.2), new THREE.PointsMaterial({ color: 0xffffff })), new THREE.GridHelper(8, 8))
    }
  }
  async function open(kind) {
    const canvas = document.createElement('canvas')
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false })
    await renderer.init()
    renderer.setSize(256, 256)
    renderer.setClearColor(0x101820, 1)
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60)
    camera.position.set(1, 1.2, 4.5)
    camera.lookAt(0, 0, 0)
    const helper = fill(kind, scene), mover = scene.children[0]
    let frames = 0
    return {
      canvas, renderer,
      step() {
        if (frames === 1) {
          camera.position.set(-1.5, 0.6, 4)
          camera.lookAt(0, 0, 0)
          mover.position.y = 0.5
          mover.rotation.y = 0.7
          for (const node of scene.children) if (node.isSprite || node.isLight || node.isBone) node.position.x += 0.3
          helper?.update()
        }
        frames++
        renderer.render(scene, camera)
      }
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
      if (covered < 2500) errors.push(`r188 picture ${i} has only ${covered} pixels`)
      shares.push(share(a, b))
    }
    await send('finish', app)
    const live = exec.live()
    exec.dispose()
    await theirs.renderer.dispose()
    return { shares, live, errors, images }
  }
}
