// PRD-045: AVIF pictures in native apps, with the decoder of vendor/blood-3d-formats/avif.
//   node test/avif.mjs            the decoder against avifdec (AC-2) and damaged files (AC-5), without a display
//   node test/avif.mjs picture    a glTF model with AVIF textures in the native host and in Chromium (AC-1), with a GPU and a display
//   node test/avif.mjs build <folder>, then picture <folder>: the two builds of the picture test alone, then the test without them
// test/avif/make.sh made the files of test/avif/assets.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { decodePng } from './png.mjs'

const root = mkdtempSync(join(tmpdir(), 'avif-'))
const blood = resolve(process.env.BLOOD ?? '.tools/blood')
const assets = 'test/avif/assets'
const files = readdirSync(assets).filter(name => name.endsWith('.avif')).sort()
assert.equal(files.length, 8, 'the test files')

function buildDecoder() {
  const work = join(root, 'cli-work')
  mkdirSync(join(work, 'vendor'), { recursive: true })
  cpSync('.tools/blood-c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/std', join(work, 'std'), { recursive: true })
  cpSync('vendor/blood-3d-formats/avif', join(work, 'vendor/avif'), { recursive: true })
  cpSync('test/avif/cli', join(work, 'cli'), { recursive: true })
  writeFileSync(join(work, 'workspace.blood'), 'Workspace { members: ["std", "cli", "vendor/**"] }\n')
  const program = join(root, 'avifcli')
  execFileSync(blood, ['build', '--release', 'cli', '-o', program], { cwd: work, stdio: 'inherit', timeout: 600000 })
  return program
}

// One line for each file: "<path> ok <width> <height>" or "<path> error <why>". A crash or a hang fails here.
function decode(program, paths, extra = []) {
  const run = spawnSync(program, [...extra, ...paths], { encoding: 'utf8', timeout: 300000, maxBuffer: 1 << 26 })
  const lines = (run.stdout ?? '').split('\n').filter(Boolean)
  assert.equal(run.status, 0, `the decoder ended with ${run.status ?? run.signal} after ${lines.length} of ${paths.length} files, at ${paths[lines.length]}: ${run.stderr}`)
  assert.equal(lines.length, paths.length, 'one line for each file')
  return lines.map(line => {
    const [, path, state, rest] = line.match(/^(\S+) (ok|error) (.*)$/)
    return { path, ok: state === 'ok', text: rest }
  })
}

// ---------- AC-2: the pixels of a reference decoder ----------
function pixels(program) {
  const folder = join(root, 'pixels')
  cpSync(assets, folder, { recursive: true })
  const results = decode(program, files.map(name => join(folder, name)))
  for (const [i, name] of files.entries()) {
    assert(results[i].ok, name + ': ' + results[i].text)
    const png = join(folder, name + '.png')
    execFileSync('avifdec', ['-d', '8', join(folder, name), png], { stdio: 'ignore' })
    const reference = decodePng(png)
    assert.equal(results[i].text, `${reference.width} ${reference.height}`, name + ': the size')
    const ours = readFileSync(join(folder, name + '.rgba'))
    assert.equal(ours.length, reference.rgba.length)
    let largest = 0, sum = 0, over = 0
    for (let at = 0; at < ours.length; at += 4) {
      let worst = 0
      for (let c = 0; c < 4; c++) { const d = Math.abs(ours[at + c] - reference.rgba[at + c]); sum += d; worst = Math.max(worst, d) }
      largest = Math.max(largest, worst)
      if (worst > 2) over++
    }
    const mean = sum / ours.length
    console.log(`${name}: ${reference.width}x${reference.height}, largest difference to avifdec ${largest}, mean ${mean.toFixed(4)}, ${over} pixels over 2`)
    // Conversion to RGB differs between decoders: rounding, and the upsampling of 4:2:0.
    assert(largest <= 8 && mean <= 0.6 && over <= ours.length / 4 / 200, name + ': the pixels differ from avifdec')
  }
  // The AV1 planes before any conversion must be equal. The grid and the turned picture are left out: avifdec turns and joins them.
  const flat = files.filter(name => name !== 'grid.avif' && name !== 'turned.avif')
  for (const result of decode(program, flat.map(name => join(folder, name)), ['--planes'])) assert(result.ok, result.path + ': ' + result.text)
  for (const name of flat) {
    const y4m = join(folder, name + '.y4m')
    execFileSync('avifdec', [join(folder, name), y4m], { stdio: 'ignore' })
    const bytes = readFileSync(y4m)
    const start = bytes.indexOf('\n', bytes.indexOf('FRAME')) + 1
    const planes = readFileSync(join(folder, name + '.yuv'))
    assert(planes.length > 0 && planes.equals(bytes.subarray(start, start + planes.length)), name + ': the planes differ from avifdec')
  }
  console.log(`the AV1 planes of ${flat.length} files equal those of avifdec`)
}

// ---------- AC-5: cut, damaged and oversized files ----------
function damaged(program) {
  const folder = join(root, 'damaged')
  mkdirSync(folder)
  let seed = 1
  const random = below => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % below }
  const cases = []
  const add = (kind, bytes) => {
    const path = join(folder, cases.length + '.avif')
    writeFileSync(path, bytes)
    cases.push({ kind, path })
  }
  for (const name of files) {
    const file = readFileSync(join(assets, name))
    for (let length = 0; length < file.length; length += length < 320 ? 1 : 7) add('cut', file.subarray(0, length))
    // Each byte of the container, set to the two ends of its range.
    for (let at = 0; at < Math.min(file.length, 420); at++) for (const value of [0, 255]) {
      if (file[at] === value) continue
      const copy = Buffer.from(file)
      copy[at] = value
      add('byte', copy)
    }
    for (let i = 0; i < 600; i++) {
      const copy = Buffer.from(file)
      for (let k = 1 + random(8); k > 0; k--) copy[random(copy.length)] ^= 1 + random(255)
      add('flip', copy)
    }
    // A picture that says it has too many pixels, in its property "ispe".
    for (const [width, height] of [[0xffffffff, 0xffffffff], [65536, 65536], [20000, 20000], [65537, 1], [0, 45], [16384, 16384]]) {
      const copy = Buffer.from(file)
      for (let at = copy.indexOf('ispe'); at >= 0; at = copy.indexOf('ispe', at + 4)) {
        copy.writeUInt32BE(width, at + 8)
        copy.writeUInt32BE(height, at + 12)
      }
      add('size', copy)
    }
  }
  const results = []
  for (let from = 0; from < cases.length; from += 500) results.push(...decode(program, cases.slice(from, from + 500).map(one => one.path)))
  const count = kind => {
    const mine = results.filter((_, i) => cases[i].kind === kind)
    return `${mine.length} ${kind} (${mine.filter(one => !one.ok).length} errors)`
  }
  console.log(`damaged files, none ended the decoder: ${['cut', 'byte', 'flip', 'size'].map(count).join(', ')}`)
  for (const [i, result] of results.entries()) {
    if (cases[i].kind === 'size') assert(!result.ok, 'an oversized file decoded: ' + result.text)
    if (cases[i].kind === 'cut') assert(!result.ok, 'a cut file decoded: ' + cases[i].path)
  }
  assert(results.some(one => one.text === 'Memory limit exceeded' || /pixels/.test(one.text)), 'no file met the pixel limit')
}

// ---------- AC-1: the picture of the native host and of Chromium ----------
// A model of eight planes in two rows, each with its own AVIF texture. Every other picture is a file beside the model.
function model(folder) {
  const parts = [], views = []
  let length = 0
  const view = bytes => {
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length })
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4)
    bytes.copy(padded)
    parts.push(padded)
    length += padded.length
    return views.length - 1
  }
  const floats = list => view(Buffer.from(new Float32Array(list).buffer))
  const gltf = { asset: { version: '2.0' }, extensionsUsed: ['EXT_texture_avif', 'KHR_materials_unlit'], extensionsRequired: ['EXT_texture_avif'], scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], textures: [], images: [], accessors: [] }
  for (const [i, name] of files.entries()) {
    const x = -3 + (i % 4) * 2, y = i < 4 ? 1.05 : -1.05
    const accessor = (bufferView, componentType, count, type, more) => gltf.accessors.push({ bufferView, componentType, count, type, ...more }) - 1
    const position = accessor(floats([x - 0.95, y + 1, 0, x - 0.95, y - 1, 0, x + 0.95, y - 1, 0, x + 0.95, y + 1, 0]), 5126, 4, 'VEC3', { min: [x - 0.95, y - 1, 0], max: [x + 0.95, y + 1, 0] })
    const uv = accessor(floats([0, 0, 0, 1, 1, 1, 1, 0]), 5126, 4, 'VEC2')
    const indices = accessor(view(Buffer.from(new Uint16Array([0, 1, 2, 0, 2, 3]).buffer)), 5123, 6, 'SCALAR')
    gltf.images.push(i % 2 ? { uri: name } : { bufferView: view(readFileSync(join(assets, name))), mimeType: 'image/avif' })
    gltf.textures.push({ extensions: { EXT_texture_avif: { source: i } } })
    gltf.materials.push({ pbrMetallicRoughness: { baseColorTexture: { index: i } }, alphaMode: name.startsWith('alpha') ? 'BLEND' : 'OPAQUE', extensions: { KHR_materials_unlit: {} } })
    gltf.meshes.push({ primitives: [{ attributes: { POSITION: position, TEXCOORD_0: uv }, indices, material: i }] })
    gltf.nodes.push({ mesh: i })
    gltf.scenes[0].nodes.push(i)
    if (i % 2) cpSync(join(assets, name), join(folder, name))
  }
  gltf.buffers = [{ byteLength: length }]
  gltf.bufferViews = views
  const text = Buffer.from(JSON.stringify(gltf))
  const json = Buffer.alloc(Math.ceil(text.length / 4) * 4, ' ')
  text.copy(json)
  const head = (...words) => Buffer.from(new Uint32Array(words).buffer)
  writeFileSync(join(folder, 'pictures.glb'), Buffer.concat([head(0x46546c67, 2, 28 + json.length + length, json.length, 0x4e4f534a), json, head(length, 0x004e4942), ...parts]))
}

function builds(folder) {
  const app = join(folder, 'app')
  cpSync('test/avif/app', app, { recursive: true })
  mkdirSync(join(app, 'assets'))
  model(join(app, 'assets'))
  const engine = resolve('.')
  const web = join(folder, 'web'), native = join(folder, 'native')
  mkdirSync(web)
  execFileSync(join(engine, 'tools/web/build'), [app], { cwd: web, stdio: 'inherit', timeout: 600000 })
  execFileSync(join(engine, 'tools/native/build'), [app, native], { stdio: 'inherit', timeout: 900000 })
}

async function picture(folder) {
  const { browser } = await import('./reference/browser.mjs')
  const { difference } = await import('./reference/capture.mjs')
  const web = join(folder, 'web'), native = join(folder, 'native')
  const out = join(root, 'native.png')
  const run = spawnSync(join(native, 'threeblood-host'), [join(native, 'assets')], {
    env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '1', STRESS_FRAMES: '8', STRESS_OUT: out }, encoding: 'utf8', timeout: 120000 })
  assert.equal(run.status, 0, run.stderr || run.signal)
  await browser(join(web, 'dist'), async page => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(page.url() + 'index.html')
    // The model and its pictures arrive in the first frames.
    await page.waitForTimeout(5000)
    assert.equal(await page.locator('p').textContent(), '')
    const shot = (await page.locator('canvas').screenshot()).toString('base64')
    const result = await page.evaluate(difference, [readFileSync(out).toString('base64'), shot])
    if (process.env.PICTURES) { mkdirSync(process.env.PICTURES, { recursive: true }); writeFileSync(join(process.env.PICTURES, 'chromium.png'), Buffer.from(shot, 'base64')); cpSync(out, join(process.env.PICTURES, 'native.png')) }
    console.log(`native against Chromium: ${JSON.stringify(result)}, load ${loadavg()[0].toFixed(1)}`)
    assert(result.covered > 0.5, 'the reference picture is blank')
    assert(result.within >= 0.999, 'the native picture differs from Chromium')
  })
}

try {
  const [mode, folder] = process.argv.slice(2)
  if (mode === 'build') builds(resolve(folder))
  else if (mode === 'picture') {
    if (!folder) builds(root)
    await picture(folder ? resolve(folder) : root)
  } else {
    const program = buildDecoder()
    pixels(program)
    damaged(program)
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
