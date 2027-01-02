// PRD-041: a stream plays as a buffer of the same song does. One Blood app, test/audio-stream/, runs in muted Chromium and
// natively on a silent sound device. It asks for the samples of each voice, and both hosts write them as records. No test
// plays sound. NATIVE=0 or WEB=0 skips a host. ONLY=sound,memory,frames picks the parts.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { loadavg, tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const CLOCK = 10, CLOCK_SECONDS = 20, RATE = 48000, PAIRS = 19
const FORMATS = ['wav', 'ogg', 'mp3', 'flac']
const only = (process.env.ONLY ?? 'sound,memory,frames').split(',')
const root = mkdtempSync(join(tmpdir(), 'audio-stream-'))
const failures = []
const check = (ok, message) => { if (!ok) failures.push(message) }

// ---------- songs ----------

// 16-bit stereo. sample(t, channel) is the value at t seconds.
function wav(path, rate, seconds, sample) {
  const frames = Math.round(rate * seconds), data = Buffer.alloc(44 + frames * 4)
  data.write('RIFF', 0); data.writeUInt32LE(36 + frames * 4, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22); data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 4, 28)
  data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(frames * 4, 40)
  for (let i = 0; i < frames; i++) {
    for (let channel = 0; channel < 2; channel++) data.writeInt16LE(Math.round(sample(i / rate, channel) * 32767), 44 + i * 4 + channel * 2)
  }
  writeFileSync(path, data)
}
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' })
const CODECS = { ogg: ['-c:a', 'libvorbis', '-q:a', '7'], mp3: ['-c:a', 'libmp3lame', '-b:a', '256k'], flac: ['-c:a', 'flac'] }
function encode(source, base) {
  for (const [format, args] of Object.entries(CODECS)) ffmpeg('-i', source, ...args, base + '.' + format)
}
// The second k has 400 + 100 k Hz on the left and twice that on the right, as the buffers of the app.
const tones = (t, channel) => 0.5 * Math.sin(2 * Math.PI * (400 + 100 * Math.floor(t)) * (channel + 1) * (t % 1))
const steady = (t, channel) => 0.5 * Math.sin(2 * Math.PI * 1000 * (channel + 1) * t)
const mode = (folder, seconds) => wav(join(folder, 'mode.wav'), 8000, seconds, () => 0)

function songs(folder) {
  mkdirSync(folder, { recursive: true })
  for (const rate of [44100, 48000]) {
    // s44 and s48.
    const base = join(folder, 's' + Math.floor(rate / 1000))
    wav(base + '.wav', rate, 8, tones)
    encode(base + '.wav', base)
  }
  wav(join(folder, 'tone.wav'), 44100, 2, steady)
  encode(join(folder, 'tone.wav'), join(folder, 'tone'))
  writeFileSync(join(folder, 'broken.ogg'), Buffer.from(Array.from({ length: 300 }, (_, i) => (i * 7919) & 255)))
  mode(folder, 1)
}

// ---------- records ----------

const words = new Uint32Array(1), float = new Float32Array(words.buffer)
const bits = word => { words[0] = word; return float[0] }

function measure(values) {
  let sum = 0, first = null, last = 0, periods = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i] ** 2
    if (i && values[i - 1] < 0 && values[i] >= 0) {
      last = i - values[i] / (values[i] - values[i - 1])
      if (first === null) first = last; else periods++
    }
  }
  return { rms: Math.sqrt(sum / values.length), hz: periods ? periods * RATE / (last - first) : 0 }
}

// Takes the record lines of a host. A group holds the samples that the app asked for in one frame, at the time of the clock.
function records() {
  const out = { groups: [], windows: new Map(), ended: new Map(), status: new Map(), waiting: [] }
  let group
  out.add = line => {
    if (!line.startsWith('record ')) return
    const [, kind, ...payload] = line.split(' ').map(Number)
    if (kind === 6) out.ended.set(payload[1], (out.ended.get(payload[1]) ?? 0) + 1)
    if (kind === 11) {
      const [id, ok, length] = payload
      if (!out.status.has(id)) out.status.set(id, [])
      out.status.get(id).push([ok, bits(length)])
      for (const one of out.waiting) if (one.ready()) one.done()
    }
    if (kind !== 7) return
    const [type, id, channel, , count, ...raw] = payload
    const values = raw.map(bits)
    // A clock request of 32 samples starts a group. One of 64 samples is for the app itself.
    if (type === 2 && id === CLOCK) { if (count === 32) out.groups.push(group = { t: values[count - 1] * CLOCK_SECONDS, voices: new Map() }) }
    else if (count === 16384) out.windows.set(id, values)
    else if (group) {
      const key = type === 1 ? 'listener ' + id : id
      if (!group.voices.has(key)) group.voices.set(key, [])
      group.voices.get(key)[channel] = measure(values)
    }
  }
  // Resolves when record 11 has arrived for this id.
  out.mark = (id, seconds = 120) => new Promise((done, failed) => {
    const timer = setTimeout(() => failed(Error(`no mark ${id} in ${seconds} s`)), seconds * 1000)
    const one = { ready: () => out.status.has(id), done: () => { clearTimeout(timer); done() } }
    if (one.ready()) one.done(); else out.waiting.push(one)
  })
  return out
}

// ---------- what each pair plays ----------

// The place in the 8 s song at the time t, or null for silence. Pair k has the voices 100 + 2 k (buffer) and 101 + 2 k.
const PLACE = [
  ...Array(8).fill(t => t), t => t, t => t,
  t => t < 3 ? t : 1 + (t - 1) % 2,
  t => (6.5 + t) % 8,
  t => 2 * t,
  t => 2.5 + t,
  t => t < 2 ? t : t < 3 ? null : t - 1,
  t => t < 3 ? t : 5.5 + t - 3,
  t => t < 1.5 ? null : t - 1.5,
  t => t < 2.5 ? t : null,
  t => t < 2 ? t : 2 + (t - 2) * 1.5,
]
const NAMES = ['s44.wav', 's44.ogg', 's44.mp3', 's44.flac', 's48.wav', 's48.ogg', 's48.mp3', 's48.flac', 'gain 0.5', 'matrix',
  'loop of 1 s to 3 s', 'loop from 6.5 s', 'rate 2', 'offset 2.5 s', 'pause and resume', 'stop and play at 5.5 s', 'delay 1.5 s',
  'duration 2.5 s', 'rate 1.5 from 2 s']

function expected(k, t) {
  const place = PLACE[k](t)
  if (place === null || place >= 8) return null
  const hz = 400 + 100 * Math.floor(place), rate = k === 12 ? 2 : k === 18 && t >= 2 ? 1.5 : 1
  const left = hz * rate, right = 2 * hz * rate
  return { hz: k === 9 ? [right, left] : [left, right], rms: (k === 8 ? 0.25 : 0.5) / Math.SQRT2 }
}

// Every group far from a change of tone must hold the expected tone. The action of the app comes with a frame, so a sound
// may be 80 ms early or late. An <audio> element of a browser is less exact: on this desktop it started 40 to 150 ms after
// a buffer, and a loop wrap had up to 17 ms of silence. There a stream may be 200 ms late.
function checkPairs(host, out, pairs) {
  for (const k of pairs) {
    for (const [side, voice] of [['buffer', 100 + 2 * k], ['stream', 101 + 2 * k]]) {
      const wrong = []
      let seen = 0
      for (const group of out.groups) {
        const { t } = group, found = group.voices.get(voice)
        if (t < 0.15 || t > 8.4 || !found) continue
        // A new speed glides in with a time constant of 10 ms, on both hosts. The tone is within 1.2% after 33 ms, and then the
        // 11 ms of samples must be past it.
        const glide = k === 18 ? 0.045 : 0
        const [from, to] = [(host !== 'native' && side === 'stream' ? t - 0.2 : t - 0.08) - glide, t + 0.08]
        const want = expected(k, from)
        if (JSON.stringify(want) !== JSON.stringify(expected(k, to))) continue
        seen++
        const right = want === null ? found.every(one => one.rms < 0.01) : found.every((one, i) =>
          Math.abs(one.hz - want.hz[i]) <= want.hz[i] * 0.012 && Math.abs(one.rms - want.rms) <= 0.03)
        if (!right) wrong.push(`${t.toFixed(2)} s ${found.map(one => one.hz.toFixed(0) + '/' + one.rms.toFixed(2)).join(' ')}` +
          ` for ${want ? want.hz.join(' ') : 'silence'}`)
      }
      check(seen >= 20, `${host}, ${NAMES[k]}, ${side}: only ${seen} groups`)
      check(!wrong.length, `${host}, ${NAMES[k]}, ${side}: ${wrong.length} of ${seen} wrong: ${wrong.slice(0, 4).join('; ')}`)
    }
  }
}

function checkSound(host, out) {
  assert(out.groups.length > 40, `${host}: ${out.groups.length} groups`)
  checkPairs(host, out, [...Array(PAIRS).keys()])
  for (let k = 0; k < PAIRS; k++) {
    const ends = [100 + 2 * k, 101 + 2 * k].map(voice => out.ended.get(voice) ?? 0)
    check(ends[0] === ends[1], `${host}, ${NAMES[k]}: the buffer ended ${ends[0]} times and the stream ${ends[1]}`)
  }
  check(out.ended.get(135) === 1, `${host}: the stream with a duration reports no end`)
  // One record 11 for each stream.
  for (let i = 0; i < 12; i++) {
    const found = out.status.get(200 + i) ?? [], length = i < 8 ? 8 : 2
    check(found.length === 1 && found[0][0] === 1 && Math.abs(found[0][1] - length) < 0.06,
      `${host}: stream ${200 + i} gave ${JSON.stringify(found)}, not one length of ${length} s`)
  }
  for (const [id, what] of [[300, 'a missing file'], [301, 'a broken file'], [302, 'a path outside the assets']]) {
    const found = out.status.get(id) ?? []
    check(found.length === 1 && found[0][0] === 0, `${host}: ${what} gave ${JSON.stringify(found)}, not one error`)
  }
  for (const [voice, what] of [[31, 'a destroyed stream'], ['listener 5', 'a destroyed voice']]) {
    const loud = out.groups.filter(group => group.voices.get(voice)?.some(one => one.rms > 0.001))
    check(!loud.length, `${host}: ${what} still sounds at ${loud[0]?.t.toFixed(2)} s`)
  }
  check(!out.ended.get(31), `${host}: a destroyed stream reports an end`)
  // The longest silence around the wrap of the 2 s loop.
  for (const [j, format] of FORMATS.entries()) {
    const gaps = [60 + 2 * j, 61 + 2 * j].map(voice => {
      const window = out.windows.get(voice)
      if (!window || measure(window).rms < 0.2) return console.log(`${host}: voice ${voice} window ${window ? 'rms ' + measure(window).rms : 'missing'}`) ?? null
      let longest = 0, run = 0
      for (const value of window) longest = Math.max(longest, run = Math.abs(value) < 0.01 ? run + 1 : 0)
      return longest
    })
    check(gaps[0] !== null && gaps[1] !== null, `${host}: no samples of the ${format} loop`)
    console.log(`${host}: ${format} loop, longest silence: buffer ${gaps[0]} samples, stream ${gaps[1]} samples ` +
      `(${(gaps[1] / RATE * 1000).toFixed(2)} ms)`)
    // A browser promises no loop without a gap, so its number is only a measurement.
    if (host === 'native') check(gaps[1] <= 2, `${host}: the ${format} stream loop has a gap of ${gaps[1]} samples`)
  }
}

// ---------- native ----------

const build = (() => {
  let made
  return () => {
    // HOST=<program> tests a host that is already built.
    if (process.env.HOST) return resolve(process.env.HOST)
    if (made) return made
    const app = join(root, 'app')
    cpSync('test/audio-stream', app, { recursive: true })
    execFileSync('tools/native/build', [app, join(root, 'native')], { stdio: 'inherit', timeout: 600000 })
    return made = join(root, 'native', 'threeblood-host')
  }
})()

// Runs the app on an assets folder. ALSA finds no device, so the sound library renders on its silent output.
async function native(assets, env, use) {
  const out = records()
  const child = spawn(build(), [assets], { env: { ...process.env, ALSA_CONFIG_PATH: '/dev/null', STRESS_RECORDS: '1', ...env }, stdio: ['ignore', 'ignore', 'pipe'] })
  let other = ''
  createInterface({ input: child.stderr }).on('line', line => {
    if (line.startsWith('record ')) out.add(line); else other += line + '\n'
  })
  const died = once(child, 'exit').then(([code, signal]) => { throw Error(`the host ended with ${code ?? signal}: ${other.slice(-3000)}`) })
  died.catch(() => {})
  try {
    await Promise.race([use(out, child.pid), died])
    assert.doesNotMatch(other, /panick|validation error|Invalid GPU/i)
  } catch (error) {
    console.error(other.slice(-3000))
    throw error
  } finally { child.kill() }
  return out
}

// The songs that the process holds open.
function open(pid, assets) {
  return readdirSync(`/proc/${pid}/fd`).flatMap(name => {
    try { const path = readlinkSync(`/proc/${pid}/fd/${name}`); return path.startsWith(assets) ? [path.slice(assets.length + 1)] : [] } catch { return [] }
  })
}
const memory = pid => +readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1] / 1024
const pause = seconds => new Promise(done => setTimeout(done, seconds * 1000))

// ---------- browser ----------

const TYPES = { wasm: 'application/wasm', html: 'text/html', json: 'application/json', js: 'text/javascript', wav: 'audio/wav', ogg: 'audio/ogg', mp3: 'audio/mpeg', flac: 'audio/flac' }

// The packed app, with byte ranges, which an <audio> element needs to seek. audio.js is wrapped to write each record.
function serve(dist, seconds) {
  const wrapper = `import { audio as real } from './audio-real.js'
export const audio = push => real((kind, payload) => { console.log(['record', kind, ...payload].join(' ')); push(kind, payload) })`
  return createServer((req, res) => {
    const url = req.url.split('?')[0], file = resolve(dist, '.' + url)
    if (url === '/audio.js') return res.writeHead(200, { 'Content-Type': TYPES.js }).end(wrapper)
    let data
    try {
      if (!file.startsWith(resolve(dist) + sep)) throw Error('outside')
      data = readFileSync(url === '/assets/mode.wav' && seconds ? join(root, `mode${seconds}`, 'mode.wav') : file)
    } catch { return res.writeHead(404).end() }
    const head = { 'Content-Type': TYPES[file.split('.').pop()] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes' }
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
    if (!range) return res.writeHead(200, { ...head, 'Content-Length': data.length }).end(data)
    const from = +range[1], to = range[2] ? +range[2] : data.length - 1
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${from}-${to}/${data.length}`, 'Content-Length': to - from + 1 }).end(data.subarray(from, to + 1))
  })
}

async function web(dist, { seconds, args = [] }, use) {
  const out = records(), server = serve(dist, seconds).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio', ...args] })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      const text = message.text()
      if (text.startsWith('record ')) out.add(text)
      else if (message.type() === 'error' || message.type() === 'warning') console.log('browser:', text.slice(0, 300))
    })
    await page.goto('http://127.0.0.1:' + server.address().port + '/index.html')
    await use(out, page)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.close()
  }
  return out
}

// ---------- the parts ----------

// A part that stops does not stop the others.
const part = async run => {
  try { await run() } catch (error) {
    console.error(error)
    failures.push(error.message.slice(0, 500))
  }
}

try {
  const assets = join(root, 'app', 'assets')
  cpSync('test/audio-stream', join(root, 'app'), { recursive: true })
  songs(assets)

  if (only.includes('sound') && process.env.WEB !== '0') await part(async () => {
    const packed = join(root, 'web')
    mkdirSync(packed)
    execFileSync(resolve('tools/web/build'), [join(root, 'app')], { cwd: packed, stdio: 'inherit' })
    const dist = join(packed, 'dist')
    copyFileSync(join(dist, 'audio.js'), join(dist, 'audio-real.js'))
    const out = await web(dist, { args: ['--autoplay-policy=no-user-gesture-required'] }, out => out.mark(1000003, 60))
    checkSound('browser', out)

    // Under the default autoplay policy, a stream waits for a gesture and then starts at its start, as a buffer does.
    mkdirSync(join(root, 'mode4'))
    mode(join(root, 'mode4'), 4)
    await web(dist, { seconds: 4 }, async (out, page) => {
      // A busy desktop starts the page late.
      for (let i = 0; i < 60 && !out.groups.length; i++) await pause(0.5)
      await pause(4)
      const before = out.groups.length
      check(before > 5 && out.groups.every(group => group.t === 0), `browser: ${before} groups before the gesture, and the clock moves`)
      await page.mouse.click(20, 20)
      await pause(5)
      checkPairs('browser after a gesture', out, [0])
    })
    console.log('browser: done')
  })

  if (only.includes('sound') && process.env.NATIVE !== '0') await part(async () => {
    const out = await native(assets, {}, async (out, pid) => {
      await out.mark(1000001)
      const held = open(pid, assets)
      check(held.length >= 4, `native: ${held.length} songs open while they play`)
      await out.mark(1000003)
      const left = open(pid, assets)
      check(!left.length, `native: still open after the voices went: ${left.join(' ')}`)
    })
    checkSound('native', out)
    console.log('native: done')
  })

  if (only.includes('memory') && process.env.NATIVE !== '0') await part(async () => {
    const added = []
    for (const minutes of [2, 30]) {
      const folder = join(root, 'long' + minutes)
      mkdirSync(folder)
      mode(folder, 2)
      ffmpeg('-f', 'lavfi', '-i', `anoisesrc=d=${minutes * 60}:r=48000:a=0.3:s=7`, '-ac', '2', '-c:a', 'libvorbis', '-q:a', '3', join(folder, 'long.ogg'))
      let before, after
      const out = await native(folder, {}, async (out, pid) => {
        await out.mark(1000001)
        await pause(0.5)
        before = memory(pid)
        await out.mark(1000002)
        after = memory(pid)
      })
      const loud = out.status.get(200)
      check(loud?.length === 1 && Math.abs(loud[0][1] - minutes * 60) < 0.1, `native: the ${minutes} min song gave ${JSON.stringify(loud)}`)
      added.push(after - before)
      console.log(`native: the ${minutes} min song adds ${(after - before).toFixed(2)} MB after 30 s (${before.toFixed(1)} to ${after.toFixed(1)} MB), load ${loadavg()[0].toFixed(1)}`)
    }
    check(added[1] <= 8, `the 30 min song adds ${added[1].toFixed(2)} MB, over 8`)
    check(added[1] - added[0] <= 1, `the 30 min song adds ${(added[1] - added[0]).toFixed(2)} MB more than the 2 min song, over 1`)
  })

  if (only.includes('frames') && process.env.NATIVE !== '0') await part(async () => {
    mkdirSync(join(root, 'frames'))
    mode(join(root, 'frames'), 3)
    copyFileSync(join(assets, 's48.ogg'), join(root, 'frames', 's48.ogg'))
    const out = await native(join(root, 'frames'), { STRESS_UNCAPPED: '1' }, out => out.mark(1000002))
    const ms = [...out.status.keys()].filter(id => id >= 10000000).sort((a, b) => a - b).map(id => id % 10000000 / 1000)
    assert.equal(ms.length, 24, `native: ${ms.length} groups of frames`)
    const starts = ms.filter((_, i) => i % 2 === 0), quiet = ms.filter((_, i) => i % 2)
    const median = list => { const sorted = [...list].sort((a, b) => a - b); return (sorted[5] + sorted[6]) / 2 }
    const list = values => values.map(one => one.toFixed(3)).join(' ')
    console.log(`native: longest of 3 frames after each of 12 stream starts, ms: ${list(starts)}\n` +
      `native: the same half way between the starts, ms: ${list(quiet)}\n` +
      `native: median ${median(starts).toFixed(3)} and ${median(quiet).toFixed(3)} ms, highest ${Math.max(...starts).toFixed(3)} and ` +
      `${Math.max(...quiet).toFixed(3)} ms; load ${loadavg()[0].toFixed(1)}`)
    for (const [name, of] of [['median', median], ['highest', values => Math.max(...values)]]) {
      const longer = of(starts) - of(quiet)
      check(longer <= 2, `a stream start makes a frame ${longer.toFixed(3)} ms longer (${name} of 12)`)
    }
  })

  for (const failure of failures) console.log('FAIL', failure)
  assert.equal(failures.length, 0, `${failures.length} checks fail`)
  console.log('audio streams match buffers')
} finally {
  rmSync(root, { recursive: true, force: true })
}
