// PRD-065 AC-2: an OBJ model with the materials of its MTL file and its JPG pictures. The same
// scene draws in the browser and in the native Linux host, and matches r188 in 99.9% of the pixels.
// Run: node test/addons-picture.mjs (it builds the app), or node test/addons-picture.mjs <built folder>
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { decodePng } from './png.mjs'
import { difference } from './reference/capture.mjs'
import { browser } from './reference/browser.mjs'

const [W, H] = [1280, 720]
const built = process.argv[2]
const base = resolve(built ?? 'dist/addons-picture')
const app = join(base, 'app'), web = join(base, 'web'), native = join(base, 'native')
if (!built) {
  rmSync(base, { recursive: true, force: true })
  cpSync('test/addons-picture/app', app, { recursive: true })
  mkdirSync(web)
  execFileSync(resolve('tools/web/build'), [app], { cwd: web, stdio: 'inherit', timeout: 900000 })
  execFileSync(resolve('tools/native/build'), [app, native], { stdio: 'inherit', timeout: 900000 })
}
const dist = join(web, 'dist')
try { symlinkSync(resolve('node_modules'), join(dist, 'node_modules')) } catch {}
writeFileSync(join(dist, 'reference.html'), '<!doctype html><body style="margin:0">')

// The native host draws to a picture on its own, without a window.
const out = join(native, 'addons.png')
const host = spawnSync(join(native, 'threeblood-host'), [join(native, 'assets')], {
  env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '1', STRESS_FRAMES: '12', STRESS_OUT: out },
  encoding: 'utf8', timeout: 180000,
})
assert.equal(host.status, 0, host.stderr || host.signal)
const nativePng = decodePng(out)
assert.equal(nativePng.width, W, 'native picture width')
assert.equal(nativePng.height, H, 'native picture height')
const nativeShot = readFileSync(out).toString('base64')

await browser(dist, async page => {
  await page.setViewportSize({ width: W, height: H })
  await page.goto(page.url() + 'index.html')
  await page.waitForTimeout(6000)
  assert.equal(await page.locator('p').textContent(), '')
  const blood = await page.locator('canvas').screenshot()
  await page.goto(new URL('reference.html', page.url()).href)
  await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: '/node_modules/three/build/three.webgpu.js', 'three/webgpu': '/node_modules/three/build/three.webgpu.js', 'three/addons/': '/node_modules/three/examples/jsm/' } }) })
  await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.webgpu.js')
    const { OBJLoader } = await import('/node_modules/three/examples/jsm/loaders/OBJLoader.js')
    const { MTLLoader } = await import('/node_modules/three/examples/jsm/loaders/MTLLoader.js')
    const renderer = new THREE.WebGPURenderer()
    renderer.setSize(innerWidth, innerHeight)
    renderer.setClearColor(0x101820, 1)
    document.body.style.margin = '0'
    document.body.append(renderer.domElement)
    await renderer.init()
    const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 20)
    camera.position.z = 2.5
    const scene = new THREE.Scene()
    scene.add(new THREE.AmbientLight(0xffffff))
    camera.add(new THREE.PointLight(0xffffff, 15))
    scene.add(camera)
    const materials = await new MTLLoader().setPath('assets/models/male02/').loadAsync('male02.mtl')
    materials.preload()
    const object = await new OBJLoader().setMaterials(materials).setPath('assets/models/male02/').loadAsync('male02.obj')
    object.position.y = -0.95
    object.scale.setScalar(0.01)
    scene.add(object)
    renderer.setAnimationLoop(() => renderer.render(scene, camera))
  })
  await page.waitForTimeout(4000)
  const reference = (await page.locator('canvas').screenshot()).toString('base64')
  if (process.env.PICTURES) {
    mkdirSync(process.env.PICTURES, { recursive: true })
    writeFileSync(join(process.env.PICTURES, 'addons-blood.png'), blood)
    writeFileSync(join(process.env.PICTURES, 'addons-native.png'), readFileSync(out))
    writeFileSync(join(process.env.PICTURES, 'addons-r188.png'), Buffer.from(reference, 'base64'))
  }
  const inBrowser = await page.evaluate(difference, [blood.toString('base64'), reference])
  console.log(`OBJ with MTL, browser against r188: ${JSON.stringify(inBrowser)}, load ${loadavg()[0].toFixed(1)}`)
  assert(inBrowser.covered > 0.02, 'the reference picture is blank')
  assert(inBrowser.within >= 0.999, 'the browser picture differs from r188')
  const inNative = await page.evaluate(difference, [nativeShot, reference])
  console.log(`OBJ with MTL, native against r188: ${JSON.stringify(inNative)}`)
  assert(inNative.within >= 0.999, 'the native picture differs from r188')
  const nativeAgainstBrowser = await page.evaluate(difference, [nativeShot, blood.toString('base64')])
  console.log(`OBJ with MTL, native against browser: ${JSON.stringify(nativeAgainstBrowser)}`)
  assert(nativeAgainstBrowser.within >= 0.999, 'the native picture differs from the browser picture')
})
console.log('addons-picture: OBJ with its MTL file matches r188 in the browser and natively')
