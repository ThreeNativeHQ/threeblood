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
await browser('node_modules/three/build', async page => {
  const result = await page.evaluate(async () => {
    const modules = await Promise.all(['module','webgpu','tsl'].map(s => import('/three.' + s + '.js')))
    return [modules[0].REVISION, modules[0].Vector3 === modules[1].Vector3, modules.map(Object.keys)]
  })
  assert.deepEqual(result, ['188', true, names])
})
console.log('r188 Node and Chromium namespaces match')
