// A texture that is disposed and made again, while the materials and the kernels that read it stay. The GPU ids come back
// after a frame, so a kept bind group must not be used for the new texture. The browser then rejects the frame, and the native
// host shows the old image.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const folder = mkdtempSync(join(tmpdir(), 'recreate-')), failures = []
try {
  execFileSync(resolve('tools/web/build'), [resolve('test/recreate')], { cwd: folder, stdio: 'inherit' })
  execFileSync('tools/native/build', ['test/recreate', folder + '/native'], { stdio: 'inherit', timeout: 600000 })
  const out = folder + '/native.png'
  const run = spawnSync(folder + '/native/threeblood-host', [], { encoding: 'utf8', timeout: 60000,
    env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '0', STRESS_FRAMES: '4', STRESS_OUT: out } })
  if (run.status !== 0 || /destroyed|validation/i.test(run.stderr)) failures.push('native: ' + (run.stderr.slice(-600) || run.signal))
  const errors = []
  await browser(folder + '/dist', async page => {
    await page.setViewportSize({ width: 300, height: 100 })
    await page.reload()
    // The background, then the centers of the three planes.
    const colors = base64 => page.evaluate(async base64 => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + base64)).blob())
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      ctx.drawImage(bitmap, 0, 0)
      return [1, 50, 150, 250].map(x => [...ctx.getImageData(Math.floor(x * bitmap.width / 300), bitmap.height / 2, 1, 1).data].slice(0, 3).join(' '))
    }, base64)
    const GOOD = '0 0 255,0 255 0,0 255 0,0 255 0', shown = {}
    for (let tries = 0; tries < 120 && shown.browser?.join() !== GOOD && !errors.length; tries++) {
      await page.waitForTimeout(250)
      shown.browser = await colors((await page.locator('canvas').screenshot()).toString('base64'))
    }
    await page.waitForTimeout(1000)
    if (run.status === 0) shown.native = await colors(readFileSync(out).toString('base64'))
    const text = await page.locator('p').textContent()
    if (text) failures.push('browser: ' + text)
    if (errors.length) failures.push('browser: ' + errors.slice(0, 2).join('\n').slice(0, 600))
    for (const [host, got] of Object.entries(shown)) {
      console.log(host, got.join(', '))
      if (got.join() !== GOOD) failures.push(`${host}: ${got}`)
    }
  }, page => page.on('console', m => { if (m.type() === 'error' || /destroyed/i.test(m.text())) errors.push(m.text()) }))
} finally { rmSync(folder, { recursive: true, force: true }) }
assert.deepEqual(failures, [])
console.log('textures that go and come back: three green planes in the browser and native')
