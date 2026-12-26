import { surface, inventory } from "../api/r188/inventory.mjs"
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import * as three from 'three'
import * as gpu from 'three/webgpu'
import * as tsl from 'three/tsl'
import { browser } from './reference/browser.mjs'

const names = [three, gpu, tsl].map(Object.keys)
assert.equal(three.REVISION, '188')
assert.deepEqual(names.map(a => a.length), [443, 637, 702])
assert.equal(new Set(names.flat()).size, 1337)
assert.equal(names[0].filter(k => !(k in gpu)).length, 7)
assert.equal(three.Vector3, gpu.Vector3)
assert.deepEqual(Object.keys(createRequire(import.meta.url)('three')).sort(), names[0])
const addons = 'node_modules/three/examples/jsm'
assert.equal(readdirSync(addons, {recursive:true}).filter(f => f.endsWith('.js')).length, 488)
assert.equal(readFileSync(addons + '/Addons.js','utf8').match(/^export /gm).length, 251)
await assert.rejects(import('three/addons'), {code:'ERR_UNSUPPORTED_ESM_URL_SCHEME'})
const paths = surface([three,gpu,tsl])
await browser('node_modules/three/build', async page => {
  const result = await page.evaluate(async () => {
    const modules = await Promise.all(['module','webgpu','tsl'].map(s => import('/three.' + s + '.js')))
    window.modules = modules
    return [modules[0].REVISION, modules[0].Vector3 === modules[1].Vector3, modules.map(Object.keys)]
  })
  assert.deepEqual(result, ['188', true, names])
  const expected = await page.evaluate(surface)
  function compare(candidate) {
    const actual = new Set(candidate)
    for (const path of expected) assert(actual.has(path), 'Missing ' + path)
    assert.equal(candidate.length,expected.length)
  }
  compare(paths)
  assert.throws(() => compare(paths.filter(path => !path.startsWith('three:Vector3.add:'))),
    /Missing three:Vector3\.add:/)
})
console.log('r188 Node and Chromium namespaces match')
const entries = inventory(paths)
assert.equal(entries, 486628)
console.log(entries, "inventory entries")
