// PRD-045: EXRLoader.load and loadAsync in a Chromium app, against the same scene in r188.
// Run: node test/exr-picture.mjs (it builds the app), or node test/exr-picture.mjs <folder with a built dist>
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { difference } from './reference/capture.mjs'
import { browser } from './reference/browser.mjs'

const FILES = { 'first.exr': 'rgba-zip.exr', 'second.exr': 'chroma-piz.exr' }
const [W, H] = [640, 720]
const built = process.argv[2]
const root = built ? resolve(built) : mkdtempSync(join(tmpdir(), 'exr-app-'))
const dist = join(root, 'dist')
try {
  if (!built) execFileSync(resolve('tools/web/build'), [resolve('test/exr/app')], { cwd: root, stdio: 'inherit', timeout: 600000 })
  // A web app loads its files from the assets folder.
  mkdirSync(join(dist, 'assets'), { recursive: true })
  for (const [name, asset] of Object.entries(FILES)) copyFileSync(`test/exr/assets/${asset}`, join(dist, 'assets', name))
  writeFileSync(join(dist, 'reference.html'), '<!doctype html><body style="margin:0">')
  try { symlinkSync(resolve('node_modules'), join(dist, 'node_modules')) } catch {}

  const shot = async page => (await page.locator('canvas').screenshot()).toString('base64')
  await browser(dist, async page => {
    await page.setViewportSize({ width: W, height: H })
    await page.goto(page.url() + 'index.html')
    await page.waitForTimeout(3000)
    const blood = await shot(page)
    await page.goto(new URL('reference.html', page.url()).href)
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: '/node_modules/three/build/three.webgpu.js', 'three/webgpu': '/node_modules/three/build/three.webgpu.js' } }) })
    await page.evaluate(async ([files, W, H]) => {
      const THREE = await import('/node_modules/three/build/three.webgpu.js')
      const { EXRLoader } = await import('/node_modules/three/examples/jsm/loaders/EXRLoader.js')
      const renderer = new THREE.WebGPURenderer()
      renderer.setSize(W, H)
      renderer.setClearColor(0x204060, 1)
      document.body.append(renderer.domElement)
      await renderer.init()
      const camera = new THREE.OrthographicCamera(-4, 4, 4.5, -4.5, 0.1, 100)
      camera.position.z = 2
      const scene = new THREE.Scene()
      for (const [i, name] of Object.keys(files).entries()) {
        const map = await new EXRLoader().loadAsync(`assets/${name}`)
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 7), new THREE.MeshBasicMaterial({ map }))
        mesh.position.x = i ? 2 : -2
        scene.add(mesh)
      }
      renderer.setAnimationLoop(() => renderer.render(scene, camera))
    }, [FILES, W, H])
    await page.waitForTimeout(1000)
    const reference = await shot(page)
    if (process.env.PICTURES) {
      mkdirSync(process.env.PICTURES, { recursive: true })
      writeFileSync(join(process.env.PICTURES, 'exr-blood.png'), Buffer.from(blood, 'base64'))
      writeFileSync(join(process.env.PICTURES, 'exr-r188.png'), Buffer.from(reference, 'base64'))
    }
    const result = await page.evaluate(difference, [blood, reference])
    console.log(`EXR picture against r188: ${JSON.stringify(result)}`)
    assert(result.covered > 0.5, 'the reference picture is blank')
    assert(result.within >= 0.999, 'the picture differs from r188')
  })
  console.log('EXRLoader picture: ok')
} finally {
  if (!built) rmSync(root, { recursive: true, force: true })
}
