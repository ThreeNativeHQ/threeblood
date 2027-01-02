import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { browser } from './reference/browser.mjs'

const dir = mkdtempSync(tmpdir() + '/copies-')
const app = resolve('test/instance-culling')
try {
  if (process.env.WEB_DIST) symlinkSync(resolve(process.env.WEB_DIST), dir + '/dist')
  else execFileSync(resolve('tools/web/build'), [app], { cwd: dir, stdio: 'inherit' })
  const native = process.env.NATIVE_DIST || dir + '/native'
  if (!process.env.NATIVE_DIST) execFileSync('tools/native/build', [app, native], { stdio: 'inherit' })
  symlinkSync(resolve('node_modules'), dir + '/node_modules')
  await browser(dir, async page => {
    await page.evaluate(() => history.replaceState({}, '', '/dist/'))
    const build = '/node_modules/three/build/three.webgpu.js'
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: {
      three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js'
    } }) })
    await page.evaluate(setup)
    for (const kind of [24, 25, 26, 27, 28, 3, 0, 4, 1, 5, 2, 9, 6, 10, 7, 11, 8]) {
      const file = dir + '/frame.png'
      execFileSync(native + '/threeblood-host', [], { env: { ...process.env, STRESS_MODE: 'capture',
        STRESS_FREEZE: String(kind), STRESS_FRAMES: '2', STRESS_OUT: file }, stdio: 'inherit' })
      const result = await page.evaluate(args => window.check(...args), [kind, readFileSync(file).toString('base64')])
      const { images, ...scores } = result
      console.log(kind, scores)
      if (process.env.CAPTURE) for (const [key, data] of Object.entries(images))
        writeFileSync(process.env.CAPTURE + '/' + kind + '-' + key + '.png', Buffer.from(data.split(',')[1], 'base64'))
      assert.deepEqual(scores.errors, [])
      assert.equal(scores.copies, kind === 28 || kind < 12 && kind%6 >= 3 ? 10000 : 153)
      assert.ok(scores.web >= .999 && scores.native >= .999 && scores.off >= .999)
      if (kind < 12 && kind%6 < 3) assert.ok(scores.missing < .999)
      if (kind >= 6 && kind < 9) {
        assert.ok(scores.shadowCounts.some(n => n > 153 && n < 10000))
        assert.ok(scores.noCasters < .999)
      }
    }
    const failures = []
    for (let kind = 12; kind <= 23; kind++) {
      const { copies, errors, center } = await page.evaluate(k => window.exception(k), kind)
      console.log('exception', kind, copies, errors)
      assert.deepEqual(errors, [])
      const expected = kind === 12 ? 300 : kind === 20 ? "indirect" : kind === 21 || kind === 23 ? 1 : 10000
      if (copies !== expected) failures.push({ kind, copies, expected })
      if (kind === 21 || kind === 23) assert.equal(center, 255, `exception ${kind} draws no copy in the center`)
    }
    assert.deepEqual(failures, [])
  })
} finally { rmSync(dir, { recursive: true, force: true }) }

async function setup() {
  const T = await import('/node_modules/three/build/three.webgpu.js')
  const { CSMShadowNode } = await import('/node_modules/three/examples/jsm/csm/CSMShadowNode.js')
  const { open } = await import('./app.js')
  const { executor } = await import('./exec.js')
  const device = await (await navigator.gpu.requestAdapter()).requestDevice()
  const errors = []
  device.onuncapturederror = event => errors.push(event.error.message)
  const app = await open(640, 360, false, 0)
  const canvas = document.createElement('canvas')
  const exec = executor(device, canvas, app.memory, () => {}, text => errors.push(text))
  const renderer = new T.WebGPURenderer({ antialias: false })
  await renderer.init()
  renderer.outputColorSpace = T.LinearSRGBColorSpace
  renderer.setSize(640, 360)
  renderer.setClearColor(0x101820, 1)
  const scene = new T.Scene(), camera = new T.OrthographicCamera(-16, 16, 9, -9, .1, 100)
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 10000)
  const dummy = new T.Object3D()
  for (let i = 0; i < mesh.count; i++) {
    dummy.position.set((i%100-50)*2, (Math.floor(i/100)-50)*2.2, 0)
    dummy.rotation.z = (i%7)*.1
    dummy.scale.x = i%2 ? .75 : -1.25
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    mesh.setColorAt(i, new T.Color((i%3)*.5, 1, (i%5)*.25))
  }
  scene.add(mesh)
  let copies, baseline, drop = false, shadowCounts = []
  let cameraOnly = false, cameraBuffer
  const bind = GPURenderPassEncoder.prototype.setVertexBuffer
  GPURenderPassEncoder.prototype.setVertexBuffer = function(slot, buffer, ...args) {
    if (slot === 2) {
      if (cameraOnly) buffer = cameraBuffer
      else cameraBuffer = buffer
    }
    return bind.call(this, slot, buffer, ...args)
  }
  const draw = GPURenderPassEncoder.prototype.drawIndexed
  GPURenderPassEncoder.prototype.drawIndexed = function(...args) {
    if (args[0] === 36) { copies = args[1]; shadowCounts.push(copies) }
    if (cameraOnly && args[0] === 36) args[1] = 153
    if (drop && args[1] === 153) {
      draw.call(this, 36, 76, args[2], args[3], 0)
      return draw.call(this, 36, 76, args[2], args[3], 77)
    }
    return draw.apply(this, args)
  }
  const indirect = GPURenderPassEncoder.prototype.drawIndexedIndirect
  GPURenderPassEncoder.prototype.drawIndexedIndirect = function(...args) {
    copies = 'indirect'
    return indirect.apply(this, args)
  }
  window.exception = async kind => {
    const test = await open(640, 360, false, 0)
    const target = document.createElement('canvas')
    const runner = executor(device, target, test.memory, () => {}, text => errors.push(text))
    copies = 0
    await runner.execute(test.frame(kind*1000).slice())
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(target, -320, -180)
    const center = ctx.getImageData(0,0,1,1).data[1]
    await device.queue.onSubmittedWorkDone()
    test.dispose()
    return { copies, errors, center }
  }
  window.check = async (kind, png) => {
    const images = {}
    const read = (source, name) => {
      const c = document.createElement('canvas')
      c.width = 640
      c.height = 360
      const ctx = c.getContext('2d')
      ctx.drawImage(source, 0, 0)
      images[name] = c.toDataURL()
      return ctx.getImageData(0, 0, 640, 360).data
    }
    const score = (a, b) => {
      let bad = 0
      for (let i = 0; i < a.length; i += 4)
        if ([0,1,2,3].some(k => Math.abs(a[i+k]-b[i+k]) > 2)) bad++
      return 1 - bad*4/a.length
    }
    camera.position.set((kind%3-1)*20, 0, 10)
    const original = mesh.material
    const light = new T.AmbientLight(0xffffff, 2)
    if (kind === 24) {
      const pixel = rgb => {
        const map = new T.DataTexture(new Uint8Array([...rgb, 255]), 1, 1)
        map.needsUpdate = true
        return map
      }
      mesh.material = new T.MeshStandardMaterial({ map: pixel([180,230,110]), normalMap: pixel([128,128,255]) })
    }
    if (kind === 25) mesh.material = new T.MeshPhysicalMaterial()
    if (kind === 26) mesh.material = new T.MeshBasicMaterial({ transparent: true, opacity: .7 })
    if (kind === 27) mesh.material = new T.MeshBasicMaterial({ side: T.DoubleSide })
    if (kind === 24 || kind === 25) scene.add(light)
    if (kind === 9) {
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = T.BasicShadowMap
      mesh.castShadow = true
      const wall = new T.Mesh(new T.PlaneGeometry(80,24), new T.MeshStandardMaterial())
      wall.position.z = -3
      wall.receiveShadow = true
      scene.add(wall)
      const sun = new T.DirectionalLight(0xffffff, 3)
      sun.position.set(8,1,5)
      sun.shadow.shadowNode = new CSMShadowNode(sun, { maxFar: 40 })
      const point = new T.PointLight(0xffddaa, 500, 60)
      point.position.set(-6,3,10)
      for (const light of [sun,point]) {
        light.castShadow = true
        light.shadow.mapSize.set(512,512)
        light.shadow.bias = -.002
        scene.add(light)
      }
    }
    renderer.info.reset()
    renderer.render(scene, camera)
    if (kind < 6 && (renderer.info.render.triangles !== 120000 || renderer.info.render.drawCalls !== 1)) throw Error(JSON.stringify(renderer.info.render))
    const ref = read(renderer.domElement, 'r188')
    mesh.material = original
    scene.remove(light)
    let noCasters
    shadowCounts = []
    copies = 0
    const game = kind >= 24 ? await open(640, 360, false, 0) : app
    const target = kind >= 24 ? document.createElement("canvas") : canvas
    const runner = kind >= 24 ? executor(device, target, game.memory, () => {}, text => errors.push(text)) : exec
    for (let i = 0; i < 2; i++) await runner.execute(game.frame(kind*1000).slice())
    const web = read(target, 'web')
    let missing
    if (kind >= 24) { game.dispose(); baseline = ref }
    else if (kind%6 >= 3) baseline = web
    else {
      if (kind >= 6) {
        // The last slot 2 binding is the camera list. Reuse it in all nine shadow views.
        cameraOnly = true
        await exec.execute(app.frame(kind*1000).slice())
        cameraOnly = false
        noCasters = score(ref, read(canvas, 'noCasters'))
      }
      drop = true
      await exec.execute(app.frame(kind*1000).slice())
      drop = false
      missing = score(ref, read(canvas, 'missing'))
    }
    const pic = new Image()
    pic.src = 'data:image/png;base64,' + png
    await pic.decode()
    await device.queue.onSubmittedWorkDone()
    return { web: score(ref, web), native: score(ref, read(pic, 'native')), off: score(web, baseline), copies, shadowCounts, missing, noCasters, errors, images }
  }
}
