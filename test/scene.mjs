import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { Object3D, Scene, Group, PerspectiveCamera, Matrix4 } from 'three'

mkdirSync('dist',{recursive:true})
execFileSync(process.env.BLOOD || '.tools/blood', ['build','scene_test.root','--release','--emit','cdylib','--target','wasm32-unknown-unknown','-o','dist/scene.wasm'], {stdio:'inherit'})
const {instance:{exports:e}} = await WebAssembly.instantiate(readFileSync('dist/scene.wasm'))
e.__wasm_call_ctors()
const output = e.blood_alloc(4096,16)
assert(output)
new Float64Array(e.memory.buffer,output,512).fill(NaN)
e.sample(output,512)
const actual = new Float64Array(e.memory.buffer,output,512)
const scene = new Scene()
const group = new Group()
const mesh = new Object3D()
group.position.x = 5
mesh.position.y = 7
scene.add(group.add(mesh))
mesh.position.x = 12
scene.updateMatrixWorld(false)
const expected = [...mesh.matrixWorld.elements]
scene.matrixAutoUpdate = group.matrixAutoUpdate = mesh.matrixAutoUpdate = false
group.matrix.elements[12] = 20
scene.updateMatrixWorld(false)
expected.push(mesh.matrixWorld.elements[12])
scene.updateMatrixWorld(true)
expected.push(mesh.matrixWorld.elements[12])
group.matrixWorldAutoUpdate = false
group.matrixWorld.elements[12] = 33
scene.updateMatrixWorld(true)
expected.push(mesh.matrixWorld.elements[12])
group.remove(mesh).add(new Object3D())
mesh.position.x = -99
expected.push(group.children[0].position.x)
const parent = new Group()
function next() { parent.position.x = parent.position.x * 10 + 3 }
function onAdd(event) {
  parent.position.x = parent.position.x * 10 + 1
  parent.removeEventListener("childadded",next)
  parent.remove(event.child)
}
parent.addEventListener("childadded",onAdd)
parent.addEventListener("childadded",onAdd)
parent.addEventListener("childadded",next)
parent.addEventListener("childremoved", () => { parent.position.x = parent.position.x * 10 + 2 })
parent.add(new Object3D())
expected.push(parent.position.x, parent.children.length)
parent.add(new Object3D())
expected.push(parent.position.x)
parent.layers.set(2)
parent.layers.enable(4)
parent.layers.toggle(2)
parent.layers.enable(7)
parent.layers.disable(7)
expected.push(parent.layers.mask)
const camera = new PerspectiveCamera(60,1.5,0.1,100)
const rig = new Group()
rig.position.x = 10
camera.position.z = 4
rig.add(camera)
rig.updateMatrixWorld(false)
expected.push(...camera.matrixWorldInverse.elements, ...camera.projectionMatrix.elements, ...camera.projectionMatrixInverse.elements)
const source = new Group()
source.position.set(4,3,2)
source.scale.set(2,2,2)
const box = new Object3D()
box.position.set(1,2,3)
box.rotation.set(0.25,0.375,0.5)
source.add(box)
const dest = new Group()
dest.position.set(-1,0,-4)
dest.attach(box)
expected.push(...box.matrix.elements,...box.matrixWorld.elements)
const mat = new Matrix4()
mat.elements[0] = 0
mat.decompose(dest.position,dest.quaternion,dest.scale)
expected.push(dest.scale.x,dest.quaternion.w)
rig.scale.set(2,2,2)
rig.updateMatrixWorld(true)
expected.push(...camera.matrixWorldInverse.elements)
for (let i = 0; i < 32; i++) dest.add(new Object3D())
let visits = 0
dest.traverse(target => { target.position.y += ++visits })
expected.push(visits, dest.children[0].position.y, dest.children[32].position.y)
const outer = new Group(), inner = new Group(), target = new Group(), moving = new Object3D()
outer.position.x = 8
inner.position.x = 3
target.position.x = -6
outer.add(inner.add(moving),target)
outer.updateMatrixWorld(true)
target.attach(moving)
expected.push(moving.position.x, moving.matrixWorld.elements[12])
camera.zoom=1.75
camera.aspect=9/16
camera.fov=43
camera.updateProjectionMatrix()
rig.position.y=3
rig.rotation.y=.4
rig.updateMatrixWorld(true)
expected.push(...camera.projectionMatrix.elements, ...camera.projectionMatrixInverse.elements, ...camera.matrixWorldInverse.elements)
expected.forEach((x,i) => {
  const equal = x === 0 || !Number.isFinite(x) ? Object.is(x,actual[i]) : Math.abs(x - actual[i]) <= 1e-10 * (1 + Math.abs(x))
  assert(equal, "Mismatch at " + i + " expected " + x + " got " + actual[i])
})
console.log(expected.length, 'scene values matched r188')
