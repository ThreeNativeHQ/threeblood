// Starts the server of test/net/server and drives the app of test/net through its control connection. test/net.mjs and
// test/platforms.mjs use it. It needs no package.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export const WEBTRANSPORT = 0, WEBSOCKET = 1
export const sleep = ms => new Promise(done => setTimeout(done, ms))
export async function until(what, check, ms = 15000) {
  for (const end = Date.now() + ms; ;) {
    const found = check()
    if (found) return found
    assert(Date.now() < end, 'timeout: ' + (typeof what === 'function' ? what() : what))
    await sleep(5)
  }
}
const words = (...list) => Buffer.from(Uint32Array.from(list).buffer)
const SERVER = 'test/net/server/target/release/net-test-server'

// A server, and with a control port also the app that connects to it. host is its address for the app.
export async function serve({ control = 0, program = SERVER, host = '127.0.0.1' } = {}) {
  const child = spawn(program, [String(control)], { stdio: ['pipe', 'pipe', 'inherit'] })
  const server = { child, log: [], apps: 0, stop(signal) { server.stopping = true; child.kill(signal) } }
  child.stdin.on('error', () => {})
  const connections = new Map()
  let next = 2, turns = 0
  const answers = new Map()
  createInterface({ input: child.stdout }).on('line', line => {
    if (/^(ready|control|no control|open|gone)/.test(line)) {
      server.log.push(line)
      if (line === 'control') server.apps++
      if (line.startsWith('no control') && !server.stopping) console.error('the app lost its control connection: ' + line)
      return
    }
    const bytes = Buffer.from(line, 'hex'), [kind, id, value] = [0, 4, 8].map(at => bytes.readUInt32LE(at)), rest = bytes.subarray(12)
    if (kind === 1) return answers.get(id)()
    const one = connections.get(id)
    assert(one, 'a record of an unknown connection ' + id)
    one.records++
    if (kind === 48) one.open = value
    else if (kind === 49) one.closed.push([value, rest.toString()])
    else if (kind === 50) one.waiting.push(value)
    else if (value) one.streams[value].push(rest)
    else one.messages.push(rest)
  })
  const ready = (await until('the test server', () => server.log[0])).split(' ')
  server.port = +ready[1]
  server.hash = Buffer.from(ready[2], 'hex')
  server.url = (path, port = server.port) => `https://${host}:${port}${path}`
  const send = (...parts) => child.stdin.write(Buffer.concat(parts).toString('hex') + '\n')
  // The calls of src/gpu/net.blood, made by the app.
  server.open = (kind, url, hash = Buffer.alloc(0), id = next++) => {
    send(words(100, id, kind, hash.length), hash, Buffer.from(url))
    const one = connections.get(id) ?? {
      id, open: undefined, closed: [], waiting: [], streams: {}, messages: [], records: 0,
      stream(number) { one.streams[number] ??= []; send(words(101, id, number)) },
      send: (number, bytes) => send(words(102, id, number), bytes),
      // The control connection has the limit of 1 MiB too, so the app takes long data in turns.
      async all(number, list) {
        let size = 0
        for (const bytes of list) {
          if (size && size + bytes.length > 400000) { await server.turn(); size = 0 }
          one.send(number, bytes)
          size += bytes.length + 24
        }
        await server.turn()
      },
      close: (reason = '') => send(words(103, id, 0), Buffer.from(reason)),
      received: number => Buffer.concat(one.streams[number]),
      opened: () => until(() => `${url} opens: ${JSON.stringify(one.closed)}`, () => one.open !== undefined),
      ended: ms => until(url + ' closes', () => one.closed[0], ms),
    }
    connections.set(id, one)
    return one
  }
  // Ends when the app did all calls before it, and a frame of `steps` million steps.
  server.turn = (steps = 0) => new Promise(done => { answers.set(++turns, done); send(words(1, turns, steps)) })
  return server
}

// Bytes that differ at each place, so a lost, doubled or moved part shows.
export function pattern(size, seed = 1) {
  const bytes = Buffer.alloc(size)
  for (let i = 0; i < size; i++) bytes[i] = Math.imul(i + seed, 2654435761) >>> 24
  return bytes
}

// Both transports, one time each: the check for the phones.
export async function exchange(server) {
  const bytes = pattern(200000)
  const fast = server.open(WEBTRANSPORT, server.url('/echo'), server.hash)
  fast.stream(1)
  fast.send(1, bytes)
  await fast.opened()
  await until('a datagram', () => { fast.send(0, Buffer.from('ping')); return fast.messages.length })
  await until('the stream', () => fast.received(1).length === bytes.length)
  assert.deepEqual(fast.received(1), bytes)
  assert.equal(String(fast.messages[0]), 'ping')
  const slow = server.open(WEBSOCKET, `ws://127.0.0.1:${server.port}/echo`)
  slow.send(0, bytes)
  await until('the message', () => slow.messages.length)
  assert.deepEqual(slow.messages[0], bytes)
  fast.close()
  slow.close()
  await until('the ends', () => server.log.filter(line => line.startsWith('gone')).length >= 2)
  assert.deepEqual([...fast.closed, ...slow.closed], [])
  console.log('network: WebTransport and WebSocket give back their data')
}
