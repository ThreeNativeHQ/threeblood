import assert from 'node:assert/strict'

// The new objects and the buffer writes of a frame, see src/gpu/stream.blood.
export function decode(e, out) {
  const words = new Uint32Array(e.memory.buffer), header = words.slice(out / 4, out / 4 + 16)
  assert.equal(header[0], 4)
  const stream = at => words.slice(header[at] / 4, header[at] / 4 + header[at + 2]), created = [], writes = []
  for (let list = stream(7), at = 0; at < list.length; at += list[at] >>> 8)
    created.push({ code: list[at] & 255, id: list[at + 1], usage: list[at + 3] })
  for (let list = stream(10), at = 0; at < list.length; at += list[at] >>> 8)
    if ((list[at] & 255) === 16) writes.push({ id: list[at + 1], data: words.slice(list[at + 3] / 4, (list[at + 3] + list[at + 5]) / 4) })
  return { created, writes }
}
