// The JSON loaders and Material.toJSON / Material.fromJSON of PRD-006 part c, compared with three r188.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { SunLight } from 'three/examples/jsm/lights/SunLight.js'
import { LightProbeGrid } from 'three/examples/jsm/lighting/LightProbeGrid.js'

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
// Two toJSON() answers differ only in their random or generated uuids: map them by first
// appearance on each side, then compare the whole value.
function normalizeUuids(v) {
  const ids = new Map()
  const walk = x => {
    if (typeof x === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x)) {
      if (!ids.has(x)) ids.set(x, `<id-${ids.size}>`)
      return ids.get(x)
    }
    if (Array.isArray(x)) return x.map(walk)
    if (x && typeof x === 'object') {
      const out = {}
      for (const k of Object.keys(x)) out[k] = walk(x[k])
      return out
    }
    return x
  }
  return walk(v)
}
// Every object key path in document order, to catch a key order that differs from r188.
function keyOrderPaths(v, path = '') {
  if (Array.isArray(v)) return v.flatMap((x, i) => keyOrderPaths(x, `${path}[${i}]`))
  if (v && typeof v === 'object') {
    const out = []
    for (const k of Object.keys(v)) {
      const at = `${path}.${k}`
      out.push(at)
      out.push(...keyOrderPaths(v[k], at))
    }
    return out
  }
  return []
}
function same(label, blood, r188) {
  // Blood answers as JSON text, where Infinity is null and undefined keys are gone.
  assert.deepStrictEqual(blood, JSON.parse(JSON.stringify(r188)), label)
  total++
}
function roundDeep(v) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return v
    return Number(v.toPrecision(10))
  }
  if (Array.isArray(v)) return v.map(roundDeep)
  if (v && typeof v === 'object') {
    const out = {}
    for (const key of Object.keys(v)) out[key] = roundDeep(v[key])
    return out
  }
  return v
}
function sameRounded(label, blood, r188) { same(label, roundDeep(blood), roundDeep(r188)) }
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


// ---------- ObjectLoader ----------
{
  const scene = new THREE.Scene()
  scene.name = 'world'
  scene.background = new THREE.Color(0x112233)
  scene.backgroundBlurriness = 0.25
  scene.backgroundIntensity = 1.25
  scene.backgroundRotation.set(0.1, 0.2, 0.3, 'YXZ')
  scene.environmentIntensity = 0.75
  scene.environmentRotation.set(0.4, 0.5, 0.6, 'ZXY')
  const fog = new THREE.Fog(0x334455, 2, 20)
  fog.name = 'haze'
  scene.fog = fog
  scene.layers.mask = 3
  scene.userData = { level: 2, tag: 'root' }
  scene.matrixAutoUpdate = false
  scene.matrix.makeTranslation(7, 8, 9)

  const envTex = new THREE.DataTexture(new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160]), 2, 2)
  envTex.name = 'env'
  envTex.colorSpace = THREE.SRGBColorSpace
  envTex.wrapS = THREE.RepeatWrapping
  envTex.wrapT = THREE.MirroredRepeatWrapping
  envTex.magFilter = THREE.NearestFilter
  envTex.minFilter = THREE.LinearMipmapNearestFilter
  envTex.anisotropy = 4
  envTex.channel = 1
  envTex.offset.set(0.25, 0.5)
  envTex.repeat.set(2, 3)
  envTex.center.set(0.1, 0.2)
  envTex.rotation = 0.75
  envTex.flipY = true
  envTex.generateMipmaps = true
  envTex.premultiplyAlpha = true
  envTex.unpackAlignment = 2
  envTex.normalized = true
  envTex.internalFormat = 'RGBA8'
  envTex.userData = { k: 'v', n: 3 }
  scene.environment = envTex

  const persp = new THREE.PerspectiveCamera(35, 1.5, 0.5, 100)
  persp.name = 'cam'
  persp.focus = 10
  persp.zoom = 2
  persp.filmGauge = 50
  persp.filmOffset = 3
  persp.setViewOffset(100, 200, 10, 20, 50, 100)
  persp.position.set(1, 2, 3)
  persp.rotation.set(0.2, 0.3, 0.4, 'ZYX')
  persp.scale.set(1, 2, 3)
  persp.up.set(0, 0, 1)
  scene.add(persp)

  const ortho = new THREE.OrthographicCamera(-5, 5, 4, -3, 0.1, 50)
  ortho.name = 'ocam'
  ortho.zoom = 1.5
  ortho.setViewOffset(80, 40, 1, 2, 20, 10)
  ortho.position.set(4, 5, 6)
  ortho.layers.mask = 5
  scene.add(ortho)
  scene.add(new THREE.Camera(), new THREE.ArrayCamera(), new THREE.CubeCamera(0.1, 10, new THREE.CubeRenderTarget(1)))
  for (const light of [new THREE.IESSpotLight(), new THREE.ProjectorLight()]) scene.add(light.target, light)

  const baseLight = new THREE.Light(0x102030, 0.4)
  baseLight.name = 'bare'
  scene.add(baseLight)
  scene.add(new LightProbeGrid())

  const ambient = new THREE.AmbientLight(0x101010, 0.5)
  ambient.name = 'amb'
  scene.add(ambient)

  const hemi = new THREE.HemisphereLight(0xabcdef, 0x123456, 1.5)
  hemi.name = 'hemi'
  scene.add(hemi)

  const dir = new THREE.DirectionalLight(0xff8800, 2.5)
  dir.name = 'sun'
  dir.castShadow = true
  dir.receiveShadow = true
  dir.position.set(3, 4, 5)
  dir.shadow.intensity = 0.8
  dir.shadow.bias = -0.001
  dir.shadow.normalBias = 0.02
  dir.shadow.radius = 3
  dir.shadow.autoUpdate = false
  dir.shadow.blurSamples = 8
  dir.shadow.mapSize.set(512, 1024)
  dir.shadow.mapType = 2
  dir.shadow.mapSize.set(512, 1024)
  dir.shadow.camera.left = -10
  dir.shadow.camera.right = 10
  dir.shadow.camera.top = 8
  dir.shadow.camera.bottom = -8
  dir.shadow.camera.near = 0.5
  dir.shadow.camera.far = 40
  dir.shadow.camera.zoom = 2
  dir.shadow.camera.setViewOffset(80, 40, 1, 2, 20, 10)
  dir.target.name = 'dir-target'
  dir.target.position.set(1, 0, 0)
  scene.add(dir.target)
  scene.add(dir)

  const point = new THREE.PointLight(0x2211ff, 1.25, 30, 1.5)
  point.name = 'point'
  point.position.set(-2, 3, 1)
  point.shadow.bias = -0.005
  point.shadow.mapSize.set(256, 256)
  scene.add(point)

  const spot = new THREE.SpotLight(0x00ffdd, 3, 25, 0.6, 0.3, 1.2)
  spot.name = 'spot'
  spot.map = envTex
  spot.position.set(0, 5, 0)
  spot.shadow.focus = 2
  spot.shadow.aspect = 1.5
  spot.shadow.bias = -0.002
  spot.target.name = 'spot-target'
  spot.target.position.set(0, 0, -5)
  scene.add(spot.target)
  scene.add(spot)

  const rect = new THREE.RectAreaLight(0xff00ff, 4, 6, 3)
  rect.name = 'rect'
  rect.position.set(2, 2, 2)
  scene.add(rect)

  const sh = new THREE.SphericalHarmonics3()
  sh.coefficients[0].set(0.5, 0.25, 0.125)
  sh.coefficients[1].set(-0.1, 0.2, -0.3)
  sh.coefficients[8].set(0.05, 0.06, 0.07)
  const probe = new THREE.LightProbe(sh, 0.75)
  probe.name = 'probe'
  scene.add(probe)

  const stdMat = new THREE.MeshStandardMaterial({ color: 0x336699 })
  stdMat.name = 'std'
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 3, 1, 1, 1), stdMat)
  box.name = 'box'
  box.position.set(1, 2, 3)
  box.userData = { picked: true, list: [1, 2] }
  box.castShadow = true
  box.visible = false
  box.frustumCulled = false
  box.renderOrder = 4
  box.static = true
  box.layers.mask = 9
  box.pivot = new THREE.Vector3(0.5, 0.5, 0)
  box.morphTargetDictionary = { open: 0, shut: 1 }
  box.morphTargetInfluences = [0.25, 0.75]
  box.updateMatrix()
  scene.add(box)
  const twin = new THREE.Mesh(box.geometry, stdMat)
  twin.name = 'twin'
  scene.add(twin)

  const freeMat = new THREE.MeshBasicMaterial({ color: 0x445566 })
  const instGeo = new THREE.SphereGeometry(0.5, 4, 3)
  const inst = new THREE.InstancedMesh(instGeo, freeMat, 2)
  inst.name = 'inst'
  inst.setMatrixAt(0, new THREE.Matrix4().makeTranslation(1, 2, 3))
  inst.setMatrixAt(1, new THREE.Matrix4().makeRotationX(0.5).setPosition(4, 5, 6))
  inst.setColorAt(0, new THREE.Color(0xff0000))
  inst.setColorAt(1, new THREE.Color(0x00ff00))
  inst.morphTexture = envTex
  inst.count = 1
  scene.add(inst)

  const bone0 = new THREE.Bone()
  bone0.name = 'b0'
  bone0.position.set(0, 1, 0)
  const bone1 = new THREE.Bone()
  bone1.name = 'b1'
  bone1.position.set(0, 2, 0)
  bone0.add(bone1)
  const skeleton = new THREE.Skeleton([bone0, bone1])
  const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 2, 1, 1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x888888 }))
  skinned.name = 'skin'
  skinned.bind(skeleton)
  skinned.bindMode = THREE.DetachedBindMode
  skinned.bindMatrix.set(1, 0, 0, 5, 0, 1, 0, 6, 0, 0, 1, 7, 0, 0, 0, 1)
  scene.add(bone0)
  scene.add(skinned)

  const lod = new THREE.LOD()
  lod.name = 'lod'
  lod.autoUpdate = false
  lod.transition = true
  const lod0 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x111111 }))
  lod0.name = 'l0'
  lod0.position.set(1, 0, 0)
  const lod1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x222222 }))
  lod1.name = 'l1'
  lod.addLevel(lod0, 0)
  lod.addLevel(lod1, 10, 2)
  scene.add(lod)

  const lineBasic = new THREE.LineBasicMaterial({ color: 0xabcdef })
  const line = new THREE.Line(new THREE.BoxGeometry(1, 1, 1, 1, 1, 1), lineBasic)
  line.name = 'line'
  scene.add(line)
  const lineLoop = new THREE.LineLoop(new THREE.BoxGeometry(1, 1, 1, 1, 1, 1), lineBasic)
  lineLoop.name = 'loop'
  scene.add(lineLoop)
  const lineSeg = new THREE.LineSegments(new THREE.BoxGeometry(1, 1, 1, 2, 1, 1), [lineBasic, lineBasic])
  lineSeg.name = 'segs'
  scene.add(lineSeg)
  const points = new THREE.Points(new THREE.SphereGeometry(0.2, 4, 2), new THREE.PointsMaterial({ color: 0x123123 }))
  points.name = 'pts'
  scene.add(points)

  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x654321 }))
  sprite.name = 'sp'
  sprite.center.set(0.25, 0.75)
  sprite.position.set(0, 0, 2)
  scene.add(sprite)

  const group = new THREE.Group()
  group.name = 'grp'
  const child = new THREE.Object3D()
  child.name = 'child'
  child.position.set(9, 8, 7)
  group.add(child)
  scene.add(group)

  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(4, 0)
  shape.lineTo(4, 3)
  shape.lineTo(0, 3)
  shape.closePath()
  const hole = new THREE.Path()
  hole.moveTo(1, 1)
  hole.lineTo(2, 1)
  hole.lineTo(2, 2)
  hole.lineTo(1, 2)
  hole.closePath()
  shape.holes.push(hole)
  const shapeGeo = new THREE.ShapeGeometry(shape, 4)
  const shapeMesh = new THREE.Mesh(shapeGeo, new THREE.MeshBasicMaterial({ color: 0x777777 }))
  shapeMesh.name = 'shape-mesh'
  scene.add(shapeMesh)

  // The key order of the options object is r188's output order; match Blood's fixed order.
  const extrudeGeo = new THREE.ExtrudeGeometry(shape, { curveSegments: 3, depth: 2, bevelEnabled: false })
  const extrudeMesh = new THREE.Mesh(extrudeGeo, new THREE.MeshBasicMaterial({ color: 0x778888 }))
  extrudeMesh.name = 'extrude-mesh'
  scene.add(extrudeMesh)

  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)])
  const tubeGeo = new THREE.TubeGeometry(curve, 8, 0.25, 5, false)
  const tubeMesh = new THREE.Mesh(tubeGeo, new THREE.MeshBasicMaterial({ color: 0x887777 }))
  tubeMesh.name = 'tube-mesh'
  scene.add(tubeMesh)

  const customGeo = new THREE.BufferGeometry()
  customGeo.name = 'custom'
  customGeo.userData = { tag: 'g' }
  customGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  customGeo.setIndex(new THREE.Uint16BufferAttribute([0, 1, 2], 1))
  customGeo.addGroup(0, 3, 0)
  const customMesh = new THREE.Mesh(customGeo, new THREE.MeshBasicMaterial({ color: 0x999999 }))
  customMesh.name = 'custom-mesh'
  scene.add(customMesh)

  const batchMat = new THREE.MeshBasicMaterial({ color: 0x123456 })
  const batch = new THREE.BatchedMesh(6, 72, 108, batchMat)
  batch.name = 'batch'
  batch.perObjectFrustumCulled = false
  batch.sortObjects = false
  const bg0 = batch.addGeometry(new THREE.BoxGeometry(1, 1, 1, 1, 1, 1))
  const bg1 = batch.addGeometry(new THREE.BoxGeometry(2, 1, 1, 1, 1, 1))
  const bi0 = batch.addInstance(bg0)
  const bi1 = batch.addInstance(bg0)
  const bi2 = batch.addInstance(bg1)
  batch.setMatrixAt(bi0, new THREE.Matrix4().makeTranslation(1, 0, 0))
  batch.setMatrixAt(bi1, new THREE.Matrix4().makeTranslation(2, 0, 0))
  batch.setMatrixAt(bi2, new THREE.Matrix4().makeScale(2, 1, 1))
  batch.setColorAt(bi0, new THREE.Color(0xff0000))
  batch.setColorAt(bi1, new THREE.Color(0x00ff00))
  batch.setColorAt(bi2, new THREE.Color(0x0000ff))
  batch.setVisibleAt(bi1, false)
  batch.computeBoundingBox()
  batch.computeBoundingSphere()
  scene.add(batch)

  const clip = new THREE.AnimationClip('move', 1, [new THREE.VectorKeyframeTrack('box.position', [0, 1], [0, 0, 0, 1, 2, 3])])
  clip.uuid = 'clip-anim-1'
  box.animations = [clip]

  const json = JSON.parse(JSON.stringify(scene.toJSON()))

  // Object3D.toJSON: a scene built the same way in Blood writes what r188 writes, and both
  // ObjectLoaders read it back to the same JSON.
  // The add-on SunLight has no r188 loader case. Its shadow makes the generic fallback throw.
  const sun = JSON.parse(JSON.stringify(new SunLight().toJSON()))
  const bloodSun = bloodJson(decode(Number(e.sunJSON(OUTPUT, OUT_LEN))))
  assert.deepEqual(normalizeUuids(bloodSun), normalizeUuids(sun))
  assert.deepEqual(keyOrderPaths(bloodSun), keyOrderPaths(sun))
  for (const input of [sun, bloodSun]) assert.throws(() => new THREE.ObjectLoader().parse(input), TypeError)

  const bloodToJSON = bloodJson(decode(Number(e.sceneJSON(OUTPUT, OUT_LEN))))
  assert.deepEqual(normalizeUuids(bloodToJSON), normalizeUuids(json), 'Object3D.toJSON scene')
  assert.deepEqual(keyOrderPaths(bloodToJSON), keyOrderPaths(json), 'Object3D.toJSON scene key order')
  const bloodRoundTrip = bloodJson(callText('objectRoundTrip', [], JSON.stringify(bloodToJSON)))
  assert.deepEqual(bloodRoundTrip.textures.slice(1), bloodToJSON.textures.slice(1), "BatchedMesh texture identities")
  const r188FromBlood = JSON.parse(JSON.stringify(new THREE.ObjectLoader().parse(structuredClone(bloodToJSON)).toJSON()))
  // r188 loads Camera, CubeCamera and bare Light as Object3D. Compare against its own loader on the reference scene.
  const r188RoundTrip = JSON.parse(JSON.stringify(new THREE.ObjectLoader().parse(structuredClone(json)).toJSON()))
  assert.deepEqual(normalizeUuids(bloodRoundTrip), normalizeUuids(r188RoundTrip), 'Blood ObjectLoader round trip')
  assert.deepEqual(normalizeUuids(r188FromBlood), normalizeUuids(r188RoundTrip), 'r188 ObjectLoader reads Blood JSON')

  const vec = v => [v.x, v.y, v.z]
  const rgb = c => [c.r, c.g, c.b]
  const matArray = m => Array.from(m.toArray())
  const jsonItems = (value, key) => (value && value[key]) || []

  function textureSummary(t) {
    const out = {
      uuid: t.uuid, name: t.name, isCube: t.isCubeTexture === true, mapping: t.mapping,
      channel: t.channel, wrapS: t.wrapS, wrapT: t.wrapT, magFilter: t.magFilter, minFilter: t.minFilter,
      anisotropy: t.anisotropy, format: t.format, type: t.type, internalFormat: t.internalFormat,
      colorSpace: t.colorSpace, flipY: t.flipY, generateMipmaps: t.generateMipmaps,
      mipmapsAutoUpdate: t.mipmapsAutoUpdate, premultiplyAlpha: t.premultiplyAlpha,
      unpackAlignment: t.unpackAlignment, compareFunction: t.compareFunction === undefined ? null : t.compareFunction, normalized: t.normalized,
      rotation: t.rotation, offset: [t.offset.x, t.offset.y], repeat: [t.repeat.x, t.repeat.y],
      center: [t.center.x, t.center.y], userData: t.userData, versioned: t.version > 0,
    }
    const data = t.source ? t.source.data : null
    const img = { width: 0, height: 0, count: 1, bytes: [] }
    if (Array.isArray(data) && data.length > 0) {
      const first = data[0].image || data[0]
      img.width = first.width || 0
      img.height = first.height || 0
      img.count = data.length
      const bytes = []
      for (const face of data) { const im = face.image || face; for (const b of (im.data || [])) bytes.push(b) }
      img.bytes = bytes
    } else if (data && data.data) {
      img.width = data.width || 0
      img.height = data.height || 0
      img.bytes = Array.from(new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.byteLength))
    }
    out.image = img
    return out
  }

  function attributeSummary(a) {
    const arr = a.array
    return {
      itemSize: a.itemSize, count: a.count, normalized: a.normalized, name: a.name,
      head: Array.from(arr).slice(0, 24),
    }
  }

  function geometrySummary(g) {
    const out = {
      uuid: g.uuid, type: g.type, name: g.name,
      instanced: g.isInstancedBufferGeometry === true,
    }
    if (g.isInstancedBufferGeometry === true) out.instanceCount = g.instanceCount
    const keys = Object.keys(g.attributes)
    out.attributeKeys = keys
    out.attributes = {}
    for (const key of keys) out.attributes[key] = attributeSummary(g.attributes[key])
    if (g.index !== null && g.index !== undefined) out.index = attributeSummary(g.index)
    out.groups = g.groups.map(gr => ({ start: gr.start, count: gr.count, materialIndex: gr.materialIndex }))
    return out
  }

  function materialSummary(m) {
    return { uuid: m.uuid, type: m.type, name: m.name, color: m.color ? rgb(m.color) : [1, 1, 1] }
  }

  function shapeSummary(s) {
    return {
      uuid: s.uuid, type: s.type, autoClose: s.autoClose,
      arcLengthDivisions: s.arcLengthDivisions,
      currentPoint: [s.currentPoint.x, s.currentPoint.y],
      curves: s.curves.map(c => c.type),
      holes: s.holes.length,
    }
  }

  function skeletonSummary(s) {
    return {
      uuid: s.uuid,
      bones: s.bones.map(b => b.uuid),
      boneInverses: s.boneInverses.map(m => matArray(m)),
    }
  }

  function fogSummary(f) {
    if (f.isFog) return { type: 'Fog', name: f.name, color: rgb(f.color), near: f.near, far: f.far }
    return { type: 'FogExp2', name: f.name, color: rgb(f.color), density: f.density }
  }

  function shadowSummary(sh, spot) {
    const out = {
      intensity: sh.intensity, bias: sh.bias, normalBias: sh.normalBias, radius: sh.radius,
      autoUpdate: sh.autoUpdate, blurSamples: sh.blurSamples,
    }
    if (spot) { out.focus = sh.focus; out.aspect = sh.aspect }
    out.mapSize = [sh.mapSize.x, sh.mapSize.y]
    out.mapType = sh.mapType
    out.camera = objectSummary(sh.camera)
    return out
  }

  function objectSummary(obj) {
    const out = {
      type: obj.type, uuid: obj.uuid, name: obj.name,
      castShadow: obj.castShadow, receiveShadow: obj.receiveShadow, visible: obj.visible,
      frustumCulled: obj.frustumCulled, renderOrder: obj.renderOrder, static: obj.static,
      matrixAutoUpdate: obj.matrixAutoUpdate, matrixWorldAutoUpdate: obj.matrixWorldAutoUpdate,
      layers: obj.layers.mask, matrix: matArray(obj.matrix), up: vec(obj.up),
    }
    if (obj.pivot !== null && obj.pivot !== undefined) out.pivot = vec(obj.pivot)
    out.position = vec(obj.position)
    out.quaternion = [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w]
    out.scale = vec(obj.scale)
    if (obj.morphTargetDictionary !== undefined) out.morphTargetDictionary = Object.assign({}, obj.morphTargetDictionary)
    if (obj.morphTargetInfluences !== undefined) out.morphTargetInfluences = Array.from(obj.morphTargetInfluences)
    if (Object.keys(obj.userData).length > 0) out.userData = obj.userData
    if (obj.animations.length > 0) out.animations = obj.animations.map(a => a.uuid)
    if (obj.isScene) {
      if (obj.background && obj.background.isColor) out.background = rgb(obj.background)
      if (obj.background && obj.background.isTexture) out.backgroundTexture = obj.background.uuid
      if (obj.environment) out.environment = obj.environment.uuid
      if (obj.fog) out.fog = fogSummary(obj.fog)
      out.backgroundBlurriness = obj.backgroundBlurriness
      out.backgroundIntensity = obj.backgroundIntensity
      out.backgroundRotation = obj.backgroundRotation.toArray()
      out.environmentIntensity = obj.environmentIntensity
      out.environmentRotation = obj.environmentRotation.toArray()
    }
    if (obj.isCamera) {
      if (obj.isPerspectiveCamera) {
        out.fov = obj.fov; out.aspect = obj.aspect; out.focus = obj.focus
        out.filmGauge = obj.filmGauge; out.filmOffset = obj.filmOffset
      }
      if (obj.isOrthographicCamera) {
        out.left = obj.left; out.right = obj.right; out.top = obj.top; out.bottom = obj.bottom
      }
      out.near = obj.near; out.far = obj.far; out.zoom = obj.zoom
      if (obj.view && obj.view.enabled) {
        const v = obj.view
        out.view = { enabled: v.enabled, fullWidth: v.fullWidth, fullHeight: v.fullHeight, offsetX: v.offsetX, offsetY: v.offsetY, width: v.width, height: v.height }
      }
    }
    if (obj.isLight) {
      out.color = rgb(obj.color); out.intensity = obj.intensity
      if (obj.isHemisphereLight) out.groundColor = rgb(obj.groundColor)
      if (obj.isPointLight || obj.isSpotLight) { out.distance = obj.distance; out.decay = obj.decay }
      if (obj.isSpotLight) { out.angle = obj.angle; out.penumbra = obj.penumbra; out.map = obj.map ? obj.map.uuid : 'none' }
      if (obj.isRectAreaLight) { out.width = obj.width; out.height = obj.height }
      if (obj.isDirectionalLight || obj.isSpotLight) {
        const targetUuid = obj.target.uuid
        out.target = obj.getObjectByProperty('uuid', targetUuid) !== undefined ? targetUuid : 'unresolved'
      }
      if (obj.shadow) out.shadow = shadowSummary(obj.shadow, obj.isSpotLight === true)
      if (obj.isLightProbe) out.sh = obj.sh.toArray()
    }
    if (obj.isMesh) {
      out.geometry = geometrySummary(obj.geometry)
      out.material = materialSummary(obj.material)
      out.count = obj.count
      if (obj.isInstancedMesh) {
        out.instanceMatrix = Array.from(obj.instanceMatrix.array)
        if (obj.instanceColor !== null) out.instanceColor = Array.from(obj.instanceColor.array)
        if (obj.morphTexture !== null && obj.morphTexture !== undefined) out.morphTexture = obj.morphTexture.uuid
      }
      if (obj.isSkinnedMesh) {
        out.bindMode = obj.bindMode
        out.bindMatrix = matArray(obj.bindMatrix)
        out.skeleton = skeletonSummary(obj.skeleton)
      }
    }
    if (obj.isLine || obj.isPoints) out.geometry = geometrySummary(obj.geometry)
    if (obj.isSprite) out.center = [obj.center.x, obj.center.y]
    if (obj.isLOD) {
      out.autoUpdate = obj.autoUpdate
      out.transition = obj.transition
      out.levels = obj.levels.map(l => ({ object: l.object.uuid, distance: l.distance, hysteresis: l.hysteresis }))
    }
    out.children = obj.children.map(child => objectSummary(child))
    return out
  }

  function parseWith(loader, input, register) {
    const animations = loader.parseAnimations(input.animations)
    const shapes = loader.parseShapes(input.shapes)
    const geometries = loader.parseGeometries(input.geometries, shapes)
    const images = loader.parseImages(input.images)
    const textures = loader.parseTextures(input.textures, images)
    const materials = loader.parseMaterials(input.materials, textures)
    const object = loader.parseObject(input.object, geometries, materials, textures, animations)
    const skeletons = loader.parseSkeletons(input.skeletons, object)
    loader.bindSkeletons(object, skeletons)
    loader.bindLightTargets(object)
    return { animations, shapes, geometries, textures, materials, object, skeletons }
  }

  function partsSummary(parsed, input) {
    return {
      object: objectSummary(parsed.object),
      shapes: jsonItems(input, 'shapes').map(item => shapeSummary(parsed.shapes[item.uuid])),
      geometries: jsonItems(input, 'geometries').map(item => geometrySummary(parsed.geometries[item.uuid])),
      textures: jsonItems(input, 'textures').map(item => textureSummary(parsed.textures[item.uuid])),
      materials: jsonItems(input, 'materials').map(item => materialSummary(parsed.materials[item.uuid])),
      animations: jsonItems(input, 'animations').map(item => {
        const clip = parsed.animations[item.uuid]
        return { uuid: clip.uuid, name: clip.name, duration: clip.duration }
      }),
      skeletons: jsonItems(input, 'skeletons').map(item => skeletonSummary(parsed.skeletons[item.uuid])),
    }
  }

  const r188Parts = partsSummary(parseWith(new THREE.ObjectLoader(), structuredClone(json)), json)
  const bloodParts = bloodJson(callText('objectParts', [], JSON.stringify(json)))
  sameRounded('ObjectLoader parts', bloodParts, r188Parts)

  const r188Whole = objectSummary(new THREE.ObjectLoader().parse(structuredClone(json)))
  const bloodWhole = bloodJson(callText('objectParse', [], JSON.stringify(json)))
  sameRounded('ObjectLoader parse', bloodWhole, r188Whole)

  // Registered custom geometry through ObjectLoader.registerGeometry.
  let calls = 0
  class MyGen extends THREE.BufferGeometry {
    static fromJSON(data) {
      calls++
      return new THREE.BoxGeometry(data.extra, 1, 1)
    }
  }
  THREE.ObjectLoader.registerGeometry('MyGen', MyGen)
  const customJson = {
    geometries: [{ uuid: 'g-my', type: 'MyGen', extra: 3 }],
    object: { type: 'Mesh', uuid: 'm-my', geometry: 'g-my', material: 'none' },
  }
  const customR188 = new THREE.ObjectLoader()
  const r188CustomGeo = customR188.parseGeometries(customJson.geometries, {})
  const r188Custom = geometrySummary(r188CustomGeo['g-my'])
  const bloodCustom = bloodJson(callText('objectRegistered', [], JSON.stringify(customJson)))
  sameRounded('ObjectLoader.registerGeometry', bloodCustom, r188Custom)

  // A cube data texture, a FogExp2 scene and a legacy PointCloud object.
  const cubeJson = {
    images: [{ uuid: 'img-cube', url: [0, 1, 2, 3, 4, 5].map(i => ({ data: [i + 1, i + 2, i + 3, 255], width: 1, height: 1, type: 'Uint8Array' })) }],
    textures: [{
      uuid: 'tex-cube', name: 'cube', image: 'img-cube', mapping: 301, channel: 0,
      repeat: [1, 1], offset: [0, 0], center: [0, 0], rotation: 0, wrap: [1001, 1001],
      format: 1023, internalFormat: null, type: 1009, normalized: false, colorSpace: 'srgb',
      minFilter: 1008, magFilter: 1006, anisotropy: 1, flipY: false, generateMipmaps: true,
      mipmapsAutoUpdate: true, premultiplyAlpha: false, unpackAlignment: 4, userData: {},
    }],
    materials: [{ uuid: 'mat-basic', type: 'MeshBasicMaterial', color: 16777215, name: 'basic' }],
    geometries: [{ uuid: 'geo-1', type: 'BufferGeometry', name: 'tri', data: { attributes: { position: { itemSize: 3, type: 'Float32Array', array: [0, 0, 0, 1, 0, 0, 0, 1, 0], normalized: false } } } }],
    object: {
      uuid: 'scene-2', type: 'Scene', name: 's2',
      background: 'tex-cube',
      fog: { type: 'FogExp2', color: 1122867, density: 0.25, name: 'exp' },
      children: [{ uuid: 'pc-1', type: 'PointCloud', material: 'mat-basic', geometry: 'geo-1' }],
    },
  }
  // r188 tests cube data images with instanceof HTMLImageElement, which Node does not define.
  if (!('HTMLImageElement' in globalThis)) globalThis.HTMLImageElement = class {}
  const r188Cube = partsSummary(parseWith(new THREE.ObjectLoader(), structuredClone(cubeJson)), cubeJson)
  const bloodCube = bloodJson(callText('objectParts', [], JSON.stringify(cubeJson)))
  sameRounded('ObjectLoader cube texture and FogExp2', bloodCube, r188Cube)
}

// ---------- Object3D.toJSON: background texture, shared texture and FogExp2 ----------
{
  const scene = new THREE.Scene()
  scene.name = 'bgtex'
  const bgTex = new THREE.DataTexture(new Uint8Array([1, 2, 3, 4]), 1, 1)
  bgTex.name = 'bg'
  scene.background = bgTex
  scene.environment = bgTex
  const fog = new THREE.FogExp2(0x112233, 0.25)
  fog.name = 'exp2'
  scene.fog = fog
  const mat = new THREE.MeshBasicMaterial({ color: 0x445566 })
  mat.name = 'm2'
  mat.map = bgTex
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 1, 1, 1), mat)
  mesh.name = 'b2'
  scene.add(mesh)
  const json = JSON.parse(JSON.stringify(scene.toJSON()))
  const blood = bloodJson(decode(Number(e.scene2JSON(OUTPUT, OUT_LEN))))
  assert.deepEqual(normalizeUuids(blood), normalizeUuids(json), 'Object3D.toJSON texture scene')
  assert.deepEqual(keyOrderPaths(blood), keyOrderPaths(json), 'Object3D.toJSON texture scene key order')
  const bloodRoundTrip = bloodJson(callText('objectRoundTrip', [], JSON.stringify(blood)))
  assert.deepEqual(normalizeUuids(bloodRoundTrip), normalizeUuids(blood), 'Blood ObjectLoader texture round trip')
  const r188FromBlood = JSON.parse(JSON.stringify(new THREE.ObjectLoader().parse(structuredClone(blood)).toJSON()))
  assert.deepEqual(normalizeUuids(r188FromBlood), normalizeUuids(json), 'r188 ObjectLoader texture scene from Blood JSON')
}



// ---------- NodeLoader, NodeMaterialLoader, NodeObjectLoader, AudioLoader ----------
{
  const manager = new THREE.LoadingManager()
  const withManager = new THREE.NodeLoader(manager)
  const plain = new THREE.NodeLoader()
  class MyNode extends THREE.ConstNode { constructor() { super(5) } }
  class FloatNode extends THREE.ConstNode { constructor() { super(2) } }
  const tex = new THREE.Texture()
  tex.uuid = 'tex-1'
  const textures = { t: tex }
  const setTexturesReturnsLoader = plain.setTextures(textures) === plain
  const got = plain.textures
  const textureUuids = {}
  for (const key of Object.keys(got)) textureUuids[key] = got[key].uuid
  const setNodesReturnsLoader = plain.setNodes({ MyNode, FloatNode }) === plain
  const nodeKeys = {}
  for (const key of Object.keys(plain.nodes)) nodeKeys[key] = true
  const r188 = {
    customManager: withManager.manager === manager,
    defaultManager: plain.manager === THREE.DefaultLoadingManager,
    setTexturesReturnsLoader,
    textureUuids,
    setNodesReturnsLoader,
    nodeKeys,
    createdValues: [plain.createNodeFromType('MyNode').value, plain.createNodeFromType('FloatNode').value, plain.createNodeFromType('Missing').value],
  }
  const blood = bloodJson(decode(Number(e.nodeLoaderSummary(OUTPUT, OUT_LEN))))
  sameRounded('NodeLoader', blood, r188)
}
{
  const rgb = c => [c.r, c.g, c.b]
  const manager = new THREE.LoadingManager()
  const l = new THREE.NodeMaterialLoader(manager)
  const plain = new THREE.NodeMaterialLoader()
  const nodes = { n1: new THREE.ConstNode(5), n2: new THREE.ConstNode(2) }
  const setNodesReturnsLoader = l.setNodes(nodes) === l
  const gotNodes = l.nodes
  const nodeKeys = {}
  const nodeValues = {}
  for (const key of Object.keys(gotNodes)) { nodeKeys[key] = true; nodeValues[key] = gotNodes[key].value }
  class MyNodeMat extends THREE.MeshBasicNodeMaterial {}
  const setNodeMaterialsReturnsLoader = l.setNodeMaterials({ MyNodeMat }) === l
  const materialKeys = {}
  for (const key of Object.keys(l.nodeMaterials)) materialKeys[key] = true
  const materialJson = { type: 'MyNodeMat', uuid: 'mat-1', name: 'custom', color: 3368601, inputNodes: { colorNode: 'n1', opacityNode: 'n2' } }
  const material = l.parse(structuredClone(materialJson))
  const plainMat = plain.parse({ type: 'MeshBasicMaterial', uuid: 'm2', color: 3368601 })
  const r188 = {
    customManager: l.manager === manager,
    defaultManager: plain.manager === THREE.DefaultLoadingManager,
    defaultNodeCount: 0,
    defaultMaterialCount: 0,
    setNodesReturnsLoader,
    nodeKeys,
    nodeValues,
    setNodeMaterialsReturnsLoader,
    materialKeys,
    material: {
      uuid: material.uuid, name: material.name, type: material.type, color: rgb(material.color),
      colorNodeValue: material.colorNode.value, opacityNodeValue: material.opacityNode.value,
    },
    plain: { uuid: plainMat.uuid, type: plainMat.type, color: rgb(plainMat.color) },
  }
  // The Blood side parses once with the same setup.
  const blood = bloodJson(decode(Number(e.nodeMaterialLoaderSummary(OUTPUT, OUT_LEN))))
  sameRounded('NodeMaterialLoader', blood, r188)
}
{
  const rgb = c => [c.r, c.g, c.b]
  const manager = new THREE.LoadingManager()
  const l = new THREE.NodeObjectLoader(manager)
  const plain = new THREE.NodeObjectLoader()
  class MyNode extends THREE.ConstNode { constructor() { super(5) } }
  class MyNodeMat extends THREE.MeshBasicNodeMaterial {}
  const setNodesReturnsLoader = l.setNodes({ MyNode }) === l
  const setNodeMaterialsReturnsLoader = l.setNodeMaterials({ MyNodeMat }) === l
  const nodeKeys = {}
  for (const key of Object.keys(l.nodes)) nodeKeys[key] = true
  const materialKeys = {}
  for (const key of Object.keys(l.nodeMaterials)) materialKeys[key] = true
  const sceneJson = {
    materials: [{ uuid: 'm-1', type: 'MyNodeMat', name: 'nm', color: 1122867 }],
    object: {
      type: 'Group', uuid: 'g-1', name: 'root',
      children: [{ type: 'Mesh', uuid: 'mesh-1', name: 'mesh', material: 'm-1' }],
    },
  }
  const root = l.parse(structuredClone(sceneJson))
  const r188 = {
    customManager: l.manager === manager,
    defaultManager: plain.manager === THREE.DefaultLoadingManager,
    defaultNodeCount: Object.keys(new THREE.NodeObjectLoader().nodes).length,
    defaultMaterialCount: Object.keys(new THREE.NodeObjectLoader().nodeMaterials).length,
    setNodesReturnsLoader,
    nodeKeys,
    setNodeMaterialsReturnsLoader,
    materialKeys,
    parsed: {
      type: root.type, uuid: root.uuid, name: root.name,
      children: root.children.map(child => ({
        type: child.type, uuid: child.uuid, name: child.name,
        ...(child.isMesh ? {
          material: { uuid: child.material.uuid, type: child.material.type, name: child.material.name, color: rgb(child.material.color) },
          geometryType: child.geometry.type,
        } : {}),
      })),
    },
  }
  const blood = bloodJson(callText('nodeObjectLoaderSummary', [], JSON.stringify(sceneJson)))
  sameRounded('NodeObjectLoader', blood, r188)
}
{
  const manager = new THREE.LoadingManager()
  const l = new THREE.AudioLoader(manager)
  const plain = new THREE.AudioLoader()
  const r188 = {
    customManager: l.manager === manager,
    defaultManager: plain.manager === THREE.DefaultLoadingManager,
    setPathReturnsLoader: l.setPath('textures/') === l,
    path: l.path,
  }
  const blood = bloodJson(decode(Number(e.audioLoaderSummary(OUTPUT, OUT_LEN))))
  sameRounded('AudioLoader.new', blood, r188)
}


console.log(`${total} JSON loader and material JSON checks matched r188`)
