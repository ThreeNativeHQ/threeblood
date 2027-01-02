// PRD-045: EXRLoader against r188. The Blood loader runs in dist/exr.wasm, and its result for each file of test/exr/assets
// is compared with the r188 loader of node_modules/three, byte for byte. Damaged files must give an error and not a crash.
// Run: node test/exr.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { FloatType, HalfFloatType, LinearFilter, LinearSRGBColorSpace, RGBAFormat, RGFormat, RedFormat } from 'three'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/exr', 'exr_test.root', 'dist/exr.wasm'], { stdio: 'inherit' })
const module = await WebAssembly.compile(readFileSync('dist/exr.wasm'))

const OUT_LEN = 16
const BYTES_LEN = 8 << 20
let blood
function start() {
  const { exports: e } = new WebAssembly.Instance(module)
  e.__wasm_call_ctors()
  blood = { e, in: e.blood_alloc(1 << 20, 16), out: e.blood_alloc(OUT_LEN * 8, 16), bytes: e.blood_alloc(BYTES_LEN, 16) }
  assert(blood.in && blood.out && blood.bytes)
}
start()

// One parse in Blood: { error } or the fields of the r188 result and its data as bytes.
function parse(file, type = HalfFloatType, format = RGBAFormat, part = 0) {
  const { e } = blood
  new Uint8Array(e.memory.buffer, blood.in, file.length).set(file)
  e.exr(blood.in, file.length, type, format, part, blood.out, OUT_LEN, blood.bytes, BYTES_LEN)
  const out = new Float64Array(e.memory.buffer, blood.out, OUT_LEN)
  if (out[0] === 0) return { error: Buffer.from(new Uint8Array(e.memory.buffer, blood.bytes, out[1])).toString() }
  const [, width, height, f, t, linear, flipY, mipmaps, magFilter, minFilter, size] = out
  return { width, height, format: f, type: t, linear, flipY, mipmaps, magFilter, minFilter, data: Buffer.from(new Uint8Array(e.memory.buffer, blood.bytes, size)) }
}

// r188 warns for each value outside the range of a half float.
console.warn = () => {}
function reference(file, type = HalfFloatType, format = RGBAFormat, part = 0) {
  const loader = new EXRLoader().setDataType(type)
  loader.outputFormat = format
  loader.setPart(part)
  const r = loader.parse(new Uint8Array(file).buffer)
  assert.equal(r.colorSpace, LinearSRGBColorSpace)
  return { width: r.width, height: r.height, format: r.format, type: r.type, linear: 1, flipY: +r.flipY, mipmaps: +r.generateMipmaps,
    magFilter: r.magFilter, minFilter: r.minFilter, data: Buffer.from(r.data.buffer, r.data.byteOffset, r.data.byteLength) }
}

// ---------- The loader and its settings ----------
{
  const out = blood.out
  blood.e.exrSettings(out, OUT_LEN)
  const f = new Float64Array(blood.e.memory.buffer, out, 9)
  const r = new EXRLoader()
  assert.deepEqual([...f], [r.type, r.outputFormat, 0, FloatType, RGFormat, 2, 1, RedFormat, 1])
  assert.equal(LinearFilter, 1006)
}

// ---------- Same results as r188 ----------
const assets = new URL('exr/assets/', import.meta.url)
const files = Object.fromEntries(readdirSync(assets).filter(n => n.endsWith('.exr')).sort().map(n => [n, readFileSync(new URL(n, assets))]))
const differences = []
let same = 0
function compare(name, ...args) {
  let want
  try { want = reference(files[name], ...args) } catch (error) { want = { error: error.message } }
  const got = parse(files[name], ...args)
  const where = `${name} type ${args[0]} format ${args[1]} part ${args[2] ?? 0}`
  if (want.error !== undefined || got.error !== undefined) {
    if (want.error === got.error) same++
    else differences.push(`${where}: r188 ${want.error ?? 'reads it'}, Blood ${got.error ?? 'reads it'}`)
    return
  }
  const { data: a, ...meta } = want
  const { data: b, ...mine } = got
  if (JSON.stringify(meta) !== JSON.stringify(mine)) differences.push(`${where}: ${JSON.stringify(meta)} and ${JSON.stringify(mine)}`)
  else if (!a.equals(b)) {
    let first = 0, count = 0
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { if (!count) first = i; count++ }
    differences.push(`${where}: ${count} of ${a.length} bytes differ, first at ${first}: ${a.subarray(first, first + 8).toString('hex')} and ${b.subarray(first, first + 8).toString('hex')}`)
  } else same++
}
const parts = name => (name === 'multipart.exr' ? [0, 1, 5, -1] : [0])
// r188 cannot read these: it skips no data of the extra channel of a DWA file, and it reads tiled DWAA past its end.
const OTHER = { 'linear-dwaa.exr': 'Something wrong with HUF_ENCSIZE', 'linear-dwab.exr': 'Something wrong with HUF_ENCSIZE', 'tiled-dwaa.exr': 'unexpected EOF' }
for (const name of Object.keys(files).filter(n => !n.startsWith('ripmap') && !(n in OTHER))) {
  for (const type of [HalfFloatType, FloatType]) for (const format of [RGBAFormat, RGFormat, RedFormat]) for (const part of parts(name)) compare(name, type, format, part)
}
console.log(`EXR: ${same} results equal r188, ${differences.length} differ`)
assert.equal(differences.length, 0, differences.slice(0, 40).join('\n'))
for (const [name, text] of Object.entries(OTHER)) assert.throws(() => reference(files[name]), new RegExp(text), `${name}: r188 reads it now, so compare it`)
for (const name of ['linear-dwaa.exr', 'linear-dwab.exr']) assert.equal(parse(files[name]).error, 'THREE.EXRLoader: DWA files with channels other than R, G, B, A, Y, RY and BY are not supported')
// The tiled DWAA file has the pixels that OpenEXR reads from it.
for (const type of [HalfFloatType, FloatType]) assert.deepEqual(parse(files['tiled-dwaa.exr'], type), parse(files['tiled-dwaa-openexr.exr'], type))

// ---------- Errors with the text of r188 ----------
const rgba = files['rgba-zip.exr']
assert.equal(parse(Buffer.from('not an exr file at all')).error, 'THREE.EXRLoader: Provided file doesn\'t appear to be in OpenEXR format.')
assert.equal(parse(files['ripmap-zip.exr']).error, 'THREE.EXRLoader: RIPMAP_LEVELS tiles currently unsupported.')
assert.equal(parse(rgba, HalfFloatType, 1022).error, 'THREE.EXRLoader: invalid output format for specified file.')
assert.equal(parse(rgba, 1009).error, 'THREE.EXRLoader: unsupported type: 1009')

// ---------- Cut, damaged and oversized files ----------
let seed = 45
const random = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n }
const counts = { cut: 0, byte: 0, flip: 0, size: 0 }
const errors = { cut: 0, byte: 0, flip: 0, size: 0 }
const messages = new Set()
function damaged(kind, bytes, what) {
  counts[kind]++
  const started = performance.now()
  let r
  try { r = parse(bytes, HalfFloatType, RGBAFormat) } catch (error) { assert.fail(`crash on ${what}: ${error.message}`) }
  assert(performance.now() - started < 2000, `slow on ${what}`)
  if (r.error !== undefined) { errors[kind]++; messages.add(r.error); assert(r.error.startsWith('THREE.EXRLoader: '), `${what}: ${r.error}`) }
  return r
}
const headerEnd = bytes => bytes.indexOf('screenWindowWidth') + 31
for (const name of ['rgba-none.exr', 'rgba-rle.exr', 'rgba-zip.exr', 'rgba-piz.exr', 'rgba-pxr24.exr', 'rgba-b44a.exr', 'float-dwaa.exr', 'rgba-dwab.exr', 'tiled-zip.exr', 'multipart.exr']) {
  const file = files[name]
  start()
  // A multi-part file that is cut in the second part still holds all of the first one.
  for (let n = 0; n < file.length; n += n < 600 ? 1 : 7) {
    const r = damaged('cut', file.subarray(0, n), `${name} cut at ${n}`)
    if (name !== 'multipart.exr') assert(r.error !== undefined, `${name} cut at ${n} gave a picture`)
    else if (r.error === undefined) assert.deepEqual(r, parse(file), `${name} cut at ${n} gave other pixels`)
  }
  for (let i = 0; i < Math.min(file.length, headerEnd(file) + 200); i++) for (const v of [0, 255]) {
    if (file[i] === v) continue
    const copy = Buffer.from(file)
    copy[i] = v
    damaged('byte', copy, `${name} byte ${i} = ${v}`)
  }
  for (let i = 0; i < 1500; i++) {
    const copy = Buffer.from(file)
    for (let n = 1 + random(4); n > 0; n--) copy[random(copy.length)] ^= 1 << random(8)
    damaged('flip', copy, `${name} flips ${i}`)
  }
}
// Data windows that ask for much memory.
for (const [w, h] of [[0x7fffffff, 0x7fffffff], [65536, 65536], [20000, 20000], [65537, 1], [0, 45], [8192, 8192], [65536, 1024]]) {
  for (const name of ['rgba-none.exr', 'rgba-zip.exr', 'tiled-zip.exr']) {
    const copy = Buffer.from(files[name])
    const at = copy.indexOf('dataWindow\0box2i\0') + 21
    copy.writeInt32LE(w - 1, at + 8)
    copy.writeInt32LE(h - 1, at + 12)
    const r = damaged('size', copy, `${name} ${w}x${h}`)
    assert(r.error !== undefined, `${name} ${w}x${h} gave a picture`)
  }
}
console.log(Object.keys(counts).map(k => `${k} ${counts[k]} (${errors[k]} errors)`).join(', '))
console.log([...messages].sort().join('\n'))
console.log('EXRLoader: ok')
