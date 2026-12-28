// The JSON loaders and Material.toJSON / Material.fromJSON of PRD-006 part c, compared with three r188.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-json-'))
let wasmModule
try {
  const wasm = join(temp, 'json.wasm')
  execFileSync('tools/runtime/build', ['test/json', 'json_test.root', wasm], { stdio: 'inherit' })
  wasmModule = await WebAssembly.compile(readFileSync(wasm))
} finally { rmSync(temp, { recursive: true }) }
const e = (await WebAssembly.instantiate(wasmModule)).exports
e.__wasm_call_ctors()

// ---------- Blood side ----------
const OUTPUT = e.blood_alloc(1 << 24, 16)
const OUT_LEN = 1 << 21
const INPUT = e.blood_alloc(1 << 20, 8)
const outView = () => new Float64Array(e.memory.buffer, OUTPUT, OUT_LEN)
function decode(n) {
  const a = outView()
  const status = a[0], len = a[1]
  const codes = new Uint8Array(Math.max(0, len))
  for (let i = 0; i < len; i++) codes[i] = a[2 + i]
  return { status, text: Buffer.from(codes).toString('utf8') }
}
function callText(fn, prefix, text) {
  const bytes = Buffer.from(text ?? '')
  new Uint8Array(e.memory.buffer, INPUT, Math.max(1, bytes.length)).set(bytes)
  return decode(Number(e[fn](...prefix, INPUT, bytes.length, OUTPUT, OUT_LEN)))
}
const bloodJson = value => {
  if (value.status !== 1) throw new Error(`Blood status ${value.status}: ${value.text}`)
  return JSON.parse(value.text)
}
const bloodMaterial = (kind, mode, json) => bloodJson(callText('materialJSON', [kind, mode], json === undefined ? '' : JSON.stringify(json)))

// ---------- r188 side ----------
const MAP_FIELDS = ['map', 'matcap', 'alphaMap', 'bumpMap', 'normalMap', 'displacementMap', 'roughnessMap', 'metalnessMap',
  'emissiveMap', 'specularMap', 'specularIntensityMap', 'specularColorMap', 'envMap', 'lightMap', 'aoMap', 'gradientMap',
  'clearcoatMap', 'clearcoatRoughnessMap', 'clearcoatNormalMap', 'diffuseRoughnessMap', 'iridescenceMap', 'iridescenceThicknessMap',
  'transmissionMap', 'thicknessMap', 'anisotropyMap', 'sheenColorMap', 'sheenRoughnessMap']
const RICH = {
  uuid: 'fixed-uuid', name: 'shiny', color: 0x123456, roughness: 0.25, metalness: 0.75, sheen: 0.5, sheenColor: 0x336699,
  sheenRoughness: 0.2, emissive: 0x112233, emissiveIntensity: 1.5, specular: 0x223344, specularIntensity: 0.6,
  specularColor: 0x445566, shininess: 40, clearcoat: 0.4, clearcoatRoughness: 0.3, diffuseRoughness: 0.35, dispersion: 0.2,
  retroreflectivity: 0.4, iridescence: 0.6, iridescenceIOR: 1.7, iridescenceThicknessMinimum: 120, iridescenceThicknessMaximum: 420,
  transmission: 0.5, thickness: 1.5, attenuationDistance: 2.5, attenuationColor: 0x778899, anisotropy: 0.5,
  anisotropyRotation: 0.3, fog: false, flatShading: true, blending: 2, combine: 1, side: 1, shadowSide: 2, opacity: 0.75,
  transparent: true, alphaTest: 0.5, alphaHash: true, depthFunc: 4, depthTest: false, depthWrite: false, colorWrite: false,
  clippingPlanes: [{ normal: [0, 1, 0], constant: 5 }, { normal: [1, 0, 0], constant: 2 }], clipIntersection: true,
  clipShadows: true, depthPacking: 1, blendSrc: 205, blendDst: 206, blendEquation: 101, blendSrcAlpha: 204, blendDstAlpha: 205,
  blendEquationAlpha: 100, blendColor: 0xabcdef, blendAlpha: 0.5, stencilWriteMask: 256, stencilFunc: 520, stencilRef: 1,
  stencilFuncMask: 256, stencilFail: 7681, stencilZFail: 7681, stencilZPass: 7681, stencilWrite: true, wireframe: true,
  wireframeLinewidth: 2, wireframeLinecap: 'round', wireframeLinejoin: 'bevel', rotation: 0.5, linewidth: 2, linecap: 'round',
  linejoin: 'bevel', dashSize: 2, gapSize: 1.5, scale: 2, polygonOffset: true, polygonOffsetFactor: 0.5,
  polygonOffsetUnits: 0.5, dithering: true, alphaToCoverage: true, premultipliedAlpha: true, forceSinglePass: true,
  allowOverride: false, visible: false, toneMapped: false, vertexColors: true, size: 3, sizeAttenuation: false,
  normalMapType: 1, normalScale: [0.5, 0.75], bumpScale: 0.4, displacementScale: 0.3, displacementBias: 0.1,
  envMapRotation: [0.1, 0.2, 0.3, 'YZX'], envMapIntensity: 0.6, reflectivity: 0.4, refractionRatio: 0.85,
  lightMapIntensity: 0.5, aoMapIntensity: 0.4, clearcoatNormalScale: [0.2, 0.3], userData: { a: 1, b: 'x' },
}
function r188Textures() {
  const textures = {}
  for (const field of MAP_FIELDS) {
    const t = new THREE.Texture()
    t.uuid = `${field}-tex`
    t.source.uuid = `${field}-tex-src`
    textures[t.uuid] = t
  }
  return textures
}
// The RICH fields that the r188 class really has, as a JSON record r188 fromJSON and Blood both read.
function r188Rich(Cls, extra = {}) {
  const probe = new Cls()
  const json = {}
  for (const [k, v] of Object.entries({ ...RICH, ...extra })) {
    if (!(k in probe)) continue
    // r188 Line2NodeMaterial declares vertexColors = undefined (no vertex colors): leave it out.
    if (Cls === THREE.Line2NodeMaterial && k === 'vertexColors') continue
    json[k] = MAP_FIELDS.includes(k) ? `${k}-tex` : v
  }
  return json
}
// r188 makes random uuids for the default material: fix that one key before comparing.
function withFixedUuid(json) { return { ...json, uuid: 'fixed-uuid' } }

let total = 0
function same(label, blood, r188) {
  // Blood answers as JSON text, where Infinity is null and undefined keys are gone.
  assert.deepStrictEqual(blood, JSON.parse(JSON.stringify(r188)), label)
  total++
}
// Node children serialize through Node.toJSON, which Blood nodes do not have (PRD-005): a Blood
// node material writes an empty inputNodes and no nodes list.
function sameMaterial(name, label, blood, r188) {
  if (!/Node/.test(name)) return same(label, blood, r188)
  assert.deepStrictEqual(blood.inputNodes, {}, `${label}: inputNodes`)
  assert.equal('nodes' in blood, false, `${label}: no nodes list`)
  const a = { ...blood }, b = { ...r188 }
  delete a.inputNodes; delete a.nodes; delete b.inputNodes; delete b.nodes
  same(label, a, b)
}

// ---------- Material.toJSON / Material.fromJSON ----------
const KINDS = ['Material', 'NodeMaterial', 'MeshBasicMaterial', 'MeshBasicNodeMaterial', 'MeshStandardMaterial',
  'MeshStandardNodeMaterial', 'MeshPhongMaterial', 'MeshPhongNodeMaterial', 'MeshPhysicalMaterial', 'MeshPhysicalNodeMaterial',
  'MeshLambertMaterial', 'MeshLambertNodeMaterial', 'MeshToonMaterial', 'MeshToonNodeMaterial', 'MeshNormalMaterial',
  'MeshNormalNodeMaterial', 'MeshMatcapMaterial', 'MeshMatcapNodeMaterial', 'MeshDepthMaterial', 'ShadowMaterial',
  'ShadowNodeMaterial', 'MeshSSSNodeMaterial', 'VolumeNodeMaterial', 'LineBasicMaterial', 'LineDashedMaterial',
  'PointsMaterial', 'SpriteMaterial', 'LineBasicNodeMaterial', 'LineDashedNodeMaterial', 'PointsNodeMaterial',
  'SpriteNodeMaterial', 'Line2NodeMaterial']

for (const [kind, name] of KINDS.entries()) {
  const Cls = THREE[name]
  // Defaults: the JSON of a fresh material.
  const bloodDefault = { ...bloodMaterial(kind, 0), uuid: 'fixed-uuid' }
  const r188Default = withFixedUuid(Cls.prototype.toJSON ? new Cls().toJSON() : {})
  sameMaterial(name, `${name} default toJSON`, bloodDefault, r188Default)

  // Every field of RICH the class has, loaded with fromJSON, then serialized again.
  const rich = r188Rich(Cls)
  const bloodRich = bloodMaterial(kind, 1, rich)
  const r188Mat = new Cls()
  r188Mat.fromJSON(structuredClone(rich), r188Textures())
  sameMaterial(name, `${name} rich fromJSON then toJSON`, bloodRich, r188Mat.toJSON())
  // A meta argument means a non-root call: the record still carries metadata, no texture lists.
  const meta = { textures: {}, images: {}, nodes: {} }
  const r188Meta = r188Mat.toJSON(meta)
  sameMaterial(name, `${name} rich meta`, bloodMaterial(kind, 2, rich), r188Meta)
  // Loading an empty record leaves the loaded values in place.
  same(`${name} second fromJSON keeps values`, bloodMaterial(kind, 3, rich), bloodRich)
}

// Deprecated iridescenceThicknessRange and the scalar normalScale Blender used to write.
{
  const Cls = THREE.MeshPhysicalMaterial
  const rich = r188Rich(Cls, { iridescenceThicknessRange: [100, 500] })
  const r188Mat = new Cls()
  r188Mat.fromJSON(structuredClone(rich), r188Textures())
  same('iridescenceThicknessRange', bloodMaterial(8, 1, rich), r188Mat.toJSON())
}
{
  const Cls = THREE.MeshStandardMaterial
  for (const scale of [0.3, [0.25, 0.75]]) {
    const rich = { ...r188Rich(Cls), normalScale: scale }
    const r188Mat = new Cls()
    r188Mat.fromJSON(structuredClone(rich), r188Textures())
    same(`normalScale ${JSON.stringify(scale)}`, bloodMaterial(4, 1, rich), r188Mat.toJSON())
  }
}
{
  for (const value of [1, 0, true, false]) {
    const rich = { ...r188Rich(THREE.MeshBasicMaterial), vertexColors: value }
    const r188Mat = new THREE.MeshBasicMaterial()
    r188Mat.fromJSON(structuredClone(rich), r188Textures())
    same(`vertexColors ${JSON.stringify(value)}`, bloodMaterial(2, 1, rich), r188Mat.toJSON())
  }
}
// fromJSON with attenuationDistance null means an infinite distance.
{
  const Cls = THREE.MeshPhysicalMaterial
  const rich = { ...r188Rich(Cls), attenuationDistance: null }
  const r188Mat = new Cls()
  r188Mat.fromJSON(structuredClone(rich), r188Textures())
  const blood = bloodMaterial(8, 1, rich)
  // JSON has no Infinity: compare the finite fields and that Blood kept a number.
  const r188Json = r188Mat.toJSON()
  assert.equal(blood.attenuationDistance, null, 'attenuationDistance null encodes as null')
  delete r188Json.attenuationDistance
  delete blood.attenuationDistance
  same('attenuationDistance null', blood, r188Json)
}

// ---------- MaterialLoader ----------
{
  // textures: empty at first, setTextures returns the loader, the dictionary is replaced whole.
  const got = [...new Float64Array(e.memory.buffer, OUTPUT, 6).slice(0, Number(e.materialLoaderTextures(OUTPUT, OUT_LEN)))].map(Number)
  const loader = new THREE.MaterialLoader()
  const expected = [
    Object.keys(loader.textures).length,
    (() => { loader.setTextures(r188Textures()); return Object.keys(loader.textures).length })(),
    1,
    (() => { loader.setTextures({ only: new THREE.Texture() }); return Object.keys(loader.textures).length })(),
    'only' in loader.textures ? 1 : 0,
    (() => { const snapshot = loader.textures; loader.setTextures({}); return Object.keys(snapshot).length })(),
  ]
  assert.deepStrictEqual(got, expected, 'MaterialLoader textures/setTextures')
  total += expected.length
}
{
  // parse: every built-in type through MaterialLoader.parse of a full record.
  for (const [kind, name] of KINDS.entries()) {
    if (/Node/.test(name)) continue
    const Cls = THREE[name]
    const rich = r188Rich(Cls)
    const r188Mat = new Cls()
    r188Mat.fromJSON(structuredClone(rich), r188Textures())
    const record = r188Mat.toJSON()
    const r188Loader = new THREE.MaterialLoader()
    r188Loader.setTextures(r188Textures())
    const r188Parsed = r188Loader.parse(structuredClone(record))
    const got = bloodJson(callText('materialLoaderParse', [], JSON.stringify(record)))
    same(`MaterialLoader.parse ${name}`, got, r188Parsed.toJSON())
  }
}
{
  // createMaterialFromType: the r188 material library names and an unknown one.
  const names = ['ShadowMaterial', 'SpriteMaterial', 'RawShaderMaterial', 'ShaderMaterial', 'PointsMaterial',
    'MeshPhysicalMaterial', 'MeshStandardMaterial', 'MeshPhongMaterial', 'MeshToonMaterial', 'MeshNormalMaterial',
    'MeshLambertMaterial', 'MeshDepthMaterial', 'MeshDistanceMaterial', 'MeshBasicMaterial', 'MeshMatcapMaterial',
    'LineDashedMaterial', 'LineBasicMaterial', 'Material', 'Bogus']
  const webglOnly = new Set(['RawShaderMaterial', 'ShaderMaterial', 'MeshDistanceMaterial', 'Bogus'])
  for (const type of names) {
    const got = callText('materialCreateFromType', [], type).text
    const r188Type = type === 'Bogus' ? 'Material' : new THREE.MaterialLoader().createMaterialFromType(type).type
    const expected = webglOnly.has(type) ? 'Material' : r188Type
    assert.equal(got, expected, `createMaterialFromType ${type}`)
    total++
  }
}
{
  const got = [...new Float64Array(e.memory.buffer, OUTPUT, 6).slice(0, Number(e.materialRegister(OUTPUT, OUT_LEN)))].map(Number)
  assert.deepStrictEqual(got, [1, 1, 1, 1, 1, 1], 'registerMaterial')
  total += 6
}

// ---------- BufferGeometryLoader ----------
// Fresh arrayBuffer uuids and the geometry uuid are random on both sides.
function normalizeGeometry(g) {
  g.uuid = 'geo-uuid'
  const d = g.data
  if (d && d.interleavedBuffers) {
    const refs = {}
    for (const uuid of Object.keys(d.interleavedBuffers).sort()) {
      const raw = d.interleavedBuffers[uuid].buffer
      if (d.arrayBuffers && raw in d.arrayBuffers && !(raw in refs)) refs[raw] = `buf-${Object.keys(refs).length}`
    }
    for (const uuid of Object.keys(d.interleavedBuffers)) {
      const raw = d.interleavedBuffers[uuid].buffer
      if (raw in refs) d.interleavedBuffers[uuid].buffer = refs[raw]
    }
    if (d.arrayBuffers) {
      const next = {}
      for (const [raw, value] of Object.entries(d.arrayBuffers)) next[refs[raw] ?? `extra-${JSON.stringify(value)}`] = value
      d.arrayBuffers = next
    }
  }
  return g
}
function geometryCheck(label, geometry) {
  const json = geometry.toJSON()
  const r188 = normalizeGeometry(new THREE.BufferGeometryLoader().parse(structuredClone(json)).toJSON())
  const blood = normalizeGeometry(bloodJson(callText('geometryParse', [], JSON.stringify(json))))
  same(label, blood, r188)
}
{
  const g = new THREE.BufferGeometry()
  const pos = new THREE.Float32BufferAttribute(new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]), 3)
  pos.name = 'p'
  pos.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('position', pos)
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  g.setAttribute('uv', new THREE.Uint16BufferAttribute(new Uint16Array([0, 65535, 32768, 1, 2, 3]), 2, true))
  g.setAttribute('color', new THREE.Int8BufferAttribute(new Int8Array([-128, -1, 0, 1, 127, 50, 25, 10, 5]), 3, true))
  g.setAttribute('weight', new THREE.BufferAttribute(new Float64Array([0.5, -1.25, 1e300, 0]), 1))
  g.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6]), 1))
  const morph = new THREE.Float32BufferAttribute([9, 8, 7, 6, 5, 4, 3, 2, 1], 3)
  morph.name = 'morph'
  morph.setUsage(THREE.DynamicDrawUsage)
  g.morphAttributes.position = [morph, new THREE.Float32BufferAttribute([1, 1, 1, 2, 2, 2, 3, 3, 3], 3)]
  g.morphTargetsRelative = true
  g.addGroup(0, 3, 0)
  g.addGroup(3, 3, 1)
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(1, 2, 3), 4)
  g.name = 'geo'
  g.userData = { a: 'b' }
  geometryCheck('geometry full', g)
}
{
  const g = new THREE.InstancedBufferGeometry()
  g.instanceCount = 7
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  const inst = new THREE.InstancedBufferAttribute(new Float32Array([1, 2, 3, 4]), 2, false, 3)
  inst.name = 'inst'
  inst.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('offset', inst)
  g.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2]), 1))
  geometryCheck('instanced geometry', g)
}
{
  const g = new THREE.BufferGeometry()
  const ib = new THREE.InterleavedBuffer(new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), 6)
  ib.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0))
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3, true))
  geometryCheck('interleaved geometry', g)
}
{
  const g = new THREE.BufferGeometry()
  const iib = new THREE.InstancedInterleavedBuffer(new Uint16Array([0, 1, 2, 3, 4, 5, 6, 7]), 4, 2)
  iib.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('uv', new THREE.InterleavedBufferAttribute(iib, 2, 0))
  g.setAttribute('uv2', new THREE.InterleavedBufferAttribute(iib, 2, 2))
  geometryCheck('instanced interleaved geometry', g)
}
{
  const g = new THREE.BufferGeometry()
  const ib = new THREE.InterleavedBuffer(new Float64Array([0.5, -1.25, 1e300, -0, 3.5]), 2)
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 2, 0))
  const ib8 = new THREE.InterleavedBuffer(new Uint8Array([0, 1, 2, 3, 250, 251, 252, 253]), 2)
  g.setAttribute('bytes', new THREE.InterleavedBufferAttribute(ib8, 1, 1))
  const ib32 = new THREE.InterleavedBuffer(new Int32Array([-2147483648, 2147483647, -1, 0]), 2)
  g.setAttribute('ints', new THREE.InterleavedBufferAttribute(ib32, 2, 0))
  geometryCheck('interleaved element types', g)
}
{
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  const ib = new THREE.InterleavedBuffer(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]), 2)
  g.morphAttributes.position = [new THREE.InterleavedBufferAttribute(ib, 2, 0), new THREE.InterleavedBufferAttribute(ib, 2, 1)]
  geometryCheck('interleaved morph attributes', g)
}
{
  // drawcalls and offsets are the old names of groups; a null count is an infinite group.
  const legacy = {
    data: {
      attributes: { position: { itemSize: 3, type: 'Float32Array', array: [0, 0, 0, 1, 0, 0, 0, 1, 0], normalized: false } },
      drawcalls: [{ start: 0, count: 3, materialIndex: 0 }, { start: 1, count: null, materialIndex: 2 }],
    },
  }
  const r188 = normalizeGeometry(new THREE.BufferGeometryLoader().parse(structuredClone(legacy)).toJSON())
  const blood = normalizeGeometry(bloodJson(callText('geometryParse', [], JSON.stringify(legacy))))
  same('legacy drawcalls', blood, r188)
  const offsets = {
    data: {
      attributes: { position: { itemSize: 3, type: 'Float32Array', array: [0, 0, 0, 1, 0, 0, 0, 1, 0], normalized: false } },
      offsets: [{ start: 0, count: 2, materialIndex: 1 }],
    },
  }
  const r188Offsets = normalizeGeometry(new THREE.BufferGeometryLoader().parse(structuredClone(offsets)).toJSON())
  const bloodOffsets = normalizeGeometry(bloodJson(callText('geometryParse', [], JSON.stringify(offsets))))
  same('legacy offsets', bloodOffsets, r188Offsets)
}
{
  // Every typed array an attribute may hold (Float16Array is not in this Node runtime).
  const g = new THREE.BufferGeometry()
  const arrays = {
    a_i8: new THREE.Int8BufferAttribute(new Int8Array([-128, 127, 0, -1, 1, 2]), 2, true),
    a_u8: new THREE.Uint8BufferAttribute(new Uint8Array([0, 255, 128, 1, 2, 3]), 2),
    a_u8c: new THREE.Uint8ClampedBufferAttribute(new Uint8ClampedArray([0, 255, 128, 1, 2, 3]), 2, true),
    a_i16: new THREE.Int16BufferAttribute(new Int16Array([-32768, 32767, -1, 0, 1, 2]), 3, true),
    a_u16: new THREE.Uint16BufferAttribute(new Uint16Array([0, 65535, 1, 2, 3, 4]), 2),
    a_i32: new THREE.Int32BufferAttribute(new Int32Array([-2147483648, 2147483647, -1, 0, 1, 5]), 2, true),
    a_u32: new THREE.Uint32BufferAttribute(new Uint32Array([0, 4294967295, 1, 2, 3, 4]), 2),
    a_f32: new THREE.Float32BufferAttribute(new Float32Array([0.5, -1.5, 3.25, 1e30, 2, 3]), 2),
    a_f64: new THREE.BufferAttribute(new Float64Array([0.1, -2.5, 1e300, 4, 5, 6]), 2),
  }
  for (const [name, attribute] of Object.entries(arrays)) g.setAttribute(name, attribute)
  geometryCheck('typed array attributes', g)
}

// ---------- AnimationLoader ----------
// r188 AnimationClip.toJSON stores userData as a JSON string; the Blood answer carries the value.
function shapeClip(clip) {
  const json = JSON.parse(JSON.stringify(THREE.AnimationClip.toJSON(clip)))
  json.userData = JSON.parse(json.userData)
  // Blood holds boolean track values as 1 and 0.
  for (const track of json.tracks) {
    if (/^bool/i.test(track.values?.[0]?.toString?.() ?? '') || typeof track.values?.[0] === 'boolean') {
      track.values = track.values.map(v => (v ? 1 : 0))
    }
  }
  return json
}
{
  const clips = []
  {
    const tracks = [
      new THREE.NumberKeyframeTrack('a.visible', [0, 1, 2], [0, 1, 0]),
      new THREE.NumberKeyframeTrack('b', [0, 1], [1, 0], THREE.InterpolateDiscrete),
      new THREE.VectorKeyframeTrack('c.position', [0, 0.5, 1], [0, 0, 0, 1, 2, 3, 4, 5, 6], THREE.InterpolateSmooth),
      new THREE.ColorKeyframeTrack('d.color', [0, 1], [1, 0, 0, 0, 1, 0]),
      new THREE.QuaternionKeyframeTrack('e.quaternion', [0, 1], [0, 0, 0, 1, 0, 0.38268343, 0, 0.92387953]),
      new THREE.BooleanKeyframeTrack('f', [0, 1], [true, false]),
      new THREE.StringKeyframeTrack('g', [0, 1], ['a', 'b']),
      new THREE.VectorKeyframeTrack('i.morphTargetInfluences', [0.1, 0.3], [0, 1, 0, 0]),
    ]
    const clip = new THREE.AnimationClip('walk', 2, tracks, THREE.AdditiveAnimationBlendMode)
    clip.uuid = 'clip-uuid-1'
    clip.userData = { a: 1, b: 'x', c: [true, null] }
    clips.push(THREE.AnimationClip.toJSON(clip))
  }
  {
    const track = new THREE.NumberKeyframeTrack('h', [0, 1], [2, 3])
    track.settings = { inTangents: [0.1, 0.2], outTangents: [0.3, 0.4] }
    const clip = new THREE.AnimationClip('tangents', 1, [track])
    clip.uuid = 'clip-uuid-2'
    const json = THREE.AnimationClip.toJSON(clip)
    json.fps = 30
    clips.push(json)
  }
  {
    clips.push({
      name: 'legacy', duration: 1, uuid: 'clip-uuid-3', blendMode: 2500, userData: '{"k":1}',
      tracks: [
        { name: 'k1', type: 'number', keys: [{ time: 0, value: 5 }, { time: 1, value: 6 }] },
        { name: 'k2', type: 'vector', keys: [{ time: 0, value: [1, 2, 3] }, { time: 1, value: [4, 5, 6] }] },
      ],
    })
  }
  const r188 = new THREE.AnimationLoader().parse(structuredClone(clips)).map(shapeClip)
  const blood = bloodJson(callText('animationParse', [], JSON.stringify(clips)))
  same('AnimationLoader.parse', blood, r188)
  // An empty list loads as an empty array.
  same('AnimationLoader.parse empty', bloodJson(callText('animationParse', [], '[]')), [])
}

console.log(`${total} JSON loader and material JSON checks matched r188`)
