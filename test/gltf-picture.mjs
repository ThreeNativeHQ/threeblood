// PRD-066 AC-5: a model in assets/models/ shows its pictures My%20Tex.png (beside it) and ../tex.png
// (in assets/) in the browser and in the native Linux host, a picture named é.png loads as plain text
// and as %C3%A9, and a model whose picture leaves assets/ is refused in both. The app of
// test/gltf-pictures/app draws the pictures and two markers: green when a model was refused, red when it was not.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { decodePng } from './png.mjs'

// World points of the 8 by 4.5 orthographic view at 1280 by 720, and the color each one must have.
const checks = [
  ['My%20Tex.png beside the model', -1.1, 0.4, p => p[0] > 150 && p[1] < 90 && p[2] < 90],
  ['../tex.png in assets', 1.1, 0.4, p => p[1] > 140 && p[0] < 90 && p[2] < 90],
  ['../../x.png refused', -2.6, -1.5, p => p[1] > 200 && p[0] < 60 && p[2] < 60],
  ['%2e%2e/%2e%2e/x.png refused', 2.6, -1.5, p => p[1] > 200 && p[0] < 60 && p[2] < 60],
  ['é.png plain text', -1.2, 1.7, p => p[2] > 180 && p[0] < 90 && p[1] < 90],
  ['%C3%A9.png encoded', 1.2, 1.7, p => p[2] > 180 && p[0] < 90 && p[1] < 90],
]
const pixel = (x, y) => [Math.round((x + 4) / 8 * 1280), Math.round((2.25 - y) / 4.5 * 720)]

export async function run(folder) {
  const base = resolve(folder ?? 'dist/gltf-picture')
  const app = join(base, 'app')
  const web = join(base, 'web'), native = join(base, 'native')
  if (!folder) {
    rmSync(base, { recursive: true, force: true })
    cpSync('test/gltf-pictures/app', app, { recursive: true })
    mkdirSync(web)
    execFileSync(resolve('tools/web/build'), [app], { cwd: web, stdio: 'inherit', timeout: 900000 })
    execFileSync(resolve('tools/native/build'), [app, native], { stdio: 'inherit', timeout: 900000 })
  }
  const out = join(base, 'native.png')
  const run = spawnSync(join(native, 'threeblood-host'), [join(native, 'assets')], {
    env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '1', STRESS_FRAMES: '12', STRESS_OUT: out },
    encoding: 'utf8', timeout: 180000,
  })
  assert.equal(run.status, 0, run.stderr || run.signal)
  const nativePng = decodePng(out)
  for (const [name, x, y, ok] of checks) {
    const [px, py] = pixel(x, y)
    const at = (py * nativePng.width + px) * 4
    const color = Array.from(nativePng.rgba.subarray(at, at + 4))
    assert(ok(color), `native host: ${name} shows ${color.join(' ')}`)
  }
  console.log('native Linux host shows the pictures, both accents and the refused escapes')
  const { browser } = await import('./reference/browser.mjs')
  const { difference } = await import('./reference/capture.mjs')
  await browser(join(web, 'dist'), async page => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(page.url() + 'index.html')
    await page.waitForTimeout(6000)
    assert.equal(await page.locator('p').textContent(), '')
    const shot = (await page.locator('canvas').screenshot()).toString('base64')
    const result = await page.evaluate(difference, [readFileSync(out).toString('base64'), shot])
    console.log(`native against Chromium: ${JSON.stringify(result)}, load ${loadavg()[0].toFixed(1)}`)
    assert(result.covered > 0.1, 'the reference picture is blank')
    assert(result.within >= 0.999, 'the native picture differs from Chromium')
    const points = checks.map(([, x, y]) => pixel(x, y))
    const colors = await page.evaluate(async ({ shot, points }) => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + shot)).blob())
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      context.drawImage(bitmap, 0, 0)
      return points.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data))
    }, { shot, points })
    for (const [i, [name, , , ok]] of checks.entries()) {
      assert(ok(colors[i]), `Chromium: ${name} shows ${colors[i].join(' ')}`)
    }
    console.log('Chromium shows the pictures, both accents and the refused escapes')
  })
}
