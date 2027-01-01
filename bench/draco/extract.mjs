// The four Draco meshes of IridescentDishWithOlives.glb, written to the folder in mesh order, with the
// glTF attribute specs of each (name, unique id, component type).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [out] = process.argv.slice(2)
const path = '.tools/official-r188/models/gltf/IridescentDishWithOlives.glb'
if (!existsSync(path)) {
  const answer = await fetch('https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/models/gltf/IridescentDishWithOlives.glb')
  if (!answer.ok) throw new Error(`IridescentDishWithOlives.glb: ${answer.status}`)
  mkdirSync('.tools/official-r188/models/gltf', { recursive: true })
  writeFileSync(path, Buffer.from(await answer.arrayBuffer()))
}
const glb = readFileSync(path)
const jsonLength = glb.readUInt32LE(12)
const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString())
const binStart = 20 + jsonLength + 8
const bloodName = name => ({
  POSITION: 'position', NORMAL: 'normal', TANGENT: 'tangent', TEXCOORD_0: 'uv', TEXCOORD_1: 'uv1',
  TEXCOORD_2: 'uv2', TEXCOORD_3: 'uv3', COLOR_0: 'color', WEIGHTS_0: 'skinWeight', JOINTS_0: 'skinIndex',
}[name] ?? name.toLowerCase())
const files = [], specs = []
for (const mesh of json.meshes) {
  for (const primitive of mesh.primitives) {
    const ext = primitive.extensions?.KHR_draco_mesh_compression
    if (!ext) continue
    const view = json.bufferViews[ext.bufferView]
    const at = binStart + (view.byteOffset ?? 0)
    files.push(glb.subarray(at, at + view.byteLength))
    specs.push(Object.keys(primitive.attributes).map(name => ({
      name: bloodName(name),
      id: ext.attributes[name],
      componentType: json.accessors[primitive.attributes[name]].componentType,
    })))
  }
}
if (files.length !== 4) throw new Error(`IridescentDishWithOlives.glb has ${files.length} Draco meshes, expected 4`)
mkdirSync(out, { recursive: true })
files.forEach((file, i) => writeFileSync(join(out, `${i}.drc`), file))
writeFileSync(join(out, 'specs.json'), JSON.stringify(specs))
