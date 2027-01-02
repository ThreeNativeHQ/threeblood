// The smoke test of each platform, PRD-007. .github/workflows/platforms.yml runs it. It needs no package and no browser.
//   node test/platforms.mjs self                                   shows that the checks can fail
//   node test/platforms.mjs draw <programs> <pictures>             300 frames of each app in <programs>/<app>/
//   node test/platforms.mjs window <program>                       a window with real key and pointer input (Windows, macOS)
//   node test/platforms.mjs phone <android|ios> <programs> <pictures>   as draw and network, on the running emulator, simulator or phone
//   node test/platforms.mjs network <program>                      both kinds of connection to test/net/server (Linux, Windows, macOS)
//   node test/platforms.mjs touch <android|ios> <programs> <pictures>   a touch, the background and the return
//   node test/platforms.mjs release android <programs> <pictures>   the signed cube on the screen, the background and the return
//   node test/platforms.mjs appSettings <android|ios> <programs> <pictures>   run the apps with custom ids
//   node test/platforms.mjs compare <reference> <pictures> <out>   against the Linux pictures of the same run
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodePng, encodePng } from './png.mjs'
import { exchange, serve, until as wait } from './net/drive.mjs'

// The apps and the time of their picture in seconds.
export const APPS = { cube: '1', gpu: '0.5', stress: '10' }
// The Android emulator draws in software, so its stress run has 150 frames. Time is frozen, so the picture is the same.
const frames = (name, platform) => platform === 'android' && name === 'stress' ? 150 : 300
export const settings = (name, out, platform) => ({
  STRESS_MODE: 'capture', STRESS_FREEZE: APPS[name], STRESS_FRAMES: String(frames(name, platform)), STRESS_OUT: out, STRESS_SEED: '7', STRESS_CPU_ADAPTER: '1', STRESS_RECORDS: '1',
  // A capture has one thread by default, and a window has two. test/native.mjs compares both.
  STRESS_THREADS: '2',
})

// The 64 values that the FILL shader of test/gpu/app writes. The picture shows them in 8 pixel squares.
const cells = Array.from({ length: 64 }, (_, i) => (Math.imul(i, 2654435761) + 188 >>> 0) >>> 8)
function checkBytes({ width, rgba }) {
  const shown = cells.map((_, i) => rgba.readUIntLE(((Math.floor(i / 16) * 8 + 4) * width + i % 16 * 8 + 4) * 4, 3))
  assert.deepEqual(shown, cells, 'the bytes that the GPU gave back')
}

function checkLog(name, log, count = 300) {
  assert.doesNotMatch(log, /error|panick|threeblood-host:/i, name + ': the log has an error')
  const early = log.match(/frame 100, (\d+) live GPU objects/)?.[1], late = log.match(/wrote .*, (\d+) live GPU objects/)?.[1]
  assert(early && late, name + ': no object counts in: ' + log.slice(-500))
  assert.equal(late, early, `${name}: live GPU objects at frame ${count} and frame 100`)
  // Record 30 starts with the name of the adapter: its length in bytes, then its words.
  const [length, ...words] = (log.match(/record 30 (.*)/)?.[1] ?? '0').split(' ').map(Number)
  const record = Buffer.from(Uint32Array.from(words).buffer), adapter = record.toString('utf8', 0, length)
  // Without subgroups, test/gpu/app makes direct calls in place of the indirect ones. Only the iOS simulator may do this.
  assert(/iOS simulator/.test(adapter) || record.includes('subgroups'), name + ': the GPU has no subgroups: ' + adapter)
  console.log(`${name}: ${count} frames on ${adapter}, ${late} live GPU objects at frames 100 and ${count}`)
}
function check(pictures, platform) {
  for (const name of Object.keys(APPS)) {
    checkLog(name, readFileSync(join(pictures, name + '.log'), 'utf8'), frames(name, platform))
    if (name === 'gpu') checkBytes(decodePng(join(pictures, 'gpu.png')))
  }
  console.log('gpu: 64 readback values are exact')
}

function draw(programs, pictures) {
  mkdirSync(pictures, { recursive: true })
  for (const name of Object.keys(APPS)) {
    const run = spawnSync(join(programs, name, 'threeblood-host'), [], {
      env: { ...process.env, ...settings(name, join(pictures, name + '.png')) }, encoding: 'utf8', timeout: 600000,
    })
    writeFileSync(join(pictures, name + '.log'), run.stderr ?? '')
    assert.equal(run.status, 0, `${name}: ${run.error ?? run.signal ?? ''} ${run.stderr}`)
  }
  check(pictures)
}

// ---------- pictures ----------

function difference(reference, picture) {
  assert.deepEqual([picture.width, picture.height], [reference.width, reference.height], 'the size of the picture')
  const { width, height } = picture, rgba = Buffer.alloc(width * height * 4, 255), colors = new Map()
  let within = 0, largest = 0, different = 0
  for (let i = 0; i < rgba.length; i += 4) {
    let worst = 0
    for (let j = 0; j < 4; j++) worst = Math.max(worst, Math.abs(reference.rgba[i + j] - picture.rgba[i + j]))
    if (worst <= 8) within++
    if (worst) different++
    largest = Math.max(largest, worst)
    // White is equal. A small difference is gray, and one over the limit is red.
    rgba.set(worst > 8 ? [255, 0, 0] : [255 - worst * 16, 255 - worst * 16, 255 - worst * 16], i)
    const color = picture.rgba.readUInt32LE(i)
    colors.set(color, (colors.get(color) ?? 0) + 1)
  }
  const pixels = width * height
  return { within: within / pixels, different: different / pixels, largest, covered: 1 - [...colors.values()].reduce((most, count) => Math.max(most, count)) / pixels, picture: { width, height, rgba } }
}
function checkPicture(name, result) {
  const percent = value => (value * 100).toFixed(3) + '%'
  console.log(`${name}: ${percent(result.within)} within 8 levels, ${percent(result.different)} different, largest difference ${result.largest}, scene ${percent(result.covered)}`)
  assert(result.covered >= 0.02, name + ': the picture is blank')
  assert(result.within >= 0.99, name + ': the picture does not match')
}
function compare(reference, pictures, out) {
  mkdirSync(out, { recursive: true })
  const failures = []
  for (const name of Object.keys(APPS)) try {
    const result = difference(decodePng(join(reference, name + '.png')), decodePng(join(pictures, name + '.png')))
    encodePng(join(out, name + '-difference.png'), result.picture)
    checkPicture(name, result)
  } catch (error) { failures.push(error.message) }
  assert.deepEqual(failures, [])
}

// A drawn scene passes. A blank picture, a changed one and one wrong readback byte do not.
function self() {
  const width = 640, height = 360, scene = () => {
    const rgba = Buffer.alloc(width * height * 4, 255)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const cell = y < 32 && x < 128 ? cells[Math.floor(y / 8) * 16 + Math.floor(x / 8)] : (x * y & 127) << 8
      rgba.writeUIntLE(cell, (y * width + x) * 4, 3)
    }
    return { width, height, rgba }
  }
  const many = scene()
  for (let i = 0; i < width * height; i++) many.rgba.writeUInt32LE(i, i * 4)
  const good = scene(), blank = scene(), changed = scene(), wrong = scene()
  checkBytes(good)
  checkPicture('the same picture', difference(good, scene()))
  checkPicture('a picture with many colors', difference(many, many))
  blank.rgba.fill(255)
  assert.throws(() => checkPicture('a blank picture', difference(blank, blank)), /blank/)
  for (let i = 0; i < width * height * 0.011; i++) changed.rgba[i * 4 + 40000] ^= 64
  assert.throws(() => checkPicture('a changed picture', difference(good, changed)), /does not match/)
  wrong.rgba[(4 * width + 12) * 4] ^= 1
  assert.throws(() => checkBytes(wrong), /gave back/)
  const facts = (adapter, more) => 'record 30 ' + [adapter.length, ...new Uint32Array(Uint8Array.from(Buffer.from(adapter.padEnd(Math.ceil(adapter.length / 4) * 4, '\0') + more)).buffer)].join(' ') + '\n'
  const counts = 'frame 100, 20 live GPU objects\nwrote a.png, 20 live GPU objects\n', log = facts('a GPU', 'subgroups\0\0\0') + counts
  checkLog('a good log', log)
  assert.throws(() => checkLog('a leak', log.replace('.png, 20', '.png, 21')), /frame 300/)
  checkLog('the simulator', facts('Apple iOS simulator GPU', '') + counts)
  assert.throws(() => checkLog('a GPU without subgroups', facts('a GPU', '') + counts), /no subgroups/)
  assert.throws(() => checkLog('a GPU error', 'threeblood-host: validation error, object 5\n' + log), /has an error/)
  console.log('the checks fail for a blank picture, a changed picture, a wrong byte, a leak and a GPU error')
}

// ---------- window ----------

// Real input from the system, so the whole path of SDL is in the test. The app is test/screen: S sets the size 640x400.
async function window(program) {
  const driver = (...args) => process.platform === 'win32'
    ? execFileSync('pwsh', ['-File', 'test/platforms/window.ps1', ...args], { stdio: 'inherit', timeout: 60000 })
    : execFileSync('osascript', ['test/platforms/window.applescript', ...args], { stdio: 'inherit', timeout: 60000 })
  const host = spawn(program, [], { env: { ...process.env, STRESS_RECORDS: '1', STRESS_CPU_ADAPTER: '1' }, stdio: ['ignore', 'ignore', 'pipe'] })
  const ended = new Promise(done => host.on('exit', (code, signal) => done(code ?? signal)))
  let log = '', from = 0
  host.stderr.on('data', data => { log += data })
  // The next record of this kind after the last action.
  const record = async (what, kind, check = () => true) => {
    for (let i = 0; i < 300; i++) {
      for (const line of log.slice(from).split('\n').slice(0, -1)) {
        const [word, found, ...words] = line.split(' ')
        if (word === 'record' && +found === kind && check(words.map(Number))) return console.log('window:', what)
      }
      assert(host.exitCode === null, 'the host stopped: ' + log.slice(-2000))
      await new Promise(done => setTimeout(done, 100))
    }
    assert.fail(`no ${what} in: ${log.slice(-2000)}`)
  }
  const act = (...args) => { from = log.length; driver(...args) }
  try {
    await record('the first frame', 16)
    await new Promise(done => setTimeout(done, 2000))
    act('focus')
    act('key', 'R')
    await record('a key', 22)
    await record('the window record', 29)
    act('key', 'S')
    await record('a new size', 29, words => words[2] === 640 && words[3] === 400)
    act('click')
    await record('a pointer move', 18)
    await record('a pointer press', 17)
    await record('a pointer release', 19)
    act('close')
    const code = await Promise.race([ended, new Promise(done => setTimeout(done, 20000, 'no exit in 20 s'))])
    assert.equal(code, 0, 'the exit code after a close: ' + code)
    assert.doesNotMatch(log, /error|panick/i)
    console.log('window: closed with exit code 0')
  } finally { host.kill() }
}

// ---------- network ----------

// The app of test/net connects to this port. start() starts it, and the server is at `host` for it. `listen` gets the port.
async function connects(start, host, listen = () => {}) {
  execFileSync('cargo', ['build', '--release', '--quiet', '--manifest-path', 'test/net/server/Cargo.toml'], { stdio: 'inherit' })
  const server = await serve({ control: 47042, host })
  try {
    for (const port of [47042, server.port]) listen(port)
    start()
    await wait('the network app', () => server.apps === 1, 120000)
    await exchange(server)
  } finally { server.stop() }
}
async function network(program) {
  let host, log = ''
  try {
    await connects(() => {
      host = spawn(program, [], { env: { ...process.env, STRESS_CPU_ADAPTER: '1' }, stdio: ['ignore', 'ignore', 'pipe'] })
      host.stderr.on('data', data => { log += data })
    })
  } catch (error) { throw Error(error.message + ': ' + log, { cause: error }) } finally { host?.kill() }
}

// ---------- phones ----------

const APP = 'org.threeblood.app'
const pause = seconds => new Promise(done => setTimeout(done, seconds * 1000))
const call = (command, ...args) => execFileSync(command, args, { maxBuffer: 1 << 28, timeout: 300000 })
const adb = (...args) => call('adb', ...args)
const simctl = (...args) => call('xcrun', 'simctl', ...args)
// One phone each: the running Android device or emulator, and the running iOS simulator.
const phones = (id = APP) => ({
  android: {
    // The emulator has the computer at 10.0.2.2. WebSocket takes ws only for localhost, so adb forwards its ports.
    host: '10.0.2.2',
    listen: port => adb('reverse', 'tcp:' + port, 'tcp:' + port),
    install: folder => adb('install', '-r', '-g', join(folder, 'threeblood.apk')),
    start(settings, debug = true) {
      adb('shell', 'am', 'force-stop', id)
      if (debug) adb('shell', 'run-as', id, 'rm', '-f', 'files/host.log')
      adb('shell', 'am', 'start', '-W', '-n', id + '/org.threeblood.app.GameActivity', ...Object.entries(settings).flatMap(([name, value]) => ['-e', name, value]))
    },
    uninstall: () => spawnSync('adb', ['uninstall', id]),
    log: () => spawnSync('adb', ['exec-out', 'run-as', id, 'cat', 'files/host.log'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout,
    picture: (name, path) => writeFileSync(path, adb('exec-out', 'run-as', id, 'cat', 'files/' + name + '.png')),
    out: name => name + '.png',
    screen: path => writeFileSync(path, adb('exec-out', 'screencap', '-p')),
    tap() {
      const [, width, height] = String(adb('shell', 'wm', 'size')).match(/(\d+)x(\d+)/)
      adb('shell', 'input', 'tap', String(width >> 1), String(height >> 1))
    },
    leave: () => adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'),
    back: () => adb('shell', 'am', 'start', '-W', '-n', id + '/org.threeblood.app.GameActivity'),
    stop: () => adb('shell', 'am', 'force-stop', id),
    alive: () => spawnSync('adb', ['shell', 'pidof', id]).status === 0,
    details: () => String(adb('logcat', '-d', '-b', 'crash', '-t', '200')) + String(adb('logcat', '-d', '-t', '100')),
  },
  ios: {
    install: folder => simctl('install', 'booted', join(folder, 'threeblood-host.app')),
    start(settings) {
      writeFileSync('ios.log', '')
      execFileSync('xcrun', ['simctl', 'launch', '--terminate-running-process', '--stderr=' + join(process.cwd(), 'ios.log'), 'booted', id], {
        env: { ...process.env, ...Object.fromEntries(Object.entries(settings).map(([name, value]) => ['SIMCTL_CHILD_' + name, value])) }, timeout: 300000,
      })
    },
    log: () => readFileSync('ios.log', 'utf8'),
    picture() {},
    out: (name, pictures) => join(process.cwd(), pictures, name + '.png'),
    screen: path => simctl('io', 'booted', 'screenshot', path),
    tap: () => call('osascript', 'test/platforms/simulator.applescript'),
    leave: () => simctl('launch', 'booted', 'com.apple.Preferences'),
    back: () => simctl('launch', 'booted', id),
    stop: () => simctl('terminate', 'booted', id),
    alive: () => String(simctl('spawn', 'booted', 'launchctl', 'list')).includes(id),
    details: () => String(simctl('spawn', 'booted', 'log', 'show', '--last', '2m', '--predicate', 'process == "threeblood-host"')).slice(-8000),
  },
})
async function until(phone, what, check, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    const alive = phone.alive()
    if (check(phone.log())) return console.log('phone:', what)
    if (!alive) break
    await pause(0.5)
  }
  assert.fail(`no ${what} in: ${phone.log().slice(-3000)}\n${phone.details()}`)
}
async function capture(phone, platform, name, pictures, scene = name) {
  phone.start(settings(scene, phone.out(name, pictures), platform))
  await until(phone, name + ' ended', log => /^exit \d+$/m.test(log), 1200)
  writeFileSync(join(pictures, name + '.log'), phone.log())
  assert.match(phone.log(), /^exit 0$/m, name + ': ' + phone.log().slice(-2000))
  phone.picture(name, join(pictures, name + '.png'))
}
// The three pictures of a phone. The packages are in <programs>/<app>/.
async function phone(platform, programs, pictures) {
  const device = phones()[platform]
  mkdirSync(pictures, { recursive: true })
  for (const name of Object.keys(APPS)) {
    device.install(join(programs, name))
    await capture(device, platform, name, pictures)
  }
  check(pictures, platform)
  // A worker of the host decodes the 16 x 16 PNG of this package. The settings are those of the cube.
  device.install(join(programs, 'picture'))
  await capture(device, platform, 'picture', pictures, 'cube')
  assert.match(device.log(), /^record 32 \d+ 16 16 1024 /m, 'the PNG of the package')
  drawnPicture(join(pictures, 'picture.png'), 'picture')
  device.install(join(programs, 'net'))
  try { await connects(() => device.start({ STRESS_CPU_ADAPTER: '1' }), device.host, device.listen) } catch (error) {
    throw Error(`${error.message}: ${device.log().slice(-2000)}`, { cause: error })
  }
  device.stop()
  if (platform === 'android') await stream(device, programs)
}
// A stream plays from the package: test/audio-stream loops a 1000 Hz tone and writes the samples of its voice.
const tone = log => log.split('\n').some(line => {
  if (!line.startsWith('record 7 2 100 0 ')) return false
  const samples = new Float32Array(Uint32Array.from(line.split(' ').slice(7), Number).buffer)
  let rises = 0
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] < 0 && samples[i] >= 0) rises++
  // 512 samples at 48 kHz hold 10.7 periods.
  return rises >= 10 && rises <= 11 && Math.max(...samples) > 0.3
})
async function stream(device, programs) {
  device.install(join(programs, 'stream'))
  // The emulator draws on the CPU.
  device.start({ STRESS_RECORDS: '1', STRESS_CPU_ADAPTER: '1' })
  await until(device, 'a stream from the package', log => /^record 11 200 1 /m.test(log) && tone(log), 300)
  device.stop()
}
async function appSettings(platform, programs, pictures) {
  const ids = platform === 'android' ? ['org.threeblood.first', 'org.threeblood.second'] : ['org.threeblood.first']
  const apps = ids.map((id, i) => ({ id, name: 'app-settings-' + (i + 1), device: phones(id)[platform] }))
  for (const { name, device } of apps) device.install(join(programs, name))
  if (platform === 'android') {
    for (const id of ids) {
      assert.match(String(adb('shell', 'pm', 'path', id)), /^package:/)
      console.log(`installed together: ${id}`)
    }
  }
  const reference = decodePng(join(pictures, 'cube.png'))
  for (const { id, name, device } of apps) {
    await capture(device, platform, name, pictures, 'cube')
    checkLog(id, device.log())
    checkPicture(id, difference(reference, decodePng(join(pictures, name + '.png'))))
  }
}
function drawn(phone, pictures, name) {
  const path = join(pictures, name + '.png')
  phone.screen(path)
  drawnPicture(path, name)
}
function drawnPicture(path, name) {
  const picture = decodePng(path), { covered } = difference(picture, picture)
  console.log(`phone: ${name} covers ${(covered * 100).toFixed(1)}% of the screen`)
  assert(covered >= 0.02, name + ' is blank')
}
// examples/cube draws its cube on this clear color. The home screen is not blank, so a release package needs more than coverage.
const CUBE_CLEAR = [0x10, 0x18, 0x20], CUBE_MESH = [0x44, 0xaa, 0x88]
function drawnCube(phone, pictures, name) {
  const path = join(pictures, name + '.png')
  phone.screen(path)
  const { width, height, rgba } = decodePng(path)
  const share = color => {
    let count = 0
    for (let i = 0; i < rgba.length; i += 4) if (color.every((value, j) => Math.abs(rgba[i + j] - value) <= 8)) count++
    return count / (width * height)
  }
  const clear = share(CUBE_CLEAR), mesh = share(CUBE_MESH)
  console.log(`phone: ${name} has ${(clear * 100).toFixed(1)}% background and ${(mesh * 100).toFixed(1)}% cube`)
  assert(clear >= 0.2 && mesh >= 0.05, `${name} does not show the cube: ${(clear * 100).toFixed(1)}% background, ${(mesh * 100).toFixed(1)}% cube`)
}
// The cube in its window: a touch, then the background and back, and it draws and takes a touch again.
async function touch(platform, programs, pictures) {
  const phone = phones()[platform]
  mkdirSync(pictures, { recursive: true })
  const presses = log => (log.match(/^record 17 /gm) ?? []).length
  phone.install(join(programs, 'cube'))
  phone.start({ STRESS_RECORDS: '1', STRESS_CPU_ADAPTER: '1' })
  await until(phone, 'the first frame', log => /^record 16 /m.test(log), 120)
  await pause(5)
  drawn(phone, pictures, 'screen-start')
  phone.tap()
  await until(phone, 'a touch', log => presses(log) === 1, 30)
  phone.leave()
  await pause(5)
  assert(phone.alive(), `the app ended in the background: ${phone.log().slice(-3000)}\n${phone.details()}`)
  phone.back()
  await pause(5)
  drawn(phone, pictures, 'screen-return')
  phone.tap()
  await until(phone, 'a touch after the return', log => presses(log) === 2, 30)
  assert.doesNotMatch(phone.log(), /error|panick|threeblood-host:|^exit/im)
  phone.stop()
}
// The release package ignores every test setting but STRESS_CPU_ADAPTER and adb cannot read its files,
// so the screen and the running process are the witnesses.
async function release(platform, programs, pictures) {
  assert.equal(platform, 'android')
  const phone = phones()[platform]
  mkdirSync(pictures, { recursive: true })
  // The release key is not the debug key, so Android cannot replace the debug package.
  phone.uninstall()
  phone.install(join(programs, 'cube-release'))
  phone.start({ STRESS_CPU_ADAPTER: '1' }, false)
  await pause(10)
  assert(phone.alive(), `the release cube ended: ${phone.details()}`)
  drawnCube(phone, pictures, 'release-start')
  phone.leave()
  await pause(5)
  assert(phone.alive(), `the release cube ended in the background: ${phone.details()}`)
  phone.back()
  await pause(5)
  assert(phone.alive(), `the release cube ended after the return: ${phone.details()}`)
  drawnCube(phone, pictures, 'release-return')
  phone.stop()
}

const [mode, ...args] = process.argv.slice(2)
const modes = { self, draw, window, network, compare, phone, touch, release, appSettings }
assert(modes[mode], 'usage: node test/platforms.mjs self | draw | window | network | phone | touch | release | appSettings | compare')
await modes[mode](...args)
