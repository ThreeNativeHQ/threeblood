// PRD-024: the audio calls in the rendered samples of both hosts. The browser renders each scenario of
// test/sound/main.blood in an OfflineAudioContext. The same command words then go to host/native/sound/src/audio.rs, which
// renders on a silent output. No test plays sound. NATIVE=0 or WEB=0 skips a host.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

// The steady left and right value of each scenario. A browser-only one reads a value at a known time.
const SCENARIOS = [
  ['a mono clip', 0.5, 0.5],
  ['a mono clip with the matrix of panStereo -1', 1, 0],
  ['interleaved channels in two commands', 0.8, 0.2],
  ['a matrix that swaps the channels', 0.2, 0.8],
  ['a matrix with four gains, set twice', 0.425, 0.4],
  ['a delay with feedback', 3, 3],
  ['a delay with new values', 1.5, 1.5],
  ['a wave shaper', 0.125, 0.125],
  ['a wave shaper on the listener', 0.125, 0.125],
  ['a convolver with an impulse at another rate', 0.75, 0.75],
  ['a chorus', 1.25, 1.25],
  // At 0.5 s the sine of 90 degrees is -1, so the tap reads 15 ms back: (24000 - 720) / 48000.
  ['the sine of a chorus', 0.485, 0.485, { nativeToo: false }],
  ['samples of a voice and of the output', 0.8, 0.2],
]

const root = mkdtempSync(join(tmpdir(), 'sound-'))
let server, browser
try {
  execFileSync('tools/runtime/build', ['test/sound', 'sound_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  const files = { '/app.wasm': [join(root, 'app.wasm'), 'application/wasm'], '/audio.js': [resolve('host/web/gpu/audio.js'), 'text/javascript'] }
  server = createServer((req, res) => {
    const file = files[req.url]
    if (!file) return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html>')
    res.writeHead(200, { 'Content-Type': file[1] }).end(readFileSync(file[0]))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  browser = await chromium.launch({ args: ['--mute-audio'] })
  let words = ''
  const failures = []
  for (const [number, [name, left, right, { nativeToo = true } = {}]] of SCENARIOS.entries()) {
    const page = await browser.newPage()
    page.on('pageerror', error => failures.push(name + ': ' + error.message))
    await page.goto('http://127.0.0.1:' + server.address().port + '/')
    const { commands, values, records } = await page.evaluate(render, number)
    if (nativeToo) {
      words += `S ${number} ${left} ${right}\n` + commands.map(command => 'C ' + command.join(' ') + '\n').join('')
      words += records.map(record => 'R ' + record.join(' ') + '\n').join('')
    }
    if (number === 12) checkOutput(records)
    await page.close()
    if (process.env.WEB === '0') continue
    if (Math.abs(values[0] - left) > 0.002 || Math.abs(values[1] - right) > 0.002) {
      failures.push(`browser, ${name}: left ${values[0]} right ${values[1]}, expected ${left} ${right}`)
    } else console.log(`browser: ${name}: ${values[0].toFixed(3)} ${values[1].toFixed(3)}`)
  }
  assert.deepEqual(failures, [])
  if (process.env.NATIVE !== '0') {
    const list = join(root, 'words.txt')
    writeFileSync(list, words)
    execFileSync('cargo', ['test', '--release', '--manifest-path', 'host/native/sound/Cargo.toml', 'sound_scenarios', '--', '--nocapture'],
      { stdio: 'inherit', env: { ...process.env, SOUND_WORDS: list } })
  }
} finally {
  await browser?.close()
  server?.close()
  rmSync(root, { recursive: true, force: true })
}

// The records 7 of the last scenario: kind, id, channel, domain, count, values.
function checkOutput(records) {
  const found = records.map(([kind, id, channel, domain, count, ...bits]) =>
    ({ key: [kind, id, channel, domain].join(), values: [...new Float32Array(Uint32Array.from(bits).buffer)], count }))
  const values = key => found.find(record => record.key === key)?.values
  for (const [key, count, value] of [['2,20,0,0', 64, 0.8], ['2,20,1,0', 64, 0.2], ['1,10,1,0', 16, 0.2]]) {
    assert.equal(values(key)?.length, count, 'count of ' + key)
    assert(values(key).every(sample => Math.abs(sample - value) < 0.002), `samples of ${key}: ${values(key).slice(0, 4)}`)
  }
  const spectrum = values('2,20,0,1')
  assert.equal(spectrum?.length, 64, 'bins of the spectrum')
  assert(spectrum[0] > -20 && spectrum[20] < -60, `a constant has its energy at 0 Hz: ${spectrum[0]} ${spectrum[20]}`)
  console.log('browser: output samples and spectrum')
}

// Runs in the page. The command words of a scenario, its output records and its rendered left and right value.
async function render(number) {
  let context
  globalThis.AudioContext = class extends OfflineAudioContext {
    constructor() {
      super(2, 48000, 48000)
      context = this
    }
  }
  const { audio } = await import('/audio.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  e.scenario(number)
  const out = e.blood_alloc(64, 16)
  if (e.flush(out, 16) !== 16) throw Error('no frame')
  const header = new Uint32Array(e.memory.buffer, out, 16)
  const all = new Uint32Array(e.memory.buffer), floats = new Float32Array(e.memory.buffer)
  const commands = [], records = []
  const host = audio((kind, payload) => { if (kind === 7) records.push([...payload]) })
  for (let at = header[10] >>> 2, end = at + header[12]; at < end;) {
    const code = all[at] & 255, next = at + (all[at] >>> 8)
    if (next <= at) throw Error('bad command ' + code)
    commands.push([code, ...all.subarray(at + 1, next)])
    host.run(code, all, floats, at + 1)
    at = next
  }
  const buffer = await context.startRendering()
  host.sample()
  return { commands, records, values: [0, 1].map(channel => buffer.getChannelData(channel)[24000]) }
}
