import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import {
  BoxGeometry, Float32BufferAttribute, Frustum, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PerspectiveCamera,
  BufferGeometry, AnimationClip, AnimationMixer, AnimationObjectGroup, AnimationUtils, Bone, Box3, KeyframeTrack, NumberKeyframeTrack, VectorKeyframeTrack,
  ColorKeyframeTrack, QuaternionKeyframeTrack, BooleanKeyframeTrack, StringKeyframeTrack,
  Object3D, Matrix4, Raycaster, PropertyBinding, PropertyMixer, Scene, Skeleton, SkinnedMesh, Vector3, Vector4, InterpolateLinear, InterpolateSmooth, InterpolateBezier,
  NormalAnimationBlendMode, AdditiveAnimationBlendMode, LoopOnce
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/animation/api', 'animation_api.root', 'dist/animation-api.wasm'], { stdio: 'inherit' })
const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync('dist/animation-api.wasm'))
e.__wasm_call_ctors()

const numPtr = e.blood_alloc(4096 * 8, 16)
const textPtr = e.blood_alloc(8192, 1)
const mannequinBytes = readFileSync('examples/stress/assets/mannequin.glb')
assert(numPtr && textPtr)

function wasmNums(name) {
  const n = e[name](numPtr, 4096)
  assert(n > 0, `${name} returned ${n}`)
  return Array.from(new Float64Array(e.memory.buffer, numPtr, n))
}
function wasmText(name) {
  const n = e[name](textPtr, 8192)
  assert(n > 0, `${name} returned ${n}`)
  return new TextDecoder().decode(new Uint8Array(e.memory.buffer, textPtr, n))
}

function compare(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: length ${actual.length} vs ${expected.length}`)
  for (let i = 0; i < expected.length; i++) {
    const ref = expected[i], got = actual[i]
    const ok = Object.is(got, ref) || Math.abs(got - ref) <= 1e-6 + 1e-6 * Math.abs(ref)
    assert(ok, `${label} slot ${i}: ${got} vs r188 ${ref}`)
  }
}

// ---------- r188 mirror of test/animation/api/main.blood ----------
function expectedTracksNums() {
  const out = []
  const put = v => out.push(v)
  const putBool = b => out.push(b ? 1 : 0)
  function dumpTrack(track) {
    put(track.getValueSize())
    put(track.getInterpolation())
    put(track.DefaultInterpolation)
    putBool(track.validate())
    put(track.times.length)
    for (const t of track.times) put(t)
    put(track.values.length)
    for (const v of track.values) put(v)
  }
  function dumpSettings(track) {
    const s = track.settings
    if (s && s.inTangents !== undefined && s.outTangents !== undefined) {
      put(s.inTangents.length)
      for (const v of s.inTangents) put(v)
      put(s.outTangents.length)
      for (const v of s.outTangents) put(v)
    } else put(-1)
  }
  function evalInterp(interp, t) {
    const result = interp.evaluate(t)
    put(result.length)
    for (const v of result) put(v)
  }
  const number = new NumberKeyframeTrack('num', [0, 1, 2], [0, 2, 4], 0)
  dumpTrack(number)
  const vector = new VectorKeyframeTrack('vec', [0, 1], [0, 1, 2, 3, 4, 5], InterpolateSmooth)
  dumpTrack(vector)
  const color = new ColorKeyframeTrack('col', [0, 1], [0, 0, 0, 1, 0.5, 0.25], 0)
  dumpTrack(color)
  const quat = new QuaternionKeyframeTrack('quat', [0, 1], [0, 0, 0, 1, 0, 0.70710678, 0, 0.70710678], 0)
  dumpTrack(quat)
  const boolean = new BooleanKeyframeTrack('bool', [0, 1], [1, 0])
  dumpTrack(boolean)
  const text = new StringKeyframeTrack('str', [0, 1], ['a', 'b'])
  put(text.getValueSize())
  put(text.getInterpolation())
  put(text.DefaultInterpolation)
  putBool(text.validate())
  put(text.times.length)
  for (const t of text.times) put(t)
  const base = new KeyframeTrack('base', [0, 1], [0, 3], 0)
  dumpTrack(base)

  const qi = new QuaternionKeyframeTrack('qi', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1], InterpolateLinear)
  qi.setInterpolation(InterpolateSmooth)
  put(qi.getInterpolation())
  const bi = new BooleanKeyframeTrack('bi', [0, 1], [1, 0])
  bi.setInterpolation(InterpolateLinear)
  put(bi.getInterpolation())
  bi.setInterpolation(InterpolateBezier)
  put(bi.getInterpolation())
  const ni = new NumberKeyframeTrack('ni', [0, 1], [0, 2], InterpolateLinear)
  ni.setInterpolation(InterpolateSmooth)
  put(ni.getInterpolation())

  const bez = new NumberKeyframeTrack('bez', [0, 1], [0, 1], InterpolateBezier)
  bez.settings = {
    inTangents: new Float32Array([-0.5, 0, 0.5, 1]),
    outTangents: new Float32Array([0.5, 0, 1.5, 1])
  }
  dumpSettings(bez)
  const bi1 = bez.InterpolantFactoryMethodBezier()
  evalInterp(bi1, 0.5)
  bez.shift(2.0)
  dumpSettings(bez)
  for (const t of bez.times) put(t)
  const bi2 = bez.InterpolantFactoryMethodBezier()
  evalInterp(bi2, 2.5)
  bez.scale(0.5)
  dumpSettings(bez)
  for (const t of bez.times) put(t)
  const bi3 = bez.InterpolantFactoryMethodBezier()
  evalInterp(bi3, 1.25)

  const cut = new NumberKeyframeTrack('cut', [0, 1, 2, 3, 4], [0, 1, 2, 3, 4], 0)
  cut.trim(1.0, 3.0)
  dumpTrack(cut)
  const cut2 = new NumberKeyframeTrack('cut2', [0, 1], [0, 1], 0)
  cut2.trim(5.0, 6.0)
  dumpTrack(cut2)

  const valid = new NumberKeyframeTrack('valid', [0, 1], [0, 0.5], 0)
  putBool(valid.validate())
  const badValues = new NumberKeyframeTrack('bad', [0, 1], [0, NaN], 0)
  putBool(badValues.validate())
  const badOrder = new NumberKeyframeTrack('order', [1, 0], [0, 1], 0)
  putBool(badOrder.validate())

  const opt = new NumberKeyframeTrack('opt', [0, 1, 2, 3, 4], [0, 0, 0, 0, 1], 0)
  opt.optimize()
  dumpTrack(opt)
  const smoothOpt = new NumberKeyframeTrack('sopt', [0, 1, 2, 3, 4], [0, 0, 0, 0, 1], InterpolateSmooth)
  smoothOpt.optimize()
  dumpTrack(smoothOpt)

  const factory = new NumberKeyframeTrack('fac', [0, 1, 2], [0, 10, 0], InterpolateLinear)
  const fd = factory.InterpolantFactoryMethodDiscrete()
  evalInterp(fd, 0.5)
  evalInterp(fd, 1.0)
  const fl = factory.InterpolantFactoryMethodLinear()
  evalInterp(fl, 0.5)
  evalInterp(fl, 1.5)
  const fs = factory.InterpolantFactoryMethodSmooth()
  evalInterp(fs, 0.5)
  evalInterp(fs, 1.5)
  const fb = factory.InterpolantFactoryMethodBezier()
  evalInterp(fb, 0.5)
  evalInterp(fb, 1.5)
  return out
}

function recursive(expectedName, expectedTracksTypeNames) {
  const out = []
  const put = v => out.push(v)
  const putBool = b => out.push(b ? 1 : 0)
  const dumpTrack = track => {
    put(track.getValueSize())
    put(track.getInterpolation())
    put(track.DefaultInterpolation)
    putBool(track.validate())
    put(track.times.length)
    for (const t of track.times) put(t)
    put(track.values.length)
    for (const v of track.values) put(v)
  }
  const dumpClip = (count, clip) => {
    put(clip.duration)
    put(clip.blendMode)
    put(clip.tracks.length)
    for (let i = 0; i < count && i < clip.tracks.length; i++) dumpTrack(clip.tracks[i])
  }
  return { out, put, putBool, dumpTrack, dumpClip }
}

function expectedClipNums() {
  const { out, put, putBool, dumpClip } = recursive()
  const nt = new NumberKeyframeTrack('n', [0, 1], [0, 2], 0)
  const vt = new VectorKeyframeTrack('v', [0, 1], [0, 1, 2, 3, 4, 5], 0)
  const clip = new AnimationClip('walk', -1, [nt, vt], AdditiveAnimationBlendMode)
  dumpClip(2, clip)
  putBool(clip.validate())
  clip.resetDuration()
  put(clip.duration)

  const tt1 = new NumberKeyframeTrack('trim', [0, 1, 2, 3], [0, 1, 2, 3], 0)
  const trimClip = new AnimationClip('trim', 1.5, [tt1], NormalAnimationBlendMode)
  trimClip.trim()
  dumpClip(1, trimClip)

  const ot1 = new NumberKeyframeTrack('opt', [0, 1, 2, 3, 4], [0, 0, 0, 0, 1], 0)
  const optClip = new AnimationClip('opt', -1, [ot1], NormalAnimationBlendMode)
  optClip.optimize()
  dumpClip(1, optClip)

  const badTrack = new NumberKeyframeTrack('bad', [0, 1], [0, NaN], 0)
  const badClip = new AnimationClip('bad', -1, [badTrack], NormalAnimationBlendMode)
  putBool(badClip.validate())

  const cloneTrack = new NumberKeyframeTrack('n', [0, 1], [0, 2], 0)
  const source = new AnimationClip('clone', -1, [cloneTrack], NormalAnimationBlendMode)
  const copy = source.clone()
  putBool(source.uuid !== copy.uuid)
  dumpClip(1, copy)
  copy.tracks[0].shift(5.0)
  for (const t of source.tracks[0].times) put(t)
  for (const t of copy.tracks[0].times) put(t)

  const parsedClip = AnimationClip.parse({
    name: 'parsed', duration: 2.0, tracks: [{ name: 'p', times: [0, 1], values: [0, 4], type: 'number' }],
    uuid: 'parsed-uuid', blendMode: AdditiveAnimationBlendMode, userData: '{"x":1}', fps: 2.0
  })
  dumpClip(1, parsedClip)
  parsedClip.name = 'parsed2'
  parsedClip.duration = 3.0
  parsedClip.blendMode = NormalAnimationBlendMode
  parsedClip.uuid = 'parsed-uuid-2'
  put(parsedClip.duration)
  put(parsedClip.blendMode)

  const findA = new NumberKeyframeTrack('a', [0], [0], 0)
  const findClipA = new AnimationClip('findA', -1, [findA], NormalAnimationBlendMode)
  const findClipB = new AnimationClip('findB', -1, [], NormalAnimationBlendMode)
  putBool(AnimationClip.findByName([findClipA, findClipB], 'findB') !== null)
  putBool(AnimationClip.findByName([findClipA, findClipB], 'nope') !== null)
  const node = new Object3D()
  node.name = 'holder'
  node.animations = [findClipA, findClipB]
  putBool(AnimationClip.findByName(node, 'findA') !== null)
  putBool(AnimationClip.findByName(node, 'x') !== null)

  const morph = AnimationClip.CreateFromMorphTargetSequence('morph', ['a', 'b'].map(name => ({ name })), 2.0, false)
  dumpClip(2, morph)
  const morphNoLoop = AnimationClip.CreateFromMorphTargetSequence('morphNL', ['a', 'b'].map(name => ({ name })), 2.0, true)
  dumpClip(2, morphNoLoop)
  const seqClips = AnimationClip.CreateClipsFromMorphTargetSequences(['Walk_001', 'Walk_002', 'Run_001', 'Ignore'].map(name => ({ name })), 2.0, false)
  put(seqClips.length)
  for (const c of seqClips) {
    put(c.duration)
    put(c.tracks.length)
    for (const track of c.tracks) {
      put(track.times.length)
      for (const t of track.times) put(t)
      for (const v of track.values) put(v)
    }
  }
  return out
}

function expectedClipText() {
  const lines = []
  const putLine = s => lines.push(s + '\n')
  const nt = new NumberKeyframeTrack('n', [0, 1], [0, 2], 0)
  const vt = new VectorKeyframeTrack('v', [0, 1], [0, 0, 0, 1, 1, 1], 0)
  const vt2 = new VectorKeyframeTrack('v', [0, 1], [0, 0, 0, 1, 1, 1], InterpolateLinear)
  const clip = new AnimationClip('walk', -1, [nt, vt], AdditiveAnimationBlendMode)
  putLine(clip.name)
  const jtrack = KeyframeTrack.toJSON(nt)
  putLine(jtrack.name)
  putLine(jtrack.type)
  const jclip = AnimationClip.toJSON(clip)
  putLine(jclip.name)
  putLine(jclip.userData)
  putLine(jclip.tracks[0].name)
  putLine(jclip.tracks[0].type)
  putLine(jclip.tracks[1].type)
  const parsed = AnimationClip.parse({
    name: 'parsed', duration: 2.0, tracks: [{ name: 'p', times: [0, 1], values: [0, 4], type: 'number' }],
    uuid: 'parsed-uuid', blendMode: AdditiveAnimationBlendMode, userData: '{"x":1}', fps: 2.0
  })
  putLine(parsed.name)
  putLine(parsed.uuid)
  putLine(AnimationClip.toJSON(parsed).userData)
  putLine(AnimationClip.toJSON(parsed).tracks[0].type)
  parsed.name = 'renamed'
  parsed.uuid = 'uuid2'
  putLine(parsed.name)
  putLine(parsed.uuid)
  const morph = AnimationClip.CreateFromMorphTargetSequence('morph', ['a', 'b'].map(name => ({ name })), 2.0, false)
  putLine(morph.name)
  for (const track of morph.tracks) putLine(track.name)
  const seq = AnimationClip.CreateClipsFromMorphTargetSequences(['Walk_001', 'Walk_002', 'Run_001', 'Ignore'].map(name => ({ name })), 2.0, false)
  for (const c of seq) {
    putLine(c.name)
    for (const track of c.tracks) putLine(track.name)
  }
  void vt2
  return lines.join('')
}

function expectedUtilsNums() {
  const out = []
  const put = v => out.push(v)
  const putBool = b => out.push(b ? 1 : 0)
  const dumpVec = values => { put(values.length); for (const v of values) put(v) }
  const dumpNumberArray = array => { put(array.length); for (const v of array) put(v) }
  const dumpTrack = track => {
    put(track.getValueSize())
    put(track.getInterpolation())
    put(track.DefaultInterpolation)
    putBool(track.validate())
    put(track.times.length)
    for (const t of track.times) put(t)
    put(track.values.length)
    for (const v of track.values) put(v)
  }
  const dumpClip = (count, clip) => {
    put(clip.duration)
    put(clip.blendMode)
    put(clip.tracks.length)
    for (let i = 0; i < count && i < clip.tracks.length; i++) dumpTrack(clip.tracks[i])
  }
  const f32 = AnimationUtils.convertArray([123456.789, 0.1, -3.7], Float32Array)
  dumpNumberArray(f32)
  const f64 = AnimationUtils.convertArray([123456.789, 0.1, -3.7], Float64Array)
  dumpNumberArray(f64)
  putBool(AnimationUtils.isTypedArray(f32))
  putBool(AnimationUtils.isTypedArray([1, 2]))
  const track = new NumberKeyframeTrack('t', [0, 1], [0, 1], 0)
  putBool(AnimationUtils.isTypedArray(track.times))
  putBool(AnimationUtils.hasTangents(undefined))
  putBool(AnimationUtils.hasTangents({ inTangents: [0], outTangents: [0] }))
  const order = AnimationUtils.getKeyframeOrder([2, 0, 1])
  put(order.length)
  for (const v of order) put(v)
  const sorted = AnimationUtils.sortedArray([10, 11, 20, 21, 30, 31], 2, order)
  dumpVec(sorted)
  const times = [], values = []
  AnimationUtils.flattenJSON([{ time: 0, value: 0 }, { time: 1, value: 5 }, { time: 2 }, { time: 3, value: 7 }], times, values, 'value')
  dumpVec(times)
  dumpVec(values)
  const arrayTimes = [], arrayValues = []
  AnimationUtils.flattenJSON([{ time: 0, value: [0, 1] }, { time: 1, value: [2, 3] }], arrayTimes, arrayValues, 'value')
  dumpVec(arrayTimes)
  dumpVec(arrayValues)
  const subTimes = new NumberKeyframeTrack('sub', [0, 1, 2, 3], [0, 1, 2, 3], 0)
  const source = new AnimationClip('src', -1, [subTimes], NormalAnimationBlendMode)
  const sub = AnimationUtils.subclip(source, 'sub', 30, 90, 30)
  dumpClip(1, sub)
  sub.name = 'sub'
  for (const t of sub.tracks[0].times) put(t)
  const refN = new VectorKeyframeTrack('p', [0, 1, 2], [0, 0, 0, 2, 0, 0, 4, 0, 0], 0)
  const tgtN = new VectorKeyframeTrack('p', [0, 1, 2], [1, 1, 0, 3, 1, 0, 5, 1, 0], 0)
  const refQ = new QuaternionKeyframeTrack('q', [0, 1], [0, 0, 0, 1, 0, 0.70710678, 0, 0.70710678], 0)
  const tgtQ = new QuaternionKeyframeTrack('q', [0, 1], [0, 0, 0, 1, 0, 0.5, 0, 0.8660254], 0)
  const skipBool = new BooleanKeyframeTrack('b', [0, 1], [1, 0])
  const refClip = new AnimationClip('ref', -1, [refN, refQ, skipBool], NormalAnimationBlendMode)
  const tgtClip = new AnimationClip('tgt', -1, [tgtN, tgtQ, skipBool], NormalAnimationBlendMode)
  const additive = AnimationUtils.makeClipAdditive(tgtClip, 30, refClip, 30)
  dumpClip(3, additive)
  put(1)
  return out
}

function expectedBindingText() {
  const lines = []
  const putLine = s => lines.push(s + '\n')
  const opt = v => v === undefined || v === null ? 'none' : String(v)
  const parsedLines = (name, parsed) => {
    putLine(name)
    putLine(opt(parsed.nodeName))
    putLine(opt(parsed.objectName))
    putLine(opt(parsed.objectIndex))
    putLine(parsed.propertyName ?? '')
    putLine(opt(parsed.propertyIndex))
  }
  putLine(PropertyBinding.sanitizeNodeName('valid-name-123_'))
  putLine(PropertyBinding.sanitizeNodeName('急須'))
  putLine(PropertyBinding.sanitizeNodeName('space separated name 123_ -'))
  putLine(PropertyBinding.sanitizeNodeName('"Mátyás" %_* 😇'))
  putLine(PropertyBinding.sanitizeNodeName('/invalid: name ^123.[_]'))
  for (const name of ['root.children[arm].position[x]', 'arm.position', 'root.material.opacity', 'root.bones[RightHand].quaternion', '.position', 'root.materials[2].color']) {
    parsedLines(name, PropertyBinding.parseTrackName(name))
  }
  const root = new Object3D()
  root.name = 'root'
  const child = new Object3D()
  child.name = 'arm'
  child.position.set(1, 2, 3)
  root.add(child)
  const b = new PropertyBinding(child, '.position')
  putLine(b.path)
  putLine(opt(b.parsedPath.nodeName))
  putLine(b.parsedPath.propertyName ?? '')
  putLine(b.node ? b.node.name : 'none')
  putLine(b.rootNode.name)
  b.bind()
  b.unbind()
  putLine(b.node ? 'some' : 'none')
  const found = PropertyBinding.findNode(root, 'arm')
  putLine(found ? found.name : 'none')
  const missing = PropertyBinding.findNode(root, 'missing')
  putLine(missing ? 'some' : 'none')
  // A generated uuid finds its node. A uuid that the app sets replaces it, at any length.
  const generated = child.uuid
  putLine(PropertyBinding.findNode(root, generated)?.name ?? 'none')
  child.uuid = 'my-id'
  putLine(PropertyBinding.findNode(root, 'my-id')?.name ?? 'none')
  putLine(PropertyBinding.findNode(root, generated)?.name ?? 'none')
  const created = PropertyBinding.create(root, 'arm.position')
  putLine(created.path)
  putLine(created.rootNode.name)
  const group = new AnimationObjectGroup()
  putLine(group.isAnimationObjectGroup ? 'yes' : 'no')
  group.add(child)
  const composite = PropertyBinding.create(group, '.position')
  composite.bind()
  composite.unbind()
  const directComposite = new PropertyBinding.Composite(group, '.position')
  group.remove(child)
  group.uncache(child)
  directComposite.unbind()
  return lines.join('')
}

function expectedBindingNums() {
  const out = []
  const put = v => out.push(v)
  const putBool = b => out.push(b ? 1 : 0)
  const root = new Object3D()
  root.name = 'root'
  const child = new Object3D()
  child.name = 'arm'
  child.position.set(1, 2, 3)
  root.add(child)
  const b = new PropertyBinding(child, '.position')
  b.bind()
  putBool(b.node !== null && b.node !== undefined)
  putBool(b.rootNode === child)
  const pm = new PropertyMixer(b, 'vector', 3)
  put(pm.valueSize)
  put(pm.buffer.length)
  for (let i = 0; i < pm.buffer.length; i++) put(pm.buffer[i])
  pm.buffer[0] = 10
  pm.buffer[1] = 20
  pm.buffer[2] = 30
  put(pm.cumulativeWeight)
  put(pm.cumulativeWeightAdditive)
  pm.accumulate(0, 1.0)
  put(pm.cumulativeWeight)
  for (let i = 0; i < pm.buffer.length; i++) put(pm.buffer[i])
  pm.apply(0)
  put(child.position.x)
  put(child.position.y)
  put(child.position.z)
  pm.saveOriginalState()
  child.position.set(99, 98, 97)
  pm.restoreOriginalState()
  put(child.position.x)
  put(child.position.y)
  put(child.position.z)
  pm.useCount = 2
  pm.referenceCount = 3
  put(pm.useCount)
  put(pm.referenceCount)
  pm.cumulativeWeight = 0.25
  pm.cumulativeWeightAdditive = 0.5
  put(pm.cumulativeWeight)
  put(pm.cumulativeWeightAdditive)
  pm.buffer[0] = 4
  pm.buffer[1] = 5
  pm.buffer[2] = 6
  pm.accumulateAdditive(0.5)
  put(pm.cumulativeWeightAdditive)
  for (let i = 0; i < pm.buffer.length; i++) put(pm.buffer[i])
  putBool(pm.binding.path === '.position')
  b.unbind()
  putBool(b.node !== null && b.node !== undefined)

  const mr = new Object3D()
  const clip = new AnimationClip('move', -1, [new NumberKeyframeTrack('.position[x]', [0, 1], [0, 1], 0)])
  const mixer = new AnimationMixer(mr)
  putBool(mixer.getRoot() === mr)
  putBool(mixer.existingAction(clip) !== null)
  const stats = m => [
    m.stats.actions.total, m.stats.actions.inUse,
    m.stats.bindings.total, m.stats.bindings.inUse,
    m.stats.controlInterpolants.total, m.stats.controlInterpolants.inUse
  ]
  for (const v of stats(mixer)) put(v)
  const action = mixer.clipAction(clip)
  putBool(mixer.existingAction(clip) !== null)
  action.play()
  mixer.update(0.5)
  for (const v of stats(mixer)) put(v)
  mixer.uncacheAction(clip)
  putBool(mixer.existingAction(clip) !== null)
  for (const v of stats(mixer)) put(v)
  return out
}

function expectedSharedNums() {
  const out = []
  const put = v => out.push(v)
  const root = new Object3D()
  const clipA = new AnimationClip('a', -1, [new NumberKeyframeTrack('.position[x]', [0, 1], [0, 10], 0)], NormalAnimationBlendMode)
  const clipB = new AnimationClip('b', -1, [new NumberKeyframeTrack('.position[x]', [0, 1], [0, 100], 0)], NormalAnimationBlendMode)
  const mixer = new AnimationMixer(root)
  const actionA = mixer.clipAction(clipA)
  mixer.clipAction(clipB)
  actionA.setEffectiveWeight(0.5)
  actionA.play()
  mixer.update(0.25)
  put(root.position.x)
  mixer.uncacheAction(clipA)
  put(root.position.x)
  actionA.play()
  mixer.update(0.25)
  put(root.position.x)
  mixer.uncacheAction(clipB)
  put(root.position.x)
  mixer.update(0.25)
  put(root.position.x)
  return out
}

function expectedTrimNums() {
  const out = []
  const put = v => out.push(v)
  const root = new Object3D()
  const tx = new NumberKeyframeTrack('.position[x]', [0, 1, 2, 3], [0, 10, 20, 30], 0)
  const ty = new NumberKeyframeTrack('.position[y]', [0, 1, 2, 3], [0, 0, 0, 40], 0)
  const clip = new AnimationClip('trim', -1, [tx, ty], NormalAnimationBlendMode)
  const mixer = new AnimationMixer(root)
  const action = mixer.clipAction(clip)
  action.play()
  mixer.setTime(1.5)
  put(root.position.x)
  put(root.position.y)
  tx.trim(1.0, 2.0)
  ty.optimize()
  for (let i = 0; i < 64; i++) new NumberKeyframeTrack('churn', [0, 1, 2, 3], [99, 99, 99, 99], 0)
  mixer.setTime(1.5)
  put(root.position.x)
  put(root.position.y)
  return out
}

function expectedGroupNums() {
  const out = []
  const put = v => out.push(v)
  const putBool = b => out.push(b ? 1 : 0)
  const a = new Object3D(); a.position.x = 1
  const b = new Object3D(); b.position.x = 2
  const c = new Object3D(); c.position.x = 3
  const group = new AnimationObjectGroup(a, b)
  const clip = new AnimationClip('g', -1, [new NumberKeyframeTrack('.position[x]', [0, 10], [0, 100], 0)], NormalAnimationBlendMode)
  const mixer = new AnimationMixer(group)
  const action = mixer.clipAction(clip)
  putBool(mixer.getRoot() === group)
  putBool(action.getRoot() === group)
  action.play()
  const putAll = () => { put(a.position.x); put(b.position.x); put(c.position.x) }
  putAll()
  mixer.update(1.0)
  putAll()
  group.remove(b)
  mixer.update(1.0)
  putAll()
  group.add(c)
  mixer.update(1.0)
  putAll()
  group.remove(a)
  mixer.update(1.0)
  putAll()
  group.add(b)
  mixer.update(1.0)
  putAll()
  group.uncache(c)
  mixer.update(1.0)
  putAll()
  const otherRoot = new Object3D()
  const d = new Object3D(); d.position.x = 4
  const e = new Object3D(); e.position.x = 5
  const group2 = new AnimationObjectGroup(d, e)
  const mixer2 = new AnimationMixer(otherRoot)
  const action2 = mixer2.clipAction(clip, group2)
  putBool(mixer2.existingAction(clip, group2) !== null)
  action2.play()
  mixer2.update(1.0)
  put(d.position.x); put(e.position.x)
  return out
}

function expectedWidthNums() {
  const out = []
  const put = v => out.push(v)
  put(5)
  for (let i = 0; i < 5; i++) put(0)
  put(1); put(2); put(3)
  put(1); put(2)
  put(25); put(35); put(45)
  put(25); put(35); put(45)
  return out
}

function expectedStringNums() {
  const out = []
  const put = v => out.push(v)
  const putText = s => { put(s.length); for (let i = 0; i < s.length; i++) put(s.charCodeAt(i)) }
  const clipA = new AnimationClip('sa', -1, [new StringKeyframeTrack('.name', [0, 1, 2], ['a', 'b', 'c'])], NormalAnimationBlendMode)
  const clipB = new AnimationClip('sb', -1, [new StringKeyframeTrack('.name', [0, 1, 2], ['x', 'y', 'z'])], NormalAnimationBlendMode)
  const root = new Object3D()
  root.name = 'old'
  const mixer = new AnimationMixer(root)
  const a = mixer.clipAction(clipA)
  a.play()
  mixer.update(0.5); putText(root.name)
  mixer.update(0.5); putText(root.name)
  mixer.update(0.5); putText(root.name)
  a.stop(); putText(root.name)
  const root2 = new Object3D()
  root2.name = 'orig'
  const m2 = new AnimationMixer(root2)
  const b1 = m2.clipAction(clipA)
  const b2 = m2.clipAction(clipB)
  b1.setEffectiveWeight(0.4)
  b2.setEffectiveWeight(0.6)
  b1.play(); b2.play()
  m2.update(0.75); putText(root2.name)
  b1.stop(); b2.stop(); putText(root2.name)
  const trimTrack = new StringKeyframeTrack('.name', [0, 1, 2, 3], ['a', 'b', 'c', 'd'])
  trimTrack.trim(0.5, 2.5)
  const trimClip = new AnimationClip('st', -1, [trimTrack], NormalAnimationBlendMode)
  const root3 = new Object3D()
  root3.name = 'old'
  const m3 = new AnimationMixer(root3)
  const a3 = m3.clipAction(trimClip)
  a3.setLoop(LoopOnce, 1.0)
  a3.clampWhenFinished = true
  a3.play()
  m3.setTime(0.5); putText(root3.name)
  m3.setTime(2.5); putText(root3.name)
  const optTrack = new StringKeyframeTrack('.name', [0, 1, 2, 3], ['a', 'a', 'a', 'c'])
  optTrack.optimize()
  const optClip = new AnimationClip('ot', -1, [optTrack], NormalAnimationBlendMode)
  const root4 = new Object3D()
  root4.name = 'old'
  const m4 = new AnimationMixer(root4)
  const a4 = m4.clipAction(optClip)
  a4.setLoop(LoopOnce, 1.0)
  a4.clampWhenFinished = true
  a4.play()
  m4.setTime(1.0); putText(root4.name)
  m4.setTime(3.5); putText(root4.name)
  return out
}

function expectedGltfNums() {
  const out = []
  const put = v => out.push(v)
  const clipX = new AnimationClip('x', -1, [new NumberKeyframeTrack('Probe.position[x]', [0, 2], [0, 20], 0)], NormalAnimationBlendMode)
  const clipY = new AnimationClip('y', -1, [new NumberKeyframeTrack('Probe.position[y]', [0, 4], [0, 40], 0)], NormalAnimationBlendMode)
  const run = (kind, seconds, weight = 0) => {
    const scene = new Object3D()
    const probe = new Object3D()
    probe.name = 'Probe'
    probe.position.set(1, 2, 0)
    scene.add(probe)
    const mixer = new AnimationMixer(scene)
    const play = clip => {
      const action = mixer.clipAction(clip)
      action.setLoop(LoopOnce, 1.0)
      action.clampWhenFinished = true
      action.play()
      return action
    }
    if (kind === 'sample') {
      const a = play(clipX)
      a.setEffectiveWeight(1.0)
    } else {
      const a = play(clipX)
      const b = play(clipY)
      a.setEffectiveWeight(1.0 - weight)
      b.setEffectiveWeight(weight)
    }
    mixer.setTime(seconds)
    put(probe.position.x)
    put(probe.position.y)
  }
  run('sample', 1.0)
  run('blend', 1.0, 0.5)
  run('sample', 2.0)
  run('blend', 3.0, 0.5)
  return out
}

const checks = [
  ['tracks_nums', expectedTracksNums],
  ['clip_nums', expectedClipNums],
  ['utils_nums', expectedUtilsNums],
  ['binding_nums', expectedBindingNums],
  ['plan_nums', () => {
    const bone = new Bone()
    const mixer = new AnimationMixer(bone)
    const action = mixer.clipAction(new AnimationClip('pose', 1, [
      new VectorKeyframeTrack('.position', [0, 1], [2, 0, 0, 2, 0, 0]),
      new QuaternionKeyframeTrack('.quaternion', [0, .5, 1], [0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1]),
      new VectorKeyframeTrack('.scale', [0, .5, 1], [1, 1, 1, 2, 1, 1, 3, 2, 1])
    ])).play()
    const pose = []
    for (let frame = 0; frame < 7; frame++) {
      if (frame === 3) bone.position.x = 9
      if (frame === 4) action.setEffectiveWeight(.5)
      if (frame === 5) action.setEffectiveWeight(1)
      mixer.update(.125)
      bone.updateMatrixWorld(true)
      pose.push(...bone.matrixWorld.elements)
    }
    return [...pose, ...pose]
  }],
  ['shared_nums', expectedSharedNums],
  ['trim_nums', expectedTrimNums],
  ['group_nums', expectedGroupNums],
  ['width_nums', expectedWidthNums],
  ['string_nums', expectedStringNums]
]
for (const [name, expected] of checks) {
  compare(wasmNums(name), expected(), name)
}
const gltfVals = wasmNums('gltf_nums')
compare(gltfVals.slice(0, 8), expectedGltfNums(), 'gltf_nums')
assert.ok(gltfVals[8] > 0, 'sampler allocation visible')
assert.equal(gltfVals[9], 0, `repeated sampling grew heap by ${gltfVals[9]}`)
assert.equal(e.gltf_churn(), 1, 'sampler churn completed')
const churnMemory = e.memory.buffer.byteLength
assert.equal(e.gltf_churn(), 1, 'sampler churn repeat completed')
assert.equal(e.memory.buffer.byteLength, churnMemory, 'GLTF sampler churn grew memory')
assert.equal(wasmText('binding_text'), expectedBindingText())

// Memory that the animation owns: buffers stay in their bounds, and what play and load make goes away.
assert.equal(e.late_width(), 1, 'a binding that resolves late writes past the mixer buffer')
{
  const got = wasmNums('widened_replay')
  // r188 gives the wide value to the narrow buffer here. Blood keeps the arrays and the width of the action.
  assert.deepEqual(got, [2.5, 5, 0], 'replay after the track got wider values')
}
{
  assert.equal(e.quaternion_width(), 1, 'a quaternion mixer for one number stays in its buffer')
  // Warm the fixture twice so the measurement starts after the first reuse of its handles.
  for (let i = 0; i < 2; i++) assert.equal(e.string_churn(200), 1, 'string churn warmup')
  const before = e.memory.buffer.byteLength
  assert.equal(e.string_churn(20000), 1, 'string churn repeat')
  assert.equal(e.memory.buffer.byteLength, before, 'play and stop of a string track grow the memory')

  // The loader keeps the scene of an asset, so the reference is the same file without its animations.
  const json = JSON.parse(new TextDecoder().decode(mannequinBytes.subarray(20, 20 + mannequinBytes.readUInt32LE(12))))
  const binary = mannequinBytes.subarray(20 + mannequinBytes.readUInt32LE(12))
  delete json.animations
  const text = JSON.stringify(json), head = Buffer.from(text + ' '.repeat(-text.length & 3))
  const still = Buffer.concat([mannequinBytes.subarray(0, 20), head, binary])
  still.writeUInt32LE(still.length, 8); still.writeUInt32LE(head.length, 12)
  const put = (f, bytes) => { const at = f.blood_alloc(bytes.length, 16); new Uint8Array(f.memory.buffer, at, bytes.length).set(bytes); return at }
  const growth = async (bytes, name = 'load_churn') => {
    const f = await freshModule(), at = put(f, bytes)
    assert.equal(f[name](at, bytes.length, 5), 1, name)
    const start = f.memory.buffer.byteLength
    assert.equal(f[name](at, bytes.length, 60), 1, name + ' repeat')
    return f.memory.buffer.byteLength - start
  }
  const animated = await growth(mannequinBytes), plain = await growth(still)
  console.log('60 loads grow by', animated, 'bytes with animations and', plain, 'without')
  assert(animated - plain <= 65536 * 4, 'disposed assets keep their clips')
  assert(await growth(mannequinBytes, 'replaced_churn') - plain <= 65536 * 4, 'disposed assets keep the tracks that the app replaced')
  {
    // Each call loads the file one time.
    const f = await freshModule(), at = put(f, mannequinBytes)
    const [, few, many] = [5, 5, 100].map(count => {
      const start = f.memory.buffer.byteLength
      assert.equal(f.clone_churn(at, mannequinBytes.length, count), 1, 'clone churn')
      return f.memory.buffer.byteLength - start
    })
    assert(many - few <= 65536 * 2, 'disposed copies keep their skeletons: ' + few + ', ' + many)
  }
  {
    const f = await freshModule(), at = put(f, mannequinBytes), out = f.blood_alloc(4096 * 8, 16)
    const n = f.bound_picks(out, 4096, at, mannequinBytes.length)
    const { scene } = await new GLTFLoader().parseAsync(mannequinBytes.buffer.slice(mannequinBytes.byteOffset, mannequinBytes.byteOffset + mannequinBytes.byteLength), '')
    const mesh = scene.getObjectByName('Mannequin_1')
    mesh.skeleton.bones[3].rotation.x = .4
    mesh.bind(mesh.skeleton, new Matrix4().makeRotationY(.4).setPosition(.3, .2, 0))
    const expected = [], caster = new Raycaster()
    let total = 0
    for (const mode of ['attached', 'detached']) {
      mesh.bindMode = mode
      mesh.position.set(.2, -.1, .3)
      scene.updateMatrixWorld(true)
      mesh.computeBoundingSphere()
      expected.push(...mesh.bindMatrixInverse.elements)
      for (let i = 0; i < 140; i++) {
        caster.set(new Vector3(i % 14 * .2 - 1.3, Math.floor(i / 14) * .2 + .05, 5), new Vector3(0, 0, -1))
        const hits = caster.intersectObject(mesh, false)
        total += hits.length
        expected.push(hits.length, ...hits.flatMap(hit => [hit.distance, hit.faceIndex]))
      }
    }
    assert(total > 20, 'only ' + total + ' hits')
    compare([...new Float64Array(f.memory.buffer, out, n)], expected, 'bound_picks')
  }
  {
    const f = await freshModule(), out = f.blood_alloc(4096 * 8, 16)
    const n = f.built_skin(out, 4096)
    const geometry = new BufferGeometry(), positions = [], joints = [], weights = [], index = []
    for (let row = 0; row < 9; row++) {
      for (const x of [-.5, .5]) {
        positions.push(x, row * .25, 0)
        joints.push(0, 1, 0, 0)
        weights.push(...row === 8 ? [0, 0] : [2 - row / 4, row / 4], 0, 0)
      }
      if (row < 8) index.push(...[0, 1, 2, 2, 1, 3].map(k => row * 2 + k))
    }
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('skinIndex', new Float32BufferAttribute(joints, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
    geometry.setIndex(index)
    const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial()), low = new Bone(), high = new Bone()
    low.add(high)
    high.position.y = 1
    mesh.add(low)
    mesh.bind(new Skeleton([low, high]))
    high.rotation.z = .7
    low.rotation.z = -.2
    mesh.position.x = .3
    mesh.updateMatrixWorld(true)
    const expected = []
    for (const turn of [0, 1]) {
      if (turn) mesh.normalizeSkinWeights()
      for (let i = 0; i < 18; i++) {
        const v = mesh.applyBoneTransform(i, new Vector4(...positions.slice(i * 3, i * 3 + 3), 1))
        expected.push(v.x, v.y, v.z, ...geometry.attributes.skinWeight.array.slice(i * 4, i * 4 + 4))
      }
    }
    mesh.computeBoundingSphere()
    mesh.computeBoundingBox()
    expected.push(...mesh.boundingSphere.center, mesh.boundingSphere.radius, ...mesh.boundingBox.min, ...mesh.boundingBox.max)
    const caster = new Raycaster()
    let total = 0
    for (let i = 0; i < 120; i++) {
      caster.set(new Vector3(i % 12 * .2 - 1, Math.floor(i / 12) * .23 + .05, 5), new Vector3(0, 0, -1))
      const hits = caster.intersectObject(mesh, false)
      total += hits.length
      expected.push(hits.length, ...hits.flatMap(hit => [hit.distance, hit.faceIndex]))
    }
    assert(total > 20, 'only ' + total + ' hits on the built mesh')
    geometry.morphAttributes.position = [new Float32BufferAttribute(positions.map((v, i) => v + (i % 3 ? 0 : 3)), 3)]
    const rows = f => new Float32BufferAttribute(Array.from({ length: 18 }, (_, i) => f(i)).flat(), f(0).length)
    geometry.setAttribute('normal', rows(() => [0, 0, 1]))
    geometry.setAttribute('uv', rows(i => [i * .05, 1 - i * .03]))
    geometry.morphAttributes.normal = [rows(i => [1, i * .1, .5])]
    geometry.morphAttributes.uv = [rows(i => [1 - i * .02, i * .04])]
    geometry.computeBoundingSphere()
    const places = []
    for (const part of [mesh, new Mesh(geometry, new MeshBasicMaterial())]) for (const influence of [0, .5, 1]) {
      part.morphTargetInfluences = [influence]
      if (part === mesh) {
        mesh.computeBoundingSphere()
        mesh.computeBoundingBox()
        expected.push(...mesh.boundingSphere.center, mesh.boundingSphere.radius, ...mesh.boundingBox.min, ...mesh.boundingBox.max)
      }
      const seen = new Set()
      for (let i = 0; i < 100; i++) {
        caster.set(new Vector3(i % 25 * .2 - 1, Math.floor(i / 25) * .4 + .15, 5), new Vector3(0, 0, -1))
        const hits = caster.intersectObject(part, false)
        if (hits.length) seen.add(i)
        expected.push(hits.length, ...hits.flatMap(hit => [hit.distance, hit.faceIndex, ...hit.normal, ...hit.uv]))
      }
      places.push(seen)
    }
    for (const k of [0, 3]) assert(places[k].size > 3 && places[k + 2].size > 3 && ![...places[k]].some(i => places[k + 2].has(i)), 'the morph target does not move the hits')
    compare([...new Float64Array(f.memory.buffer, out, n)], expected, 'built_skin')
    assert.equal(f.mixer_churn(200), 1, 'mixer churn')
    const start = f.memory.buffer.byteLength
    assert.equal(f.mixer_churn(5000), 1, 'mixer churn repeat')
    assert.equal(f.memory.buffer.byteLength, start, 'disposed mixers keep memory')
  }
  {
    const f = await freshModule(), out = f.blood_alloc(16, 16)
    assert.equal(f.utf8_track(out, 2), 2)
    const root = new Object3D(), pot = new Object3D(), expected = []
    pot.name = '急須'
    root.add(pot)
    for (const name of ['急須.position[x]', 'dossiê/急須.position[x]']) {
      const mixer = new AnimationMixer(root)
      mixer.clipAction(new AnimationClip('é', -1, [new NumberKeyframeTrack(name, [0, 1], [0, 8])])).play()
      mixer.update(.25)
      expected.push(pot.position.x)
      mixer.stopAllAction()
      pot.position.set(0, 0, 0)
    }
    compare([...new Float64Array(f.memory.buffer, out, 2)], expected, 'utf8_track')
    assert.deepEqual(expected, [2, 2])
    {
      const at = f.blood_alloc(80, 8), names = ['first', 'second', 'third', 'fourth'], want = []
      const source = new AnimationClip('text', -1, [new StringKeyframeTrack('.name', [0, 1, 2, 3], names)])
      assert.equal(f.text_clips(at, 10), 10)
      for (const clip of [AnimationUtils.subclip(source, 'part', 1, 3, 1), AnimationClip.parse(AnimationClip.toJSON(source))]) {
        const root = new Object3D(), mixer = new AnimationMixer(root)
        mixer.clipAction(clip).play()
        want.push(clip.duration)
        for (const step of [.25, .5, .5, 1]) { mixer.update(step); want.push(names.indexOf(root.name)) }
      }
      compare([...new Float64Array(f.memory.buffer, at, 10)], want, 'text_clips')
      assert(want.includes(1) && want.includes(2), 'the names never changed')
    }
    for (const step of [0, 1, 2]) {
      const short = await freshModule()
      assert.throws(() => short.short_text(step), WebAssembly.RuntimeError, 'a string track with too few strings, step ' + step)
    }
    assert.equal(f.short_text(3), 1)
    {
      const edited = change => {
        const next = JSON.parse(new TextDecoder().decode(mannequinBytes.subarray(20, 20 + mannequinBytes.readUInt32LE(12))))
        change(next)
        const text = JSON.stringify(next), head = Buffer.from(text + ' '.repeat(-Buffer.byteLength(text) & 3))
        const file = Buffer.concat([mannequinBytes.subarray(0, 20), head, binary])
        file.writeUInt32LE(file.length, 8); file.writeUInt32LE(head.length, 12)
        return file
      }
      const g = await freshModule(), at = g.blood_alloc(65536 * 8, 16)
      // r188 counts each name apart, so these three nodes get the names Arm_1, Arm and Arm_1. A track moves the first match.
      const file = edited(next => { const [a, b, c] = next.animations[0].channels.map(x => x.target.node).filter((x, i, all) => all.indexOf(x) === i); next.nodes[a].name = 'Arm_1'; next.nodes[b].name = 'Arm'; next.nodes[c].name = 'Arm' })
      const n = g.named_nodes(at, 65536, put(g, file), file.length), want = []
      const { scene: model, animations } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')
      const mixer = new AnimationMixer(model)
      mixer.clipAction(animations[0]).play()
      mixer.update(.3)
      const names = []
      model.traverse(node => { names.push(node.name); want.push(node.name.length, ...Buffer.from(node.name), ...node.position, ...node.quaternion) })
      console.log('repeated names', names.filter(x => x.startsWith('Arm')))
      compare([...new Float64Array(g.memory.buffer, at, n)], want, 'named_nodes')
      // A clip for a node outside the scene: the loader refuses the file, it does not stop.
      const loose = edited(next => { next.animations[0].channels[0].target.node = next.nodes.push({ name: 'Loose' }) - 1 })
      assert.equal(g.named_nodes(at, 65536, put(g, loose), loose.length), 0, 'a file with a loose animated node')
    }
    {
      // r188 calls skeleton.update() from its skinning node, after it keeps the matrices of the frame before.
      const g = await freshModule(), at = g.blood_alloc(65536 * 8, 16), want = []
      const n = g.render_pose(at, 65536, put(g, mannequinBytes), mannequinBytes.length)
      const { scene: model } = await new GLTFLoader().parseAsync(mannequinBytes.buffer.slice(mannequinBytes.byteOffset, mannequinBytes.byteOffset + mannequinBytes.byteLength), ''), scene = new Scene()
      scene.add(model)
      const mesh = model.getObjectByName('Mannequin_1'), { skeleton } = mesh, { bones } = skeleton
      skeleton.computeBoneTexture()
      skeleton.previousBoneMatrices = new Float32Array(skeleton.boneMatrices)
      for (let turn = 0; turn < 5; turn++) {
        bones[3].rotation.x = turn * .3 + .2
        if (turn === 2) mesh.bind(skeleton, new Matrix4().makeRotationY(.4))
        if (turn === 3) mesh.bindMode = 'detached'
        scene.updateMatrixWorld()
        // r188 does not update a skeleton that it does not draw: a real WebGPURenderer keeps the last drawn pose.
        if (turn < 4) {
          skeleton.previousBoneMatrices.set(skeleton.boneMatrices)
          skeleton.update()
        }
        for (let i = 0; i < bones.length * 16; i++) want.push(skeleton.boneMatrices[i], skeleton.previousBoneMatrices[i])
      }
      assert.equal(n, want.length, 'render_pose')
      compare([...new Float64Array(g.memory.buffer, at, n)], want, 'render_pose')
    }
    {
      const g = await freshModule(), at = g.blood_alloc(4096 * 8, 16), want = [], n = g.material_paths(at, 4096)
      const material = new MeshPhysicalMaterial(), avatar = new Mesh(new BoxGeometry(), material), scene = new Scene()
      avatar.name = 'avatar'
      scene.add(avatar)
      const { error } = console
      console.error = () => {}
      for (const path of ['opacity', 'color', 'color[g]', 'emissive', 'emissiveIntensity', 'roughness', 'metalness', 'clearcoat', 'transmission', 'alphaTest',
        'transparent', 'visible', 'nothing', 'color[w]', '[0].opacity', 's.opacity']) {
        const binding = PropertyBinding.create(scene, 'avatar.material' + (/^[a-z]{2}/.test(path) ? '.' : '') + path), values = [-1, -1, -1, -1]
        binding.getValue(values, 1)
        want.push(...values)
        // A track of booleans has booleans in r188 and numbers in Blood.
        binding.setValue(typeof material[path] === 'boolean' ? [-1, true] : [-1, .25, .5, .75], 1)
        binding.getValue(values, 1)
        want.push(...values)
      }
      console.error = error
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(new AnimationClip('fade', -1, [new NumberKeyframeTrack('avatar.material.opacity', [0, 1], [1, 0])])).play()
      mixer.update(.5)
      assert.equal(material.opacity, .5)
      want.push(material.opacity)
      const all = PropertyBinding.create(new AnimationObjectGroup(avatar), '.position')
      avatar.position.y = 3
      for (let turn = 0; turn < 2; turn++) {
        const values = [-1, -1, -1, -1]
        all.getValue(values, 1)
        want.push(...values)
        all.unbind()
      }
      compare([...new Float64Array(g.memory.buffer, at, n)], want.map(Number), 'material_paths')
    }
    {
      const g = await freshModule(), at = g.blood_alloc(4096 * 8, 16), want = [], n = g.morph_paths(at, 4096)
      const face = new Mesh(new BoxGeometry(), new MeshBasicMaterial()), scene = new Scene()
      face.name = 'face'
      face.morphTargetInfluences = [.125, .25, .375]
      face.morphTargetDictionary = { smile: 0, blink: 2 }
      scene.add(face)
      const { error } = console
      console.error = () => {}
      for (const path of ['[blink]', '[1]', '', '[3]', '[01]', '[frown]']) {
        const binding = PropertyBinding.create(scene, 'face.morphTargetInfluences' + path), values = [-1, -1, -1, -1]
        binding.getValue(values, 1)
        want.push(...values)
        binding.setValue([-1, .5, .625, .75], 1)
        want.push(...face.morphTargetInfluences)
      }
      console.error = error
      const mixer = new AnimationMixer(face)
      const action = mixer.clipAction(AnimationClip.CreateFromMorphTargetSequence('talk', [{ name: 'smile', vertices: [] }, { name: 'blink', vertices: [] }], 2, true)).play()
      for (let i = 0; i < 3; i++) { mixer.update(.25); want.push(...face.morphTargetInfluences) }
      action.stop()
      const whole = new AnimationMixer(scene)
      whole.clipAction(new AnimationClip('list', -1, [new NumberKeyframeTrack('face.morphTargetInfluences', [0, 1], [0, .5, 1, 1, 0, .5])])).play()
      whole.update(.25)
      want.push(...face.morphTargetInfluences)
      // r188 writes to the list that it found first. Blood writes to the list of the mesh.
      whole.update(.25)
      want.push(face.morphTargetInfluences[0])
      compare([...new Float64Array(g.memory.buffer, at, n)], want, 'morph_paths')
    }
    for (const which of [0, 1, 2, 3, 4, 5]) {
      const g = await freshModule()
      assert.throws(() => g.short_values(which), WebAssembly.RuntimeError, 'short_values ' + which)
    }
    assert.equal((await freshModule()).short_values(6), 1, 'short_values with room')
    for (const churn of ['clip_churn', 'skeleton_churn', 'made_tracks', 'json_churn']) {
      // The second call can take one more block. The calls after it do not.
      for (let i = 0; i < 2; i++) assert.equal(f[churn](2000), 1, churn)
      const start = f.memory.buffer.byteLength
      assert.equal(f[churn](20000), 1, churn)
      assert.equal(f.memory.buffer.byteLength, start, churn + ' keeps memory')
    }
    assert.equal(f.asset_clip_dispose(put(f, mannequinBytes), mannequinBytes.length), 1)
    assert.equal(f.group_churn(200), 1, 'group churn')
    const start = f.memory.buffer.byteLength
    assert.equal(f.group_churn(5000), 1)
    assert.equal(f.memory.buffer.byteLength, start, 'objects that left a group keep memory')
  }
  for (const actions of [1, 2, 3]) {
    const f = await freshModule()
    assert.equal(f.dispose_in_event(200, actions), 503, 'a listener ends its mixer: the old pose stays, and the next mixer plays')
    if (actions < 3) continue
    const start = f.memory.buffer.byteLength
    assert.equal(f.dispose_in_event(5000, actions), 503)
    assert.equal(f.memory.buffer.byteLength, start, 'mixers that end in a listener keep memory')
  }
  {
    const f = await freshModule()
    assert.equal(f.replay_churn(200), 1, 'replay churn')
    const start = f.memory.buffer.byteLength
    assert.equal(f.replay_churn(5000), 1)
    assert.equal(f.memory.buffer.byteLength, start, 'a binding without a user keeps memory')
  }
  {
    const f = await freshModule(), at = put(f, mannequinBytes), out = f.blood_alloc(41 * 8, 16)
    assert.equal(f.bound_frustum(out, 41, at, mannequinBytes.length), 41)
    const { scene } = await new GLTFLoader().parseAsync(mannequinBytes.buffer.slice(mannequinBytes.byteOffset, mannequinBytes.byteOffset + mannequinBytes.byteLength), '')
    const mesh = scene.getObjectByName('Mannequin_1'), camera = new PerspectiveCamera(50, 1, .1, 50)
    mesh.bindMode = 'detached'
    camera.position.set(0, 1, 6)
    camera.updateMatrixWorld(true)
    const frustum = new Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse))
    const expected = Array.from({ length: 41 }, (_, i) => {
      mesh.position.x = i * .4 - 8
      scene.updateMatrixWorld(true)
      mesh.computeBoundingSphere()
      return +frustum.intersectsObject(mesh)
    })
    assert(expected.includes(0) && expected.includes(1), 'the mesh does not cross the frustum')
    assert.deepEqual([...new Float64Array(f.memory.buffer, out, 41)], expected, 'detached mesh in the frustum')
  }
  {
    const f = await freshModule(), at = put(f, mannequinBytes), out = f.blood_alloc(48 * 8, 16)
    assert.equal(f.reordered_sample(out, 48, at, mannequinBytes.length), 48, 'reordered sample')
    const seen = [...new Float64Array(f.memory.buffer, out, 48)]
    assert.notDeepEqual(seen.slice(0, 16), seen.slice(16, 32), 'the first and the last clip have the same pose')
    assert.deepEqual(seen.slice(32), seen.slice(16, 32), 'sample(0) plays the clip that was first before')
  }
  const f = await freshModule()
  assert.equal(f.load_shared(put(f, mannequinBytes), mannequinBytes.length), 0, 'an action keeps its clip')
  const g = await freshModule()
  assert.throws(() => g.load_stale(put(g, mannequinBytes), mannequinBytes.length), WebAssembly.RuntimeError, 'an old clip handle traps')
}

async function freshModule() {
  const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync('dist/animation-api.wasm'))
  e.__wasm_call_ctors()
  return e
}
for (const trigger of ['dispose_update', 'dispose_stop']) {
  const f = await freshModule()
  assert.equal(f.dispose_setup(), 1, 'dispose setup')
  assert.equal(f.dispose_read(), 7, 'replacement starts at 7')
  assert.throws(() => f[trigger](), WebAssembly.RuntimeError, `${trigger} must catch the stale node`)
  assert.equal(f.dispose_read(), 7, `${trigger} must not touch the replacement node`)
}
function expectedSkinnedNums(gltf) {
  const out = []
  const put = v => out.push(v)
  const putBool = b => out.push(b ? 1 : 0)
  const dumpMatrix = m => { for (const v of m.elements) put(v) }
  const dumpBox = b => {
    const c = b.getCenter(new Vector3()), s = b.getSize(new Vector3())
    put(c.x); put(c.y); put(c.z); put(s.x); put(s.y); put(s.z)
  }
  const root = gltf.scene
  root.updateMatrixWorld(true)
  let mesh = null
  root.traverse(node => { if (node.isSkinnedMesh) mesh = node })
  putBool(mesh.isSkinnedMesh)
  putBool(mesh.bindMode === 'attached')
  mesh.bindMode = 'detached'
  putBool(mesh.bindMode === 'detached')
  mesh.bindMode = 'attached'
  putBool(mesh.bindMode === 'attached')
  dumpMatrix(mesh.bindMatrix)
  dumpMatrix(mesh.bindMatrixInverse)
  const skeleton = mesh.skeleton
  putBool(skeleton === mesh.skeleton)
  const bones = skeleton.bones
  put(bones.length)
  put(skeleton.boneInverses.length)
  put(skeleton.boneMatrices.length)
  skeleton.calculateInverses()
  const firstBone = bones[0]
  const oldPos = new Vector3().copy(firstBone.position)
  firstBone.position.set(oldPos.x + 1, oldPos.y + 2, oldPos.z + 3)
  root.updateMatrixWorld(true)
  skeleton.update()
  put(skeleton.boneMatrices.length)
  for (let i = 0; i < 16; i++) put(skeleton.boneMatrices[i])
  skeleton.pose()
  put(firstBone.position.x); put(firstBone.position.y); put(firstBone.position.z)
  putBool(skeleton.getBoneByName(firstBone.name) !== undefined)
  putBool(skeleton.getBoneByName('no-such-bone') !== undefined)
  putBool(skeleton.previousBoneMatrices === null)
  skeleton.previousBoneMatrices = new Float32Array(skeleton.boneMatrices)
  put(skeleton.previousBoneMatrices ? skeleton.previousBoneMatrices.length : -1)
  putBool(skeleton.boneTexture === null)
  putBool(skeleton.computeBoneTexture() === skeleton)
  if (skeleton.boneTexture) {
    const tex = skeleton.boneTexture
    put(1)
    put(tex.image.width)
    put(tex.image.height)
    putBool(tex.version >= 1)
    put(tex.image.data.length)
    for (let i = 0; i < 8; i++) put(tex.image.data[i])
  } else put(-1)
  putBool(skeleton.previousBoneTexture === null)
  skeleton.previousBoneTexture = null
  putBool(skeleton.previousBoneTexture === null)
  skeleton.dispose()
  putBool(skeleton.boneTexture === null)
  const emptySkeleton = new Skeleton()
  put(emptySkeleton.bones.length)
  put(emptySkeleton.boneInverses.length)
  put(emptySkeleton.boneMatrices.length)
  emptySkeleton.init()
  put(emptySkeleton.boneMatrices.length)
  emptySkeleton.pose()
  emptySkeleton.update()
  emptySkeleton.dispose()
  const row = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1]
  const parsed = new Skeleton().fromJSON({ uuid: 'json-uuid', bones: ['missing-bone-uuid'], boneInverses: [row] }, {})
  putBool(parsed.uuid === 'json-uuid')
  put(parsed.bones.length)
  const parsedJson = parsed.toJSON()
  put(parsedJson.boneInverses.length)
  const parsedRow = parsedJson.boneInverses[0]
  put(parsedRow.length)
  for (const v of parsedRow) put(v)
  const singleBone = new Bone()
  putBool(singleBone.isBone)
  const oneSkeleton = new Skeleton([singleBone], [])
  oneSkeleton.init()
  oneSkeleton.calculateInverses()
  put(oneSkeleton.bones.length)
  put(oneSkeleton.boneInverses.length)
  put(oneSkeleton.boneMatrices.length)
  const byName = skeleton.getBoneByName(firstBone.name)
  putBool(byName === firstBone)
  const target = new Vector4(0.5, 1.5, 2.5, 1.0)
  mesh.applyBoneTransform(0, target)
  put(target.x); put(target.y); put(target.z); put(target.w)
  mesh.normalizeSkinWeights()
  const target2 = new Vector4(0.5, 1.5, 2.5, 1.0)
  mesh.applyBoneTransform(0, target2)
  put(target2.x); put(target2.y); put(target2.z); put(target2.w)
  putBool(mesh.boundingBox === null)
  putBool(mesh.boundingSphere === null)
  mesh.computeBoundingBox()
  if (mesh.boundingBox) { put(1); dumpBox(mesh.boundingBox) } else put(-1)
  mesh.computeBoundingSphere()
  if (mesh.boundingSphere) { put(1); const b = new Box3(); mesh.boundingSphere.getBoundingBox(b); dumpBox(b) } else put(-1)
  mesh.pose()
  mesh.bind(skeleton)
  dumpMatrix(mesh.bindMatrix)
  dumpMatrix(mesh.bindMatrixInverse)
  return out
}

const gltf = await new GLTFLoader().parseAsync(mannequinBytes.buffer.slice(mannequinBytes.byteOffset, mannequinBytes.byteOffset + mannequinBytes.byteLength), '')
const mannequinPtr = e.blood_alloc(mannequinBytes.length + 16, 16)
assert(mannequinPtr)
new Uint8Array(e.memory.buffer, mannequinPtr, mannequinBytes.length).set(mannequinBytes)
{
  const n = e.skinned_nums(numPtr, 4096, mannequinPtr, mannequinBytes.length)
  assert(n > 0, `skinned_nums returned ${n}`)
  const actual = Array.from(new Float64Array(e.memory.buffer, numPtr, n))
  compare(actual, expectedSkinnedNums(gltf), 'skinned_nums')
}

assert.equal(wasmText('tracks_text'), [
  'num\nnumber\nFloat32Array\nFloat32Array\n',
  'vec\nvector\nFloat32Array\nFloat32Array\n',
  'col\ncolor\nFloat32Array\nFloat32Array\n',
  'quat\nquaternion\nFloat32Array\nFloat32Array\n',
  'bool\nbool\nFloat32Array\nArray\n',
  'str\nstring\nFloat32Array\nArray\n',
  'base\n\nFloat32Array\nFloat32Array\n'
].join(''))
assert.equal(wasmText('clip_text'), expectedClipText())
assert.equal(wasmText('utils_text'), 'ok\n')

// Members covered here, named for api/r188/checked/016.txt.
void [
  'KeyframeTrack.new', 'KeyframeTrack.clone', 'KeyframeTrack.toJSON', 'KeyframeTrack.times',
  'KeyframeTrack.values', 'KeyframeTrack.setTimes', 'KeyframeTrack.setValues',
  'KeyframeTrack.getValueSize', 'KeyframeTrack.getInterpolation', 'KeyframeTrack.setInterpolation',
  'KeyframeTrack.settings', 'KeyframeTrack.setSettings', 'KeyframeTrack.shift', 'KeyframeTrack.scale',
  'KeyframeTrack.trim', 'KeyframeTrack.validate', 'KeyframeTrack.optimize', 'KeyframeTrack.name',
  'KeyframeTrack.setName', 'KeyframeTrack.DefaultInterpolation', 'KeyframeTrack.ValueTypeName',
  'KeyframeTrack.TimeBufferType', 'KeyframeTrack.ValueBufferType',
  'KeyframeTrack.InterpolantFactoryMethodDiscrete', 'KeyframeTrack.InterpolantFactoryMethodLinear',
  'KeyframeTrack.InterpolantFactoryMethodSmooth', 'KeyframeTrack.InterpolantFactoryMethodBezier',
  'AnimationClip.new', 'AnimationClip.name', 'AnimationClip.setName', 'AnimationClip.uuid',
  'AnimationClip.setUuid', 'AnimationClip.duration', 'AnimationClip.setDuration',
  'AnimationClip.blendMode', 'AnimationClip.setBlendMode', 'AnimationClip.tracks',
  'AnimationClip.resetDuration', 'AnimationClip.trim', 'AnimationClip.optimize',
  'AnimationClip.validate', 'AnimationClip.duplicate', 'AnimationClip.toJSON',
  'AnimationClip.parse', 'AnimationClip.findByName', 'AnimationClip.CreateFromMorphTargetSequence',
  'AnimationClip.CreateClipsFromMorphTargetSequences',
  'AnimationUtils.convertArray', 'AnimationUtils.isTypedArray', 'AnimationUtils.hasTangents',
  'AnimationUtils.getKeyframeOrder', 'AnimationUtils.sortedArray', 'AnimationUtils.flattenJSON',
  'AnimationUtils.subclip', 'AnimationUtils.makeClipAdditive', 'AnimationUtils.new',
  'PropertyBinding.new', 'PropertyBinding.create', 'PropertyBinding.Composite', 'PropertyBinding.findNode',
  'PropertyBinding.parseTrackName', 'PropertyBinding.sanitizeNodeName', 'PropertyBinding.path',
  'PropertyBinding.parsedPath', 'PropertyBinding.rootNode', 'PropertyBinding.bind', 'PropertyBinding.unbind',
  'PropertyMixer.new', 'PropertyMixer.binding', 'PropertyMixer.valueSize', 'PropertyMixer.buffer',
  'PropertyMixer.accumulate', 'PropertyMixer.accumulateAdditive', 'PropertyMixer.apply',
  'PropertyMixer.saveOriginalState', 'PropertyMixer.restoreOriginalState', 'PropertyMixer.cumulativeWeight',
  'PropertyMixer.cumulativeWeightAdditive', 'PropertyMixer.useCount', 'PropertyMixer.referenceCount',
  'AnimationObjectGroup.new', 'AnimationObjectGroup.isAnimationObjectGroup',
  'AnimationObjectGroup.add', 'AnimationObjectGroup.remove', 'AnimationObjectGroup.uncache',
  'AnimationMixer.getRoot', 'AnimationMixer.existingAction', 'AnimationMixer.stats',
  'AnimationAction.getMixer', 'AnimationAction.getRoot'
]
console.log('KeyframeTrack, AnimationClip, AnimationUtils, PropertyBinding and PropertyMixer match r188')
