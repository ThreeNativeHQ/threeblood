// Runs the compute rows of the TSL math table in the native host and compares the numbers with r188.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'

function decodePng(path) {
  const bytes = readFileSync(path)
  let at = 8, width = 0, height = 0, colorType = 0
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
  assert.equal(colorType, 6, 'RGBA PNG')
  const raw = inflateSync(Buffer.concat(idat))
  const bpp = 4, stride = width * bpp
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
    current.copy(rgba, y * stride)
    previous = current
  }
  return { width, height, rgba }
}

const work = process.argv[2]
const rows = JSON.parse(readFileSync(join(work, 'rows.json'), 'utf8'))
const app = join(work, 'native-app')
mkdirSync(app, { recursive: true })
for (const file of readdirSync('test/tsl-math/native-app')) copyFileSync(join('test/tsl-math/native-app', file), join(app, file))
copyFileSync('test/tsl-math/cases.blood', join(app, 'cases.blood'))
const out = join(work, 'native')
execFileSync('tools/native/build', [app, out], { stdio: ['ignore', 'ignore', 'inherit'] })
const png = join(work, 'native.png')
const run = spawnSync(join(out, 'threeblood-host'), [join(out, 'app.so')], {
  env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '0.01', STRESS_FRAMES: '1', STRESS_OUT: png, WAYLAND_DISPLAY: '' },
  encoding: 'utf8', timeout: 120000,
})
assert.equal(run.status, 0, run.stderr || run.signal)
const image = decodePng(png)
assert.equal(image.width, 1024, 'native result image width')
const view = new DataView(image.rgba.buffer, image.rgba.byteOffset, image.rgba.byteLength)
const actualAt = i => view.getFloat32(i * 4, true)

const LIMIT = 1e-5
const failures = []
let worstAll = 0
for (const [r, row] of rows.entries()) {
  let worst = 0, where = 0
  for (let i = 0; i < row.expected.length; i++) {
    const actual = actualAt(r * row.expected.length + i), expected = row.expected[i]
    const same = Object.is(actual, expected) || actual === expected
    const error = same ? 0 : Math.abs(actual - expected) / Math.max(1, Math.abs(expected))
    if (!(error <= worst)) { worst = error; where = i }
  }
  const limit = row.out === 'float' ? LIMIT : 0
  if (!(worst <= limit)) failures.push(`${row.name}: ${actualAt(r * row.expected.length + where)} instead of ${row.expected[where]} at ${where}`)
  if (!(worst <= worstAll)) worstAll = worst
}
if (failures.length) console.log(failures.join('\n'))
assert(!failures.length, 'the native host differs from r188')
console.log(`native host: ${rows.length} rows match r188 within ${LIMIT} relative error, or absolute error below 1 (worst ${worstAll.toExponential(1)})`)
