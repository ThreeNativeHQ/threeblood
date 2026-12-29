import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import {
  AnimationMixer, AnimationClip, VectorKeyframeTrack, QuaternionKeyframeTrack,
  NumberKeyframeTrack, BooleanKeyframeTrack, Object3D,
  LoopOnce, LoopRepeat, LoopPingPong, AdditiveAnimationBlendMode
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/animation', 'anim_test.root', 'dist/animation.wasm'], { stdio: 'inherit' })
const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync('dist/animation.wasm'))
e.__wasm_call_ctors()

// Control points (0,0) (0,0) (0,1) (1,1): x = s^3 and y = 3s^2 - 2s^3. r188 stops after 8 Newton steps, up to 0.005 away.
for (const action of [0, 1]) for (const s of [0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.9, 1]) {
  const got = e.bezier(s ** 3, action), want = 3 * s * s - 2 * s ** 3
  assert(Math.abs(got - want) < 1e-6, `Bezier at s ${s}, ${action ? 'action' : 'interpolant'}: ${got}, not ${want}`)
}

// ---------- r188 mirror of test/animation/main.blood ----------
const clips188 = (() => {
  const walk = new AnimationClip('walk', 1.0, [
    new VectorKeyframeTrack('child.position', [0, 0.25, 0.5, 1], [0, 0, 0, 1, 0.5, 0, 0.2, 1, 0.5, 0, 0, 0]),
    new QuaternionKeyframeTrack('child.quaternion', [0, 0.5, 1], [0, 0, 0, 1, 0, 0.38268343, 0, 0.92387953, 0, 0, 0, 1]),
    new VectorKeyframeTrack('root.scale', [0, 1], [1, 1, 1, 2, 2, 2]),
    new NumberKeyframeTrack('root.position[x]', [0, 0.4, 1], [0, 1, 0])
  ])
  const run = new AnimationClip('run', 0.8, [
    new VectorKeyframeTrack('child.position', [0, 0.4, 0.8], [0.5, 0, 0, 0, 2, 0, 0.5, 0, 0]),
    new QuaternionKeyframeTrack('child.quaternion', [0, 0.8], [0, 0, 0, 1, 0, 0.70710678, 0, 0.70710678]),
    new VectorKeyframeTrack('root.position', [0, 0.8], [0, 0, 0, 3, 0, 0]),
    new BooleanKeyframeTrack('child.visible', [0, 0.5, 0.8], [1, 0, 1]),
    new NumberKeyframeTrack('child.position[y]', [0, 0.8], [0, 1])
  ])
  const add = new AnimationClip('add', 1.0, [
    new VectorKeyframeTrack('child.position', [0, 0.5, 1], [0, 0, 0, 0, 0.5, 0, 0, 0, 0]),
    new QuaternionKeyframeTrack('child.quaternion', [0, 1], [0, 0, 0, 1, 0, 0.13052619, 0, 0.99144486])
  ], AdditiveAnimationBlendMode)
  return [walk, run, add]
})()

const root188 = new Object3D()
root188.name = 'root'
const child188 = new Object3D()
child188.name = 'child'
child188.position.set(0.1, -0.2, 0.3)
root188.add(child188)
const mixer188 = new AnimationMixer(root188)
const actions188 = clips188.map(clip => mixer188.clipAction(clip))
const events188 = []
const clipIndexOf = name => name === 'walk' ? 0 : name === 'run' ? 1 : name === 'add' ? 2 : 3
const loopListener188 = ev => events188.push([1, ev.loopDelta, ev.direction ?? 0, clipIndexOf(ev.action.getClip().name)])
const finishedListener188 = ev => events188.push([2, 0, ev.direction ?? 0, clipIndexOf(ev.action.getClip().name)])
mixer188.addEventListener('loop', loopListener188)
mixer188.addEventListener('finished', finishedListener188)

function nodeState188(node, out) {
  out.push(node.position.x, node.position.y, node.position.z)
  out.push(node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w)
  out.push(node.rotation.x, node.rotation.y, node.rotation.z)
  out.push(node.scale.x, node.scale.y, node.scale.z)
  out.push(node.visible ? 1 : 0)
}
function snapshot188() {
  const out = [events188.length]
  for (const ev of events188) out.push(...ev)
  events188.length = 0
  out.push(mixer188.hasEventListener('loop', loopListener188) ? 1 : 0, mixer188.hasEventListener('finished', finishedListener188) ? 1 : 0)
  for (const a of actions188) {
    out.push(a.time, a.timeScale, a.weight, a.getEffectiveWeight(), a.getEffectiveTimeScale(),
      a.paused ? 1 : 0, a.enabled ? 1 : 0, a.loop, a.repetitions,
      a.clampWhenFinished ? 1 : 0, a.zeroSlopeAtStart ? 1 : 0, a.zeroSlopeAtEnd ? 1 : 0,
      a.isRunning() ? 1 : 0, a.isScheduled() ? 1 : 0)
  }
  nodeState188(root188, out)
  nodeState188(child188, out)
  return out
}
function applyOp188(code, a, b, c, d, e) {
  const action = actions188[a]
  if (code === 0) action.play()
  else if (code === 1) action.stop()
  else if (code === 2) action.reset()
  else if (code === 3) mixer188.update(c)
  else if (code === 4) action.fadeIn(c)
  else if (code === 5) action.fadeOut(c)
  else if (code === 6) action.crossFadeFrom(actions188[b], c, d !== 0)
  else if (code === 7) action.crossFadeTo(actions188[b], c, d !== 0)
  else if (code === 8) action.warp(c, d, e)
  else if (code === 9) action.halt(c)
  else if (code === 10) action.setLoop(b, c)
  else if (code === 11) action.setEffectiveWeight(c)
  else if (code === 12) action.setEffectiveTimeScale(c)
  else if (code === 13) action.setDuration(c)
  else if (code === 14) action.syncWith(actions188[b])
  else if (code === 15) action.startAt(c)
  else if (code === 16) mixer188.setTime(c)
  else if (code === 17) mixer188.stopAllAction()
  else if (code === 18) mixer188.uncacheAction(clips188[a])
  else if (code === 19) mixer188.uncacheClip(clips188[a])
  else if (code === 20) mixer188.uncacheRoot(root188)
  else if (code === 21) action.time = c
  else if (code === 22) action.weight = c
  else if (code === 23) action.timeScale = c
  else if (code === 24) action.paused = c !== 0
  else if (code === 25) action.enabled = c !== 0
  else if (code === 26) action.clampWhenFinished = c !== 0
  else if (code === 27) action.zeroSlopeAtStart = c !== 0
  else if (code === 28) action.zeroSlopeAtEnd = c !== 0
  else if (code === 29) action.repetitions = c
  else if (code === 30) action.blendMode = b
  else if (code === 31) action.stopFading()
  else if (code === 32) action.stopWarping()
  else throw Error('unknown op ' + code)
  return snapshot188()
}

const ptr = e.start()
assert(ptr, 'start failed')
const outPtr = e.blood_alloc(1024 * 8, 16)
assert(outPtr)
function applyOpWasm(code, a, b, c, d, f) {
  const n = e.op(ptr, code, a, b, c, d, f, 0, outPtr, 1024)
  assert(n > 0, `wasm op ${code} failed`)
  return Array.from(new Float64Array(e.memory.buffer, outPtr, n))
}

function compare(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: length ${actual.length} vs ${expected.length}`)
  for (let i = 0; i < expected.length; i++) {
    const ref = expected[i], got = actual[i]
    const ok = Object.is(got, ref) || Math.abs(got - ref) <= 1e-6 + 1e-6 * Math.abs(ref)
    assert(ok, `${label} slot ${i}: ${got} vs r188 ${ref}`)
  }
}

let steps = 0
function step(code, a = 0, b = 0, c = 0, d = 0, e = 0) {
  const expected = applyOp188(code, a, b, c, d, e)
  const actual = applyOpWasm(code, a, b, c, d, e)
  compare(actual, expected, `step ${steps} op ${code}(${a},${b},${c},${d},${e})`)
  steps++
}

// Seeded script across plays, fades, warps, loops, stops and resets, then a fixed tail for uncache.
let seed = 0x188
function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const ri = n => Math.floor(rand() * n)
step(0, 0)
for (let i = 0; i < 24; i++) step(3, 0, 0, 1 / 60)
step(0, 1)
step(6, 1, 0, 0.4, 0)
for (let i = 0; i < 24; i++) step(3, 0, 0, 1 / 60)
step(8, 1, 0, 1.5, 0.5, 0)
for (let i = 0; i < 20; i++) step(3, 0, 0, 1 / 60)
step(10, 1, LoopOnce, 2)
step(26, 1, 0, 1)
step(0, 1)
for (let i = 0; i < 180; i++) step(3, 0, 0, 1 / 60)
step(2, 1)
step(5, 1, 0, 0.5)
for (let i = 0; i < 30; i++) step(3, 0, 0, 1 / 60)
step(0, 2)
step(3, 0, 0, 0.1)
step(7, 0, 2, 0.3, 1)
for (let i = 0; i < 30; i++) step(3, 0, 0, 1 / 60)
step(9, 2, 0, 0.25)
for (let i = 0; i < 20; i++) step(3, 0, 0, 1 / 60)
step(1, 1)

const updateCodes = [3]
for (let i = 0; i < 700; i++) {
  const r = rand()
  if (r < 0.45) {
    const dt = [1 / 120, 1 / 60, 1 / 30, 0.11, -1 / 60][ri(5)]
    step(3, 0, 0, dt)
    continue
  }
  const a = ri(3)
  const pick = ri(26)
  if (pick < 3) step(0, a)
  else if (pick < 5) step(1, a)
  else if (pick < 7) step(2, a)
  else if (pick < 10) step(4, a, 0, 0.1 + rand() * 0.7)
  else if (pick < 13) step(5, a, 0, 0.1 + rand() * 0.7)
  else if (pick < 15) { let b = ri(3); if (b === a) b = (a + 1) % 3; step(6, a, b, 0.1 + rand() * 0.5, rand() < 0.5 ? 1 : 0) }
  else if (pick < 17) { let b = ri(3); if (b === a) b = (a + 1) % 3; step(7, a, b, 0.1 + rand() * 0.5, rand() < 0.5 ? 1 : 0) }
  else if (pick < 19) step(8, a, 0, 0.25 + rand() * 2, 0.25 + rand() * 2, 0.1 + rand() * 0.6)
  else if (pick < 20) step(9, a, 0, 0.1 + rand() * 0.4)
  else if (pick < 21) step(10, a, [LoopOnce, LoopRepeat, LoopPingPong][ri(3)], Math.floor(rand() * 4))
  else if (pick < 22) step(11, a, 0, rand())
  else if (pick < 23) step(12, a, 0, rand() * 2)
  else if (pick < 24) { let b = ri(3); if (b === a) b = (a + 1) % 3; step(14, a, b) }
  else if (pick < 25) step(15, a, 0, rand() * 0.5)
  else {
    const sub = ri(12)
    if (sub === 0) step(13, a, 0, 0.5 + rand())
    else if (sub === 1) step(21, a, 0, rand() * 2)
    else if (sub === 2) step(22, a, 0, Math.floor(rand() * 4) / 2)
    else if (sub === 3) step(23, a, 0, Math.floor(rand() * 4) / 2)
    else if (sub === 4) step(24, a, 0, rand() < 0.5 ? 1 : 0)
    else if (sub === 5) step(25, a, 0, rand() < 0.5 ? 1 : 0)
    else if (sub === 6) step(26, a, 0, rand() < 0.5 ? 1 : 0)
    else if (sub === 7) step(27, a, 0, rand() < 0.5 ? 1 : 0)
    else if (sub === 8) step(28, a, 0, rand() < 0.5 ? 1 : 0)
    else if (sub === 9) step(29, a, 0, Math.floor(rand() * 4))
    else if (sub === 10) step(31, a)
    else step(32, a)
  }
}
// Uncache paths at the tail.
step(16, 0, 0, 0.25)
step(17)
step(18, 1)
step(19, 2)
step(20)
step(3, 0, 0, 1 / 60)
step(3, 0, 0, 1 / 60)
console.log(`${steps} seeded action steps matched r188`)

// ---------- AC-4: 120 mixers sharing one clip ----------
const mannequin = readFileSync('examples/stress/assets/mannequin.glb')
const mannequinPtr = e.blood_alloc(mannequin.length + 16, 16)
assert(mannequinPtr)
function setMannequin(ptr) {
  new Uint8Array(e.memory.buffer, ptr, mannequin.length).set(mannequin)
}
setMannequin(mannequinPtr)
const benchPtr = e.bench_start(mannequinPtr, mannequin.length)
assert(benchPtr, 'bench_start failed')

const asset = await new GLTFLoader().parseAsync(mannequin.buffer.slice(mannequin.byteOffset, mannequin.byteOffset + mannequin.byteLength), '')
const walkClip = AnimationClip.findByName(asset.animations, 'Walk_Loop')
const scene188 = new Object3D()
const benchMixers188 = []
for (let i = 0; i < 120; i++) {
  const body = skeletonClone(asset.scene)
  const holder = new Object3D()
  holder.position.set(i * 0.3, 0, 0)
  holder.add(body)
  scene188.add(holder)
  const mixer = new AnimationMixer(body)
  mixer.clipAction(walkClip).play()
  benchMixers188.push(mixer)
}
for (let i = 0; i < 40; i++) {
  e.bench_update(benchPtr, 1 / 60)
  for (const mixer of benchMixers188) mixer.update(1 / 60)
}
const times188 = [], timesWasm = []
for (let i = 0; i < 400; i++) {
  let start = performance.now()
  for (const mixer of benchMixers188) mixer.update(1 / 60)
  times188.push(performance.now() - start)
  start = performance.now()
  assert.equal(e.bench_update(benchPtr, 1 / 60), 1)
  timesWasm.push(performance.now() - start)
}
const median = list => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }
const r188Ms = median(times188)
const wasmMs = median(timesWasm)
assert(r188Ms >= 2 * wasmMs, `120 mixers: wasm ${wasmMs.toFixed(3)} ms must be at least twice as fast as r188 ${r188Ms.toFixed(3)} ms`)
const memory = e.memory.buffer
for (let i = 0; i < 600; i++) assert.equal(e.bench_update(benchPtr, 1 / 60), 1)
assert.equal(e.memory.buffer, memory, 'animation update grew memory')
console.log(`120 mixers shared clip: wasm ${wasmMs.toFixed(3)} ms vs r188 ${r188Ms.toFixed(3)} ms (${(r188Ms / wasmMs).toFixed(2)}x), 0 memory growth over 600 frames`)
