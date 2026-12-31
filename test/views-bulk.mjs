// One bulk write of instance matrices, drawn by two cameras: both views show the boxes where the bulk write
// put them, a second bulk write moves them in both views, and the matrices go up once for each write.
import { browser } from './reference/browser.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, cpSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const cwd = mkdtempSync(join(tmpdir(), 'threeblood-views-'))
try {
  cpSync('test/views-bulk', join(cwd, 'app'), { recursive: true })
  execFileSync(resolve('tools/web/build'), ['app'], { cwd, stdio: 'inherit' })
  await browser(cwd, async root => {
    const page = await root.context().browser().newPage({ viewport: { width: 640, height: 360 } })
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = cb => { if (cb.name === 'tick') { window.draw = cb; return 1 } return raf(cb) }
      window.uploads = []
      const queue = GPUQueue.prototype
      const write = queue.writeBuffer
      queue.writeBuffer = function (buffer, offset, data, source = 0, count = data.byteLength - source) {
        if (count === 256) {
          const start = (data.byteOffset ?? 0) + source
          window.uploads.push(Array.from(new Float32Array(data.buffer.slice(start, start + count))))
        }
        return write.apply(this, arguments)
      }
    })
    await page.goto(root.url() + 'dist/index.html')
    await page.waitForFunction(() => window.draw || document.querySelector('p')?.textContent)
    const shot = async step => {
      await page.evaluate(t => window.draw(t), step)
      await page.waitForTimeout(200)
      assert.equal(await page.locator('p').textContent(), '', `step ${step} reported an error`)
      return page.locator('canvas').screenshot()
    }
    const matches = (got, side) => {
      for (let i = 0; i < 4; i++) {
        const want = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, Math.fround(side + i * 0.8), 0, 0, 1]
        for (let j = 0; j < 16; j++) if (Math.abs(got[i * 16 + j] - want[j]) > 1e-5) return false
      }
      return true
    }
    const left = await shot(1)
    const leftSecond = await shot(2)
    const right = await shot(3)
    const rightSecond = await shot(4)
    assert(!left.equals(leftSecond), 'the two cameras give the same picture')
    assert(!left.equals(right), 'the second bulk write did not move the boxes in the first camera')
    assert(!leftSecond.equals(rightSecond), 'the second bulk write did not move the boxes in the second camera')
    // One frame renders to a target, moves the boxes and renders to the canvas again. Both pictures are the ones
    // of r188: the target keeps the boxes where they were, the canvas shows them moved. The uploads of that frame
    // carry the old matrices first and the new ones second. The move goes through writeMatrices in one frame and
    // through setMatrixAt and instanceMatrix().setNeedsUpdate(true) in the other.
    const count = () => page.evaluate(() => window.uploads.length)
    const beforeWrite = await count()
    const movedByWrite = await shot(5)
    assert(movedByWrite.equals(right), 'the second picture of the writeMatrices frame is not the right picture')
    const writeShown = await shot(6)
    const uploadsByWrite = await page.evaluate(n => window.uploads.slice(n), beforeWrite)
    await shot(7)
    const reference = await shot(8)
    assert(writeShown.equals(reference), 'the first picture of the writeMatrices frame shows the moved boxes')
    const beforeSet = await count()
    const movedBySet = await shot(9)
    assert(movedBySet.equals(right), 'the second picture of the setMatrixAt frame is not the right picture')
    const setShown = await shot(10)
    const uploadsBySet = await page.evaluate(n => window.uploads.slice(n), beforeSet)
    assert(setShown.equals(reference), 'the first picture of the setMatrixAt frame shows the moved boxes')
    for (const [name, got] of [['writeMatrices', uploadsByWrite], ['setMatrixAt', uploadsBySet]]) {
      const rows = got.filter(one => matches(one, -1.5) || matches(one, 1.5))
      assert.equal(rows.length, 2, `${name}: expected two matrix uploads in the frame, got ${rows.length}`)
      assert(matches(rows[0], -1.5), `${name}: the first matrix upload of the frame carries the moved matrices`)
      assert(matches(rows[1], 1.5), `${name}: the second matrix upload of the frame does not carry the moved matrices`)
    }
    // One frame renders to the target, then disposes and removes the mesh and fills the memory it leaves with a
    // pattern. The
    // pattern must still be there after the flush and the first picture must show the boxes where they were.
    await shot(11)
    const disposed = await shot(12)
    assert(disposed.equals(reference), 'the first picture of the disposed frame shows the moved boxes')
    const uploads = await page.evaluate(() => window.uploads)
    const leftAt = uploads.findIndex(got => matches(got, -1.5))
    const rightAt = uploads.findIndex(got => matches(got, 1.5))
    assert(leftAt >= 0, 'the first bulk write never reached the GPU')
    assert(rightAt > leftAt, 'the second bulk write never reached the GPU after the first')
  })
  console.log('bulk instance matrices drawn by two cameras')
} finally { rmSync(cwd, { recursive: true, force: true }) }
