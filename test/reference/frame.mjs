import assert from 'node:assert/strict'

// The new objects, the buffer writes and the other commands of a frame, see src/gpu/stream.blood. `out` is the address
// of its header.
export function decode(e, out) {
  const words = new Uint32Array(e.memory.buffer), header = words.slice(out / 4, out / 4 + 16)
  assert.equal(header[0], 4)
  const stream = function* (at) {
    const list = words.slice(header[at] / 4, header[at] / 4 + header[at + 2])
    for (let at = 0; at < list.length; at += list[at] >>> 8) yield [list[at] & 255, ...list.slice(at + 1, at + (list[at] >>> 8))]
  }
  const created = [], writes = [], commands = []
  for (const [code, id, ...args] of stream(7)) created.push({ code, id, usage: args[1], args })
  for (const [code, ...args] of stream(10))
    if (code === 16) writes.push({ id: args[0], offset: args[1], data: words.slice(args[2] / 4, (args[2] + args[4]) / 4) })
    else commands.push([code, ...args])
  return { created, writes, commands }
}
// The buffers of a page that keeps its GPU objects between frames. A frame writes only what changed.
export function gpu() {
  const buffers = new Map(), groups = new Map()
  return (e, out) => {
    const { created, writes, commands } = decode(e, out)
    for (const { code, id, args } of created) {
      if (code === 1) buffers.set(id, new Uint32Array(args[0] / 4))
      if (code === 6) groups.set(id, Array.from({ length: args[1] }, (_, i) => args[3 + i * 4]))
    }
    for (const { id, offset, data } of writes) buffers.get(id).set(data, offset / 4)
    const depth = new Float32Array(1), bound = [], draws = []
    for (const [code, ...args] of commands) {
      if (code === 18) { new Uint32Array(depth.buffer)[0] = args[2]; draws.length = 0 }
      if (code === 22) bound[args[0]] = groups.get(args[1])
      if (code === 29 || code === 30) draws.push({ instances: args[1], groups: bound.map(ids => ids?.map(id => buffers.get(id))) })
    }
    // The draws of the last pass, each with the buffers of its bind groups.
    return { draws, far: depth[0] }
  }
}
