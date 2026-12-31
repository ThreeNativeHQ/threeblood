// Copying instance matrices between affine and projective layouts, and resizing a projective batch,
// draws the same picture as a mesh built that way from the start, with no GPU validation error.
import { browser } from './reference/browser.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, cpSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const cwd = mkdtempSync(join(tmpdir(), 'threeblood-instances-copy-'))
try {
  cpSync('test/instances-copy', join(cwd, 'app'), { recursive: true })
  execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })
  await browser(cwd, async root => {
    const page = await root.context().browser().newPage({ viewport: { width: 640, height: 360 } })
    const errors = []
    page.on('pageerror', e => errors.push(String(e)))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = cb => { if (cb.name === 'tick') { window.draw = cb; return 1 } return raf(cb) }
      const request = GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const device = await request.apply(this, args)
        window.queue = device.queue
        device.addEventListener('uncapturederror', ev => { window.gpuError = ev.error.message })
        return device
      }
    })
    await page.goto(root.url() + 'dist/index.html')
    await page.waitForFunction(() => window.draw || document.querySelector('p')?.textContent)
    const shot = async step => {
      await page.evaluate(t => window.draw(t), step)
      await page.waitForTimeout(200)
      assert.equal(await page.locator('p').textContent(), '', `step ${step} reported an error`)
      assert.equal(await page.evaluate(() => window.gpuError ?? ''), '', `step ${step} GPU error`)
      assert.deepEqual(errors, [], `step ${step} page errors`)
      return await page.locator('canvas').screenshot()
    }
    const a0 = await shot(1)
    const p = await shot(2)
    const pref = await shot(3)
    const a1 = await shot(4)
    const aref = await shot(5)
    assert(pref.equals(p), 'copying a projective source into a drawn affine instanced mesh does not draw like the direct mesh')
    assert(aref.equals(a1), 'copying an affine source into a drawn projective instanced mesh does not draw like the direct mesh')
    assert(a0.equals(a1), 'the reverse copy does not restore the affine picture')
    await shot(6)
    const bp = await shot(7)
    const bpref = await shot(8)
    assert(bpref.equals(bp), 'a batched mesh turned projective does not draw like the direct projective batch')
    const br = await shot(9)
    assert(bpref.equals(br), 'growing a projective batch with setInstanceCount changes its picture')
    const br2 = await shot(10)
    assert(bpref.equals(br2), 'shrinking a projective batch with setInstanceCount changes its picture')
    console.log('instanced copies affine -> projective -> affine and batched setInstanceCount draw the right pictures')
  })
} finally { rmSync(cwd, { recursive: true, force: true }) }
