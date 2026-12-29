// LightProbeGridHelper and LightProbeGridVoxelBaker values of PRD-019, compared with three r188.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { LightProbeGrid } from 'three/examples/jsm/lighting/LightProbeGrid.js'
import { LightProbeGridVoxelBaker } from 'three/examples/jsm/lighting/LightProbeGridVoxelBaker.js'
import { LightProbeGridHelper } from 'three/examples/jsm/helpers/LightProbeGridHelper.js'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-probes-'))
process.on('exit', () => rmSync(temp, { recursive: true, force: true }))
execFileSync('tools/runtime/build', ['test/probes', 'probes_test.root', join(temp, 'app.wasm')], { stdio: 'inherit' })
const module = await WebAssembly.compile(readFileSync(join(temp, 'app.wasm')))
const { exports } = await WebAssembly.instantiate(module)
exports.__wasm_call_ctors()
const e = exports
const ROOM = 1 << 20
const output = e.blood_alloc(ROOM * 8, 16)

const enc = new TextEncoder()
class Trace {
  constructor() { this.v = [] }
  number(x) { assert.equal(typeof x, 'number'); this.v.push(x) }
  flag(x) { this.v.push(x ? 1 : 0) }
  text(s) { const b = enc.encode(s); this.number(b.length); for (const c of b) this.number(c) }
  vector(v) { this.number(v.x); this.number(v.y); this.number(v.z) }
}
function putTyped(t, a) { t.text(a.constructor.name); t.number(a.length); for (const x of a) t.number(x) }

function readGeometry(t, g) {
  t.text(g.type)
  for (const name of ['position', 'normal', 'uv']) {
    const attr = g.getAttribute(name)
    t.text(name)
    t.text(attr.array.constructor.name)
    t.number(attr.itemSize)
    t.number(attr.count)
    t.flag(attr.normalized)
    t.number(attr.array.length)
    for (const x of attr.array) t.number(x)
  }
  if (g.index) {
    t.flag(true)
    t.text(g.index.array.constructor.name)
    t.number(g.index.itemSize)
    t.number(g.index.count)
    for (const x of g.index.array) t.number(x)
  } else t.flag(false)
}

function readHelper(t, probes, helper) {
  t.text(helper.type)
  t.flag(helper.probes === probes)
  t.number(helper.count)
  readGeometry(t, helper.geometry)
  const m = helper.material
  t.text(m.type)
  t.flag(m.isNodeMaterial === true)
  t.flag(m.colorNode !== null && m.colorNode !== undefined)
  t.flag(m.depthTest)
  t.flag(m.depthWrite)
  t.number(m.blending)
  t.number(m.side)
  t.flag(m.transparent)
  t.number(m.opacity)
  t.flag(m.visible)
  t.number(helper.instanceMatrix.count)
  t.number(helper.instanceMatrix.itemSize)
  t.number(helper.instanceMatrix.array.length)
  for (const x of helper.instanceMatrix.array) t.number(x)
  const uvw = helper.geometry.getAttribute('instanceUVW')
  t.flag(uvw.isInstancedBufferAttribute === true)
  t.number(uvw.itemSize)
  t.number(uvw.count)
  t.number(uvw.meshPerAttribute)
  t.number(uvw.array.length)
  for (const x of uvw.array) t.number(x)
}

function helperValues() {
  const t = new Trace()
  const g = new LightProbeGrid(4, 3, 2, 2, 2, 2)
  g.position.set(0.5, -1, 2)
  g.updateBoundingBox()
  const h = new LightProbeGridHelper(g, 0.2)
  readHelper(t, g, h)
  g.position.set(-1, 0.5, 0.25)
  g.resolution.x = 3
  g.resolution.z = 1
  h.update()
  readHelper(t, g, h)
  const g2 = new LightProbeGrid(2, 2, 2, 2, 1, 2)
  g2.position.set(1, 2, 3)
  g2.updateBoundingBox()
  h.probes = g2
  t.flag(h.probes === g2)
  readHelper(t, g2, h)
  h.update()
  readHelper(t, g2, h)
  const plain = new LightProbeGridHelper(g)
  t.number(plain.count)
  readGeometry(t, plain.geometry)
  h.dispose()
  plain.dispose()
  return t.v
}

function readTexture(t, tex) {
  t.flag(tex.isTexture === true)
  t.flag(tex.isData3DTexture === true)
  t.number(tex.width)
  t.number(tex.height)
  t.number(tex.depth)
  t.number(tex.format)
  t.number(tex.type)
  t.number(tex.minFilter)
  t.number(tex.magFilter)
  t.number(tex.wrapS)
  t.number(tex.wrapT)
  t.number(tex.wrapR)
  t.number(tex.unpackAlignment)
  t.flag(tex.generateMipmaps)
  t.flag(tex.flipY)
  t.text(tex.colorSpace ?? '')
}

function readBaker(t, g, b) {
  t.flag(b.grid === g)
  t.number(b.voxelSize)
  t.number(b.rays)
  t.number(b.bounces)
  t.number(b.layersPerFrame)
  if (b.seeds === null) t.flag(true)
  else {
    t.flag(false)
    t.number(b.seeds.length)
    for (const s of b.seeds) { t.number(s.length); for (const x of s) t.number(x) }
  }
  t.number(b.voxels.length)
  readTexture(t, b.voxelTexture)
  t.text(b.state)
  t.number(b.stats.voxels)
  t.number(b.stats.probes)
  t.number(b.stats.validProbes)
  t.number(b.stats.triangles)
  t.number(b.progress)
  t.vector(g.boundingBox.min)
  t.vector(g.boundingBox.max)
}

function bakerValues() {
  const t = new Trace()
  const g = new LightProbeGrid(1, 0.5, 0.25, 1, 1, 1)
  g.position.set(2, -1, 0.5)
  const a = new LightProbeGridVoxelBaker(g)
  readBaker(t, g, a)
  t.number(a.voxels[0])
  t.number(a.voxels[1])
  a.voxels[0] = 12
  a.voxels[5] = 255
  t.number(a.voxels[0])
  t.number(a.voxels[5])
  t.number(a.voxels[7])
  a.voxels.fill(7)
  t.number(a.voxels[0])
  t.number(a.voxels[3])
  g.position.set(-2, 3, 1)
  g.width = 2
  a.updateBounds()
  t.vector(g.boundingBox.min)
  t.vector(g.boundingBox.max)
  a.bounces = 3
  a.layersPerFrame = 4
  t.number(a.bounces)
  t.number(a.layersPerFrame)
  t.number(a.progress)
  a.dispose()
  a.dispose()
  readBaker(t, g, a)
  a.dispose()

  const options = {
    voxelSize: 0.5,
    rays: 48,
    bounces: 1,
    layersPerFrame: 2,
    seeds: [[0, 0, 0], [0.5, 0.25, -0.5]],
  }
  const g2 = new LightProbeGrid(4, 2, 2, 2, 1, 2)
  const b = new LightProbeGridVoxelBaker(g2, options)
  readBaker(t, g2, b)
  t.number(b.voxels[0])
  t.number(b.voxels[b.voxels.length - 1])
  b.seeds = null
  t.flag(b.seeds === null)
  b.seeds = [[1, 2, 3]]
  t.number(b.seeds.length)
  for (const s of b.seeds) for (const x of s) t.number(x)
  b.dispose()
  return t.v
}

let total = 0
for (const [name, build] of [['helper', helperValues], ['baker', bakerValues]]) {
  const want = build()
  const count = Number(e[name](output, ROOM))
  const actual = new Float64Array(e.memory.buffer, output, count)
  assert.equal(count, want.length, `${name}: trace length ${count} != ${want.length}`)
  for (let i = 0; i < want.length; i++) {
    const got = actual[i], ref = want[i]
    assert(Object.is(got, ref) || Math.abs(got - ref) <= 1e-10 * (1 + Math.abs(ref)), `${name} ${i}: r188 ${ref}, Blood ${got}`)
  }
  total += count
  console.log(`${name}: ${count} values match r188`)
}
console.log(`${total} helper and baker values matched r188`)
