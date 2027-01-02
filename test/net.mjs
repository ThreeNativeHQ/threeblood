// PRD-042: an app talks to a server over WebTransport and WebSocket, in both hosts. The app is test/net/main.blood and the
// server is test/net/server. NATIVE=0 or WEB=0 skips a host, WEB=1 or WEB=2 runs one thread count, ONLY=ends,push runs parts, and
// PROGRAM is the folder of a ready native program of test/net. WEBGL=1 opens the pages with ?webgl=1. BENCH=1 measures the stress scene against BASE, a checkout of main.
// PROGRAMS keeps the four programs of it in a folder, so a first run with BUILD=1 can build them without the graphics card.
// With it, ONLY=quiet checks a program without a connection, and ONLY=speed runs the three pairs.
// It starts itself under xvfb-run when no hidden screen is there, so no window comes to the real one.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { loadavg, tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WEBSOCKET, WEBTRANSPORT, exchange, pattern, serve, sleep, until } from './net/drive.mjs'

if (!process.env.HIDDEN_DISPLAY && !process.env.XVFB_TEST) {
  const env = { ...process.env, XVFB_TEST: '1', XDG_SESSION_TYPE: 'x11' }
  delete env.WAYLAND_DISPLAY
  const run = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1920x1080x24', process.execPath, fileURLToPath(import.meta.url)], { stdio: 'inherit', env })
  process.exit(run.status ?? 1)
}

const CONTROL = 47042, MB = 1 << 20
const root = mkdtempSync(join(tmpdir(), 'net-'))
const sum = list => list.reduce((a, b) => a + b, 0)

// ---------- the hosts ----------

// A host has a name, stop(), and for a browser hold(on): no frames while it is on. A native host has its process id.
async function browser(threads, folder = join(root, 'web/dist')) {
  const { chromium } = await import('playwright')
  const loaded = []
  const files = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname, file = resolve(folder, '.' + path)
    loaded.push(path)
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    if (!file.startsWith(folder + sep) || !existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.html') ? 'text/html' : 'text/javascript' }).end(readFileSync(file))
  }).listen(0, '127.0.0.1')
  await once(files, 'listening')
  const chrome = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'] })
  const page = await chrome.newPage()
  page.on('crash', () => console.error('page: the page crashed'))
  page.on('pageerror', error => console.error('page:', error.message))
  page.on('console', message => { if (message.type() !== 'log') console.error('page:', message.text()) })
  // A hidden tab gets no animation frames. A headless page has no hidden state, so this stops them.
  await page.addInitScript(() => {
    const next = window.requestAnimationFrame.bind(window), held = []
    let hold = false
    window.requestAnimationFrame = call => hold ? held.push(call) : next(call)
    window.holdFrames = on => { hold = on; if (!on) for (const call of held.splice(0)) next(call) }
  })
  await page.goto(`http://127.0.0.1:${files.address().port}/index.html?threads=${threads}${process.env.WEBGL ? '&webgl=1' : ''}`)
  return {
    name: `browser, ${threads} thread${threads > 1 ? 's' : ''}`, web: true, loaded, page,
    hold: on => page.evaluate(on => window.holdFrames(on), on),
    async stop() {
      await chrome.close(); files.close()
      assert.equal(loaded.includes('/exec-webgl2.js'), !!process.env.WEBGL, 'WebGL2 loads only with WEBGL=1')
    },
  }
}
async function native() {
  const child = spawn(join(process.env.PROGRAM ?? join(root, 'native'), 'threeblood-host'), [], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, WAYLAND_DISPLAY: '' } })
  const host = { name: 'native', child, log: '', async stop() { child.kill(); if (child.exitCode === null && child.signalCode === null) await once(child, 'exit') } }
  child.stderr.on('data', data => { host.log += data })
  return host
}
// What the network code of a native program holds now.
const threads = ({ child }) => readdirSync(`/proc/${child.pid}/task`).filter(id => {
  try { return readFileSync(`/proc/${child.pid}/task/${id}/comm`, 'utf8').startsWith('threeblood-net') } catch { return false }
}).length
const inet = () => new Map(['tcp', 'tcp6', 'udp', 'udp6'].flatMap(name => readFileSync('/proc/net/' + name, 'utf8').split('\n').slice(1, -1).map(line => line.trim().split(/\s+/)).map(one => [one[9], `${name} ${one[1]} ${one[2]} state ${one[3]}`])))
const sockets = ({ child }) => {
  const known = inet()
  return readdirSync(`/proc/${child.pid}/fd`).map(id => {
    try { return known.get(readlinkSync(`/proc/${child.pid}/fd/${id}`).match(/^socket:\[(\d+)\]/)?.[1]) } catch { return undefined }
  }).filter(Boolean)
}
const memory = ({ child }) => +readFileSync(`/proc/${child.pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1] * 1024

// ---------- AC-1 to AC-3 ----------

const number = n => { const bytes = pattern(200, n); bytes.writeUInt32LE(n); return bytes }
async function paced(one, from, to) {
  for (let n = from; n < to; n++) {
    one.send(0, number(n))
    if (n % 10 === 9) await sleep(10)
  }
}
async function webTransport(host, server) {
  const one = server.open(WEBTRANSPORT, server.url('/echo'), server.hash), bytes = pattern(MB), other = pattern(70000, 9)
  // The calls before the open record wait for it.
  one.stream(1)
  one.send(1, bytes.subarray(0, 5))
  await one.opened()
  assert(one.open >= 1000 && one.open <= 65535, 'the datagram size: ' + one.open)
  await paced(one, 0, 1000)
  await until(() => `1000 datagrams, not ${one.messages.length}`, () => one.messages.length >= 1000)
  for (const message of one.messages) assert.deepEqual(message, number(message.readUInt32LE()))
  assert.equal(new Set(one.messages.map(message => message.readUInt32LE())).size, 1000)
  // After the datagrams: a browser drops datagrams that wait for a busy stream.
  one.stream(7)
  one.send(7, other)
  await one.all(1, Array.from({ length: 11 }, (_, i) => bytes.subarray(5 + i * 100000, 5 + (i + 1) * 100000)))
  await until('the streams', () => one.received(1).length >= MB && one.received(7).length >= other.length)
  assert(one.received(1).equals(bytes) && one.received(7).equals(other), 'the bytes of the streams')
  await until('no waiting bytes', () => !one.waiting.at(-1))
  // A datagram that is too long is dropped, and the connection stays.
  one.send(0, pattern(70000))
  one.send(0, number(1000))
  await until('a datagram after a long one', () => one.messages.length > 1000)
  assert.equal(one.messages[1000].readUInt32LE(), 1000)
  one.close('done')
  assert.deepEqual(one.closed, [])
  console.log(`${host.name}: WebTransport gives back 1000 datagrams of at most ${one.open} bytes and 1 MiB on a stream`)
}
async function webSocket(host, server) {
  const one = server.open(WEBSOCKET, `ws://127.0.0.1:${server.port}/echo`)
  const sent = Array.from({ length: 300 }, (_, i) => pattern(i * i % 9000, i))
  // The command for it and the next one share a frame and the limit of 1 MiB.
  sent.push(pattern(MB - 100), Buffer.from('last'))
  one.send(0, sent[0])
  await one.all(0, sent.slice(1))
  await one.opened()
  assert.equal(one.open, 0)
  const size = sum(sent.map(message => message.length))
  await until(() => `${size} bytes of messages, not ${sum(one.messages.map(message => message.length))} ${one.closed}`, () => sum(one.messages.map(message => message.length)) >= size)
  // The control connection has the same message limit, so a long message comes back in parts.
  assert(Buffer.concat(one.messages).equals(Buffer.concat(sent)), 'the bytes of the messages')
  assert.deepEqual(one.messages.slice(0, 300).map(message => message.length), sent.slice(0, 300).map(message => message.length))
  one.close('done')
  await until('the reason at the server', () => server.log.includes('gone ws /echo 1000 done'))
  assert.deepEqual(one.closed, [])
  // An http address also takes a WebSocket, so one address serves both.
  const http = server.open(WEBSOCKET, `http://localhost:${server.port}/echo`)
  await http.opened()
  http.close()
  console.log(`${host.name}: WebSocket gives back ${sent.length} messages in order`)
}
// Drops 5% of the packets in each direction, the same ones in each run.
async function lossy(port) {
  const front = createSocket('udp4'), clients = new Map()
  let seed = 1, dropped = 0, passed = 0
  const lost = () => {
    seed = Math.imul(seed, 48271) >>> 0
    if (seed / 2 ** 32 < 0.05) return ++dropped
    passed++
  }
  front.on('message', (data, from) => {
    const key = from.address + from.port
    if (!clients.has(key)) {
      const back = createSocket('udp4')
      back.on('message', data => { if (!lost()) front.send(data, from.port, from.address) })
      clients.set(key, back)
    }
    if (!lost()) clients.get(key).send(data, port, '127.0.0.1')
  })
  front.bind(0, '127.0.0.1')
  await once(front, 'listening')
  return { port: front.address().port, counts: () => [dropped, passed], stop() { front.close(); for (const back of clients.values()) back.close() } }
}
async function loss(host, server) {
  const proxy = await lossy(server.port), bytes = pattern(MB, 3)
  const one = server.open(WEBTRANSPORT, server.url('/echo', proxy.port), server.hash)
  one.stream(1)
  await one.opened()
  await one.all(1, [0, 1, 2].map(i => bytes.subarray(i * 350000, (i + 1) * 350000)))
  await paced(one, 0, 500)
  await until('the stream', () => one.received(1).length >= MB, 60000)
  assert(one.received(1).equals(bytes), 'the bytes of the stream')
  await sleep(300)
  const got = one.messages.map(message => message.readUInt32LE()), [dropped, passed] = proxy.counts()
  assert(dropped > 20, 'the proxy dropped ' + dropped)
  assert(got.length < 500 && got.length > 350, 'datagrams: ' + got.length)
  const first = Array.from({ length: 500 }, (_, i) => i).find(n => !got.includes(n))
  assert(got.some(n => n > first), 'datagrams after a lost one')
  one.close()
  proxy.stop()
  console.log(`${host.name}: with ${dropped} of ${dropped + passed} packets dropped, 1 MiB is in order and ${got.length} of 500 datagrams arrive`)
}

// ---------- AC-4 ----------

async function ends(host, server) {
  const refuse = async (kind, url, hash, reason, code = 0, before) => {
    const one = server.open(kind, url, hash)
    before?.(one)
    const [found, text] = await one.ended(25000)
    assert.equal(found, code, url)
    assert.match(text, reason, url)
    return one
  }
  const free = createServer().listen(0, '127.0.0.1')
  await once(free, 'listening')
  const { port } = free.address()
  free.close()
  const none = undefined, wrong = Buffer.from(server.hash)
  wrong[3] ^= 1
  const list = [
    [WEBSOCKET, `ws://127.0.0.1:${port}/`, none, /./],
    [WEBTRANSPORT, server.url('/echo'), wrong, /./],
    [WEBTRANSPORT, server.url('/echo'), none, /./],
    [WEBTRANSPORT, 'nothing', none, /^the address is not valid$/],
    [WEBTRANSPORT, '', none, /^the address is not valid$/],
    [WEBTRANSPORT, 'http://localhost/', none, /^WebTransport needs an https address$/],
    [WEBTRANSPORT, 'wss://localhost/', none, /^WebTransport needs an https address$/],
    [WEBTRANSPORT, 'https://a@localhost/', none, /^an address has no user name, password or fragment$/],
    [WEBSOCKET, 'wss://:b@localhost/', none, /^an address has no user name, password or fragment$/],
    [WEBSOCKET, 'wss://localhost/#c', none, /^an address has no user name, password or fragment$/],
    [WEBSOCKET, 'ws://example.org/', none, /^a WebSocket needs an https or wss address, or http or ws for localhost$/],
    [WEBSOCKET, 'http://127.0.0.2/', none, /^a WebSocket needs an https or wss address, or http or ws for localhost$/],
    [WEBSOCKET, 'file:///etc/passwd', none, /^a WebSocket needs an https or wss address, or http or ws for localhost$/],
    [WEBSOCKET, 'wss://localhost/', server.hash, /^a WebSocket takes no certificate hash$/],
    [5, 'https://localhost/', none, /^5 is not a kind of connection$/],
    [WEBSOCKET, `ws://localhost:${server.port}/echo`, none, /^a WebSocket has no streams$/, 0, one => one.stream(1)],
    [WEBTRANSPORT, server.url('/echo'), server.hash, /^stream 3 is not open$/, 0, one => { one.streams[3] = []; one.send(3, Buffer.from('a')) }],
    [WEBTRANSPORT, server.url('/echo'), server.hash, /^the app opened stream 2 two times$/, 0, one => { one.stream(2); one.stream(2) }],
    [WEBSOCKET, `ws://localhost:${server.port}/close`, none, /^bye$/, 4001, one => one.send(0, Buffer.from('a'))],
  ]
  const closed = []
  for (const one of list) closed.push(await refuse(...one))
  // No answer: a closed UDP port gives no error to each client.
  closed.push(await refuse(WEBTRANSPORT, `https://127.0.0.1:${port}/`, server.hash, /./))
  // A browser does not give the code of a QUIC close to the page. The server library has no other close.
  const byServer = server.open(WEBTRANSPORT, server.url('/close'), server.hash)
  await byServer.opened()
  await until('the close of the server', () => { byServer.send(0, Buffer.from('a')); return byServer.closed[0] })
  if (!host.web) assert.deepEqual(byServer.closed, [[4001, 'bye']])
  closed.push(byServer)
  const twice = server.open(WEBSOCKET, `ws://localhost:${server.port}/echo`)
  await twice.opened()
  server.open(WEBSOCKET, `ws://localhost:${server.port}/echo`, none, twice.id)
  assert.match((await twice.ended())[1], /^the app opened connection \d+ two times$/)
  closed.push(twice)
  // A stream that the server ends gives an empty message, and the connection stays.
  const ended = server.open(WEBTRANSPORT, server.url('/end'), server.hash)
  ended.stream(1)
  // The server sees a stream with its first bytes.
  ended.send(1, Buffer.from('a'))
  await until('the end of the stream', () => ended.streams[1].at(-1)?.length === 0)
  assert.equal(String(ended.received(1)), 'end')
  ended.send(0, Buffer.from('b'))
  await until('a datagram after the end', () => ended.messages.length)
  ended.close()
  console.log(`${host.name}: ${list.length + 3} refused, wrong and ended connections each give one closed record`)

  // The control connection is one of the 8.
  const many = Array.from({ length: 8 }, () => server.open(WEBSOCKET, `ws://localhost:${server.port}/echo`))
  assert.match((await many[7].ended())[1], /^an app has at most 8 connections$/)
  await Promise.all(many.slice(0, 7).map(one => one.opened()))
  for (const one of many) one.close()
  closed.push(many[7])

  // A server that stops.
  const other = await serve()
  const lives = [[WEBSOCKET, `ws://127.0.0.1:${other.port}/echo`], [WEBTRANSPORT, other.url('/echo'), other.hash]].map(args => server.open(...args))
  for (const one of lives) await one.opened()
  other.stop('SIGKILL')
  const start = Date.now()
  for (const one of lives) console.log(`${host.name}: a stopped server: ${JSON.stringify(await one.ended(45000))} after ${((Date.now() - start) / 1000).toFixed(1)} s`)
  closed.push(...lives)

  // Many short connections, closed before, in and after the handshake.
  for (let i = 0; i < 100; i++) {
    const one = server.open(WEBTRANSPORT, server.url('/echo'), server.hash)
    if (i % 2) await one.opened()
    else await sleep(i % 25)
    one.close()
  }

  // netClose: the server hears of it, and no record follows.
  const last = [[WEBSOCKET, `ws://127.0.0.1:${server.port}/echo`], [WEBTRANSPORT, server.url('/echo'), server.hash]].map(args => server.open(...args))
  for (const one of last) await one.opened()
  await sleep(300)
  const gone = server.log.length, counts = last.map(one => one.records)
  for (const one of last) { one.close('away'); one.send(0, Buffer.from('late')) }
  // And one that is not open yet.
  const early = server.open(WEBTRANSPORT, server.url('/echo'), server.hash)
  early.close()
  await until('both ends at the server', () => ['ws', 'wt'].every(kind => server.log.slice(gone).some(line => line.startsWith('gone ' + kind))))
  await sleep(1500)
  assert.deepEqual(last.map(one => one.records), counts, 'records after netClose')
  assert.equal(early.records, 0)
  for (const one of closed) assert.equal(one.closed.length, 1, 'closed records of ' + one.id)
  if (host.child) {
    await until(() => `one network thread for the control connection, not ${threads(host)}`, () => threads(host) === 1)
    await until(() => `one socket for the control connection, not ${sockets(host).length}: ${sockets(host)}`, () => sockets(host).length === 1)
  }
  console.log(`${host.name}: nothing of a connection stays after netClose`)
}

// ---------- AC-5 ----------

async function limits(host, server) {
  const before = host.child && memory(host), flood = () => server.open(WEBTRANSPORT, server.url('/flood'), server.hash)
  // The frames stop after the one that opens the connections, and the floods start one second later.
  let start, fast
  if (host.hold) {
    fast = flood()
    fast.stream(1)
    fast.send(1, Buffer.from('a'))
    const slow = server.open(WEBSOCKET, `ws://127.0.0.1:${server.port}/flood`), empty = server.open(WEBSOCKET, `ws://127.0.0.1:${server.port}/empty`)
    // No frame relays the floods, or they fill the control connection.
    await server.turn()
    await host.hold(true)
    await sleep(2000)
    for (const one of [fast, slow, empty]) one.messages = []
    Object.assign(fast, { slow, empty, streams: { 1: [] } })
    start = Date.now()
    await sleep(10000)
    await host.hold(false)
  } else {
    // Steps for a frame of 18 seconds. The app has no clock, and a busy machine can be 1.3 times faster a moment later.
    const time = async steps => { const from = Date.now(); await server.turn(steps); return Date.now() - from }
    let steps = 200
    for (let took = await time(steps); took < 1000; took = await time(steps)) steps *= 2
    const second = steps / (await time(steps)) * 1000
    fast = flood()
    fast.stream(1)
    fast.send(1, Buffer.from('a'))
    fast.slow = server.open(WEBSOCKET, `ws://127.0.0.1:${server.port}/flood`)
    fast.empty = server.open(WEBSOCKET, `ws://127.0.0.1:${server.port}/empty`)
    // A host does the calls of a frame at its end, so the long frame is the next one.
    await server.turn()
    const frame = server.turn(Math.ceil(second * 18))
    await sleep(300)
    for (const one of [fast, fast.slow, fast.empty]) one.messages = []
    fast.streams = { 1: [] }
    start = Date.now()
    await frame
  }
  const gap = Date.now() - start
  assert(gap > 10000, 'the gap: ' + gap)
  const { slow, empty } = fast
  // The first record after the gap. Its parts come in one frame, so the datagrams jump after it.
  await until(() => `the data after the gap: ${[fast, slow, empty].map(one => [one.messages.length, one.records, JSON.stringify(one.closed)])}`, () => fast.messages.length > 256 || fast.closed.length, 60000)
  const numbers = fast.messages.map(message => message.readUInt32LE())
  const jump = numbers.findIndex((n, i) => i && n !== numbers[i - 1] + 1), kept = jump < 0 ? numbers.length : jump
  await until(() => `both sockets close after a gap of ${gap} ms, with ${slow.messages.length} blocks and ${empty.messages.length} empty messages of ${Math.ceil(MB / 12)}`, () => slow.closed.length && empty.closed.length)
  for (const one of [slow, empty]) assert.match(one.closed[0][1], /^the app did not read 1 MiB of messages$/)
  const size = sum(slow.messages.map(message => message.length))
  assert(size <= MB && size > MB / 2, 'the bytes of the messages: ' + size)
  assert(empty.messages.length <= MB / 12 + 1, 'empty messages: ' + empty.messages.length)
  fast.close()
  const grown = host.child && memory(host) - before
  // The newest 256 and the ones that came after the first frame, of about 10,000.
  assert(kept >= 200 && kept <= 512, 'datagrams in a row: ' + kept)
  assert(numbers[0] > 1000, 'the first datagram is an old one: ' + numbers[0])
  // The stream stops at 1 MiB, the two sockets hold 1 MiB each, and the rest is for the frames after the gap.
  assert(!host.child || grown < 32 * MB, 'more memory: ' + grown)
  return { gap, numbers, kept, size, empty: empty.messages.length, grown, fast }
}

// The app opens no stream, and the server fills 200 of its own. Nobody reads them.
async function push(host, server) {
  const one = server.open(WEBTRANSPORT, server.url('/push'), server.hash)
  await one.opened()
  const before = memory(host)
  await sleep(5000)
  const grown = memory(host) - before
  one.send(0, Buffer.from('ping'))
  await until('a datagram beside the streams', () => one.messages.length)
  one.close()
  assert(grown < 16 * MB, `the streams of the server take ${(grown / MB).toFixed(1)} MiB`)
  console.log(`${host.name}: 200 streams of the server take ${(grown / MB).toFixed(1)} MiB`)
}

// ---------- AC-6 ----------

const median = list => list.toSorted((a, b) => a - b)[list.length >> 1]
async function quiet(folder) {
  const host = { name: 'stress', child: spawn(join(folder, 'net/native/threeblood-host'), [], { stdio: 'ignore', env: { ...process.env, WAYLAND_DISPLAY: '' } }) }
  await sleep(6000)
  assert.equal(host.child.exitCode, null, 'the stress scene runs')
  assert.deepEqual([threads(host), sockets(host)], [0, []], 'network threads and sockets without a connection')
  host.child.kill()
  await once(host.child, 'exit')
  const page = await browser(1, join(folder, 'net/web/dist'))
  await until('the page', () => page.loaded.includes('/app.wasm'))
  await sleep(4000)
  await page.stop()
  assert(!page.loaded.includes('/net.js'), 'net.js without a connection')
  console.log('without a connection: no network thread, no socket and no net.js')
}
async function bench() {
  assert(process.env.BASE, 'BASE is a checkout of main')
  const folder = resolve(process.env.PROGRAMS ?? join(root, 'programs')), trees = { main: resolve(process.env.BASE), net: resolve('.') }
  for (const [name, tree] of Object.entries(trees)) {
    const web = join(folder, name, 'web'), program = join(folder, name, 'native')
    if (existsSync(program)) continue
    mkdirSync(web, { recursive: true })
    execFileSync(join(tree, 'tools/web/build'), [join(tree, 'examples/stress')], { cwd: web, stdio: 'inherit' })
    execFileSync(join(tree, 'tools/native/build'), ['examples/stress', program], { cwd: tree, stdio: 'inherit' })
  }
  const size = name => statSync(join(folder, name, 'native/threeblood-host')).size
  console.log(`the Linux program: ${size('main')} bytes on main, ${size('net')} bytes now, ${((size('net') - size('main')) / MB).toFixed(2)} MiB more`)
  if (process.env.BUILD) return

  if (process.env.ONLY !== 'speed') await quiet(folder)
  if (process.env.ONLY === 'quiet') return

  const out = join(root, 'rows.csv'), env = { ...process.env, STRESS_MODE: 'measure', STRESS_OUT: out, STRESS_UNCAPPED: '1', STRESS_SETTLE: '5', STRESS_PROFILE: '10' }
  const hosts = {
    native: name => [join(folder, name, 'native/threeblood-host'), [], { ...env, WAYLAND_DISPLAY: '' }],
    browser: name => [process.execPath, ['test/reference/arm.mjs', 'threeblood'], { ...env, STRESS_DIST: join(folder, name, 'web/dist'), STRESS_THREADS: '2' }],
  }
  for (const [host, command] of Object.entries(hosts)) {
    const times = { main: [], net: [] }
    for (const pair of [['main', 'net'], ['net', 'main'], ['main', 'net']]) for (const name of pair) {
      const [program, args, env] = command(name)
      execFileSync(program, args, { env, stdio: ['ignore', 'ignore', 'pipe'], timeout: 120000 })
      const rows = readFileSync(out, 'utf8').split('\n').map(line => parseFloat(line)).filter(Number.isFinite)
      assert(rows.length > 100, 'frames: ' + rows.length)
      times[name].push(median(rows))
    }
    const [before, after] = [median(times.main), median(times.net)]
    console.log(`${host}: ${before.toFixed(3)} ms on main, ${after.toFixed(3)} ms now, ${((after / before - 1) * 100).toFixed(1)}%, load ${loadavg()[0].toFixed(1)}, runs ${JSON.stringify(times)}`)
  }
}

// ---------- the run ----------

async function run(make) {
  const server = await serve({ control: CONTROL })
  const host = await make()
  try {
    await until(() => `${host.name}: the control connection ${host.log ?? ''}`, () => server.apps === 1, 30000)
    await exchange(server)
    const part = name => !process.env.ONLY || process.env.ONLY.split(',').includes(name)
    if (part('webTransport')) await webTransport(host, server)
    if (part('webSocket')) await webSocket(host, server)
    if (part('loss')) await loss(host, server)
    if (part('ends')) await ends(host, server)
    if (host.child && part('push')) await push(host, server)
    if (!part('limits')) return
    const { gap, kept, size, empty, grown } = await limits(host, server)
    console.log(`${host.name}: after ${gap} ms without a frame: ${kept} datagrams in a row, ${size} bytes and ${empty} empty messages${grown ? `, ${(grown / MB).toFixed(1)} MiB more memory` : ''}`)
    if (host.child) assert.equal(host.child.exitCode, null, host.log)
  } finally {
    server.stopping = true
    await host.stop()
    server.stop()
  }
}

try {
  if (process.env.BENCH === '1') {
    await bench()
    process.env.WEB = process.env.NATIVE = '0'
  } else execFileSync('cargo', ['build', '--release', '--quiet', '--manifest-path', 'test/net/server/Cargo.toml'], { stdio: 'inherit' })
  if (process.env.WEB !== '0') {
    mkdirSync(join(root, 'web'))
    execFileSync(resolve('tools/web/build'), [resolve('test/net')], { cwd: join(root, 'web'), stdio: 'inherit' })
    for (const threads of [1, 2]) if (+(process.env.WEB ?? threads) === threads) await run(() => browser(threads))
  }
  if (process.env.NATIVE !== '0') {
    if (!process.env.PROGRAM) execFileSync('tools/native/build', ['test/net', join(root, 'native')], { stdio: 'inherit' })
    await run(native)
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
