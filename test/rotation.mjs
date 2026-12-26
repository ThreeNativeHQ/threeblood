import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { Object3D } from 'three'
import { bridge } from '../host/web/bridge.js'

const cwd = mkdtempSync(tmpdir()+'/threeblood-rotation-')
try {
  copyFileSync('examples/probe/package.blood',cwd+'/package.blood')
  const node = new Object3D()
  node.rotation.y += 1
  const expected = node.quaternion.y
  node.quaternion.x = 0.25
  const xAfter=node.rotation.x
  const alternate=new Object3D()
  alternate.rotation.x=.37
  alternate.rotation.y=.42
  alternate.rotation.order='ZYX'
  const z=alternate.quaternion.z
  node.rotation.set(0,.7,0)
  alternate.rotation.setFromQuaternion(node.quaternion)
  writeFileSync(cwd+'/main.blood', `namespace probe
pub fn root() {}
pub fn changed(mut obj: three.Object3D) { obj.position.x += 1.0 }
pub fn start() -> three.Object3D { three.Scene.new() }
pub fn marker(mut scene: three.Object3D, x: f64) -> f64 {
    let cube = three.Object3D.new()
    // cube.rotation.y = 2.0
    cube.rotation.y += 1.0
    if std.f64.abs(cube.quaternion.y - ${expected}) > 1e-10 { return 1.0 }
    cube.quaternion.x = 0.25
    if std.f64.abs(cube.rotation.x - ${xAfter}) > 1e-10 { return 2.0 }
    cube.quaternion.setFromEuler(three.Euler { y: 0.7 })
    if std.f64.abs(cube.rotation.y - 0.7) > 1e-10 { return 3.0 }
    let alternate = three.Object3D.new()
    alternate.rotation.x = 0.37
    alternate.rotation.y = 0.42
    alternate.rotation.order = "ZYX"
    if std.f64.abs(alternate.quaternion.z - ${z}) > 1e-10 { return 5.0 }
    alternate.rotation.setFromQuaternion(cube.quaternion)
    if std.f64.abs(alternate.quaternion.y - ${alternate.quaternion.y}) > 1e-10 { return 6.0 }
    cube.addEventListener("event", changed)
    cube.addEventListener("event", changed)
    cube.addEventListener("event", other.changed)
    cube.dispatchEvent("event")
    cube.removeEventListener("event", changed)
    cube.dispatchEvent("event")
    if cube.position.x != 21.0 { return 4.0 }
    x
}
namespace other
pub fn changed(mut obj: three.Object3D) { obj.position.x += 10.0 }
`)
  execFileSync(resolve('tools/web/build'),['.'], {cwd,stdio:'inherit'})
  const engine = await bridge(new WebAssembly.Module(readFileSync(cwd+'/dist/app.wasm')))
  let value
  engine.frame(17,1,x=>{value=x})
  assert.equal(value,17)
  console.log('Immediate rotation reads and distinct named listeners passed')
} finally {
  rmSync(cwd,{recursive:true})
}

// A generated companion write must not evaluate the index a second time.
assert.throws(() => execFileSync('.tools/rotation', {
  input: 'namespace probe\npub fn edit() { nodes[next()].rotation.x = 1.0 }',
  stdio:['pipe','pipe','pipe']
}))
