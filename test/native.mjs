import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'

const views = ['static-t10', 'crowd-t10', 'close-t10', 'close-t25']
const binary = resolve('host/native/target/release/threeblood-host')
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
  execFileSync('cargo', ['build', '--release', '--manifest-path', 'host/native/Cargo.toml'], {
    stdio: 'inherit',
    env: { ...process.env, CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '8' },
    timeout: 300000,
  })
  const dump = join(root, 'dump.bin')
  execFileSync(process.execPath, ['test/lit.mjs'], {
    env: { ...process.env, DUMP: dump },
    stdio: 'inherit',
    timeout: 240000,
  })
  for (const view of views) {
    const out = join(root, view + '.png')
    const run = spawnSync(binary, [dump], {
      env: { ...process.env, STRESS_MODE: 'replay', STRESS_VIEW: view, STRESS_OUT: out },
      encoding: 'utf8',
      timeout: 60000,
    })
    assert.equal(run.status, 0, 'replay ' + view + ': ' + (run.stderr || run.signal))
    const result = share(decodePng(out), decodePng(join('test/stress/golden', view + '.png')))
    console.log(view, (result * 100).toFixed(2) + '%')
    assert(result >= 0.99, view + ' differs from r188')
  }
  const appDir = join(root, 'stress')
  execFileSync('tools/native/build', ['examples/stress', appDir], {
    stdio: 'inherit',
    env: { ...process.env, CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '8' },
    timeout: 300000,
  })
  const captures = [
    ['orbit', '10', 'crowd-t10'],
    ['close', '10', 'close-t10'],
    ['close', '25', 'close-t25'],
  ]
  for (const [view, time, golden] of captures) {
    const out = join(root, `two-${view}-t${time}.png`)
    const run = spawnSync(join(appDir, 'threeblood-host'), [join(appDir, 'app.so'), join(appDir, 'assets')], {
      env: {
        ...process.env, STRESS_MODE: 'capture', STRESS_VIEW: view, STRESS_FREEZE: time,
        STRESS_THREADS: '2', STRESS_OUT: out,
      },
      encoding: 'utf8',
      timeout: 60000,
    })
    assert.equal(run.status, 0, `threads2 ${view}-t${time}: ` + (run.stderr || run.signal))
    const result = share(decodePng(out), decodePng(join('test/stress/golden', golden + '.png')))
    console.log(`threads2 ${view}-t${time}`, (result * 100).toFixed(2) + '%')
    assert(result >= 0.99, `threads2 ${view}-t${time} differs from r188`)
  }
  const csv = join(root, 'measure.csv')
  const measured = spawnSync(binary, [dump], {
    env: {
      ...process.env, STRESS_MODE: 'measure', STRESS_VIEW: 'crowd-t10', STRESS_OUT: csv,
      STRESS_SETTLE: '3', STRESS_PROFILE: '3', STRESS_UNCAPPED: '1', WAYLAND_DISPLAY: '',
    },
    encoding: 'utf8',
    timeout: 60000,
  })
  assert.equal(measured.status, 0, 'measure: ' + (measured.stderr || measured.signal))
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
  assert.equal(meta.viewport, '1280x720')
  assert(typeof meta.adapter === 'string' && meta.adapter.length > 0)
  console.log(`measure ${rows.length} rows`)
} finally {
  rmSync(root, { recursive: true, force: true })
}
