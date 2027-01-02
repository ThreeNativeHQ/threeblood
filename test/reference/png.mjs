import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

// An 8-bit RGB or RGBA PNG as RGBA.
export function decodePNG(path) {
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
