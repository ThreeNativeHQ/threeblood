import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { browser } from './reference/browser.mjs'
import { COUNTS, STATES } from './stress/layout.mjs'

function decodePNG(path) {
  const data = readFileSync(path)
  let pos = 8
  let width = 0, height = 0, channels = 0
  const idat = []
  while (pos < data.length) {
    const length = data.readUInt32BE(pos)
    const type = data.toString('ascii', pos + 4, pos + 8)
    const body = data.subarray(pos + 8, pos + 8 + length)
    pos += 12 + length
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      assert.equal(body[8], 8)
      assert.equal(body[12], 0)
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0
      assert(channels, 'Unsupported PNG color type ' + body[9])
    } else if (type === 'IDAT') idat.push(body)
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const out = Buffer.alloc(width * height * 4)
  let previous = Buffer.alloc(stride)
  let at = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[at++]
    const line = Buffer.from(raw.subarray(at, at + stride))
    at += stride
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? line[x - channels] : 0
      const b = previous[x]
      const c = x >= channels ? previous[x - channels] : 0
      let value = line[x]
      if (filter === 1) value = (value + a) & 255
      else if (filter === 2) value = (value + b) & 255
      else if (filter === 3) value = (value + ((a + b) >> 1)) & 255
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        value = (value + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255
      } else assert.equal(filter, 0)
      line[x] = value
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      const i = x * channels
      out[o] = line[i]
      out[o + 1] = line[i + 1]
      out[o + 2] = line[i + 2]
      out[o + 3] = channels === 4 ? line[i + 3] : 255
    }
    previous = line
  }
  return { width, height, data: out }
}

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
