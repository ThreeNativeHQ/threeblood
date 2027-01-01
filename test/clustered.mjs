// Run the mixed scene through the same three-frame browser and native comparison as the official pages.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { ClusteredLighting } from 'three/examples/jsm/lighting/ClusteredLighting.js'
import ClusteredLightsNode, { clusteredLights } from 'three/examples/jsm/tsl/lighting/ClusteredLightsNode.js'

// The assertions in checkAPI() run when the Blood app starts.
const options = n => [n.maxLights, n.tileSize, n.zSlices, n.maxLightsPerCluster]
assert.deepEqual(options(new ClusteredLighting()), [1024, 32, 24, 64])
for (const node of [new ClusteredLightsNode(), clusteredLights()]) {
  assert(node.isClusteredLightsNode)
  assert.deepEqual(options(node), [1024, 32, 24, 64])
  assert.equal(node.setSize(321, 179), node)
  node.updateSize()
  assert(node.getClusterLightCount)
}
const system = new ClusteredLighting(11, 16, 7, 5)
const point = new T.PointLight(), spot = new T.SpotLight(), sun = new T.DirectionalLight(), shadow = new T.PointLight()
shadow.castShadow = true
const node = system.createNode([point, spot, sun, shadow])
assert.deepEqual(options(node), [11, 16, 7, 5])
assert.deepEqual(node.clusteredLights, [point, spot])
assert.deepEqual(node.materialLights, [sun, shadow])
const scene = new T.Scene(), outer = system.getNode(scene)
system.beginRender(scene)
assert.equal(system.getNode(scene), outer)
system.beginRender(scene)
assert.notEqual(system.getNode(scene), outer)
system.finishRender(scene)
assert.equal(system.getNode(scene), outer)
system.finishRender(scene)
system.dispose()

const cwd = mkdtempSync(join(tmpdir(), 'clustered-'))
try {
  for (const path of ['examples/official', 'test/official']) mkdirSync(join(cwd, path), { recursive: true })
  for (const path of ['tools', 'src', 'vendor']) cpSync(path, join(cwd, path), { recursive: true })
  for (const path of ['host', '.tools', 'node_modules', 'test/official/limits.json', 'test/official/files.json']) symlinkSync(resolve(path), join(cwd, path))
  // DROP=1 removes the spot in one 32 x 32 tile on frame 1. The ordinary threshold must reject it.
  if (process.env.DROP === '1') {
    const file = join(cwd, 'src/lights/clustered.blood')
    const code = readFileSync(file, 'utf8')
    const broken = code.replace('lists[at] = n;', 'if (cell == 13343u && n > 0u) { lists[at+1u] = lists[at+n]; n--; } lists[at] = n;')
    assert.notEqual(code, broken)
    writeFileSync(file, broken)
  }
  cpSync(resolve('test/clustered'), join(cwd, 'examples/official/clustered'), { recursive: true })
  symlinkSync(resolve('test/clustered.html'), join(cwd, 'test/official/clustered.html'))
  execFileSync(process.execPath, [resolve('test/official.mjs')], { cwd, env: { ...process.env, ONLY: 'clustered' }, stdio: 'inherit' })
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
