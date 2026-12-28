// PRD-003 AC-6: without a color clear the native host keeps the picture of the frame before. test/renderer.mjs has the
// browser cases against r188.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'keep-'))
let chrome
try {
  execFileSync('tools/native/build', ['test/keep', root], { stdio: 'inherit', timeout: 300000 })
  const shots = []
  for (const [frames, threads] of [[2, 1], [4, 1], [4, 2]]) {
    const out = join(root, `${frames}-${threads}.png`)
    const run = spawnSync(join(root, 'threeblood-host'), [join(root, 'app.so')], {
      env: { ...process.env, STRESS_MODE: 'capture', STRESS_OUT: out, STRESS_FRAMES: String(frames), STRESS_THREADS: String(threads) }, encoding: 'utf8', timeout: 60000,
    })
    assert.equal(run.status, 0, run.stderr || run.signal)
    assert.doesNotMatch(run.stderr, /error/i)
    shots.push(readFileSync(out).toString('base64'))
  }
  chrome = await chromium.launch()
  const page = await chrome.newPage()
  const seen = await page.evaluate(async shots => {
    const list = []
    for (const shot of shots) {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + shot)).blob())
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
      context.drawImage(image, 0, 0)
      list.push([16, 48, 32].map(x => [...context.getImageData(x, 32, 1, 1).data].slice(0, 3).join()))
    }
    return list
  }, shots)
  const [red, green, blue] = ['255,0,0', '0,255,0', '0,0,255']
  assert.deepEqual(seen[0], [red, blue, blue])
  assert.deepEqual(seen[1], [red, green, blue], 'the red box of the frame before')
  assert.deepEqual(seen[2], [red, green, blue], 'the red box of the frame before, with an app thread')
  console.log('the native host keeps the picture without a color clear')
} finally {
  await chrome?.close()
  rmSync(root, { recursive: true, force: true })
}
