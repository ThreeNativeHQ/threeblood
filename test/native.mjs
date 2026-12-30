import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'

const root = mkdtempSync(join(tmpdir(), 'native-'))

function decodePng(path) {
  const bytes = readFileSync(path)
  let at = 8
  let width = 0, height = 0, colorType = 0
  const idat = []
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString('ascii', at + 4, at + 8)
    const data = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      assert.equal(data[8], 8, 'bit depth')
      assert.equal(data[12], 0, 'interlace')
      colorType = data[9]
    } else if (type === 'IDAT') idat.push(data)
    at += 12 + length
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : null
  assert(bpp, 'unsupported PNG color type ' + colorType)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const rgba = Buffer.alloc(width * height * 4)
  let previous = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const current = Buffer.alloc(stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? current[x - bpp] : 0
      const up = previous[x]
      const corner = x >= bpp ? previous[x - bpp] : 0
      let value = line[x]
      if (filter === 1) value += a
      else if (filter === 2) value += up
      else if (filter === 3) value += (a + up) >> 1
      else if (filter === 4) {
        const p = a + up - corner
        const pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - corner)
        value += pa <= pb && pa <= pc ? a : pb <= pc ? up : corner
      }
      current[x] = value & 255
    }
    for (let x = 0; x < width; x++) {
      const out = (y * width + x) * 4
      rgba[out] = current[x * bpp]
      rgba[out + 1] = current[x * bpp + 1]
      rgba[out + 2] = current[x * bpp + 2]
      rgba[out + 3] = bpp === 4 ? current[x * bpp + 3] : 255
    }
    previous = current
  }
  return { width, height, rgba }
}

function share(actual, golden) {
  assert.equal(actual.width, golden.width)
  assert.equal(actual.height, golden.height)
  let same = 0
  for (let i = 0; i < actual.rgba.length; i += 4) {
    let worst = 0
    for (let j = 0; j < 4; j++) worst = Math.max(worst, Math.abs(actual.rgba[i + j] - golden.rgba[i + j]))
    if (worst <= 8) same++
  }
  return same / (actual.width * actual.height)
}

try {
  const appDir = join(root, 'stress')
  execFileSync('tools/native/build', ['examples/stress', appDir], {
    stdio: 'inherit',
    env: { ...process.env, CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '8' },
    timeout: 300000,
  })
  const host = (name, env) => {
    const out = join(root, name)
    const run = spawnSync(join(appDir, 'threeblood-host'), [join(appDir, 'app.so'), join(appDir, 'assets')], {
      env: { ...process.env, ...env, STRESS_OUT: out }, encoding: 'utf8', timeout: 60000,
    })
    assert.equal(run.status, 0, name + ': ' + (run.stderr || run.signal))
    assert.doesNotMatch(run.stderr, /error/i)
    return out
  }
  const captures = [
    ['orbit', '0', 'crowd-t00'],
    ['orbit', '10', 'crowd-t10'],
    ['orbit', '25', 'crowd-t25'],
    ['close', '10', 'close-t10'],
    ['close', '25', 'close-t25'],
  ]
  for (const threads of ['1', '2']) {
    for (const [view, time, golden] of captures) {
      const name = `threads${threads}-${golden}`
      const out = host(name + '.png', { STRESS_MODE: 'capture', STRESS_VIEW: view, STRESS_FREEZE: time, STRESS_THREADS: threads })
      const result = share(decodePng(out), decodePng(join('test/stress/golden', golden + '.png')))
      console.log(name, (result * 100).toFixed(2) + '%')
      assert(result >= 0.99, name + ' differs from r188')
    }
  }
  const stepped = { STRESS_MODE: 'capture', STRESS_HOLD: '2', STRESS_STEP: '50', STRESS_FRAMES: '12' }
  const direct = host('direct.png', { ...stepped, STRESS_THREADS: '1' })
  const threaded = host('default.png', stepped)
  assert.deepEqual(readFileSync(threaded), readFileSync(direct), 'capture clock must advance on both paths')
  const csv = host('measure.csv', {
    STRESS_MODE: 'measure', STRESS_SETTLE: '3', STRESS_PROFILE: '3', STRESS_UNCAPPED: '1', WAYLAND_DISPLAY: '',
  })
  const lines = readFileSync(csv, 'utf8').trim().split('\n')
  assert.equal(lines[0], 'FrameTime,CpuTime,GPUTime')
  const rows = lines.slice(1)
  assert(rows.length > 10, 'too few profile rows: ' + rows.length)
  for (const line of rows) {
    const values = line.split(',').map(Number)
    assert.equal(values.length, 3)
    for (const value of values) assert(Number.isFinite(value) && value >= 0, 'bad measure value ' + line)
  }
  const meta = JSON.parse(readFileSync(csv.replace(/\.csv$/, '.meta.json'), 'utf8'))
  assert.equal(meta.threads, 2)
  assert.equal(meta.viewport, '1280x720')
  assert(typeof meta.adapter === 'string' && meta.adapter.length > 0)
  console.log(`measure ${rows.length} rows`)
} finally {
  rmSync(root, { recursive: true, force: true })
}
