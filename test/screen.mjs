// PRD-024: the pointer, window, gamepad and adapter calls and records and the frame rate limit of both hosts, with the
// app of test/screen/main.blood.
// It starts itself under xvfb-run, so no test takes the pointer of the real screen. NATIVE=0 or WEB=0 skips a host.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

if (!process.env.XVFB_TEST) {
  const env = { ...process.env, XVFB_TEST: '1', XDG_SESSION_TYPE: 'x11' }
  delete env.WAYLAND_DISPLAY
  const run = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1920x1080x24', process.execPath, fileURLToPath(import.meta.url)], { stdio: 'inherit', env })
  process.exit(run.status ?? 1)
}

const root = mkdtempSync(join(tmpdir(), 'screen-'))
const sleep = ms => new Promise(done => setTimeout(done, ms))
async function until(what, check, ms = 10000) {
  for (const end = Date.now() + ms; ;) {
    const found = await check()
    if (found) return found
    assert(Date.now() < end, 'timeout: ' + what)
    await sleep(30)
  }
}
const real = (words, at) => new Float64Array(Uint32Array.of(words[at], words[at + 1]).buffer)[0]

// Record 30: name, vendor, backend and driver, the limits as f64, then the names of the features.
function adapter(words) {
  let at = 0
  const text = () => {
    const length = words[at++]
    const bytes = new Uint8Array(Uint32Array.from(words.slice(at, at + Math.ceil(length / 4))).buffer).slice(0, length)
    at += Math.ceil(length / 4)
    return new TextDecoder().decode(bytes)
  }
  const texts = [text(), text(), text(), text()]
  const limits = Array.from({ length: words[at++] }, () => (at += 2, real(words, at - 2)))
  const features = Array.from({ length: words[at++] }, text)
  const [device, subgroup, memory] = words.slice(at, at += 3)
  assert.equal(at, words.length, 'the whole record')
  return { texts, limits, features, device, subgroup, memory }
}

// ---------- browser ----------
async function web() {
  const app = resolve('test/screen'), build = resolve('tools/web/build')
  execFileSync(build, [app], { cwd: root, stdio: 'inherit' })
  const folders = [['/host/', resolve('host')], ['/', join(root, 'dist')]]
  const server = createServer((req, res) => {
    const [prefix, folder] = folders.find(([prefix]) => req.url.startsWith(prefix))
    const file = resolve(folder, '.' + req.url.slice(prefix.length - 1))
    if (req.url === '/blank.html') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><canvas width=400 height=300 style="display:block"></canvas>')
    if (!file.startsWith(folder + sep)) return res.writeHead(404).end()
    try {
      const data = readFileSync(file)
      const type = file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.html') ? 'text/html' : 'text/javascript'
      res.writeHead(200, { 'Content-Type': type }).end(data)
    } catch { res.writeHead(404).end() }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio'] })
  try {
    await phone(browser, origin)
    await records(browser, origin)
    await packaged(browser, origin)
  } finally {
    await browser.close()
    server.close()
  }
}

async function phone(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 320, height: 480 }, deviceScaleFactor: 3 })
  const session = await page.context().newCDPSession(page)
  const inset = (left, top, right, bottom) =>
    session.send('Emulation.setSafeAreaInsetsOverride', { insets: { left, top, right, bottom } })
  await page.goto(origin + '/index.html')
  const canvas = page.locator('canvas')
  const size = () => canvas.evaluate(c => [c.width, c.height, c.clientWidth, c.clientHeight])
  const picture = (x, y) => until('cursor hotspot ' + [x, y], () =>
    canvas.evaluate((c, end) => c.style.cursor.endsWith(end), ` ${x} ${y}, auto`))
  await until('the default ratio', async () => (await size()).join() === '320,480,320,480')
  await page.keyboard.press('KeyD')
  await until('the reported ratio', async () => (await size()).join() === '960,1440,320,480')
  await page.mouse.move(23, 41)
  await picture(23, 41)
  console.log('browser: ratio 3, canvas size and CSS pointer')
  await page.keyboard.press('KeyR')
  await picture(0, 0)
  await inset(1, 2, 3, 4)
  await picture(27, 57)
  await inset(4, 1, 2, 3)
  await page.setViewportSize({ width: 480, height: 320 })
  await picture(24, 42)
  await until('the rotated canvas', async () => (await size()).join() === '1440,960,480,320')
  assert.match(await page.locator('meta[name=viewport]').getAttribute('content'), /viewport-fit=cover/)
  console.log('browser: safe area before and after rotation')
  await page.close()
}

// The host modules on their own page, so the test sees each record.
async function records(browser, origin) {
  const page = await browser.newPage()
  page.on('pageerror', error => { throw error })
  await page.goto(origin + '/blank.html')
  await page.evaluate(async () => {
    const { input } = await import('/host/web/input.js')
    const { screen } = await import('/host/web/gpu/screen.js')
    const canvas = document.querySelector('canvas'), list = []
    const push = (kind, payload) => list.push([kind, [...payload]])
    const events = input(canvas, push)
    const host = screen(canvas, push)
    window.test = {
      list, canvas, poll: events.poll,
      send: (code, words) => host.run(code, Uint32Array.from(words))
    }
  })
  const take = () => page.evaluate(() => window.test.list.splice(0))
  const locked = () => page.evaluate(() => document.pointerLockElement === window.test.canvas)
  const style = () => page.evaluate(() => window.test.canvas.style.cursor)
  const send = (code, words) => page.evaluate(([c, w]) => window.test.send(c, w), [code, words])

  // Hide the cursor and set its picture.
  await send(91, [0])
  assert.equal(await style(), 'none')
  await send(91, [1])
  assert.equal(await style(), '')
  const rgba = Array.from({ length: 8 * 8 * 4 }, (_, i) => i % 4 === 0 || i % 4 === 3 ? 255 : 0)
  await send(92, [8, 8, 2, 3, ...new Uint32Array(Uint8Array.from(rgba).buffer)])
  assert.match(await style(), /^url\("data:image\/png;base64,.*"\) 2 3, auto$/)
  await send(92, [0, 0, 0, 0])
  assert.equal(await style(), '')

  // A request without a user action waits for the next click. A user action is good for 5 seconds.
  await page.evaluate(() => { setTimeout(() => window.test.send(90, [2]), 6000) })
  await page.waitForTimeout(6500)
  assert.equal(await locked(), false, 'a lock without a user action')
  await page.mouse.click(100, 100)
  await until('the lock at the click', locked)
  await until('record 26', async () => (await take()).some(([kind, words]) => kind === 26 && words[0] === 2))

  await page.mouse.move(130, 120)
  await page.mouse.move(170, 110)
  const moved = await until('movement records', async () => {
    const all = (await take()).filter(([kind]) => kind === 25)
    return all.length && all
  })
  const [, words] = moved.at(-1)
  assert.deepEqual([real(words, 0), real(words, 2)], [40, -10], 'movementX, movementY')

  await send(90, [0])
  await until('the unlock', async () => !await locked())
  await until('record 26 free', async () => (await take()).some(([kind, words]) => kind === 26 && words[0] === 0))
  await page.mouse.move(100, 100)
  assert.equal((await take()).some(([kind]) => kind === 25), false, 'a free pointer gives no movement record')
  await page.mouse.click(100, 100)
  await page.waitForTimeout(200)
  assert.equal(await locked(), false, 'mode 0 drops the request')

  // The window and its monitor, after the app asks. The calls that a tab cannot make go to stand-ins.
  await page.evaluate(() => {
    window.test.calls = []
    for (const name of ['open', 'resizeTo', 'moveTo']) window[name] = (...args) => window.test.calls.push([name, ...args])
  })
  const calls = () => page.evaluate(() => window.test.calls.splice(0))
  const windows = async () => (await take()).filter(([kind]) => kind === 29).map(([, words]) => words)
  const active = isActive => page.evaluate(value => Object.defineProperty(navigator, 'userActivation', { value: { isActive: value }, configurable: true }), isActive)
  await take()
  await page.setViewportSize({ width: 700, height: 500 })
  await sleep(200)
  assert.equal((await windows()).length, 0, 'no window record before the app asks')
  await send(97, [])
  const [screenWidth, screenHeight] = await page.evaluate(() => [screen.width, screen.height])
  const [asked] = await windows()
  assert.deepEqual(asked.slice(2), [700, 500, 0, 1000, screenWidth, screenHeight, 0, 1, screenWidth, screenHeight, 0, 0])
  await page.setViewportSize({ width: 640, height: 400 })
  await until('the record of the new size', async () => (await windows()).some(words => words[2] === 640 && words[3] === 400))

  const chrome = await page.evaluate(() => [outerWidth - innerWidth, outerHeight - innerHeight])
  await send(93, [300, 200])
  await send(95, [-10 >>> 0, 20])
  assert.deepEqual(await calls(), [['resizeTo', 300 + chrome[0], 200 + chrome[1]], ['moveTo', -10, 20]])

  const address = text => {
    const data = new TextEncoder().encode(text), words = new Uint32Array(1 + Math.ceil(data.length / 4))
    words[0] = data.length
    new Uint8Array(words.buffer, 4).set(data)
    return [...words]
  }
  await active(false)
  await send(96, address('https://example.org/a?b=1'))
  await send(96, address('file:///etc/passwd'))
  await send(96, address('javascript:alert(1)'))
  assert.deepEqual(await calls(), [], 'no tab without a user action')
  await page.mouse.click(100, 100)
  assert.deepEqual(await calls(), [['open', 'https://example.org/a?b=1', '_blank', 'noopener']])

  await send(94, [1])
  assert.equal(await page.evaluate(() => !!document.fullscreenElement), false, 'no full screen without a user action')
  await page.mouse.click(100, 100)
  await until('the full screen record', async () => (await windows()).some(words => words[4] === 1))
  await send(94, [0])
  await until('the windowed record', async () => (await windows()).some(words => words[4] === 0))
  await active(true)
  console.log('browser: window, full screen, monitor and addresses')

  // Record 30: the texts that the browser shows, then the limits and features of the device.
  const described = await page.evaluate(async () => {
    const { adapterRecord, LIMITS } = await import('/adapter.js')
    const adapter = await navigator.gpu.requestAdapter()
    const device = await adapter.requestDevice({ requiredFeatures: [...adapter.features] })
    const found = {
      words: adapterRecord(adapter, device), name: adapter.info.description || adapter.info.device, vendor: adapter.info.vendor,
      limits: LIMITS.map(name => device.limits[name]), features: [...device.features], subgroup: adapter.info.subgroupMinSize || 0
    }
    device.destroy()
    return found
  })
  assert.deepEqual(adapter(described.words),
    { texts: [described.name, described.vendor, '', ''], limits: described.limits, features: described.features,
      device: 0, subgroup: described.subgroup, memory: 0 })
  console.log('browser: the adapter record')

  // A blur releases the keys and the buttons, then says so.
  await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    frame.style.display = 'none'
  })
  await take()
  await page.keyboard.down('KeyA')
  await page.keyboard.down('ShiftLeft')
  await page.mouse.move(100, 100)
  await page.mouse.down()
  await page.mouse.down({ button: 'right' })
  await take()
  await page.evaluate(() => {
    const frame = document.querySelector('iframe')
    frame.style.display = 'block'
    frame.focus()
  })
  const blurred = await until('the blur record', async () => {
    const all = await take()
    return all.some(([kind]) => kind === 27) && all
  })
  const code = words => String.fromCharCode(...new Uint8Array(Uint32Array.from(words.slice(3, 3 + Math.ceil(words[2] / 4))).buffer).slice(0, words[2]))
  assert.deepEqual(blurred.filter(([kind]) => kind === 23).map(([, words]) => code(words)).sort(), ['KeyA', 'ShiftLeft'])
  assert.deepEqual(blurred.filter(([kind]) => kind === 20).map(([, words]) => words[2]).sort(), [0, 2], 'the held buttons')
  assert.deepEqual(blurred.at(-1), [27, [0]], 'the releases come before the blur')
  await page.mouse.up()
  await page.mouse.up({ button: 'right' })
  await page.keyboard.up('KeyA')
  await page.keyboard.up('ShiftLeft')
  await page.evaluate(() => { document.querySelector('iframe').blur(); window.focus() })
  await until('the focus record', async () => (await take()).some(([kind, words]) => kind === 27 && words[0] === 1))
  await page.evaluate(() => document.querySelector('iframe').remove())
  console.log('browser: a blur releases the keys and the buttons')

  // A gamepad, from a stand-in: a headless browser has no device.
  await take()
  await page.evaluate(() => {
    const button = value => ({ value, pressed: value > 0.5 })
    const pad = { index: 1, id: 'Pad', mapping: 'standard', axes: [0, 0, 0, 0], buttons: [button(0), button(0)] }
    navigator.getGamepads = () => [null, pad]
    window.test.pad = pad
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }))
  })
  const pads = async () => (await take()).filter(([kind]) => kind === 28).map(([, words]) => words)
  const [first] = await pads()
  assert.deepEqual(first.slice(0, 6), [1, 1, 1, 4, 2, 0], 'index, connected, standard, counts, pressed')
  const name = words => String.fromCharCode(...new Uint8Array(Uint32Array.from(words.slice(-Math.ceil(3 / 4))).buffer).slice(0, 3))
  assert.equal(name(first), 'Pad')
  await page.evaluate(() => window.test.poll())
  assert.equal((await pads()).length, 0, 'no record without a change')
  await page.evaluate(() => {
    window.test.pad.axes[1] = -0.5
    window.test.pad.buttons[1] = { value: 1, pressed: true }
    window.test.poll()
  })
  const [next] = await pads()
  assert.deepEqual([next[5], real(next, 6 + 2 * 1), real(next, 6 + 2 * (4 + 1))], [2, -0.5, 1], 'pressed bits, axis, button')
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: window.test.pad })))
  const [gone] = await pads()
  assert.equal(gone[1], 0, 'the pad left')
  await page.evaluate(() => window.test.poll())
  assert.equal((await pads()).length, 0)
  console.log('browser: gamepad records')

  // A browser cannot confine.
  await send(90, [1])
  await until('record 26 after confine', async () => (await take()).some(([kind, words]) => kind === 26 && words[0] === 0))
  console.log('browser: cursor, pointer lock at the next click, movement')
  await page.close()
}

// The shipped host: the app gets the records and its calls reach screen.js.
async function packaged(browser, origin) {
  const page = await browser.newPage()
  page.on('pageerror', error => console.error('packed pageerror:', error.message))
  await page.goto(origin + '/index.html')
  const locked = () => page.evaluate(() => document.pointerLockElement === document.querySelector('canvas'))
  const style = () => page.evaluate(() => document.querySelector('canvas').style.cursor)
  await until('the app frame', () => page.evaluate(() => document.querySelector('canvas').width > 0 && !document.querySelector('p').textContent), 30000)
  await sleep(500)
  await page.keyboard.press('KeyI')
  await until('the cursor picture of the app', async () => (await style()).endsWith('2 3, auto'))

  // The frames of the app in 2 seconds. A default device has textures of 8192, so the adapter record gave 8 before.
  const frames = async () => {
    const count = async () => {
      await page.keyboard.press('KeyJ')
      await until('no picture', async () => await style() === '')
      await page.keyboard.press('KeyN')
      const found = await until('the count', async () => (await style()).match(/\) (\d+) (\d+), auto$/))
      return Number(found[1]) + 64 * Number(found[2])
    }
    await count()
    await sleep(2000)
    return count()
  }
  await page.keyboard.press('KeyT')
  const limited = await frames()
  assert(limited >= 17 && limited <= 27, 'frames at a limit of 10: ' + limited)
  await page.keyboard.press('KeyY')
  const free = await frames()
  assert(free > 60, 'frames without a limit: ' + free)
  console.log(`browser: frame rate limit, ${limited} frames against ${free} without it`)
  await page.keyboard.press('0')
  const uncapped = await frames()
  await page.keyboard.press('2')
  const alternate = await frames()
  await page.keyboard.press('1')
  const restored = await frames()
  console.log(`browser: sync counts 0, 2, 1 gave ${uncapped}, ${alternate}, ${restored} frames`)
  assert(Math.abs(alternate * 2 - restored) < restored * 0.25 && uncapped > alternate * 1.5)
  await page.keyboard.press('KeyL')
  await until('the lock of the app', locked)
  await page.mouse.move(200, 200)
  await sleep(200)
  await page.mouse.move(207, 205)
  await until('the movement in the app', async () => (await style()).endsWith('7 5, auto'))
  await page.keyboard.press('KeyU')
  await until('the unlock of the app', async () => !await locked())
  console.log('browser: the packaged host runs the calls of the app and gives it the movement')
  // The controls of the app lock and unlock through the host, and their isLocked follows its answer.
  await page.keyboard.press('KeyZ')
  await until('the lock from PointerLockControls', locked)
  await page.keyboard.press('KeyQ')
  await until('the locked flag in the app', async () => (await style()).endsWith('2 3, auto'))
  await page.keyboard.press('KeyK')
  await until('the unlock from PointerLockControls', async () => !await locked())
  await page.keyboard.press('KeyQ')
  await until('the unlocked flag in the app', async () => (await style()).endsWith('5 3, auto'))
  console.log('browser: PointerLockControls locks and unlocks, and isLocked follows the host')
  await page.close()
}

// ---------- Linux ----------
async function native() {
  const out = join(root, 'native')
  execFileSync('tools/native/build', ['test/screen', out], { stdio: 'inherit' })
  const env = {
    ...process.env, VK_DRIVER_FILES: '/usr/share/vulkan/icd.d/lvp_icd.json', STRESS_CPU_ADAPTER: '1', STRESS_RECORDS: '1',
  }
  // A host that cannot start says why, and does not panic in the redraw that the window already asked for.
  const refused = spawnSync(join(out, 'threeblood-host'), [],
    { env: { ...env, STRESS_CPU_ADAPTER: undefined }, encoding: 'utf8', timeout: 30000 })
  assert.equal(refused.status, 1, 'a host without a GPU: ' + refused.stderr)
  assert.match(refused.stderr, /refusing the CPU adapter/)
  assert.doesNotMatch(refused.stderr, /panicked/)
  console.log('linux: a failed start says why')
  const x = (...args) => execFileSync('xdotool', args, { encoding: 'utf8', timeout: 20000, env }).trim()
  const pointer = () => Object.fromEntries(x('getmouselocation', '--shell').split('\n').map(line => line.split('=')))
  const cursor = () => execFileSync('python3', ['test/screen/cursor.py'], { encoding: 'utf8', env }).trim()
  // The pointer is in the window. Under a desktop the window is not at 0,0.
  const inside = (at, window) => {
    const box = execFileSync('xwininfo', ['-id', window], { encoding: 'utf8', env })
    const number = name => Number(box.match(new RegExp(name + ':\\s+(-?\\d+)'))[1])
    const right = at.X - number('Absolute upper-left X'), down = at.Y - number('Absolute upper-left Y')
    return right >= 0 && right <= number('Width') && down >= 0 && down <= number('Height')
  }
  const list = []
  let log = '', rest = '', wm
  // A stand-in for the opener of the system, so no browser starts. SDL asks the desktop portal first, so the host gets no session bus.
  const opened = join(root, 'opened')
  writeFileSync(join(root, 'xdg-open'), `#!/bin/sh\necho "$1" >> ${opened}\n`, { mode: 0o755 })
  const host = spawn(join(out, 'threeblood-host'), [], { env: { ...env, PATH: root + ':' + env.PATH, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent' } })
  host.stderr.on('data', data => {
    log += data
    const lines = (rest + data).split('\n')
    rest = lines.pop()
    for (const line of lines) if (line.startsWith('record ')) {
      const [kind, ...words] = line.slice(7).split(' ').map(Number)
      list.push([kind, words])
    }
  })
  const record = (what, check) => until(what, () => {
    assert(host.exitCode === null, 'the host stopped: ' + log)
    const at = list.findIndex(([kind, words]) => check(kind, words))
    return at >= 0 && list.splice(at, 1)[0]
  }, 30000)
  try {
    const [, described] = await record('the adapter', kind => kind === 30)
    const { texts, limits, features, device, subgroup, memory } = adapter(described)
    assert(device === 0 && subgroup >= 4, 'llvmpipe has no PCI id and has subgroups: ' + device + ' ' + subgroup)
    assert(texts[0].includes('llvmpipe') && texts[1] === 'mesa' && texts[2] === 'vulkan' && texts[3], 'the adapter: ' + texts)
    assert(limits.length === 13 && limits[1] >= 8192 && features.length, 'limits and features: ' + limits + ' ' + features)
    // The device local heaps in MiB, as Unity counts graphicsMemorySize. llvmpipe has one, of the host memory.
    assert(memory > 256, 'graphics memory: ' + memory)
    console.log('linux: the adapter record')
    await record('the first frame', kind => kind === 16)
    const window = x('search', '--sync', '--name', '^threeblood-host$').split('\n')[0]
    x('windowfocus', '--sync', window)
    x('mousemove', '400', '300')
    await record('a free pointer', kind => kind === 18)
    // Older records go, so a later wait finds only what this key caused.
    const key = async name => { list.length = 0; x('key', name); await record('key ' + name, kind => kind === 23) }

    // Lock: raw motion, no movement of the positions, and the pointer stays in the window.
    await key('l')
    await record('the lock', (kind, words) => kind === 26 && words[0] === 2)
    await sleep(200)
    list.length = 0
    x('mousemove_relative', '--', '30', '-20')
    const [, motion] = await record('raw motion', kind => kind === 25)
    assert.deepEqual([real(motion, 0), real(motion, 2)], [30, -20], 'raw motion')
    await sleep(300)
    assert.equal(list.filter(([kind]) => kind === 25).length, 0, 'one raw motion gives one record')
    x('mousemove', '1900', '1000')
    let at = pointer()
    assert(inside(at, window), `a locked pointer left the window: ${at.X} ${at.Y}`)
    assert.match(cursor(), / 0 0$/, 'a locked pointer is hidden')

    await key('u')
    await record('the unlock', (kind, words) => kind === 26 && words[0] === 0)
    x('mousemove', '1900', '1000')
    at = pointer()
    assert.deepEqual([at.X, at.Y], ['1900', '1000'], 'a free pointer leaves the window')
    x('mousemove', '400', '300')
    await sleep(200)
    list.length = 0
    x('mousemove_relative', '5', '5')
    await record('a free move', kind => kind === 18)
    assert.equal(list.some(([kind]) => kind === 25), false, 'a free pointer gives no movement record')

    await key('c')
    await record('the confine', (kind, words) => kind === 26 && words[0] === 1)
    x('mousemove', '1900', '1000')
    at = pointer()
    assert(inside(at, window), `a confined pointer left the window: ${at.X} ${at.Y}`)
    await key('u')
    await record('the unlock', (kind, words) => kind === 26 && words[0] === 0)

    x('mousemove', '400', '300')
    await key('i')
    await until('the cursor picture', () => cursor() === '64 64 2 3 4096 ffff0000')
    await key('h')
    await until('the hidden cursor', () => / 0 0$/.test(cursor()))
    await key('v')
    await until('the cursor picture again', () => cursor() === '64 64 2 3 4096 ffff0000')
    await key('j')
    await until('the default cursor', () => cursor() !== '64 64 2 3 4096 ffff0000' && !/ 0 0$/.test(cursor()))
    console.log('linux: cursor, pointer lock, confine, raw motion')

    // The frames of the app in 2 seconds.
    const frames = async () => {
      const count = async () => {
        await key('j')
        await until('no picture', () => !cursor().startsWith('64 64 '))
        await key('n')
        await until('the count', () => cursor().startsWith('64 64 '))
        const [, , low, high] = cursor().split(' ').map(Number)
        return low + 64 * high
      }
      await count()
      await sleep(2000)
      return count()
    }
    x('mousemove', '400', '300')
    await key('t')
    const limited = await frames()
    assert(limited >= 17 && limited <= 30, 'frames at a limit of 10: ' + limited)
    await key('y')
    const free = await frames()
    assert(free > 40, 'frames without a limit: ' + free)
    console.log(`linux: frame rate limit, ${limited} frames against ${free} without it`)
    await key('0')
    const uncapped = await frames()
    await key('2')
    const alternate = await frames()
    await key('1')
    const restored = await frames()
    console.log(`linux: sync counts 0, 2, 1 gave ${uncapped}, ${alternate}, ${restored} frames`)
    // Xvfb reports no refresh rate. The host uses 60 Hz in that case.
    assert(alternate >= 50 && alternate <= 73 && uncapped > alternate && restored > alternate)

    // A blur releases the keys and the buttons, frees the pointer and says so. The focus takes it again.
    const elsewhere = execFileSync('xwininfo', ['-root'], { encoding: 'utf8', env }).match(/Window id: (0x[0-9a-f]+)/)[1]
    x('mousemove', '400', '300')
    await key('l')
    await record('the lock', (kind, words) => kind === 26 && words[0] === 2)
    x('keydown', 'a')
    x('mousedown', '1')
    await record('the button', kind => kind === 17)
    list.length = 0
    x('windowfocus', '--sync', elsewhere)
    await record('the blur', (kind, words) => kind === 27 && words[0] === 0)
    await record('the free pointer of the blur', (kind, words) => kind === 26 && words[0] === 0)
    const released = log.slice(0, log.lastIndexOf('record 27 0'))
    assert.match(released, /record 23 0 0 4 [0-9]+ /, 'the release of the key')
    assert.match(released, /record 20 1 0 0 /, 'the release of the button')
    x('keyup', 'a')
    x('mouseup', '1')
    x('windowfocus', '--sync', window)
    await record('the focus', (kind, words) => kind === 27 && words[0] === 1)
    await record('the lock again', (kind, words) => kind === 26 && words[0] === 2)
    await key('u')
    console.log('linux: a blur releases the keys and the buttons')

    // The window and its monitor, after the app asks.
    await key('r')
    const [, shown] = await record('the window', kind => kind === 29)
    const safe = async () => assert.deepEqual((await record('safe area', kind => kind === 31))[1], [0, 0, 0, 0])
    await safe()
    const [wide, high] = x('getdisplaygeometry').split(' ').map(Number)
    assert.deepEqual(shown.slice(2, 8), [1280, 720, 0, 1000, wide, high], 'size, windowed, scale, monitor size')
    const named = 10 + 3 * shown[9]
    const name = Buffer.from(Uint32Array.from(shown.slice(named + 1)).buffer).subarray(0, shown[named]).toString()
    assert(shown[9] >= 1 && shown.length === named + 1 + Math.ceil(shown[named] / 4), 'monitor modes: ' + shown)
    const outputs = execFileSync('xrandr', ['--query'], { encoding: 'utf8', env }).split('\n').filter(line => / connected/.test(line))
    assert(outputs.some(line => line.startsWith(name + ' ')) && name, `monitor name "${name}" of ${outputs}`)
    await key('p')
    await record('the new position', (kind, words) => kind === 29 && words[0] === 100 && words[1] === 120)
    await key('s')
    await record('the new size', (kind, words) => kind === 29 && words[2] === 640 && words[3] === 400)

    // SDL changes its safe rectangle when the Xvfb window changes size.
    await safe()
    console.log('linux: safe area at the request and after the SDL change')
    await key('o')
    await until('the address', () => existsSync(opened) && readFileSync(opened, 'utf8') === 'https://example.org/a?b=1&c=%20d\n')
    await key('x')
    await until('the refused address', () => log.includes('openURL takes http'))
    assert.equal(readFileSync(opened, 'utf8').split('\n').length, 2, 'only one address opened')
    console.log('linux: window position and size, monitor, addresses')

    // Full screen is the work of a window manager.
    if (spawnSync('sh', ['-c', 'command -v xfwm4']).status === 0) {
      // Its own process group, so the whole session stops at the end.
      wm = spawn('dbus-run-session', ['--', 'xfwm4', '--compositor=off'], { env, detached: true, stdio: 'ignore' })
      await sleep(3000)
      x('windowfocus', '--sync', window)
      await key('f')
      await record('full screen', (kind, words) => kind === 29 && words[2] === wide && words[3] === high && words[4] === 1)
      await key('g')
      await record('the window again', (kind, words) => kind === 29 && words[2] === 640 && words[3] === 400 && words[4] === 0)
      console.log('linux: full screen')
    } else console.log('linux: full screen not tested, no window manager')

    // The controls of the app lock and unlock through the host, and their isLocked follows its answer.
    await key('z')
    await record('the lock of PointerLockControls', (kind, words) => kind === 26 && words[0] === 2)
    await key('q')
    await record('the locked flag in the app', (kind, words) => kind === 29 && words[0] === 111 && words[1] === 333)
    await key('k')
    await record('the unlock of PointerLockControls', (kind, words) => kind === 26 && words[0] === 0)
    await key('q')
    await record('the unlocked flag in the app', (kind, words) => kind === 29 && words[0] === 222 && words[1] === 444)
    console.log('linux: PointerLockControls locks and unlocks, and isLocked follows the host')
    assert.doesNotMatch(log, /panicked/)
  } finally {
    if (wm?.exitCode === null) process.kill(-wm.pid) // it exits at once where a window manager already runs
    host.kill()
    if (process.env.LOG) console.log(log)
  }
}

try {
  if (process.env.WEB !== '0') await web()
  if (process.env.NATIVE !== '0') await native()
} finally { rmSync(root, { recursive: true, force: true }) }
