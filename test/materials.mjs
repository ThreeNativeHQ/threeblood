// Compares every member of every built-in material class of PRD-018 part a with three r188:
// defaults, changed values, version after each change, plus the method and live-reference cases.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
const { Texture, Vector2, Euler, Plane, Vector3, Color } = THREE

const temp = mkdtempSync(join(tmpdir(), 'threeblood-materials-'))
let wasmModule
try {
  const wasm = join(temp, 'materials.wasm')
  execFileSync('tools/runtime/build', ['test/materials', 'materials_test.root', wasm], { stdio: 'inherit' })
  wasmModule = await WebAssembly.compile(readFileSync(wasm))
} finally { rmSync(temp, { recursive: true }) }
const e = (await WebAssembly.instantiate(wasmModule)).exports
e.__wasm_call_ctors()

// The class list in work-list order, as openKind takes it.
const KINDS = ["Material","NodeMaterial","MeshBasicMaterial","MeshBasicNodeMaterial","MeshStandardMaterial","MeshStandardNodeMaterial","MeshPhongMaterial","MeshPhongNodeMaterial","MeshPhysicalMaterial","MeshPhysicalNodeMaterial","MeshLambertMaterial","MeshLambertNodeMaterial","MeshToonMaterial","MeshToonNodeMaterial","MeshNormalMaterial","MeshNormalNodeMaterial","MeshMatcapMaterial","MeshMatcapNodeMaterial","MeshDepthMaterial","ShadowMaterial","ShadowNodeMaterial","MeshSSSNodeMaterial","VolumeNodeMaterial"]
// group, member name, value after the change. A value is the r188 value; for maps a Texture is made.
const TABLE = [
  ['Material', [
    ["allowOverride",false],
    ["alphaHash",true],
    ["alphaTest",0.5],
    ["alphaToCoverage",true],
    ["blendAlpha",0.5],
    ["blendColor",[0.25,0.5,0.75]],
    ["blendDst",206],
    ["blendDstAlpha",205],
    ["blendEquation",101],
    ["blendEquationAlpha",100],
    ["blendSrc",205],
    ["blendSrcAlpha",204],
    ["blending",2],
    ["clipIntersection",true],
    ["clipShadows",true],
    ["clippingPlanes",[[0,1,0,5],[1,0,0,2]]],
    ["colorWrite",false],
    ["defines",{"FOO":"bar"}],
    ["depthFunc",4],
    ["depthTest",false],
    ["depthWrite",false],
    ["dithering",true],
    ["forceSinglePass",true],
    ["id",null],
    ["isMaterial",null],
    ["name","shiny"],
    ["opacity",2.25],
    ["polygonOffset",true],
    ["polygonOffsetFactor",0.5],
    ["polygonOffsetUnits",0.5],
    ["precision","highp"],
    ["premultipliedAlpha",true],
    ["shadowSide",2],
    ["side",1],
    ["stencilFail",7681],
    ["stencilFunc",520],
    ["stencilFuncMask",256],
    ["stencilRef",1],
    ["stencilWrite",true],
    ["stencilWriteMask",256],
    ["stencilZFail",7681],
    ["stencilZPass",7681],
    ["toneMapped",false],
    ["transparent",true],
    ["type","Special"],
    ["userData",{"a":1}],
    ["uuid","abcd-1234"],
    ["version",7],
    ["vertexColors",true],
    ["visible",false]
  ]],
  ['NodeMaterial', [
    ["fog",false],
    ["isNodeMaterial",null],
    ["type","Special"]
  ]],
  ['MeshBasicMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["color",[0.25,0.5,0.75]],
    ["combine",1],
    ["envMap","texture"],
    ["envMapRotation",[0.1,0.2,0.3,"ZYX"]],
    ["fog",false],
    ["isMeshBasicMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["reflectivity",2.25],
    ["refractionRatio",2.23],
    ["specularMap","texture"],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshBasicNodeMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["color",[0.25,0.5,0.75]],
    ["combine",1],
    ["envMap","texture"],
    ["envMapRotation",[0.1,0.2,0.3,"ZYX"]],
    ["isMeshBasicNodeMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["reflectivity",2.25],
    ["refractionRatio",2.23],
    ["specularMap","texture"],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshStandardMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["emissive",[0.25,0.5,0.75]],
    ["emissiveIntensity",2.25],
    ["emissiveMap","texture"],
    ["envMap","texture"],
    ["envMapIntensity",2.25],
    ["envMapRotation",[0.1,0.2,0.3,"ZYX"]],
    ["flatShading",true],
    ["fog",false],
    ["isMeshStandardMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["metalness",0.5],
    ["metalnessMap","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["roughness",2.25],
    ["roughnessMap","texture"],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshStandardNodeMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["emissive",[0.25,0.5,0.75]],
    ["emissiveIntensity",2.25],
    ["emissiveMap","texture"],
    ["envMap","texture"],
    ["envMapIntensity",2.25],
    ["envMapRotation",[0.1,0.2,0.3,"ZYX"]],
    ["flatShading",true],
    ["isMeshStandardNodeMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["metalness",0.5],
    ["metalnessMap","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["roughness",2.25],
    ["roughnessMap","texture"],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshPhongMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["combine",1],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["emissive",[0.25,0.5,0.75]],
    ["emissiveIntensity",2.25],
    ["emissiveMap","texture"],
    ["envMap","texture"],
    ["envMapIntensity",2.25],
    ["envMapRotation",[0.1,0.2,0.3,"ZYX"]],
    ["flatShading",true],
    ["fog",false],
    ["isMeshPhongMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["reflectivity",2.25],
    ["refractionRatio",2.23],
    ["shininess",31.25],
    ["specular",[0.25,0.5,0.75]],
    ["specularMap","texture"],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshPhongNodeMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["combine",1],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["emissive",[0.25,0.5,0.75]],
    ["emissiveIntensity",2.25],
    ["emissiveMap","texture"],
    ["envMap","texture"],
    ["envMapIntensity",2.25],
    ["envMapRotation",[0.1,0.2,0.3,"ZYX"]],
    ["flatShading",true],
    ["isMeshPhongNodeMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["reflectivity",2.25],
    ["refractionRatio",2.23],
    ["shininess",31.25],
    ["specular",[0.25,0.5,0.75]],
    ["specularMap","texture"],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshPhysicalMaterial', [
    ["anisotropy",0.5],
    ["anisotropyMap","texture"],
    ["anisotropyRotation",0.5],
    ["attenuationColor",[0.25,0.5,0.75]],
    ["attenuationDistance",2.5],
    ["clearcoat",0.5],
    ["clearcoatMap","texture"],
    ["clearcoatNormalMap","texture"],
    ["clearcoatNormalScale",[2.5,3.5]],
    ["clearcoatRoughness",0.5],
    ["clearcoatRoughnessMap","texture"],
    ["diffuseRoughness",0.5],
    ["diffuseRoughnessMap","texture"],
    ["dispersion",0.5],
    ["ior",2.75],
    ["iridescence",0.5],
    ["iridescenceIOR",2.55],
    ["iridescenceMap","texture"],
    ["iridescenceThicknessMap","texture"],
    ["iridescenceThicknessMaximum",401.25],
    ["iridescenceThicknessMinimum",101.25],
    ["iridescenceThicknessRange",[50,200]],
    ["isMeshPhysicalMaterial",null],
    ["reflectivity",2.25],
    ["retroreflectivity",0.5],
    ["sheen",0.5],
    ["sheenColor",[0.25,0.5,0.75]],
    ["sheenColorMap","texture"],
    ["sheenRoughness",2.25],
    ["sheenRoughnessMap","texture"],
    ["specularColor",[0.25,0.5,0.75]],
    ["specularColorMap","texture"],
    ["specularIntensity",2.25],
    ["specularIntensityMap","texture"],
    ["thickness",0.5],
    ["thicknessMap","texture"],
    ["transmission",0.5],
    ["transmissionMap","texture"]
  ]],
  ['MeshPhysicalNodeMaterial', [
    ["anisotropy",0.5],
    ["anisotropyMap","texture"],
    ["anisotropyRotation",0.5],
    ["attenuationColor",[0.25,0.5,0.75]],
    ["attenuationDistance",2.5],
    ["clearcoat",0.5],
    ["clearcoatMap","texture"],
    ["clearcoatNormalMap","texture"],
    ["clearcoatNormalScale",[2.5,3.5]],
    ["clearcoatRoughness",0.5],
    ["clearcoatRoughnessMap","texture"],
    ["diffuseRoughness",0.5],
    ["diffuseRoughnessMap","texture"],
    ["dispersion",0.5],
    ["ior",2.75],
    ["iridescence",0.5],
    ["iridescenceIOR",2.55],
    ["iridescenceMap","texture"],
    ["iridescenceThicknessMap","texture"],
    ["iridescenceThicknessMaximum",401.25],
    ["iridescenceThicknessMinimum",101.25],
    ["iridescenceThicknessRange",[50,200]],
    ["isMeshPhysicalNodeMaterial",null],
    ["reflectivity",2.25],
    ["retroreflectivity",0.5],
    ["sheen",0.5],
    ["sheenColor",[0.25,0.5,0.75]],
    ["sheenColorMap","texture"],
    ["sheenRoughness",2.25],
    ["sheenRoughnessMap","texture"],
    ["specularColor",[0.25,0.5,0.75]],
    ["specularColorMap","texture"],
    ["specularIntensity",2.25],
    ["specularIntensityMap","texture"],
    ["thickness",0.5],
    ["thicknessMap","texture"],
    ["transmission",0.5],
    ["transmissionMap","texture"],
    ["useAnisotropy",null],
    ["useClearcoat",null],
    ["useDiffuseRoughness",null],
    ["useDispersion",null],
    ["useIridescence",null],
    ["useRetroreflection",null],
    ["useSheen",null],
    ["useTransmission",null]
  ]],
  ['MeshLambertMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["combine",1],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["emissive",[0.25,0.5,0.75]],
    ["emissiveIntensity",2.25],
    ["emissiveMap","texture"],
    ["envMap","texture"],
    ["envMapIntensity",2.25],
    ["envMapRotation",[0.1,0.2,0.3,"ZYX"]],
    ["flatShading",true],
    ["fog",false],
    ["isMeshLambertMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["reflectivity",2.25],
    ["refractionRatio",2.23],
    ["specularMap","texture"],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshLambertNodeMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["combine",1],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["emissive",[0.25,0.5,0.75]],
    ["emissiveIntensity",2.25],
    ["emissiveMap","texture"],
    ["envMap","texture"],
    ["envMapIntensity",2.25],
    ["envMapRotation",[0.1,0.2,0.3,"ZYX"]],
    ["flatShading",true],
    ["isMeshLambertNodeMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["reflectivity",2.25],
    ["refractionRatio",2.23],
    ["specularMap","texture"],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshToonMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["emissive",[0.25,0.5,0.75]],
    ["emissiveIntensity",2.25],
    ["emissiveMap","texture"],
    ["fog",false],
    ["gradientMap","texture"],
    ["isMeshToonMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshToonNodeMaterial', [
    ["alphaMap","texture"],
    ["aoMap","texture"],
    ["aoMapIntensity",2.25],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["emissive",[0.25,0.5,0.75]],
    ["emissiveIntensity",2.25],
    ["emissiveMap","texture"],
    ["gradientMap","texture"],
    ["isMeshToonNodeMaterial",null],
    ["lightMap","texture"],
    ["lightMapIntensity",2.25],
    ["map","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["wireframe",true],
    ["wireframeLinecap","miter"],
    ["wireframeLinejoin","miter"],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshNormalMaterial', [
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["flatShading",true],
    ["fog",false],
    ["isMeshNormalMaterial",null],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["wireframe",true],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshNormalNodeMaterial', [
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["flatShading",true],
    ["isMeshNormalNodeMaterial",null],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["wireframe",true],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshMatcapMaterial', [
    ["alphaMap","texture"],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["flatShading",true],
    ["fog",false],
    ["isMeshMatcapMaterial",null],
    ["map","texture"],
    ["matcap","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["wireframe",true],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshMatcapNodeMaterial', [
    ["alphaMap","texture"],
    ["bumpMap","texture"],
    ["bumpScale",2.25],
    ["color",[0.25,0.5,0.75]],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["flatShading",true],
    ["isMeshMatcapNodeMaterial",null],
    ["map","texture"],
    ["matcap","texture"],
    ["normalMap","texture"],
    ["normalMapType",1],
    ["normalScale",[2.5,3.5]],
    ["wireframe",true],
    ["wireframeLinewidth",2.25]
  ]],
  ['MeshDepthMaterial', [
    ["alphaMap","texture"],
    ["depthPacking",3201],
    ["displacementBias",0.5],
    ["displacementMap","texture"],
    ["displacementScale",2.25],
    ["isMeshDepthMaterial",null],
    ["map","texture"],
    ["wireframe",true],
    ["wireframeLinewidth",2.25]
  ]],
  ['ShadowMaterial', [
    ["color",[0.25,0.5,0.75]],
    ["fog",false],
    ["isShadowMaterial",null]
  ]],
  ['ShadowNodeMaterial', [
    ["color",[0.25,0.5,0.75]],
    ["isShadowNodeMaterial",null]
  ]],
  ['MeshSSSNodeMaterial', [
    ["useSSS",null]
  ]],
  ['VolumeNodeMaterial', [
    ["isVolumeNodeMaterial",null],
    ["steps",26.25]
  ]]
]

// ---------- Blood side ----------
const output = e.blood_alloc(16384, 16)
const out = () => new Float64Array(e.memory.buffer, output, 2048)
const openKind = kind => e.openKind(kind)
const bloodVersion = () => e.version()
function bloodRead(group, id) {
  if (group >= 8 && group <= 11) {
    const n = Number(e.readText(group, id, output, 2048))
    return Array.from(out().slice(0, n))
  }
  const n = Number(e.readMember(group, id, output, 2048))
  const values = Array.from(out().slice(0, n))
  // A map is a texture handle in Blood and a Texture object in r188: compare presence here.
  if (group === 7) return [values[0] === 0 ? 0 : 1]
  return values
}
function bloodWrite(group, id, value) {
  const values = new Float64Array(16)
  if (group === 0) values[0] = value
  else if (group === 1) values[0] = value ? 1 : 0
  else if (group === 2 || group === 3) values[0] = value === null ? -1 : value
  else if (group === 4) values.set(value, 0)
  else if (group === 5) values.set(value, 0)
  else if (group === 6) values.set([value[0], value[1], value[2], ORDER_INDEX[value[3]]], 0)
  else if (group === 7) values[0] = value === null ? 0 : typeof value === 'number' ? value : 7
  else if (group === 12) {
    if (value === null) values[0] = 0
    else {
      values[0] = value.length + 1
      value.forEach((p, i) => values.set(p, 1 + i * 4))
    }
  } else if (group === 13) values.set(value, 0)
  else throw Error('group ' + group)
  const at = e.blood_alloc(128, 8)
  new Float64Array(e.memory.buffer, at, 16).set(values)
  e.writeMember(group, id, at, 16)
  e.blood_free(at, 128)
}
function bloodWriteText(group, id, value) {
  const bytes = Buffer.from(value ?? '')
  const at = e.blood_alloc(Math.max(1, bytes.length), 1)
  if (bytes.length) new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes)
  e.writeText(group, id, at, bytes.length)
  e.blood_free(at, Math.max(1, bytes.length))
}

// ---------- r188 side ----------
const ORDER = ['XYZ', 'YZX', 'ZXY', 'XZY', 'YXZ', 'ZYX']
const ORDER_INDEX = Object.fromEntries(ORDER.map((o, i) => [o, i]))
const text = s => [Buffer.byteLength(s), ...Buffer.from(s)]
// The value of an r188 member in the same numbers the Blood side returns.
function r188Read(m, member, group) {
  const value = m[member]
  if (group === 0) return [value]
  if (group === 1) return [value ? 1 : 0]
  if (group === 2) return [value]
  if (group === 3) return [value === null ? -1 : value]
  if (group === 4) return [value.r, value.g, value.b]
  if (group === 5) return [value.x, value.y]
  if (group === 6) return [value.x, value.y, value.z, ORDER_INDEX[value.order]]
  if (group === 7) return [value === null ? 0 : 1]
  if (group === 12) return value === null ? [0] : [value.length + 1, ...value.flatMap(p => [p.normal.x, p.normal.y, p.normal.z, p.constant])]
  if (group === 13) return [value[0], value[1]]
  if (group === 14) return [typeof value === 'number' ? value : value ? 1 : 0]
  throw Error('group ' + group)
}
function r188Write(m, member, group, changed) {
  if (group === 0 || group === 1 || group === 2 || group === 3) m[member] = changed
  else if (group === 4) m[member] = new Color(...changed)
  else if (group === 5) m[member] = new Vector2(...changed)
  else if (group === 6) m[member] = new Euler(changed[0], changed[1], changed[2], changed[3])
  else if (group === 7) m[member] = changed === 'texture' ? new Texture() : null
  else if (group === 12) m[member] = changed.map(p => new Plane(new Vector3(p[0], p[1], p[2]), p[3]))
  else if (group === 13) m[member] = changed
  else throw Error('group ' + group)
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const decodeText = numbers => Buffer.from(numbers.slice(2)).toString()
function r188TextValue(value, group = 8) {
  if (value === null || value === undefined) return [0]
  const s = group === 10 || group === 11 ? JSON.stringify(value) : value
  return [1, ...text(s)]
}

// ---------- names of the members in each group, from the Blood program ----------
const located = new Map()
for (let group = 0; group <= 14; group++) {
  e.memberNames(group, output, 2048)
  const numbers = out()
  const count = numbers[0]
  let at = 1
  for (let i = 0; i < count; i++) {
    const len = numbers[at]
    const name = String.fromCharCode(...numbers.slice(at + 1, at + 1 + len))
    located.set(name, [group, i])
    at += 1 + len
  }
}

let total = 0
const failures = []
function same(name, actual, expected) {
  total++
  const ok = actual.length === expected.length && actual.every((x, i) => Object.is(x, expected[i]) || Math.abs(x - expected[i]) <= 1e-12 * Math.max(1, Math.abs(expected[i])))
  if (!ok) failures.push(`${name}: Blood [${actual.map(x => +x.toFixed(6))}] r188 [${expected.map(x => +x.toFixed(6))}]`)
}

// ---------- the table: every class member: default, changed value, version ----------
let previousBloodId = null, previousR188Id = null
TABLE.forEach(([cls, rows], kind) => {
  const C = THREE[cls]
  assert(C, cls)
  for (const [member, changed] of rows) {
    const spot = located.get(member)
    assert(spot, `no Blood getter for ${member}`)
    const [group, id] = spot
    const name = `${cls}.${member}`
    const m = new C()
    openKind(kind)
    if (group >= 8 && group <= 11) {
      const before = bloodRead(group, id)
      if (member === 'uuid') {
        // r188 uuids are random version 4 strings, so compare the shape, then the set value.
        assert.match(m.uuid, UUID_SHAPE)
        assert.match(decodeText(before), UUID_SHAPE)
        total++
      } else {
        same(name, before, r188TextValue(m[member], group))
      }
      let after
      m[member] = changed // a node material's type setter is a no-op in r188, so the name stays
      after = r188TextValue(m[member], group)
      bloodWriteText(group, id, typeof changed === 'string' ? changed : JSON.stringify(changed))
      same(name + ' changed', bloodRead(group, id), after)
      same(name + ' version', [bloodVersion()], [m.version])
    } else {
      const actual = bloodRead(group, id)
      if (member === 'id') {
        // ids count up by one for every material in both.
        if (previousBloodId !== null) same(name, [actual[0] - previousBloodId], [m.id - previousR188Id])
        previousBloodId = actual[0]
        previousR188Id = m.id
      } else {
        same(name, actual, r188Read(m, member, group))
      }
      if (group !== 14) {
        r188Write(m, member, group, changed)
        bloodWrite(group, id, changed)
        same(name + ' changed', bloodRead(group, id), r188Read(m, member, group))
        same(name + ' version', [bloodVersion()], [m.version])
      }
    }
  }
})
assert.deepEqual(failures, [])
console.log(`${total} material member values matched r188`)

// ---------- the scenarios: methods, parameters and live references ----------
let t
const number = x => t.push(x)
const flag = x => { assert.equal(typeof x, 'boolean'); t.push(+x) }
const textOut = s => t.push(Buffer.byteLength(s), ...Buffer.from(s))
const orderNumber = order => ORDER_INDEX[order]

const programs = {
  // Every parameter is set in the Blood program of the same name; compare the reads with r188.
  newParams() {
    const texture = new Texture()
    const m = new THREE.MeshStandardMaterial({
      color: 0x336699, roughness: 0.35, metalness: 0.7, map: texture,
      normalScale: new Vector2(2, 3), envMapRotation: new Euler(0.1, 0.2, 0.3, 'YXZ'),
      opacity: 0.8, transparent: true, side: 2, alphaTest: 0.4, emissive: 0x112233,
      name: 'std', precision: 'highp', userData: { a: 'x' },
      clippingPlanes: [new Plane(new Vector3(0, 1, 0), 5)], defines: { EXTRA: 'on' },
      fog: false, depthWrite: false, blending: 2, blendSrcAlpha: 204, shadowSide: 2, flatShading: true
    })
    const c = m.color
    number(c.r); number(c.g); number(c.b)
    number(m.roughness); number(m.metalness); number(m.opacity)
    flag(m.transparent); number(m.side); number(m.alphaTest)
    number(m.emissive.r); number(m.emissive.g); number(m.emissive.b)
    flag(m.fog); flag(m.depthWrite); flag(m.flatShading)
    number(m.blending)
    number(m.blendSrcAlpha === null ? -1 : m.blendSrcAlpha)
    number(m.shadowSide === null ? -1 : m.shadowSide)
    number(m.version)
    number(m.map ? 1 : 0)
    number(m.normalScale.x); number(m.normalScale.y)
    number(m.envMapRotation.x); number(m.envMapRotation.y); number(m.envMapRotation.z); number(orderNumber(m.envMapRotation.order))
    textOut(m.name)
    textOut(m.precision ?? '')
    textOut(JSON.stringify(m.userData))
    textOut(m.defines ? JSON.stringify(m.defines) : '')
    number(m.clippingPlanes.length)
    for (const p of m.clippingPlanes) { number(p.normal.x); number(p.normal.y); number(p.normal.z); number(p.constant) }
    // r188 colour representations.
    const named = new THREE.MeshStandardMaterial({ color: 'red' })
    for (const color of ['red', 'STEELBLUE', '#0f0', '#336699', 'rgb(10, 20, 30)', 'rgba(255, 128, 0, 0.5)',
      'rgb(100%, 0%, 50%)', 'hsl(120, 50%, 50%)', 'hsla(-120, 50%, 50%, 0.25)', 0x123456,
      new THREE.Color(0.25, 0.5, 0.75), named.color, 'notacolor']) {
      const material = new THREE.MeshStandardMaterial({ color })
      number(material.color.r); number(material.color.g); number(material.color.b)
    }
  },
  setValues() {
    const m = new THREE.MeshPhongMaterial()
    m.setValues({
      color: 0x224466, shininess: 80, specular: 0x334455, flatShading: true, wireframe: true,
      opacity: 0.25, vertexColors: true, name: 'phong', side: 1, depthFunc: 4, blending: 3,
      premultipliedAlpha: true, blendColor: 0x00ff00, blendAlpha: 0.5, stencilWrite: true,
      clipIntersection: true
    })
    const c = m.color
    number(c.r); number(c.g); number(c.b)
    number(m.shininess)
    number(m.specular.r); number(m.specular.g); number(m.specular.b)
    flag(m.flatShading); flag(m.wireframe); number(m.opacity)
    flag(m.vertexColors); textOut(m.name)
    number(m.side); number(m.depthFunc); number(m.blending)
    flag(m.premultipliedAlpha)
    number(m.blendColor.r); number(m.blendColor.g); number(m.blendColor.b)
    number(m.blendAlpha); flag(m.stencilWrite); flag(m.clipIntersection)
    number(m.version)
    m.setValues({ color: 'hsl(240, 100%, 50%)' })
    number(m.color.r); number(m.color.g); number(m.color.b)
    m.setValues({ color: new THREE.Color(0.1, 0.2, 0.3) })
    number(m.color.r); number(m.color.g); number(m.color.b)
    const ref = new THREE.MeshStandardMaterial({ color: 'coral' })
    m.setValues({ color: ref.color })
    number(m.color.r); number(m.color.g); number(m.color.b)
    m.setValues({ color: 0x123456 })
    number(m.color.r); number(m.color.g); number(m.color.b)
    number(m.version)
  },
  copyAndClone() {
    const source = new THREE.MeshPhysicalMaterial({
      color: 0x336699, roughness: 0.4, metalness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.3,
      ior: 1.7, thickness: 1.5, attenuationDistance: 3.0, attenuationColor: 0x223344,
      specularColor: 0x445566, sheenColor: 0x778899, iridescence: 0.5,
      iridescenceThicknessMinimum: 120, iridescenceThicknessMaximum: 350,
      normalScale: new Vector2(1.5, 2.5), envMapRotation: new Euler(0.1, 0.2, 0.6, 'ZYX'),
      map: new Texture(), name: 'source', precision: 'mediump', userData: { k: 'v' },
      clippingPlanes: [new Plane(new Vector3(0, 1, 0), 5)], alphaTest: 0.3, opacity: 0.9,
      transparent: true, side: 2, flatShading: true, anisotropy: 0.25
    })
    const target = new THREE.MeshPhysicalMaterial()
    textOut(target.type)
    const result = target.copy(source)
    flag(result === target)
    number(target.color.r); number(target.color.g); number(target.color.b)
    number(target.roughness); number(target.metalness)
    number(target.clearcoat); number(target.clearcoatRoughness)
    number(target.ior); number(target.reflectivity)
    number(target.thickness); number(target.attenuationDistance)
    number(target.attenuationColor.r); number(target.attenuationColor.g); number(target.attenuationColor.b)
    number(target.specularColor.r); number(target.specularColor.g); number(target.specularColor.b)
    number(target.sheenColor.r); number(target.sheenColor.g); number(target.sheenColor.b)
    number(target.iridescence); number(target.iridescenceThicknessMinimum); number(target.iridescenceThicknessMaximum)
    number(target.anisotropy)
    number(target.normalScale.x); number(target.normalScale.y)
    number(target.envMapRotation.x); number(target.envMapRotation.y); number(target.envMapRotation.z); number(orderNumber(target.envMapRotation.order))
    number(target.map ? 1 : 0)
    textOut(target.name)
    textOut(target.precision ?? '')
    textOut(JSON.stringify(target.userData))
    textOut(target.defines ? JSON.stringify(target.defines) : '')
    number(target.clippingPlanes === null ? -1 : target.clippingPlanes.length)
    number(target.alphaTest); number(target.opacity); flag(target.transparent)
    number(target.side); flag(target.flatShading)
    number(target.version)
    flag(target.uuid !== source.uuid)
    flag(target.id !== source.id)
    source.color.setRGB(0.5, 0.5, 0.5)
    source.normalScale.set(9, 9)
    source.envMapRotation.y = 0.9
    number(target.color.r); number(target.normalScale.x); number(target.envMapRotation.y)
    const copy = source.clone()
    textOut(copy.type)
    flag(copy !== source)
    flag(copy.uuid !== source.uuid)
    number(copy.color.r); number(copy.clearcoat); number(copy.version)
    flag(copy.isMeshPhysicalMaterial && copy.isMeshStandardMaterial)
    const alias = source
    alias.roughness = 0.15
    number(source.roughness)
  },
  nodeCopy() {
    const source = new THREE.MeshStandardNodeMaterial({
      color: 0x4488cc, roughness: 0.25, name: 'node', userData: { n: 'src' },
      clippingPlanes: [new Plane(new Vector3(0, 0, 1), 2)], alphaTest: 0.5,
      defines: { CUSTOM: '1' }, side: 2
    })
    const target = new THREE.MeshStandardNodeMaterial({
      userData: { n: 'dst' }, clippingPlanes: [new Plane(new Vector3(1, 0, 0), 1)]
    })
    const result = target.copy(source)
    flag(result === target)
    number(target.roughness); flag(target.isNodeMaterial); flag(target.isMeshStandardMaterial)
    textOut(target.name)
    textOut(target.type)
    textOut(JSON.stringify(target.userData))
    number(target.clippingPlanes === null ? -1 : target.clippingPlanes.length)
    textOut(target.defines ? JSON.stringify(target.defines) : '')
    number(target.alphaTest); number(target.side); number(target.version)
    target.type = 'Changed' // a no-op, as on every node material
    textOut(target.type)
  },
  live() {
    const m = new THREE.MeshPhysicalMaterial()
    m.opacity = 0.4
    m.roughness = 0.6
    m.transparent = true
    m.side = 2
    m.flatShading = true
    m.alphaHash = true
    m.depthWrite = false
    m.blending = 2
    m.stencilRef = 7
    m.wireframeLinecap = 'square'
    m.wireframeLinejoin = 'bevel'
    m.name = 'live'
    m.color.r = 0.25
    m.color.g = 0.5
    m.color.b = 0.75
    m.emissive.setHex(0x336699)
    m.normalScale.set(4, 5)
    m.envMapRotation.y = 0.6
    m.envMapRotation.order = 'ZXY'
    m.alphaTest = 0.2
    const v0 = m.version
    m.alphaTest = 0.7
    const v1 = m.version
    m.alphaTest = 0
    const v2 = m.version
    m.clearcoat = 0.4
    const v3 = m.version
    m.clearcoat = 0.8
    const v4 = m.version
    m.needsUpdate = true
    const v5 = m.version
    m.needsUpdate = false
    const v6 = m.version
    number(m.opacity); number(m.roughness); flag(m.transparent)
    number(m.side); flag(m.flatShading); flag(m.alphaHash)
    flag(m.depthWrite); number(m.blending); number(m.stencilRef)
    textOut(m.wireframeLinecap); textOut(m.wireframeLinejoin); textOut(m.name)
    number(m.color.r); number(m.color.g); number(m.color.b)
    number(m.emissive.r); number(m.emissive.g); number(m.emissive.b)
    number(m.normalScale.x); number(m.normalScale.y)
    number(m.envMapRotation.y); textOut(m.envMapRotation.order)
    number(m.alphaTest); number(m.clearcoat)
    number(v0); number(v1); number(v2); number(v3); number(v4); number(v5); number(v6)
    m.dispose()
    number(m.roughness)
  },
  identity() {
    const a = new THREE.MeshBasicMaterial(), b = new THREE.MeshBasicMaterial()
    flag(b.id === a.id + 1 || b.id > a.id)
    flag(a.uuid.length === 36)
    flag(a.uuid.charCodeAt(8) === 45)
    flag(a.uuid !== b.uuid)
    textOut(a.type)
    textOut(a.customProgramCacheKey())
    const n = new THREE.MeshNormalNodeMaterial()
    textOut(n.type)
    flag(n.isNodeMaterial && n.isMeshNormalMaterial && n.isMeshNormalNodeMaterial)
  },
  override() {
    const material = new THREE.MeshBasicMaterial({ color: 0xff0000 })
    const scene = new THREE.Scene()
    flag(scene.overrideMaterial === null)
    scene.overrideMaterial = material
    flag(scene.overrideMaterial === material)
    const copy = scene.clone()
    material.color.setHex(0x00ff00)
    const cloned = copy.overrideMaterial
    flag(cloned !== null && cloned !== material)
    number(cloned.color.r); number(cloned.color.g); number(cloned.color.b)
  },
  clearMaps() {
    const m = new THREE.MeshStandardMaterial({
      map: new Texture(), roughness: 0.5, opacity: 0.25, shadowSide: 2, precision: 'highp',
      clippingPlanes: [new Plane(new Vector3(0, 1, 0), 5)], defines: { X: '1' }
    })
    m.setValues({ map: null, shadowSide: null, precision: null, clippingPlanes: null, defines: null })
    number(m.map ? 1 : 0)
    number(m.shadowSide === null ? -1 : m.shadowSide)
    number(m.precision === null ? 0 : 1)
    number(m.clippingPlanes === null ? -1 : m.clippingPlanes.length)
    number(m.defines === undefined || m.defines === null ? 0 : 1)
    number(m.roughness); number(m.opacity)
    m.setValues({ map: new Texture(), shadowSide: 1, precision: 'mediump' })
    number(m.map ? 1 : 0)
    number(m.shadowSide === null ? -1 : m.shadowSide)
    textOut(m.precision ?? '')
    // Blood's own .None means "not given": the r188 form is an undefined key, which is skipped.
    m.setValues({ map: undefined, shadowSide: undefined, precision: undefined })
    number(m.map ? 1 : 0)
    number(m.shadowSide === null ? -1 : m.shadowSide)
    textOut(m.precision ?? '')
    m.setValues({ map: null })
    number(m.map ? 1 : 0)
    number(m.shadowSide === null ? -1 : m.shadowSide)
    const n = new THREE.MeshBasicMaterial({ map: null, fog: false })
    number(n.fog)
    number(n.map ? 1 : 0)
    number(n.opacity)
  },
  many() {
    const list = []
    for (let i = 0; i < 32776; i++) list.push(new THREE.MeshStandardMaterial({ roughness: 0.25 }))
    number(list.length)
    list[0].opacity = 0.5
    list[16384].opacity = 0.6
    list[32775].opacity = 0.7
    number(list[0].opacity); number(list[16384].opacity); number(list[32775].opacity)
    number(list[32775].roughness)
    flag(list[0].isMeshStandardMaterial && list[32775].isMeshStandardMaterial)
    flag(list[0].id < list[32775].id)
  },
  crossCopy() {
    const basicNode = new THREE.MeshBasicNodeMaterial({ color: 0xff0000 })
    const standardNode = new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0.4 })
    standardNode.copy(basicNode)
    number(standardNode.color.r); number(standardNode.color.g); number(standardNode.color.b)
    number(standardNode.roughness); number(standardNode.metalness)
    number(standardNode.version)
    flag(standardNode.alphaTest === 0)
    const basicSource = new THREE.MeshBasicMaterial({ color: 0x00ff00, wireframe: true, wireframeLinewidth: 3 })
    const basicTarget = new THREE.MeshBasicMaterial()
    basicTarget.copy(basicSource)
    number(basicTarget.color.r); number(basicTarget.color.g); number(basicTarget.color.b)
    flag(basicTarget.wireframe); number(basicTarget.wireframeLinewidth)
    number(basicTarget.reflectivity); number(basicTarget.refractionRatio)
    const fromBasic = new THREE.MeshBasicMaterial({ color: 0x0000ff, opacity: 0.5 })
    const toNode = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 })
    toNode.copy(fromBasic)
    number(toNode.color.r); number(toNode.color.g); number(toNode.color.b)
    number(toNode.roughness); number(toNode.opacity)
  }
}

for (const [name, program] of Object.entries(programs)) {
  const expected = (() => { t = []; program(); return t })()
  const length = Number(e[name](output, 2048))
  const actual = Array.from(out().slice(0, length))
  expected.forEach((x, i) => assert(Object.is(x, actual[i]) || Math.abs(x - actual[i]) <= 1e-10 * (1 + Math.abs(x)),
    `${name} ${i}: r188 ${x}, Blood ${actual[i]}`))
  assert.equal(length, expected.length, name)
  total += length
}
// The node properties. A classic class has no such field in r188 until the app sets it, and its copy() does not take it.
const NODE_PROPERTIES = 'colorNode opacityNode alphaTestNode maskNode normalNode positionNode vertexNode fragmentNode outputNode aoNode lightMapNode depthNode backdropNode backdropAlphaNode contextNode envNode geometryNode castShadowNode castShadowPositionNode maskShadowNode receivedShadowPositionNode emissiveNode metalnessNode roughnessNode shininessNode specularNode clearcoatNode clearcoatRoughnessNode clearcoatNormalNode sheenNode sheenRoughnessNode iridescenceNode iridescenceIORNode iridescenceThicknessNode specularIntensityNode specularColorNode iorNode transmissionNode thicknessNode attenuationDistanceNode attenuationColorNode dispersionNode anisotropyNode diffuseRoughnessNode retroreflectivityNode thicknessColorNode thicknessDistortionNode thicknessAmbientNode thicknessAttenuationNode thicknessPowerNode thicknessScaleNode offsetNode scatteringAnisotropyNode rotationNode scaleNode sizeNode dashScaleNode dashSizeNode gapSizeNode lineColorNode'.split(' ')
const NODE_KINDS = [...KINDS, 'SpriteMaterial', 'SpriteNodeMaterial', 'PointsMaterial', 'PointsNodeMaterial', 'LineBasicMaterial', 'LineBasicNodeMaterial', 'LineDashedMaterial', 'LineDashedNodeMaterial', 'Line2NodeMaterial']
for (const [kind, name] of NODE_KINDS.entries()) {
  const make = () => new THREE[name](), node = THREE.TSL.float(0.5), isNode = make().isNodeMaterial === true
  if (name === 'Material' || name === 'MeshDepthMaterial') continue
  for (const [index, property] of NODE_PROPERTIES.entries()) {
    const m = make()
    if (isNode && !(property in m)) continue
    let bits = (m[property] ?? null) === null ? 1 : 0
    m[property] = node
    if (m[property] === node) bits |= 2
    bits |= make().copy(m)[property] === node ? 4 : 8
    const alone = NODE_PROPERTIES.every(other => other === property || (m[other] ?? null) === null || [other, property].sort().join() === 'colorNode,lineColorNode')
    m[property] = null
    if (m[property] === null) bits |= 16
    if (alone) bits |= 32
    assert.equal(e.nodeMember(kind, index), bits, `${name}.${property}`)
    total++
  }
  for (const [index, [property, value]] of [['receivedShadowNode', x => x], ['mrtNode', THREE.TSL.mrt({ output: THREE.TSL.output })], ['lightsNode', THREE.TSL.lights()], ['scatteringNode', x => x], ['scatteringEmissiveNode', x => x]].entries()) {
    const m = make()
    if (isNode && !(property in m)) continue
    let bits = (m[property] ?? null) === null ? 1 : 0
    m[property] = value
    if (m[property] === value) bits |= 2
    bits |= make().copy(m)[property] === value ? 4 : 8
    m[property] = null
    if (m[property] === null) bits |= 16
    assert.equal(e.nodeObjects(kind, index), bits, `${name}.${property}`)
    total++
  }
  const pendant = isNode ? name : name.replace('Material', 'NodeMaterial'), m = new THREE[pendant]()
  let bits = m.lights ? 1 : 0
  m.lights = !m.lights
  if (m.lights) bits |= 2
  if ((isNode ? new THREE[name]().copy(m) : new THREE[pendant]()).lights) bits |= 4
  assert.equal(e.nodeLights(kind), bits, `${name}.lights`)
  total++
}
{
  const list = THREE.TSL.lights(), light = new THREE.PointLight(), empty = list.hasLights ? 100 : 0
  const held = list.setLights([light, new THREE.AmbientLight()]).getLights()
  assert.equal(e.lightList(), empty + held.length + (list.hasLights && held[0] === light ? 10 : 0), 'lights()')
  total++
}
{
  // NodeMaterialInstance: values of its own, and the nodes and the version of its node material.
  const source = new THREE.MeshStandardNodeMaterial({ color: 0x336699, roughness: 0.3, name: 'source' }), node = THREE.TSL.vec3(1)
  source.colorNode = node
  const m = new THREE.NodeMaterialInstance(source), facts = []
  const note = (...values) => facts.push(...values.map(Number))
  note(m.isNodeMaterialInstance, m.isNodeMaterial, m.isMeshStandardNodeMaterial, m.nodeMaterial === source, m.type === 'NodeMaterialInstance', m.name === 'source', m.uuid === source.uuid, m.color.getHex(), m.roughness * 100, m.colorNode === node)
  // The instance shares the Color object in r188, so an app sets a new one.
  m.color = new THREE.Color(0xff0000)
  m.roughness = 0.75
  note(source.color.getHex(), source.roughness * 100)
  source.needsUpdate = true
  note(m.version, source.version)
  m.needsUpdate = true
  m.version = 9
  note(m.version, source.version)
  source.colorNode = null
  source.emissiveNode = node
  note(m.colorNode === null, m.emissiveNode === node, m.customProgramCacheKey() === source.uuid + ',' + source.version)
  const copy = m.clone()
  note(copy.isNodeMaterialInstance, copy.nodeMaterial === source, copy.color.getHex(), copy.roughness * 100, copy === m)
  const other = new THREE.NodeMaterialInstance(new THREE.MeshStandardNodeMaterial())
  other.copy(m)
  note(other.nodeMaterial === source, other.color.getHex(), other.emissiveNode === node, source.isNodeMaterialInstance === true)
  const at = e.blood_alloc(facts.length * 8, 8), count = e.instanceFacts(at, facts.length)
  assert.deepEqual([...new Float64Array(e.memory.buffer, at, count)].map(v => Math.round(v * 1e6) / 1e6), facts.map(v => Math.round(v * 1e6) / 1e6), 'NodeMaterialInstance')
  total += count
}
// The first material of a fresh runtime has row 0: the scene override slot must not read it as empty.
const fresh = (await WebAssembly.instantiate(wasmModule)).exports
fresh.__wasm_call_ctors()
const freshOut = fresh.blood_alloc(16384, 16)
const overrideExpected = (() => { t = []; programs.override(); return t })()
const overrideLength = Number(fresh.override(freshOut, 2048))
const overrideActual = [...new Float64Array(fresh.memory.buffer, freshOut, overrideLength)]
overrideExpected.forEach((x, i) => assert(Object.is(x, overrideActual[i]) || Math.abs(x - overrideActual[i]) <= 1e-10, `fresh override ${i}: r188 ${x}, Blood ${overrideActual[i]}`))
assert.equal(overrideLength, overrideExpected.length, 'fresh override')
total += overrideLength
console.log(`${total} material values matched r188: every member of ${TABLE.length} classes, new(parameters), setValues, copy, clone, dispose, version and needsUpdate`)
