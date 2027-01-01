// The five KTX2 images of coffeemat.glb, written to the folder in image order.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [out] = process.argv.slice(2)
const path = '.tools/official-r188/models/gltf/coffeemat.glb'
if (!existsSync(path)) {
  const answer = await fetch('https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/models/gltf/coffeemat.glb')
  if (!answer.ok) throw new Error(`coffeemat.glb: ${answer.status}`)
  mkdirSync('.tools/official-r188/models/gltf', { recursive: true })
  writeFileSync(path, Buffer.from(await answer.arrayBuffer()))
}
const glb = readFileSync(path)
const jsonLength = glb.readUInt32LE(12)
const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString())
const binStart = 20 + jsonLength + 8
const images = json.images.filter(i => i.mimeType === 'image/ktx2')
if (images.length !== 5) throw new Error(`coffeemat.glb has ${images.length} KTX2 images, expected 5`)
mkdirSync(out, { recursive: true })
images.forEach((image, i) => {
  const view = json.bufferViews[image.bufferView]
  const at = binStart + (view.byteOffset ?? 0)
  writeFileSync(join(out, `${i}.ktx2`), glb.subarray(at, at + view.byteLength))
})
