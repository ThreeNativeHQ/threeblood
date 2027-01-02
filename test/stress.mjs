import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'
import { decodePNG } from './reference/png.mjs'
import { COUNTS, STATES } from './stress/layout.mjs'

function share(actual, golden) {
  const a = decodePNG(actual), b = decodePNG(golden)
  assert.equal(a.width, b.width)
  assert.equal(a.height, b.height)
  let same = 0
  for (let i = 0; i < a.data.length; i += 4) {
    let worst = 0
    for (let j = 0; j < 4; j++) worst = Math.max(worst, Math.abs(a.data[i + j] - b.data[i + j]))
    if (worst <= 8) same++
  }
  return same / (a.width * a.height)
}

function capture(dist, out, seconds, view) {
  execFileSync(process.execPath, [resolve('test/reference/arm.mjs'), 'threeblood'], {
    stdio: 'inherit',
    timeout: 120000,
    env: {
      ...process.env,
      STRESS_DIST: dist,
      STRESS_MODE: 'capture',
      STRESS_OUT: out,
      STRESS_FREEZE: String(seconds),
      STRESS_VIEW: view,
    },
  })
}

function build(root, app) {
  execFileSync(resolve('tools/web/build'), [app], { cwd: root, stdio: 'inherit' })
}

const work = mkdtempSync(join(tmpdir(), 'stress-'))
try {
  cpSync('examples/stress', join(work, 'app'), { recursive: true })
  build(work, 'app')
  const dist = join(work, 'dist')
  const shots = [
    ['crowd-t00', 0, 'orbit'],
    ['crowd-t10', 10, 'orbit'],
    ['crowd-t25', 25, 'orbit'],
    ['close-t10', 10, 'close'],
    ['close-t25', 25, 'close'],
  ]
  for (const [name, seconds, view] of shots) {
    const out = join(work, name + '.png')
    capture(dist, out, seconds, view)
    const matched = share(out, join('test/stress/golden', name + '.png'))
    console.log(name, (matched * 100).toFixed(2) + '%')
    assert(matched >= 0.99, name + ' differs from r188')
  }

  await browser(dist, async page => {
    await page.waitForFunction(() => !!window.tick || document.querySelector('p').textContent, null, { timeout: 60000 })
    assert.equal(await page.locator('p').textContent(), '')
    const result = await page.evaluate(async () => {
      const stats = window.__stressStats
      await window.tick(0)
      if (document.querySelector('p').textContent) throw Error(document.querySelector('p').textContent)
      // The first moving frames make their lists and shadow shapes. After them 4,800 frames took no memory (1.4.0 to 1.5.3).
      for (let i = 1; i <= 10; i++) await window.tick(i * 16)
      const memory = window.wasm.memory.buffer
      const before = stats.calls
      for (let i = 11; i <= 610; i++) await window.tick(i * 16)
      return {
        calls: stats.calls - before,
        imports: stats.imports,
        grew: window.wasm.memory.buffer !== memory,
        stress: window.stress,
      }
    })
    assert.equal(result.imports, 0)
    assert.equal(result.calls, 600)
    assert.equal(result.grew, false)
    assert.deepEqual(result.stress, {
      built: {
        trees: COUNTS.trees, rocks: COUNTS.rocks, houses: COUNTS.houses,
        props: COUNTS.props, crowd: COUNTS.crowd,
      },
      randomState: STATES.crowd,
    })
    console.log('600 frames one host call, zero imports, no memory growth')
  }, async page => {
    await page.setViewportSize({ width: 64, height: 64 })
    await page.addInitScript(() => {
      window.__stressStats = { calls: 0, imports: 0 }
      window.wasm = null
      const raf = window.requestAnimationFrame
      window.requestAnimationFrame = callback => {
        if (callback.name === 'tick') { window.tick = callback; return 1 }
        return raf.call(window, callback)
      }
      const instantiate = WebAssembly.instantiate
      WebAssembly.instantiate = async (module, ...rest) => {
        window.__stressStats.imports += WebAssembly.Module.imports(module).length
        const instance = await instantiate(module, ...rest)
        window.wasm = instance.exports
        const counted = { ...instance.exports }
        for (const key of ['start', 'frame', 'resize']) {
          counted[key] = (...args) => { window.__stressStats.calls++; return instance.exports[key](...args) }
        }
        return { exports: counted }
      }
    })
  })

  const bare = mkdtempSync(join(tmpdir(), 'stress-nocrowd-'))
  try {
    cpSync('examples/stress', join(bare, 'app'), { recursive: true })
    const file = join(bare, 'app/main.blood')
    const source = readFileSync(file, 'utf8')
    const marker = '    let walkers = move data.walkers\n'
    assert(source.includes(marker), 'crowd line moved')
    writeFileSync(file, source.replace(marker, '    let walkers: Vec<Walker> = Vec.new()\n'))
    build(bare, 'app')
    const out = join(work, 'close-nocrowd.png')
    capture(join(bare, 'dist'), out, 10, 'close')
    const matched = share(out, join('test/stress/golden/close-t10.png'))
    console.log('close-t10 no crowd', (matched * 100).toFixed(2) + '%')
    assert(matched < 0.99, 'Close view matched without the crowd')
    const still = join(work, 'static.png')
    capture(join(bare, 'dist'), still, 10, 'orbit')
    const same = share(still, join('test/stress/golden/static-t10.png'))
    console.log('static-t10', (same * 100).toFixed(2) + '%')
    assert(same >= 0.99, 'static-t10 differs from r188')
  } finally {
    rmSync(bare, { recursive: true, force: true })
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
