// Exercise the Blood command stream with a synthetic mono input. Both hosts are isolated from real devices.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'capture-'))
let browser, server
try {
  const wav = Buffer.alloc(44 + 96000)
  wav.write('RIFF')
  wav.write('WAVEfmt ', 8)
  wav.write('data', 36)
  for (const [at, value] of [[4, wav.length - 8], [16, 16], [24, 48000], [28, 96000], [40, 96000]]) wav.writeUInt32LE(value, at)
  for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) wav.writeUInt16LE(value, at)
  const raw = new Float32Array(48000)
  for (let i = 0; i < raw.length; i++) {
    raw[i] = Math.sin(i * 2 * Math.PI * 440 / 48000) / 2
    wav.writeInt16LE(raw[i] * 32767, 44 + 2 * i)
  }
  writeFileSync(join(root, 'tone.wav'), wav)
  writeFileSync(join(root, 'tone.raw'), raw)
  writeFileSync(join(root, 'alsa.conf'), `pcm.null { type null }
pcm.plug { @args [ SLAVE ] @args.SLAVE { type string } type plug slave.pcm $SLAVE }
pcm.default { type file slave.pcm "null" file "/dev/null" infile "${root}/tone.raw" format raw }`)
  execFileSync('tools/runtime/build', ['test/sound', 'sound_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(join(root, 'app.wasm')))
  e.__wasm_call_ctors()
  const out = e.blood_alloc(64, 16)
  const commands = [100, 101, 102].map(number => {
    e.scenario(number)
    assert.equal(e.flush(out, 16), 16)
    const header = new Uint32Array(e.memory.buffer, out, 16)
    const [head, ...args] = new Uint32Array(e.memory.buffer, header[10], header[12])
    assert.equal(head >>> 8, header[12])
    return [head & 255, ...args]
  })
  assert.deepEqual(commands, [[85], [86, 42, 48000, 0], [87, 42]])
  if (process.env.NATIVE !== '0') {
    execFileSync('cargo', ['test', '--manifest-path', 'host/native/Cargo.toml', 'capture_tone', '--', '--ignored'], {
      stdio: 'inherit', env: { ...process.env, ALSA_CONFIG_PATH: join(root, 'alsa.conf') }
    })
  }
  if (process.env.WEB !== '0') {
    server = createServer((req, res) => {
      if (['/audio.js', '/microphone.js'].includes(req.url)) {
        res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(readFileSync('host/web/gpu' + req.url))
      } else res.end('<!doctype html>')
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    browser = await chromium.launch({ args: ['--mute-audio', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--use-file-for-fake-audio-capture=' + join(root, 'tone.wav'), '--autoplay-policy=no-user-gesture-required'] })
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:' + server.address().port)
    const result = await page.evaluate(async commands => {
      const { audio } = await import('/audio.js')
      const records = [], tracks = []
      const host = audio((kind, data) => records.push([kind, ...data]))
      const run = i => host.run(commands[i][0], Uint32Array.from(commands[i]), null, 1)
      const media = navigator.mediaDevices
      const get = media.getUserMedia.bind(media)
      let requests = 0
      media.getUserMedia = async options => {
        requests++
        const stream = await get(options)
        tracks.push(...stream.getTracks())
        return stream
      }
      async function until(check) {
        for (let i = 0; i < 500; i++) {
          if (check()) return
          await new Promise(resolve => setTimeout(resolve, 10))
        }
        throw Error('timed out ' + JSON.stringify(records.slice(0, 3)))
      }
      run(0)
      await until(() => records.at(-1)?.length === 1)
      if (requests) throw Error('list requested permission')
      run(1)
      await until(() => records.some(([kind,, offset]) => kind === 10 && offset >= 24000))
      run(2)
      run(1)
      run(2)
      await until(() => tracks.length === 2 && tracks.every(track => track.readyState === 'ended'))
      media.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError') }
      run(1)
      await until(() => records.at(-1)?.[2] === 3)
      return records
    }, commands)
    assert.deepEqual(result[0].slice(0, 3), [8, 0, 0])
    assert.deepEqual(result.filter(([k]) => k === 9), [1, 2, 2, 3].map(event => [9, 42, event, 48000]))
    const samples = []
    for (const [kind, id, low, high, ...data] of result) {
      if (kind !== 10) continue
      assert.deepEqual([id, low, high], [42, samples.length, 0])
      samples.push(...new Float32Array(Uint32Array.from(data).buffer))
    }
    // Ignore isolated discontinuities when Chromium adjusts the capture clock.
    const crossings = samples.flatMap((s, i) => s > 0 && samples[i - 1] <= 0 ? [i] : [])
    const periods = crossings.slice(1).map((at, i) => at - crossings[i])
    const matched = periods.filter(n => Math.abs(n - 48000 / 440) <= 2).length
    assert(matched > 140 && matched > periods.length * 0.8, `${matched}/${periods.length} periods at 440 Hz`)
    console.log('Chromium capture, 440 Hz, offsets, stop, late grant and denial passed')
  }
} finally {
  await browser?.close()
  server?.close()
  rmSync(root, { recursive: true, force: true })
}
