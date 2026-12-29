import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { layout, walk } from './stress/layout.mjs'

const mannequin = readFileSync('examples/stress/assets/mannequin.glb')
const meshes = readFileSync('examples/stress/assets/meshes.glb')
const golden = JSON.parse(readFileSync('test/stress/golden/frame-t10.json', 'utf8'))
const meshesJson = (() => {
  const n = meshes.readUInt32LE(12)
  return JSON.parse(meshes.toString('utf8', 20, 20 + n))
})()

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/crowd', 'crowd_test.root', 'dist/crowd.wasm'], { stdio: 'inherit' })
const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync('dist/crowd.wasm'))
e.__wasm_call_ctors()

const mannequinPtr = e.blood_alloc(mannequin.length, 16)
const meshesPtr = e.blood_alloc(meshes.length, 16)
const walkersPtr = e.blood_alloc(120 * 3 * 8, 16)
const timesPtr = e.blood_alloc(120 * 8, 16)
const zeroTimesPtr = e.blood_alloc(120 * 8, 16)
const oneTimesPtr = e.blood_alloc(120 * 8, 16)
const inspectPtr = e.blood_alloc(8192 * 8, 16)
const BONES = 65
const boneCount = 120 * BONES * 12
const bonePtr = e.blood_alloc(boneCount * 4, 16)
const otherPtr = e.blood_alloc(boneCount * 4, 16)
assert(mannequinPtr && meshesPtr && walkersPtr && timesPtr && zeroTimesPtr && oneTimesPtr && inspectPtr && bonePtr && otherPtr)

new Uint8Array(e.memory.buffer, mannequinPtr, mannequin.length).set(mannequin)
new Uint8Array(e.memory.buffer, meshesPtr, meshes.length).set(meshes)
const data = layout()
const walkers = new Float64Array(e.memory.buffer, walkersPtr, 120 * 3)
data.walkers.forEach((walker, i) => {
  const at = walk(walker, 10)
  walkers.set([at.x, at.z, at.ry], i * 3)
})
const app = e.start(mannequinPtr, mannequin.length, meshesPtr, meshes.length, walkersPtr, 120 * 3)
assert(app, 'start failed')

const rowError = e.palette_error(app)
console.log('palette vs public rows max absolute difference', rowError)
assert(rowError >= 0 && rowError <= 1e-4)

const inspectCount = e.inspect(app, inspectPtr, 8192)
assert(inspectCount > 0, 'inspect failed')
const info = new Float64Array(e.memory.buffer, inspectPtr, inspectCount)
let cursor = 0
const duration = info[cursor++]
const clone0Id = info[cursor++]
const clone1Id = info[cursor++]
const meshCount = info[cursor++]
assert(duration > 0 && clone0Id !== 0 && clone0Id === clone1Id, 'clones must share geometry Ref')
assert.equal(meshCount, meshesJson.nodes.filter(node => node.mesh !== undefined).length)
const expectedMeshes = new Map()
for (const node of meshesJson.nodes) {
  if (node.mesh === undefined) continue
  const primitive = meshesJson.meshes[node.mesh].primitives[0]
  expectedMeshes.set(node.name, {
    vertices: meshesJson.accessors[primitive.attributes.POSITION].count,
    indices: meshesJson.accessors[primitive.indices].count,
  })
}
const seen = new Set()
for (let i = 0; i < meshCount; i++) {
  const length = info[cursor++]
  const name = String.fromCharCode(...info.slice(cursor, cursor + length).map(Math.trunc))
  cursor += length
  const vertices = info[cursor++]
  const indices = info[cursor++]
  const lookupId = info[cursor++]
  const expected = expectedMeshes.get(name)
  assert(expected, `unexpected mesh ${name}`)
  assert.equal(vertices, expected.vertices, `${name} vertex count`)
  assert.equal(indices, expected.indices, `${name} index count`)
  assert(lookupId !== 0, `geometry of ${name} is missing`)
  seen.add(name)
}
assert.equal(seen.size, expectedMeshes.size, 'every named mesh loaded')

const times = new Float64Array(e.memory.buffer, timesPtr, 120)
const zeros = new Float64Array(e.memory.buffer, zeroTimesPtr, 120)
const ones = new Float64Array(e.memory.buffer, oneTimesPtr, 120)
data.walkers.forEach((walker, i) => {
  times[i] = (walker.clipOffset * duration + 10) % duration
  zeros[i] = 0
  ones[i] = 1
})

function pose(ptrTimes) {
  const n = e.setTime(app, ptrTimes, 120, bonePtr, boneCount)
  assert.equal(n, boneCount, 'setTime bone count')
  return new Float32Array(e.memory.buffer, bonePtr, boneCount).slice()
}
function update(dt) {
  const n = e.update(app, dt, bonePtr, boneCount)
  assert.equal(n, boneCount, 'update bone count')
  return new Float32Array(e.memory.buffer, bonePtr, boneCount).slice()
}

// The first update allocates, so a view from before it is detached after it.
const first = times[0]
const posed = pose(timesPtr)
let maxGolden = 0
for (const entry of golden.bones) {
  const index = entry.index
  const want = entry.boneMatrices
  for (let joint = 0; joint < BONES; joint++) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const expected = want[joint * 16 + col * 4 + row]
        const actual = posed[(index * BONES + joint) * 12 + row * 4 + col]
        const error = Math.abs(actual - expected)
        maxGolden = Math.max(maxGolden, error)
        assert(error <= 1e-4, `walker ${index} joint ${joint} row ${row} col ${col}: got ${actual} want ${expected}`)
      }
    }
  }
}

const expectedUpdate = pose(oneTimesPtr)
assert.equal(e.setTime(app, zeroTimesPtr, 120, bonePtr, boneCount), boneCount)
let advanced
for (let i = 0; i < 60; i++) advanced = update(1 / 60)
let maxUpdate = 0
for (let i = 0; i < boneCount; i++) maxUpdate = Math.max(maxUpdate, Math.abs(advanced[i] - expectedUpdate[i]))
assert(maxUpdate <= 1e-4, `update steps differ from setTime by ${maxUpdate}`)

const before = pose(timesPtr)
assert.equal(e.poseOne(app, 0, (first + 0.5) % duration, bonePtr, boneCount), boneCount)
const after = new Float32Array(e.memory.buffer, bonePtr, boneCount).slice()
let clone1Moved = 0
let clone0Moved = 0
for (let i = 0; i < BONES * 12; i++) {
  clone1Moved = Math.max(clone1Moved, Math.abs(after[BONES * 12 + i] - before[BONES * 12 + i]))
  clone0Moved = Math.max(clone0Moved, Math.abs(after[i] - before[i]))
}
assert(clone0Moved > 1e-5, 'posing clone 0 changed it')
assert(clone1Moved === 0, `posing clone 0 moved clone 1 by ${clone1Moved}`)

assert.equal(e.frame(app, 1 / 60), boneCount)
const memory = e.memory.buffer
const timesFrame = new Float64Array(600)
for (let i = 0; i < 600; i++) {
  const start = performance.now()
  assert.equal(e.frame(app, 1 / 60), boneCount)
  timesFrame[i] = performance.now() - start
}
assert.equal(e.memory.buffer, memory, 'Wasm memory grew over 600 frames')
timesFrame.sort()
console.log(`crowd: 3 walkers matched r188 (max ${maxGolden.toExponential(1)}), update 60 steps max ${maxUpdate.toExponential(1)}, clone isolation, ${seen.size} meshes, 0 memory growth`)
console.log(`one frame of 120 bodies (update, matrices, bones): p50 ${timesFrame[300].toFixed(3)} ms`)

for (const use of [0, 1, 2]) {
  const { exports: e } = await WebAssembly.instantiate(await WebAssembly.compile(readFileSync('dist/crowd.wasm')))
  e.__wasm_call_ctors()
  const at = e.blood_alloc(mannequin.length, 16)
  new Uint8Array(e.memory.buffer, at, mannequin.length).set(mannequin)
  if (use) assert.throws(() => e.loose_bone(at, mannequin.length, use), WebAssembly.RuntimeError)
  else assert.equal(e.loose_bone(at, mannequin.length, use), 1, 'A bone that left the tree must keep its place in the skeleton')
}
console.log('a removed bone stays in the skeleton as in r188, and a disposed bone stops the app')

// One change between two drawn frames of a deferred rig, against r188.
{
  const THREE = await import('three')
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const { clone } = await import('three/addons/utils/SkeletonUtils.js')
  globalThis.self ??= globalThis
  async function r188(use) {
    const model = await new GLTFLoader().parseAsync(mannequin.buffer.slice(mannequin.byteOffset, mannequin.byteOffset + mannequin.byteLength), '')
    const find = name => THREE.AnimationClip.findByName(model.animations, name)
    const scene = new THREE.Scene(), first = clone(model.scene), second = clone(model.scene), marker = new THREE.Group(), tip = new THREE.Group()
    second.position.x = 1
    scene.add(first, second, marker)
    tip.position.set(0, 0.2, 0)
    const mixer = new THREE.AnimationMixer(first), other = new THREE.AnimationMixer(second)
    const action = mixer.clipAction(find('Walk_Loop')).play()
    other.clipAction(find('Walk_Loop')).play()
    const hand = first.getObjectByName('hand_r'), arm = first.getObjectByName('upperarm_l')
    const meshes = [first, second].flatMap(body => body.getObjectByName('Mannequin').children.slice(0, 2))
    const extra = new THREE.AnimationMixer(first), layered = extra.clipAction(find('Idle_Loop'))
    const out = []
    for (let frame = 0; frame < 10; frame++) {
      marker.position.x = frame
      if (use === 9 && frame === 3) hand.add(tip)
      if (use === 9 && frame === 6) hand.remove(tip)
      if (use >= 10 && frame === 5) layered.play()
      if (frame === 5) {
        if (use === 0) hand.add(tip)
        if (use === 2) mixer.stopAllAction()
        if (use === 3) action.crossFadeTo(mixer.clipAction(find('Idle_Loop')).play(), 0.2, false)
        if (use === 4) scene.remove(first)
        if (use === 5) mixer.timeScale = -1
        if (use === 7) { other.stopAllAction(); scene.remove(second); meshes[2].skeleton.dispose() }
      }
      if (use === 4 && frame === 7) scene.add(first)
      mixer.update(1 / 30)
      other.update(1 / 30)
      if (use === 10 && frame >= 5 || use === 11 && frame === 5) extra.update(1 / 30)
      if (use === 1 && frame >= 5) arm.rotation.x = frame * 0.2
      scene.updateMatrixWorld()
      for (const mesh of meshes) {
        mesh.skeleton.update()
        for (let joint = 0; joint < BONES; joint++) for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) out.push(mesh.skeleton.boneMatrices[joint * 16 + col * 4 + row])
      }
      if (use === 6 && frame >= 5) out.push(...arm.quaternion.toArray())
      if (use === 8 && frame >= 5) {
        const hits = new THREE.Raycaster(new THREE.Vector3(0, 1, 5), new THREE.Vector3(0, 0, -1)).intersectObject(meshes[0], false)
        out.push(hits.length, hits[0]?.distance ?? -1)
      }
      out.push(...tip.matrixWorld.elements, ...marker.matrixWorld.elements)
    }
    return out
  }
  const failed = []
  for (let use = 0; use < 12; use++) {
    const { exports: e } = await WebAssembly.instantiate(await WebAssembly.compile(readFileSync('dist/crowd.wasm')))
    e.__wasm_call_ctors()
    const at = e.blood_alloc(mannequin.length, 16), out = e.blood_alloc(40000 * 8, 16)
    new Uint8Array(e.memory.buffer, at, mannequin.length).set(mannequin)
    const want = await r188(use)
    try {
      const n = e.rig_edit(at, mannequin.length, use, out, 40000)
      assert.equal(n, want.length, 'length')
      const got = new Float64Array(e.memory.buffer, out, n)
      const wrong = want.findIndex((v, i) => !(Math.abs(got[i] - v) <= 1e-4))
      const size = want.length / 10
      assert(wrong < 0, `frame ${Math.floor(wrong / size)} value ${wrong % size}: got ${got[wrong]}, r188 has ${want[wrong]}`)
    } catch (error) { failed.push(`rig case ${use}: ${error.message.split('\n')[0]}`) }
  }
  assert.deepEqual(failed, [])
  console.log('12 changes between two drawn frames of a deferred rig match r188')
}

// A clip that loops must not cost the other characters their retained pose. Same work, same process: with equal clocks a
// loop is rare, with the stress offsets it happens in most frames. The bone reads above ended the retained poses, so the
// warm-up also proves that a rig comes back at its next loop.
const frames = () => {
  assert.equal(e.setTime(app, timesPtr, 120, otherPtr, boneCount), boneCount)
  const list = []
  for (let i = 0; i < 240; i++) {
    const start = performance.now()
    e.advance(app, 1 / 60)
    if (i >= 120) list.push(performance.now() - start)
  }
  return list.sort((a, b) => a - b)[60]
}
times.fill(0.1)
const together = frames()
data.walkers.forEach((walker, i) => { times[i] = walker.clipOffset * duration })
const apart = frames()
console.log('crowd clock ms, equal clocks and stress offsets', together, apart)
assert(apart < Math.max(together * 3, 0.5), 'a loop resets the poses of the whole crowd')
