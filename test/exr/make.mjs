// Writes the EXR test files of test/exr.mjs into test/exr/assets. The pictures are made here, so they have no other license.
// Each one starts as an uncompressed file from `write`, and the tools of OpenEXR 3 compress, tile and combine it.
// Run: node test/exr/make.mjs. test/exr-speed.mjs takes `write` and `pack` for larger files.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { DataUtils } from 'three'

export const COMPRESSIONS = ['none', 'rle', 'zips', 'zip', 'piz', 'pxr24', 'b44', 'b44a', 'dwaa', 'dwab']
const HALF = 1, FLOAT = 2

// A value with flat areas and smooth ones, so that each compression makes the file smaller, and a few hard values.
function value(x, y, c) {
  if (y === 1 && x < 5) return [0, -1.5, 100000, Infinity, 1e-7][x]
  if (y < 12) return [0.25, 0.5, 1, 1][c % 4]
  return Math.max(0, Math.sin((x + c * 3) / 5) + y / 16) * (x > 14 && y > 20 ? 40 : 1)
}

const attribute = (name, type, bytes) => Buffer.concat([Buffer.from(`${name}\0${type}\0`), int(bytes.length), bytes])
const int = (...values) => Buffer.from(Int32Array.from(values).buffer)
const float = (...values) => Buffer.from(Float32Array.from(values).buffer)

// An uncompressed scanline file. `channels`: [name, type, pLinear], in any order.
export function write(path, width, height, channels, [xMin, yMin] = [0, 0]) {
  const sorted = [...channels].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const list = sorted.map(([name, type, linear]) => Buffer.concat([Buffer.from(`${name}\0`), int(type), Buffer.from([linear ? 1 : 0, 0, 0, 0]), int(1, 1)]))
  const window = int(xMin, yMin, xMin + width - 1, yMin + height - 1)
  const header = Buffer.concat([
    int(20000630, 2),
    attribute('channels', 'chlist', Buffer.concat([...list, Buffer.from([0])])),
    attribute('compression', 'compression', Buffer.from([0])),
    attribute('dataWindow', 'box2i', window),
    attribute('displayWindow', 'box2i', window),
    attribute('lineOrder', 'lineOrder', Buffer.from([0])),
    attribute('pixelAspectRatio', 'float', float(1)),
    attribute('screenWindowCenter', 'v2f', float(0, 0)),
    attribute('screenWindowWidth', 'float', float(1)),
    Buffer.from([0]),
  ])
  const order = ['R', 'G', 'B', 'A', 'Y', 'RY', 'BY', 'Z']
  const lines = Array.from({ length: height }, (_, y) => {
    const planes = sorted.map(([name, type]) => {
      const values = Array.from({ length: width }, (_, x) => value(x, y, order.indexOf(name)) * (name === 'RY' || name === 'BY' ? 0.125 : 1))
      return type === FLOAT ? float(...values) : Buffer.from(Uint16Array.from(values, v => DataUtils.toHalfFloat(Math.max(-65504, Math.min(65504, v)))).buffer)
    })
    const data = Buffer.concat(planes)
    return Buffer.concat([int(yMin + y, data.length), data])
  })
  const offsets = Buffer.alloc(height * 8)
  let at = header.length + offsets.length
  lines.forEach((line, y) => { offsets.writeBigUInt64LE(BigInt(at), y * 8); at += line.length })
  writeFileSync(path, Buffer.concat([header, offsets, ...lines]))
}

const run = (tool, ...args) => execFileSync(tool, args, { stdio: ['ignore', 'ignore', 'inherit'] })
export const pack = (from, to, compression) => run('exrmetrics', '--convert', '-z', compression, from, '-o', to)
function assetsOf() {
  const assets = fileURLToPath(new URL('assets/', import.meta.url))
  const work = mkdtempSync(`${tmpdir()}/exr-`)
  mkdirSync(assets, { recursive: true })
  const each = (name, from, list = COMPRESSIONS) => { for (const c of list) pack(from, `${assets}${name}-${c}.exr`, c) }

  const rgb = (type, linear) => [['R', type, linear], ['G', type, linear], ['B', type, linear]]
  const rgba = [...rgb(HALF), ['A', HALF]]
  const variants = {
    rgba: [21, 37, rgba],
    float: [21, 37, rgb(FLOAT)],
    y: [21, 37, [['Y', HALF]]],
    chroma: [21, 37, [['Y', HALF], ['RY', HALF], ['BY', HALF], ['A', HALF]]],
    // pLinear changes B44 and DWA. The Z channel is not shown and has another type.
    linear: [21, 37, [...rgb(HALF, true), ['Z', FLOAT]]],
    // A data window that does not start at 0.
    window: [13, 35, rgba, [-3, 7]],
  }
  for (const [name, [width, height, channels, origin]] of Object.entries(variants)) {
    write(`${work}/${name}.exr`, width, height, channels, origin)
    each(name, `${work}/${name}.exr`)
  }
  // More than one chunk of DWAB, which has 256 rows.
  write(`${work}/tall.exr`, 11, 261, rgb(HALF))
  each('tall', `${work}/tall.exr`, ['zip', 'piz', 'dwaa', 'dwab'])

  run('exrmaketiled', '-t', '16', '16', `${work}/rgba.exr`, `${work}/tiled.exr`)
  each('tiled', `${work}/tiled.exr`)
  // What OpenEXR reads from the tiled DWAA file, as r188 cannot read that file.
  pack(`${assets}tiled-dwaa.exr`, `${assets}tiled-dwaa-openexr.exr`, 'none')
  run('exrmaketiled', '-m', '-t', '16', '16', `${work}/rgba.exr`, `${work}/mipmap.exr`)
  each('mipmap', `${work}/mipmap.exr`, ['zip', 'piz'])
  run('exrmaketiled', '-r', '-t', '16', '16', `${work}/rgba.exr`, `${work}/ripmap.exr`)
  each('ripmap', `${work}/ripmap.exr`, ['zip'])

  pack(`${work}/rgba.exr`, `${work}/first.exr`, 'zip')
  pack(`${work}/y.exr`, `${work}/second.exr`, 'piz')
  run('exrmultipart', '-combine', '-i', `${work}/first.exr::color`, `${work}/second.exr::gray`, '-o', `${assets}multipart.exr`)

  rmSync(work, { recursive: true, force: true })
}
if (process.argv[1] === fileURLToPath(import.meta.url)) assetsOf()
