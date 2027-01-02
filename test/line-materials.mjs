// Compares the line, points and sprite material classes and Fog of PRD-023 part a with three r188:
// every member's default and changed value, version after each change, then the method and
// property-syntax cases.
import assert from 'node:assert/strict'
import { instance } from './reference/instance.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
const { Texture, Color } = THREE

const temp = mkdtempSync(join(tmpdir(), 'threeblood-line-materials-'))
let wasmModule
try {
  const wasm = join(temp, 'line-materials.wasm')
  execFileSync('tools/runtime/build', ['test/line-materials', 'line_materials_test.root', wasm], { stdio: 'inherit' })
  wasmModule = await WebAssembly.compile(readFileSync(wasm))
} finally { rmSync(temp, { recursive: true }) }
const e = instance(wasmModule)

// The class list in openKind order.
const KINDS = [
  'LineBasicMaterial', 'LineDashedMaterial', 'PointsMaterial', 'SpriteMaterial',
  'LineBasicNodeMaterial', 'LineDashedNodeMaterial', 'PointsNodeMaterial', 'SpriteNodeMaterial',
  'Line2NodeMaterial'
]
// class, then member, group, value after the change. Groups: 0 number, 1 boolean, 2 colour,
// 3 map, 4 text, 5 read-only flag. For maps the test compares presence, as in test/materials.mjs.
const TABLE = [
  ['LineBasicMaterial', [
    ['color', 2, [0.25, 0.5, 0.75]],
    ['map', 3, 'texture'],
    ['linewidth', 0, 2.5],
    ['linecap', 4, 'butt'],
    ['linejoin', 4, 'miter'],
    ['fog', 1, false],
    ['transparent', 1, true],
    ['isLineBasicMaterial', 5, null]
  ]],
  ['LineDashedMaterial', [
    ['color', 2, [0.25, 0.5, 0.75]],
    ['map', 3, 'texture'],
    ['linewidth', 0, 2.5],
    ['linecap', 4, 'butt'],
    ['linejoin', 4, 'miter'],
    ['fog', 1, false],
    ['transparent', 1, true],
    ['scale', 0, 2.5],
    ['dashSize', 0, 5.5],
    ['gapSize', 0, 2.5],
    ['dashOffset', 0, 2.5],
    ['isLineDashedMaterial', 5, null]
  ]],
  ['PointsMaterial', [
    ['alphaMap', 3, 'texture'],
    ['color', 2, [0.25, 0.5, 0.75]],
    ['fog', 1, false],
    ['isPointsMaterial', 5, null],
    ['map', 3, 'texture'],
    ['size', 0, 2.5],
    ['sizeAttenuation', 1, false],
    ['transparent', 1, true]
  ]],
  ['SpriteMaterial', [
    ['alphaMap', 3, 'texture'],
    ['color', 2, [0.25, 0.5, 0.75]],
    ['fog', 1, false],
    ['isSpriteMaterial', 5, null],
    ['map', 3, 'texture'],
    ['rotation', 0, 1.5],
    ['sizeAttenuation', 1, false],
    ['transparent', 1, false]
  ]],
  ['LineBasicNodeMaterial', [
    ['color', 2, [0.25, 0.5, 0.75]],
    ['map', 3, 'texture'],
    ['linewidth', 0, 2.5],
    ['linecap', 4, 'square'],
    ['linejoin', 4, 'bevel'],
    ['fog', 1, false],
    ['transparent', 1, true],
    ['isLineBasicNodeMaterial', 5, null]
  ]],
  ['LineDashedNodeMaterial', [
    ['color', 2, [0.25, 0.5, 0.75]],
    ['map', 3, 'texture'],
    ['linewidth', 0, 2.5],
    ['linecap', 4, 'square'],
    ['linejoin', 4, 'bevel'],
    ['fog', 1, false],
    ['scale', 0, 2.5],
    ['dashSize', 0, 5.5],
    ['gapSize', 0, 2.5],
    ['dashOffset', 0, 2.5],
    ['isLineDashedNodeMaterial', 5, null]
  ]],
  ['PointsNodeMaterial', [
    ['alphaMap', 3, 'texture'],
    ['color', 2, [0.25, 0.5, 0.75]],
    ['fog', 1, false],
    ['map', 3, 'texture'],
    ['size', 0, 2.5],
    ['sizeAttenuation', 1, false],
    ['rotation', 0, 1.25],
    ['transparent', 1, false],
    ['isPointsNodeMaterial', 5, null]
  ]],
  ['SpriteNodeMaterial', [
    ['alphaMap', 3, 'texture'],
    ['color', 2, [0.25, 0.5, 0.75]],
    ['fog', 1, false],
    ['map', 3, 'texture'],
    ['rotation', 0, 1.75],
    ['sizeAttenuation', 1, false],
    ['transparent', 1, false],
    ['isSpriteMaterial', 5, null],
    ['isSpriteNodeMaterial', 5, null]
  ]],
  ['Line2NodeMaterial', [
    ['color', 2, [0.25, 0.5, 0.75]],
    ['map', 3, 'texture'],
    ['linewidth', 0, 2.5],
    ['linecap', 4, 'square'],
    ['linejoin', 4, 'bevel'],
    ['fog', 1, false],
    ['transparent', 1, true],
    ['scale', 0, 2.5],
    ['dashSize', 0, 5.5],
    ['gapSize', 0, 2.5],
    ['dashOffset', 0, 2.5],
    ['dashed', 1, true],
    ['worldUnits', 1, true],
    ['isLine2NodeMaterial', 5, null]
  ]]
]

// ---------- Blood side ----------
const output = e.blood_alloc(16384, 16)
const out = () => new Float64Array(e.memory.buffer, output, 2048)
const openKind = kind => e.openKind(kind)
const bloodVersion = () => e.version()
function bloodRead(group, id) {
  if (group === 4) {
    const n = Number(e.readText(group, id, output, 2048))
    return Array.from(out().slice(0, n))
  }
  const n = Number(e.readMember(group, id, output, 2048))
  return Array.from(out().slice(0, n))
}
function bloodWrite(group, id, value) {
  const values = new Float64Array(16)
  if (group === 0) values[0] = value
  else if (group === 1) values[0] = value ? 1 : 0
  else if (group === 2) values.set(value, 0)
  else if (group === 3) values[0] = value === null ? 0 : 7
  else throw Error('group ' + group)
  const at = e.blood_alloc(128, 8)
  new Float64Array(e.memory.buffer, at, 16).set(values)
  e.writeMember(group, id, at, 16)
  e.blood_free(at, 128)
}
function bloodWriteText(group, id, value) {
  const bytes = Buffer.from(value)
  const at = e.blood_alloc(Math.max(1, bytes.length), 1)
  if (bytes.length) new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes)
  e.writeText(group, id, at, bytes.length)
  e.blood_free(at, Math.max(1, bytes.length))
}

// ---------- r188 side ----------
const text = s => [Buffer.byteLength(s), ...Buffer.from(s)]
function r188Read(m, member, group) {
  const value = m[member]
  if (group === 0) return [value === undefined ? 0 : value]
  if (group === 1) return [value ? 1 : 0]
  if (group === 2) return [value.r, value.g, value.b]
  if (group === 3) return [value === null ? 0 : 1]
  if (group === 4) return value === undefined ? [0] : [1, ...text(value)]
  if (group === 5) return [value ? 1 : 0]
  throw Error('group ' + group)
}
function r188Write(m, member, group, changed) {
  if (group === 0 || group === 1) m[member] = changed
  else if (group === 2) m[member] = new Color(...changed)
  else if (group === 3) m[member] = changed === 'texture' ? new Texture() : null
  else throw Error('group ' + group)
}

// r188 runtime quirk: classic LineDashedMaterial has no dashOffset own property (the r188 types
// merge LineDashedNodeMaterialNodeProperties into LineDashedMaterialProperties); its documented
// default is 0, which the node dashed classes carry. Blood shares the 0 column with the node
// classes. Assert the r188 facts, then the table compares Blood's default 0 with that default.
assert.equal(new THREE.LineDashedMaterial().dashOffset, undefined)
assert.equal(new THREE.LineDashedNodeMaterial().dashOffset, 0)

const located = new Map()
for (let group = 0; group <= 5; group++) {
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

TABLE.forEach(([cls, rows], kind) => {
  const C = THREE[cls]
  assert(C, cls)
  assert.equal(KINDS[kind], cls)
  rows.forEach(([member, group, changed]) => {
    const spot = located.get(member)
    assert(spot, `no Blood reader for ${member}`)
    assert.equal(spot[0], group, `${member} group`)
    const id = spot[1]
    const name = `${cls}.${member}`
    const m = new C()
    openKind(kind)
    const actual = bloodRead(group, id)
    same(name, actual, r188Read(m, member, group))
    if (group === 5) return
    if (group === 4) {
      m[member] = changed
      bloodWriteText(group, id, changed)
    } else {
      r188Write(m, member, group, changed)
      bloodWrite(group, id, changed)
    }
    same(name + ' changed', bloodRead(group, id), r188Read(m, member, group))
    same(name + ' version', [bloodVersion()], [m.version])
  })
})
assert.deepEqual(failures, [])
console.log(`${total} line material values matched r188`)

// ---------- the scenarios ----------
let t
const number = x => t.push(x)
const flag = x => { assert.equal(typeof x, 'boolean'); t.push(+x) }
const textOut = s => t.push(Buffer.byteLength(s), ...Buffer.from(s))
const colorOut = c => { number(c.r); number(c.g); number(c.b) }

const programs = {
  newParams() {
    const lb = new THREE.LineBasicMaterial({
      color: 0x336699, map: new Texture(), linewidth: 2.5, linecap: 'butt', linejoin: 'miter',
      fog: false, opacity: 0.5, transparent: true, alphaTest: 0.25, name: 'line'
    })
    textOut(lb.type); flag(lb.isLineBasicMaterial); colorOut(lb.color); flag(lb.map !== null)
    number(lb.linewidth); textOut(lb.linecap); textOut(lb.linejoin); flag(lb.fog); number(lb.opacity)
    flag(lb.transparent); number(lb.alphaTest); textOut(lb.name); number(lb.version)

    const ld = new THREE.LineDashedMaterial({
      color: 'red', map: new Texture(), linewidth: 3.5, linecap: 'square', linejoin: 'bevel',
      fog: true, scale: 2, dashSize: 6, gapSize: 2, opacity: 0.75
    })
    textOut(ld.type); flag(ld.isLineBasicMaterial); flag(ld.isLineDashedMaterial); colorOut(ld.color)
    flag(ld.map !== null); number(ld.linewidth); textOut(ld.linecap); textOut(ld.linejoin); flag(ld.fog)
    number(ld.scale); number(ld.dashSize); number(ld.gapSize); number(ld.opacity); number(ld.version)

    const pm = new THREE.PointsMaterial({
      color: 0x112233, map: new Texture(), alphaMap: new Texture(), size: 4, sizeAttenuation: false,
      fog: false, transparent: true, opacity: 0.25
    })
    textOut(pm.type); flag(pm.isPointsMaterial); colorOut(pm.color); flag(pm.map !== null)
    flag(pm.alphaMap !== null); number(pm.size); flag(pm.sizeAttenuation); flag(pm.fog)
    flag(pm.transparent); number(pm.opacity); number(pm.version)

    const sm = new THREE.SpriteMaterial({
      color: 'blue', map: new Texture(), alphaMap: new Texture(), rotation: 1.5,
      sizeAttenuation: false, fog: false, opacity: 0.4
    })
    textOut(sm.type); flag(sm.isSpriteMaterial); colorOut(sm.color); flag(sm.map !== null)
    flag(sm.alphaMap !== null); number(sm.rotation); flag(sm.sizeAttenuation); flag(sm.transparent)
    flag(sm.fog); number(sm.opacity); number(sm.version)

    const lbn = new THREE.LineBasicNodeMaterial({
      color: new Color(0.25, 0.5, 0.75), map: new Texture(), linewidth: 5, linecap: 'butt',
      linejoin: 'bevel', fog: false, opacity: 0.8
    })
    textOut(lbn.type); flag(lbn.isNodeMaterial); flag(lbn.isLineBasicMaterial)
    flag(lbn.isLineBasicNodeMaterial); colorOut(lbn.color); flag(lbn.map !== null)
    number(lbn.linewidth); textOut(lbn.linecap); textOut(lbn.linejoin); flag(lbn.fog)
    number(lbn.opacity); number(lbn.version)

    const ldn = new THREE.LineDashedNodeMaterial({
      color: 0x445566, dashOffset: 2.5, scale: 2, dashSize: 4, gapSize: 3, linewidth: 2,
      linecap: 'square', linejoin: 'miter', fog: false
    })
    textOut(ldn.type); flag(ldn.isNodeMaterial); flag(ldn.isLineBasicMaterial)
    flag(ldn.isLineDashedMaterial); flag(ldn.isLineDashedNodeMaterial); colorOut(ldn.color)
    number(ldn.dashOffset); number(ldn.scale); number(ldn.dashSize); number(ldn.gapSize)
    number(ldn.linewidth); textOut(ldn.linecap); textOut(ldn.linejoin); flag(ldn.fog); number(ldn.version)

    const pn = new THREE.PointsNodeMaterial({
      color: 0x778899, map: new Texture(), alphaMap: new Texture(), size: 3,
      sizeAttenuation: false, rotation: 1.25, fog: false
    })
    textOut(pn.type); flag(pn.isNodeMaterial); flag(pn.isSpriteMaterial); flag(pn.isSpriteNodeMaterial)
    flag(pn.isPointsMaterial); flag(pn.isPointsNodeMaterial); colorOut(pn.color); flag(pn.map !== null)
    flag(pn.alphaMap !== null); number(pn.size); flag(pn.sizeAttenuation); flag(pn.transparent)
    number(pn.rotation); flag(pn.fog); number(pn.version)

    const sn = new THREE.SpriteNodeMaterial({
      color: 0xaa33cc, map: new Texture(), alphaMap: new Texture(), rotation: 2.5,
      sizeAttenuation: false, fog: false, opacity: 0.6
    })
    textOut(sn.type); flag(sn.isNodeMaterial); flag(sn.isSpriteMaterial); flag(sn.isSpriteNodeMaterial)
    colorOut(sn.color); flag(sn.map !== null); flag(sn.alphaMap !== null); number(sn.rotation)
    flag(sn.sizeAttenuation); flag(sn.transparent); flag(sn.fog); number(sn.opacity); number(sn.version)

    const l2 = new THREE.Line2NodeMaterial({
      dashed: true, worldUnits: true, dashOffset: 1.5, scale: 2, dashSize: 4, gapSize: 3,
      linewidth: 4, linecap: 'square', linejoin: 'bevel', color: 'blue', map: new Texture(), fog: false
    })
    textOut(l2.type); flag(l2.isNodeMaterial); flag(l2.isLine2NodeMaterial); flag(l2.isLineBasicMaterial)
    flag(l2.isLineDashedMaterial); flag(!!l2.dashed); flag(l2.worldUnits); number(l2.dashOffset)
    number(l2.scale); number(l2.dashSize); number(l2.gapSize); number(l2.linewidth)
    textOut(l2.linecap); textOut(l2.linejoin); colorOut(l2.color); flag(l2.map !== null); flag(l2.fog)
    number(l2.blending); flag(l2.alphaToCoverage); number(l2.version)
  },
  setValues() {
    const m = new THREE.LineDashedMaterial()
    m.setValues({
      color: 0x224466, linewidth: 3, linecap: 'square', linejoin: 'bevel', scale: 2,
      dashSize: 6, gapSize: 2, fog: false, opacity: 0.75, transparent: true, name: 'dash'
    })
    colorOut(m.color); number(m.linewidth); textOut(m.linecap); textOut(m.linejoin)
    number(m.scale); number(m.dashSize); number(m.gapSize); flag(m.fog); number(m.opacity)
    flag(m.transparent); textOut(m.name); number(m.version)
    const named = new THREE.LineBasicMaterial({ color: 'red' })
    colorOut(named.color)
    const short = new THREE.LineBasicMaterial({ color: '#0f0' })
    colorOut(short.color)
    const rgbInts = new THREE.LineBasicMaterial({ color: 'rgb(10, 20, 30)' })
    colorOut(rgbInts.color)
    const byValue = new THREE.LineBasicMaterial({ color: new Color(0.1, 0.2, 0.3) })
    colorOut(byValue.color)
    const byRef = new THREE.LineBasicMaterial({ color: named.color })
    colorOut(byRef.color)
    const unknown = new THREE.LineBasicMaterial({ color: 'notacolor' })
    colorOut(unknown.color)
    m.setValues({ color: 'hsl(240, 100%, 50%)' })
    colorOut(m.color)
    m.setValues({ color: byValue.color })
    colorOut(m.color)
    number(m.version)
    const p = new THREE.PointsMaterial({ map: new Texture(), alphaMap: new Texture() })
    p.setValues({ map: null })
    flag(p.map !== null); flag(p.alphaMap !== null)
    p.setValues({ map: new Texture() })
    flag(p.map !== null)
    p.setValues({ map: undefined })
    flag(p.map !== null)
    p.setValues({ alphaMap: null })
    flag(p.alphaMap !== null)
    const pn = new THREE.PointsNodeMaterial()
    pn.setValues({ size: 2.5, sizeAttenuation: false, rotation: 0.5, color: 'green' })
    number(pn.size); flag(pn.sizeAttenuation); number(pn.rotation); colorOut(pn.color); number(pn.version)
    const l2 = new THREE.Line2NodeMaterial()
    l2.setValues({ dashed: true })
    flag(!!l2.dashed); number(l2.version)
    l2.setValues({ dashed: true })
    number(l2.version)
    l2.setValues({ worldUnits: true })
    flag(l2.worldUnits); number(l2.version)
    const classicDash = new THREE.LineDashedMaterial()
    classicDash.setValues({ dashOffset: 2 })
    number(classicDash.dashOffset === undefined ? 0 : classicDash.dashOffset)
  },
  copyClone() {
    const source = new THREE.LineDashedMaterial({
      color: 0x336699, map: new Texture(), linewidth: 2.5, linecap: 'butt', linejoin: 'miter',
      fog: false, scale: 2, dashSize: 6, gapSize: 2, opacity: 0.5, transparent: true,
      name: 'dash', side: 2, alphaTest: 0.3
    })
    const target = new THREE.LineDashedMaterial()
    const result = target.copy(source)
    flag(result === target)
    textOut(target.type); colorOut(target.color); flag(target.map !== null); number(target.linewidth)
    textOut(target.linecap); textOut(target.linejoin); flag(target.fog); number(target.scale)
    number(target.dashSize); number(target.gapSize); number(target.opacity); flag(target.transparent)
    textOut(target.name); number(target.side); number(target.alphaTest); number(target.version)
    flag(target.uuid !== source.uuid); flag(target.id !== source.id)
    source.color.setHex(0x00ff00); source.linewidth = 9
    colorOut(target.color); number(target.linewidth)
    const clone = source.clone()
    textOut(clone.type); flag(clone !== source); flag(clone.uuid !== source.uuid)
    colorOut(clone.color); number(clone.scale); number(clone.linewidth)
    flag(clone.isLineBasicMaterial); flag(clone.isLineDashedMaterial); number(clone.version)
    const sprite = new THREE.SpriteMaterial({
      color: 0xff0000, map: new Texture(), alphaMap: new Texture(), rotation: 1.5,
      sizeAttenuation: false, fog: false, opacity: 0.4
    })
    const spriteCopy = new THREE.SpriteMaterial()
    spriteCopy.copy(sprite)
    colorOut(spriteCopy.color); flag(spriteCopy.map !== null); flag(spriteCopy.alphaMap !== null)
    number(spriteCopy.rotation); flag(spriteCopy.sizeAttenuation); flag(spriteCopy.fog)
    flag(spriteCopy.transparent); number(spriteCopy.opacity); number(spriteCopy.version)
    const points = new THREE.PointsMaterial({
      color: 0x00ff00, map: new Texture(), alphaMap: new Texture(), size: 3, sizeAttenuation: false
    })
    const pointsCopy = new THREE.PointsMaterial()
    pointsCopy.copy(points)
    colorOut(pointsCopy.color); flag(pointsCopy.map !== null); flag(pointsCopy.alphaMap !== null)
    number(pointsCopy.size); flag(pointsCopy.sizeAttenuation); number(pointsCopy.version)
    const pn = new THREE.PointsNodeMaterial({
      color: 0x112233, map: new Texture(), alphaMap: new Texture(), size: 4,
      sizeAttenuation: false, rotation: 0.75, fog: false, name: 'pnode'
    })
    const pnCopy = new THREE.PointsNodeMaterial()
    pnCopy.copy(pn)
    colorOut(pnCopy.color); flag(pnCopy.map !== null); flag(pnCopy.alphaMap !== null)
    number(pnCopy.size); flag(pnCopy.sizeAttenuation); number(pnCopy.rotation); flag(pnCopy.fog)
    textOut(pnCopy.name); number(pnCopy.version)
    const l2 = new THREE.Line2NodeMaterial({
      dashed: true, worldUnits: true, dashOffset: 2.5, scale: 2, dashSize: 4, gapSize: 3,
      linewidth: 3, linecap: 'square', linejoin: 'bevel', color: 0x445566, fog: false
    })
    const l2Copy = new THREE.Line2NodeMaterial()
    l2Copy.copy(l2)
    flag(!!l2Copy.dashed); flag(l2Copy.worldUnits); number(l2Copy.dashOffset); number(l2Copy.scale)
    number(l2Copy.dashSize); number(l2Copy.gapSize); number(l2Copy.linewidth)
    textOut(l2Copy.linecap); textOut(l2Copy.linejoin); colorOut(l2Copy.color); flag(l2Copy.fog)
    number(l2Copy.version)
    const unseeded = new THREE.Line2NodeMaterial()
    const keepDashed = new THREE.Line2NodeMaterial({ dashed: true })
    keepDashed.copy(unseeded)
    flag(!!keepDashed.dashed); number(keepDashed.version)
    const defaultCopy = new THREE.Line2NodeMaterial()
    defaultCopy.copy(unseeded)
    flag(!!defaultCopy.dashed); number(defaultCopy.version)
    const defaultClone = unseeded.clone()
    flag(!!defaultClone.dashed); number(defaultClone.version)
    const seededOff = new THREE.Line2NodeMaterial({ dashed: false })
    const seededOnCopy = new THREE.Line2NodeMaterial({ dashed: true })
    seededOnCopy.copy(seededOff)
    flag(!!seededOnCopy.dashed); number(seededOnCopy.version)
    const classicLine = new THREE.LineBasicMaterial({
      color: 0xabcdef, linewidth: 6, linecap: 'butt', linejoin: 'miter', fog: false, opacity: 0.5
    })
    const nodeLine = new THREE.LineBasicNodeMaterial()
    nodeLine.copy(classicLine)
    colorOut(nodeLine.color); number(nodeLine.linewidth); textOut(nodeLine.linecap)
    textOut(nodeLine.linejoin); flag(nodeLine.fog); number(nodeLine.opacity); number(nodeLine.version)
    const meshNode = new THREE.MeshBasicNodeMaterial({ color: 0xff00ff, fog: false, opacity: 0.25 })
    const lineFromMesh = new THREE.LineBasicNodeMaterial()
    lineFromMesh.copy(meshNode)
    colorOut(lineFromMesh.color); flag(lineFromMesh.fog); number(lineFromMesh.opacity)
    number(lineFromMesh.linewidth); textOut(lineFromMesh.linecap); number(lineFromMesh.version)
    const meshTarget = new THREE.MeshBasicNodeMaterial()
    meshTarget.copy(nodeLine)
    colorOut(meshTarget.color); number(meshTarget.opacity); flag(meshTarget.wireframe)
    textOut(meshTarget.wireframeLinecap)
  },
  live() {
    const m = new THREE.LineBasicMaterial()
    m.linewidth = 2.5
    m.linecap = 'butt'
    m.linejoin = 'miter'
    m.fog = false
    m.opacity = 0.5
    m.transparent = true
    m.alphaHash = true
    m.name = 'live'
    m.color.r = 0.25
    m.color.g = 0.5
    m.color.b = 0.75
    m.color.setHex(0x336699)
    m.map = new Texture()
    const v0 = m.version
    m.needsUpdate = true
    const v1 = m.version
    m.needsUpdate = false
    const v2 = m.version
    number(m.linewidth); textOut(m.linecap); textOut(m.linejoin); flag(m.fog); number(m.opacity)
    flag(m.transparent); flag(m.alphaHash); textOut(m.name); colorOut(m.color); flag(m.map !== null)
    number(v0); number(v1); number(v2)
    m.map = null
    flag(m.map !== null)
    m.dispose()
    number(m.linewidth)

    const pn = new THREE.PointsNodeMaterial()
    pn.size = 3.5
    pn.rotation = 1.25
    pn.fog = false
    const pv0 = pn.version
    pn.sizeAttenuation = false
    const pv1 = pn.version
    pn.sizeAttenuation = false
    const pv2 = pn.version
    pn.sizeAttenuation = true
    const pv3 = pn.version
    number(pn.size); flag(pn.sizeAttenuation); number(pn.rotation); flag(pn.fog)
    number(pv0); number(pv1); number(pv2); number(pv3)

    const sm = new THREE.SpriteMaterial()
    const sv0 = sm.version
    sm.sizeAttenuation = false
    sm.rotation = 1.5
    sm.transparent = false
    sm.fog = false
    number(sm.rotation); flag(sm.sizeAttenuation); flag(sm.transparent); flag(sm.fog)
    number(sv0); number(sm.version)

    const pna = new THREE.PointsNodeMaterial()
    const pav0 = pna.version
    pna.alphaToCoverage = true
    const pav1 = pna.version
    pna.alphaToCoverage = true
    const pav2 = pna.version
    flag(pna.alphaToCoverage); number(pav0); number(pav1); number(pav2)

    const l2 = new THREE.Line2NodeMaterial()
    const lv0 = l2.version
    l2.dashed = true
    const lv1 = l2.version
    l2.dashed = true
    const lv2 = l2.version
    l2.dashed = false
    const lv3 = l2.version
    l2.worldUnits = true
    const lv4 = l2.version
    l2.worldUnits = true
    const lv5 = l2.version
    l2.alphaToCoverage = false
    const lv6 = l2.version
    l2.dashOffset = 2.5
    l2.linewidth = 4
    l2.linecap = 'square'
    number(l2.blending); flag(l2.alphaToCoverage); flag(!!l2.dashed); flag(l2.worldUnits)
    number(l2.dashOffset); number(l2.linewidth); textOut(l2.linecap)
    number(lv0); number(lv1); number(lv2); number(lv3); number(lv4); number(lv5); number(lv6)
  },
  identity() {
    const a = new THREE.LineBasicMaterial(), b = new THREE.LineDashedMaterial()
    const c = new THREE.PointsMaterial(), d = new THREE.SpriteMaterial()
    const e = new THREE.LineBasicNodeMaterial(), f = new THREE.LineDashedNodeMaterial()
    const g = new THREE.PointsNodeMaterial(), h = new THREE.SpriteNodeMaterial()
    const i = new THREE.Line2NodeMaterial()
    number(b.id - a.id); number(c.id - b.id); number(d.id - c.id); number(e.id - d.id)
    number(f.id - e.id); number(g.id - f.id); number(h.id - g.id); number(i.id - h.id)
    flag(a.uuid.length === 36); flag(a.uuid.charCodeAt(8) === 45); flag(a.uuid !== b.uuid)
    for (const m of [a, b, c, d, e, f, g, h, i]) textOut(m.type)
    flag(a.isLineBasicMaterial); flag(b.isLineBasicMaterial); flag(b.isLineDashedMaterial)
    flag(c.isPointsMaterial); flag(d.isSpriteMaterial)
    flag(e.isNodeMaterial); flag(e.isLineBasicMaterial); flag(e.isLineBasicNodeMaterial)
    flag(f.isNodeMaterial); flag(f.isLineBasicMaterial); flag(f.isLineDashedMaterial)
    flag(f.isLineDashedNodeMaterial)
    flag(g.isNodeMaterial); flag(g.isPointsMaterial); flag(g.isPointsNodeMaterial)
    flag(g.isSpriteMaterial); flag(g.isSpriteNodeMaterial)
    flag(h.isNodeMaterial); flag(h.isSpriteMaterial); flag(h.isSpriteNodeMaterial)
    flag(i.isNodeMaterial); flag(i.isLineBasicMaterial); flag(i.isLineDashedMaterial)
    flag(i.isLine2NodeMaterial)
    flag(!a.isNodeMaterial); flag(!c.isLineBasicMaterial)
    e.type = 'Changed'
    textOut(e.type)
    a.type = 'Special'
    textOut(a.type)
  },
  fogDefaults() {
    const f = new THREE.Fog(0xcccccc)
    flag(f.isFog === true); flag(!f.isFogExp2); textOut(f.name)
    colorOut(f.color); number(f.near); number(f.far)
    const f2 = new THREE.Fog(0x336699, 10, 15.5)
    colorOut(f2.color); number(f2.near); number(f2.far)
    const f3 = new THREE.Fog('red', 2, 8)
    colorOut(f3.color); number(f3.near); number(f3.far)
    const f4 = new THREE.Fog(new Color(0.25, 0.5, 0.75), 3, 4)
    colorOut(f4.color); number(f4.near); number(f4.far)
    const f5 = new THREE.Fog(0xffffff)
    colorOut(f5.color); number(f5.near); number(f5.far)
    const e = new THREE.FogExp2(0xcccccc)
    flag(e.isFogExp2 === true); flag(!e.isFog); textOut(e.name)
    colorOut(e.color); number(e.density)
    const e2 = new THREE.FogExp2('rgba(255, 128, 0, 0.5)', 0.002)
    colorOut(e2.color); number(e2.density)
    const e3 = new THREE.FogExp2(new Color(0.1, 0.2, 0.3))
    colorOut(e3.color); number(e3.density)
  },
  fogLive() {
    const f = new THREE.Fog(0xcccccc, 1, 1000)
    f.name = 'range'
    f.near = 5
    f.far += 100
    f.color.r = 0.25
    f.color.setHex(0x336699)
    f.color.copy(new Color(0.1, 0.2, 0.3))
    textOut(f.name); number(f.near); number(f.far); colorOut(f.color)
    // Blood copies the values of an assigned color, as it does for material.color.
    const oldColor = f.color
    f.color.copy(new Color(0.3, 0.2, 0.1))
    colorOut(oldColor); colorOut(f.color)
    oldColor.r = 0.9
    colorOut(oldColor); colorOut(f.color)
    const e = new THREE.FogExp2(0xffffff, 0.001)
    e.name = 'exp'
    e.density *= 2
    e.color.g = 0.5
    e.color.copy(new Color(0.6, 0.7, 0.8))
    textOut(e.name); number(e.density); colorOut(e.color)
    const oldExpColor = e.color
    e.color.copy(new Color(0.2, 0.3, 0.4))
    colorOut(oldExpColor); colorOut(e.color)
    oldExpColor.g = 0.1
    colorOut(oldExpColor); colorOut(e.color)
  },
  fogClone() {
    const f = new THREE.Fog(0x336699, 5, 50)
    f.name = 'range'
    const c = f.clone()
    flag(c.isFog === true); flag(c !== f); textOut(c.name)
    colorOut(c.color); number(c.near); number(c.far)
    c.color.r = 0.5
    c.near = 9
    colorOut(f.color); number(f.near)
    const e = new THREE.FogExp2(0x112233, 0.01)
    e.name = 'exp'
    const ce = e.clone()
    flag(ce.isFogExp2 === true); flag(!ce.isFog); flag(ce !== e)
    textOut(ce.name); number(ce.density); colorOut(ce.color)
    ce.color.setHex(0x000000)
    colorOut(e.color)
    const j = f.toJSON()
    textOut(j.type); textOut(j.name); number(j.color); number(j.near); number(j.far)
    const je = e.toJSON()
    textOut(je.type); textOut(je.name); number(je.color); number(je.density)
  },
  sceneFog() {
    const scene = new THREE.Scene()
    flag(scene.fog === null)
    const f = new THREE.Fog(0x336699, 5, 50)
    f.name = 'range'
    scene.fog = f
    if (scene.fog !== null) {
      flag(scene.fog === f); colorOut(scene.fog.color); number(scene.fog.near); number(scene.fog.far)
    } else { flag(false) }
    scene.fog.near = 12
    scene.fog.color.setHex(0x112233)
    number(f.near); colorOut(f.color)
    scene.fog.color = new Color(0.2, 0.4, 0.6)
    colorOut(f.color)
    const e = new THREE.FogExp2(0x445566, 0.004)
    e.name = 'exp'
    scene.fog = e
    if (scene.fog !== null) {
      flag(scene.fog === e); flag(scene.fog.isFogExp2 === true); flag(!scene.fog.isFog)
      colorOut(scene.fog.color); number(scene.fog.density)
    } else { flag(false) }
    scene.fog.color = new Color(0.7, 0.5, 0.3)
    colorOut(e.color)
    const copy = scene.clone()
    if (copy.fog !== null) {
      flag(copy.fog !== e); flag(copy.fog.isFogExp2 === true); flag(!copy.fog.isFog)
      textOut(copy.fog.name); colorOut(copy.fog.color); number(copy.fog.density)
      copy.fog.color.setHex(0x999999)
    } else { flag(false) }
    colorOut(e.color)
    scene.fog = null
    flag(scene.fog === null)
    if (copy.fog !== null) { colorOut(copy.fog.color) } else { flag(false) }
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
// Repeated fog color assignments allocate nothing.
{
  const length = Number(e.fogMemory(output, 2048))
  const actual = Array.from(out().slice(0, length))
  assert.equal(actual[0], 0, 'repeated fog color assignments heap allocs')
  assert.equal(actual[1], 0, 'repeated fog color assignments heap bytes')
  const ref = new THREE.Fog(0x102030, 5, 50)
  const oldRef = ref.color
  for (let i = 0; i < 2000; i++) ref.color.copy(new Color(i / 2000, 0.25, 0.5))
  const expected = [oldRef.r, oldRef.g, oldRef.b, ref.color.r, ref.color.g, ref.color.b]
  expected.forEach((x, i) => assert(Math.abs(actual[2 + i] - x) <= 1e-12 * (1 + Math.abs(x)),
    `fogMemory color ${i}: r188 ${x}, Blood ${actual[2 + i]}`))
  total += length
}
// A disposed fog gives its record back, and an old handle or color view cannot reach the next fog.
{
  e.fogLife(100)
  const bytes = e.memory.buffer.byteLength
  assert(Math.abs(e.fogLife(200000) - 100000 * (0.5 + 0.00025)) < 1e-6, 'a saved fog changed when its scene went away')
  assert.equal(e.memory.buffer.byteLength, bytes, 'fog changes grow the memory')
  for (const use of [0, 1, 2, 3, 4]) {
    const fresh = instance(wasmModule)
    assert.throws(() => fresh.fogStale(use), WebAssembly.RuntimeError, 'use of a disposed fog ' + use)
  }
  assert.equal(e.fogStale(5), 1)
}
console.log(`${total} line material and fog values matched r188: every part a member of ${KINDS.length} classes, new(parameters), setValues, copy, clone, dispose and property syntax`)
