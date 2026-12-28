// Compares the Blood stress layout with the JS reference values.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { COUNTS, LIGHT, LOOK, STATES, TOWN, WORLD, layout, orbit, walk } from './stress/layout.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const capacity = 60000
mkdirSync(join(root, '.tools'), { recursive: true })
const work = mkdtempSync(join(root, '.tools/layout-'))
try {
  cpSync(join(root, 'examples/stress/layout.blood'), join(work, 'layout.blood'))
  for (const name of readdirSync(join(root, 'test/layout'))) {
    cpSync(join(root, 'test/layout', name), join(work, name), { recursive: true })
  }
  const wasm = join(work, 'layout.wasm')
  execFileSync(join(root, 'tools/runtime/build'), [work, 'layout_test.root', wasm], { stdio: 'inherit' })
  const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(wasm))
  e.__wasm_call_ctors()
  const out = e.blood_alloc(capacity * 8, 16)
  assert(out)
  new Float64Array(e.memory.buffer, out, capacity).fill(NaN)
  const count = e.sample(out, capacity)
  const actual = new Float64Array(e.memory.buffer, out, count)

  const expected = [WORLD, TOWN, COUNTS.trees, COUNTS.rocks, COUNTS.houses, COUNTS.props, COUNTS.crowd,
    STATES.trees, STATES.rocks, STATES.houses, STATES.props, STATES.crowd]
  for (const name of ['ground', 'trunk', 'canopy', 'rock', 'wall', 'roof']) expected.push(...LOOK[name])
  expected.push(LIGHT.background, LIGHT.sunColor, LIGHT.sunIntensity, LIGHT.ambientColor, LIGHT.ambientIntensity,
    ...LIGHT.sunDirection, ...LIGHT.cascades, LIGHT.mapSize, LIGHT.bias, LIGHT.normalBias, LIGHT.lightMargin)
  const data = layout()
  for (const t of data.trees) expected.push(t.x, t.z, t.height, t.spin)
  for (const r of data.rocks) expected.push(r.x, r.z, r.size, r.rx, r.ry)
  for (const h of data.houses) expected.push(h.x, h.z, h.width, h.height, h.ry)
  for (const p of data.props) expected.push(p.x, p.z, p.size, p.ry, p.barrel ? 1 : 0, ...p.hsl, p.roughness)
  for (const w of data.walkers) expected.push(w.radius, w.speed, w.phase, w.clipOffset)
  for (const time of [0, 10, 25]) {
    expected.push(...orbit(time))
    for (const walker of data.walkers) {
      const at = walk(walker, time)
      expected.push(at.x, at.z, at.ry)
    }
  }
  assert.equal(count, expected.length)
  expected.forEach((value, i) => {
    const got = actual[i]
    assert(value === 0 ? got === 0 : Math.abs(value - got) <= 1e-9,
      `Mismatch at ${i}: expected ${value}, got ${got}`)
  })
  console.log(expected.length, 'layout values matched r188')
} finally {
  if (process.env.KEEP) console.log(work)
  else rmSync(work, { recursive: true, force: true })
}
