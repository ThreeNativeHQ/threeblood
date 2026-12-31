// PRD-027: the build packs the clips of GLB files, and crowds draw from them.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const temp = mkdtempSync(join(tmpdir(), 'crowd-'))
process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
const source = readFileSync('examples/stress/assets/mannequin.glb')
const app = (name, config) => {
  const dir = join(temp, name)
  mkdirSync(join(dir, 'assets'), { recursive: true })
  writeFileSync(join(dir, 'assets/mannequin.glb'), source)
  if (config) writeFileSync(join(dir, 'threeblood.json'), typeof config === 'string' ? config : JSON.stringify(config))
  return dir
}
const acl = execFileSync('tools/acl/build', { encoding: 'utf8' }).trim()
const pack = dir => spawnSync(join(acl, 'pack'), [dir], { encoding: 'utf8' })
const json = glb => JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)))

// ---------- threeblood.json ----------
for (const [text, message] of [
  ['{ "animation": { "compresion": true } }', 'unknown setting "animation.compresion"'],
  ['{ "render": {} }', 'unknown setting "render"'],
  ['{ "animation": { "compression": "no" } }', 'must be true or false'],
  ['{ "animation": { "crowd": 0 } }', 'whole number from 1'],
  ['{ "animation": { "maxError": 0 } }', 'more than 0'],
  ['{ "animation": ', 'wrong JSON']
]) {
  const out = pack(app('bad', text))
  assert.equal(out.status, 1, text)
  assert(out.stderr.includes('threeblood.json') && out.stderr.includes(message), out.stderr)
}
const off = app('off', { animation: { compression: false, crowd: 7 } })
assert.match(pack(off).stdout, /setEnabled\(false\)[^]*setCrowd\(7\)/)
assert(readFileSync(join(off, 'assets/mannequin.glb')).equals(source), 'compression: false must not change a file')

// ---------- the packed file is a normal GLB ----------
const on = app('on')
const packed = pack(on)
assert.equal(packed.status, 0, packed.stderr)
const file = readFileSync(join(on, 'assets/mannequin.glb'))
assert.equal(file.length, file.readUInt32LE(8))
const before = json(source), after = json(file)
assert(after.animations.every(a => a.extensions.THREEBLOOD_packed_animation), packed.stderr)
assert.deepEqual(after.animations.map(({ extensions, ...a }) => a), before.animations)
assert.deepEqual(after.accessors, before.accessors)
assert.deepEqual(after.bufferViews.slice(0, before.bufferViews.length), before.bufferViews)
const load = glb => new Promise((done, fail) => new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '', done, fail))
globalThis.self = globalThis
const clips = (await load(file)).animations, reference = (await load(source)).animations
assert.equal(clips.length, reference.length)
clips.forEach((clip, i) => clip.tracks.forEach((t, k) => {
  assert.deepEqual(t.values, reference[i].tracks[k].values)
  assert.deepEqual(t.times, reference[i].tracks[k].times)
}))

// ---------- the engine ----------
const module = join(temp, 'module.wasm'), library = join(temp, 'module.so')
const engine = app('engine', { animation: { crowd: 4 } })
const build = (target, out) => new Promise((done, fail) => spawn('test/crowd-animation/build', [target, engine, out], { stdio: 'inherit' })
  .on('exit', code => code ? fail(new Error(`the ${target} build failed`)) : done()))
await Promise.all([build('wasm', module), build('linux', library)])
const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(module))
e.__wasm_call_ctors()
const put = bytes => { const at = e.blood_alloc(bytes.length, 16); new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes); return at }
const good = readFileSync(`${module}.assets/mannequin.glb`)
const out = e.blood_alloc(65 * 16 * 8, 16)
const start = (glb, count, clip) => { const at = put(glb), id = e.start(at, glb.length, count, clip, 1); assert(id, 'the model must load'); return id }
const rows = (id, i) => Array.from(new Float32Array(e.memory.buffer, out, e.rows(id, i, out, 65 * 12)))
const bones = (id, i) => Array.from(new Float64Array(e.memory.buffer, out, e.bones(id, i, out, 65 * 16)))
const gap = (a, b) => a.reduce((worst, v, k) => Math.max(worst, Math.abs(v - b[k])), 0)

const probe = start(good, 1, 0)
assert.equal(e.settings(), 4 * 2 + 1, 'the build must apply threeblood.json')

const inverses = []
{
  const g = await load(source)
  g.scene.traverse(o => { if (o.isSkinnedMesh && !inverses.length) inverses.push(...o.skeleton.boneInverses) })
}
// The largest move of a point 10 cm from a joint, between two sets of rows.
const move = (a, b) => {
  let worst = 0
  for (let j = 0; j < 65; j++) {
    const bind = inverses[j].clone().invert().elements
    for (let axis = 0; axis < 3; axis++) {
      const p = [0, 1, 2].map(r => bind[12 + r] + 0.1 * bind[axis * 4 + r] / Math.hypot(...bind.slice(axis * 4, axis * 4 + 3)))
      const at = m => [0, 1, 2].map(r => m[j * 12 + r * 4] * p[0] + m[j * 12 + r * 4 + 1] * p[1] + m[j * 12 + r * 4 + 2] * p[2] + m[j * 12 + r * 4 + 3])
      const x = at(a), y = at(b)
      worst = Math.max(worst, Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]))
    }
  }
  return worst
}

const drawn = []
let worst = 0
for (let clip = 0; clip < reference.length; clip++) {
  const a = start(good, 5, clip), b = start(good, 5, clip)
  for (let step = 0; step < 40; step++) {
    e.set_enabled(1); e.frame(a, 0.0317)
    e.set_enabled(0); e.frame(b, 0.0317)
    for (const i of [0, 4]) {
      const fast = rows(a, i), exact = rows(b, i)
      assert.equal(fast.length, 65 * 12)
      if (step > 2) assert(gap(fast, exact) > 0, `clip ${clip} step ${step}: the crowd must use the packed clip`)
      worst = Math.max(worst, move(fast, exact))
      drawn.push(fast)
    }
  }
  // An app reads the exact bones, not the packed ones.
  assert.equal(gap(bones(a, 0), bones(b, 0)), 0, `clip ${clip}: bones that an app reads must be exact`)
}
console.log(`largest move of a point: ${(worst * 1000).toFixed(3)} mm`)
assert(worst < 0.0006, 'the packed pose must stay within maxError and float rounding')

const linux = execFileSync('python3', ['test/crowd-animation/linux.py', library, String(reference.length)], { maxBuffer: 1 << 28 })
assert.equal(linux.length, drawn.length * 780 * 4)
const other = drawn.reduce((most, rows, k) => Math.max(most, move(rows, new Float32Array(linux.buffer, linux.byteOffset + k * 780 * 4, 780))), 0)
console.log(`largest distance between the Linux and the Wasm pose: ${(other * 1000).toFixed(3)} mm`)
assert(other < 0.00005, 'Linux and Wasm must draw the same packed pose')

const same = (label, first, second, change = () => {}, clip = 0) => {
  const a = start(first, 5, clip), b = start(second, 5, clip)
  for (let step = 0; step < 6; step++) {
    if (step === 3) { change(a); change(b) }
    e.set_enabled(1); e.frame(a, 0.0317)
    e.set_enabled(0); e.frame(b, 0.0317)
    if (step > 3) assert.equal(gap(rows(a, 4), rows(b, 4)), 0, label)
  }
}
same('an edited clip must leave the packed path', good, good, e.edit)
const hostile = Buffer.from(good)
hostile[hostile.length - 40] ^= 1 // in the data of the last clip
same('a file that this build did not pack must not reach the decoder', hostile, good, undefined, reference.length - 1)
same('a small scene must keep exact poses', good, good, () => e.set_crowd(1000000))
console.log('crowd animation: ok')
