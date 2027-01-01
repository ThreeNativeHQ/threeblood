// PRD-040: the native host reads and decodes files beside its frames. The app of test/background-decode/ draws a cube and
// loads large and many pictures. Run it on a display: a desktop goes through hidden-display.
//   node test/background-decode.mjs            the longest frame of each load (AC-1), and order, bytes and errors (AC-2)
//   BENCH=1 node test/background-decode.mjs    the time of the 20 files against BASE (default main), three pairs (AC-3)
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { encodePng } from './png.mjs'

const root = mkdtempSync(join(tmpdir(), 'background-decode-'))

function picture(side, seed) {
  const rgba = Buffer.alloc(side * side * 4)
  let noise = seed + 1
  for (let y = 0, at = 0; y < side; y++) for (let x = 0; x < side; x++, at += 4) {
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0
    rgba[at] = (x + seed * 11) & 255
    rgba[at + 1] = (y + (noise >>> 29)) & 255
    rgba[at + 2] = (x ^ y) & 255
    rgba[at + 3] = 255
  }
  return { width: side, height: side, rgba }
}

// FNV-1a, as the app computes it.
function fnv(bytes) {
  let hash = 2166136261
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 16777619)
  return hash >>> 0
}

function writeAssets(folder) {
  mkdirSync(folder, { recursive: true })
  const expected = {}
  const big = picture(4096, 99)
  encodePng(join(folder, 'big.png'), big)
  expected.orderpng = fnv(big.rgba)
  const rgb = Buffer.alloc(4096 * 4096 * 3)
  for (let i = 0; i < 4096 * 4096; i++) big.rgba.copy(rgb, i * 3, i * 4, i * 4 + 3)
  writeFileSync(join(folder, 'big.ppm'), Buffer.concat([Buffer.from('P6\n4096 4096\n255\n'), rgb]))
  execFileSync('cjpeg', ['-quality', '90', '-outfile', join(folder, 'big.jpg'), join(folder, 'big.ppm')])
  rmSync(join(folder, 'big.ppm'))
  for (let i = 0; i < 20; i++) {
    const one = picture(1024, i)
    encodePng(join(folder, `${i}.png`), one)
    expected['hash' + i] = fnv(one.rgba)
  }
  writeFileSync(join(folder, 'broken.png'), Buffer.from('\x89PNG\r\n\x1a\nnot a picture', 'latin1'))
  const data = picture(256, 5).rgba
  writeFileSync(join(folder, 'data.bin'), data)
  expected.data = fnv(data)
  return expected
}

function build(engine, app, out) {
  execFileSync(join(engine, 'tools/native/build'), [app, out], { stdio: 'inherit', timeout: 900000 })
  return join(out, 'threeblood-host')
}

// Runs the host until the app reports, and gives the report and the log.
function run(program) {
  return new Promise((done, fail) => {
    const host = spawn(program, [], { env: { ...process.env, STRESS_MODE: '', STRESS_RECORDS: '1', STRESS_UNCAPPED: '1', WAYLAND_DISPLAY: '' }, stdio: ['ignore', 'ignore', 'pipe'] })
    let log = ''
    const timer = setTimeout(() => host.kill('SIGKILL'), 120000)
    host.stderr.on('data', data => {
      log += data
      if (/not bd .*\n/.test(log)) host.kill()
    })
    host.on('close', code => {
      clearTimeout(timer)
      const found = log.match(/not bd (.*)\n/)
      if (!found) return fail(new Error(`no report, exit ${code}: ${log.slice(-3000)}`))
      done({ values: Object.fromEntries(found[1].split(' ').map(one => one.split('=')).map(([name, value]) => [name, Number(value)])), log })
    })
  })
}

// The asset records of the log, in the order that the app got them: [kind, ticket, error text].
function records(log) {
  return [...log.matchAll(/^record (3[2-5]) (.*)$/gm)].map(([, kind, rest]) => {
    const [ticket, length, ...words] = rest.split(' ').map(Number)
    const text = kind === '33' || kind === '35' ? Buffer.from(Uint32Array.from(words).buffer).toString('utf8', 0, length) : ''
    return { kind: Number(kind), ticket, text }
  })
}

try {
  const app = join(root, 'app')
  cpSync('test/background-decode', app, { recursive: true })
  const expected = writeAssets(join(app, 'assets'))
  const program = build(resolve('.'), app, join(root, 'new'))
  if (process.env.BENCH) {
    const base = join(root, 'base')
    mkdirSync(base)
    execFileSync('sh', ['-c', `git archive ${process.env.BASE ?? 'main'} | tar -x -C "$1"`, 'sh', base])
    for (const name of ['.tools', 'node_modules']) symlinkSync(resolve(name), join(base, name))
    const old = build(base, app, join(root, 'old'))
    const times = { old: [], new: [] }
    for (let pair = 0; pair < 3; pair++) for (const [name, one] of [['old', old], ['new', program]]) {
      const { values } = await run(one)
      times[name].push(values.filesms)
      console.log(`pair ${pair + 1} ${name}: 20 files in ${values.filesms.toFixed(1)} ms, longest frame ${values.files.toFixed(1)} ms, load ${loadavg()[0].toFixed(1)}`)
    }
    const median = list => [...list].sort((a, b) => a - b)[1]
    const share = median(times.new) / median(times.old)
    console.log(`median: ${median(times.new).toFixed(1)} ms of ${median(times.old).toFixed(1)} ms, ${(share * 100).toFixed(1)}%`)
    assert(share <= 0.7, 'the 20 files take more than 70% of the base time')
  } else {
    const { values, log } = await run(program)
    const show = name => values[name].toFixed(1) + ' ms'
    console.log(`longest frame: idle ${show('idle')}, PNG ${show('png')}, JPG ${show('jpg')}, 20 files ${show('files')}; 20 files in ${show('filesms')}; load ${loadavg()[0].toFixed(1)}`)
    console.log(`JPG hash ${values.jpghash}`)
    // AC-2 first: a wrong picture matters before a slow one.
    for (const [name, hash] of Object.entries(expected)) assert.equal(values[name], hash, 'the bytes of ' + name)
    const found = records(log)
    const tickets = found.map(one => one.ticket)
    assert.deepEqual(tickets, [...tickets].sort((a, b) => a - b), 'the records come in the order of the requests')
    assert.equal(new Set(tickets).size, tickets.length, 'one record for each request')
    assert.deepEqual(found.map(one => one.kind), [...Array(22).fill(32), 32, 33, 33, 32, 34, 33], 'the kinds of the records')
    const errors = found.filter(one => one.kind === 33).map(one => one.text)
    assert.match(errors[0], /missing\.png/)
    assert.match(errors[1], /broken\.png/)
    assert.equal(errors[2], 'Stopped')
    console.log('order, bytes and the three errors are as expected')
    for (const name of ['png', 'jpg', 'files']) assert(values[name] <= values.idle + 4, `the longest frame with ${name} is ${show(name)}, without a load ${show('idle')}`)
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
