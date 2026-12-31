// PNG files as RGBA bytes, without a browser and without a package.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync, inflateSync } from 'node:zlib'

export function decodePng(path) {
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

export function encodePng(path, { width, height, rgba }) {
  const chunk = (type, data) => {
    const bytes = Buffer.alloc(12 + data.length)
    bytes.writeUInt32BE(data.length)
    bytes.write(type, 4)
    data.copy(bytes, 8)
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4)
    return bytes
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  head.set([8, 6], 8)
  const rows = Buffer.alloc(height * (1 + width * 4))
  for (let y = 0; y < height; y++) rows.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (1 + width * 4) + 1)
  writeFileSync(path, Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]))
}
