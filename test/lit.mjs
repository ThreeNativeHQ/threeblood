import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const root = mkdtempSync(join(tmpdir(), 'lit-'))
const dumpPath = process.env.DUMP
const shots = [['static-t10', 10, { crowd: false }], ['crowd-t10', 10, {}], ['close-t10', 10, { view: 'close' }], ['close-t25', 25, { view: 'close' }]]

const html = `<!doctype html><meta charset="utf-8">
<style>body{margin:0;background:#000}canvas{display:block}</style>
<script type="importmap">{"imports":{
"three":"/node_modules/three/build/three.webgpu.js",
"three/webgpu":"/node_modules/three/build/three.webgpu.js",
"three/tsl":"/node_modules/three/build/three.tsl.js",
"three/addons/":"/node_modules/three/examples/jsm/"
}}</script>
<script type="module" src="/page.mjs"></script>`

const pageScript = `
import { stress } from '/test/stress/stress.mjs'
import { replay } from '/host/web/gpu/replay.js'

const scratch = new Float32Array(1), scratchBits = new Uint32Array(scratch.buffer)
const bits = v => { scratch[0] = v; return scratchBits[0] >>> 0 }
const low = a => a >>> 0
const high = a => Math.floor(a / 2 ** 32) >>> 0

function translate(s, T) {
  const scene = s.scene, camera = s.camera
  const materials = [], objects = [], instances = [], groups = [], bones = []
  const materialIds = new Map(), geos = new Map(), boneIds = new Map()
  let skinnedDraws = 0
  const objScratch = new T.Matrix4(), world = new T.Matrix4()
  const boneBase = new T.Matrix4(), boneTemp = new T.Matrix4(), boneOut = new T.Matrix4()

  function material(m) {
    let id = materialIds.get(m)
    if (id === undefined) {
      id = materialIds.size
      materialIds.set(m, id)
      const c = m.color, e = m.emissive
      materials.push(bits(c.r), bits(c.g), bits(c.b), bits(m.roughness),
        bits(e.r), bits(e.g), bits(e.b), bits(m.metalness))
    }
    return id
  }

  function geometry(mesh) {
    const g = mesh.geometry
    let item = geos.get(g)
    if (item) return item
    const skinned = !!mesh.isSkinnedMesh
    const position = g.getAttribute('position'), normal = g.getAttribute('normal')
    const vertexCount = position.count
    const stride = skinned ? 44 : 24
    const bytes = new Uint8Array(vertexCount * stride)
    const view = new DataView(bytes.buffer)
    for (let i = 0; i < vertexCount; i++) {
      const p = i * stride
      view.setFloat32(p, position.getX(i), true)
      view.setFloat32(p + 4, position.getY(i), true)
      view.setFloat32(p + 8, position.getZ(i), true)
      if (normal) {
        view.setFloat32(p + 12, normal.getX(i), true)
        view.setFloat32(p + 16, normal.getY(i), true)
        view.setFloat32(p + 20, normal.getZ(i), true)
      } else view.setFloat32(p + 16, 1, true)
      if (skinned) {
        const joints = g.getAttribute('skinIndex'), weights = g.getAttribute('skinWeight')
        const j = joints ? [joints.getX(i), joints.getY(i), joints.getZ(i), joints.getW(i)] : [0, 0, 0, 0]
        for (let k = 0; k < 4; k++) view.setUint8(p + 24 + k, j[k])
        const wv = weights ? [weights.getX(i), weights.getY(i), weights.getZ(i), weights.getW(i)] : [1, 0, 0, 0]
        for (let k = 0; k < 4; k++) view.setFloat32(p + 28 + k * 4, wv[k], true)
      }
    }
    let indices
    if (g.index) {
      indices = new Uint32Array(g.index.count)
      for (let i = 0; i < indices.length; i++) indices[i] = g.index.getX(i)
    } else {
      indices = new Uint32Array(vertexCount)
      for (let i = 0; i < vertexCount; i++) indices[i] = i
    }
    item = { id: geos.size + 1, skinned, bytes, indices }
    geos.set(g, item)
    return item
  }

  function addObject(matrix, mat, firstBone, receiveShadow) {
    const e = matrix.elements
    objects.push(
      bits(e[0]), bits(e[4]), bits(e[8]), bits(e[12]),
      bits(e[1]), bits(e[5]), bits(e[9]), bits(e[13]),
      bits(e[2]), bits(e[6]), bits(e[10]), bits(e[14]),
      mat, firstBone, receiveShadow ? 1 : 0, 0)
    return objects.length / 16 - 1
  }

  function visit(node, parentVisible) {
    const visible = parentVisible && node.visible
    if (!visible) return
    if (node.isMesh) {
      const geo = geometry(node), mat = material(node.material)
      const firstInstance = instances.length
      let count = 1, firstBone = 0
      if (node.isInstancedMesh) {
        count = node.count
        for (let i = 0; i < count; i++) {
          objScratch.fromArray(node.instanceMatrix.array, i * 16)
          world.multiplyMatrices(node.matrixWorld, objScratch)
          instances.push(addObject(world, mat, 0, node.receiveShadow))
        }
      } else if (node.isSkinnedMesh) {
        const skeleton = node.skeleton
        firstBone = boneIds.get(skeleton)
        if (firstBone === undefined) {
          firstBone = bones.length / 12
          boneIds.set(skeleton, firstBone)
          boneBase.multiplyMatrices(node.matrixWorld, node.bindMatrixInverse)
          const source = skeleton.boneMatrices
          for (let b = 0; b < source.length / 16; b++) {
            boneTemp.fromArray(source, b * 16)
            boneOut.multiplyMatrices(boneBase, boneTemp)
            const e = boneOut.elements
            bones.push(
              bits(e[0]), bits(e[4]), bits(e[8]), bits(e[12]),
              bits(e[1]), bits(e[5]), bits(e[9]), bits(e[13]),
              bits(e[2]), bits(e[6]), bits(e[10]), bits(e[14]))
          }
        }
        instances.push(addObject(node.matrixWorld, mat, firstBone, node.receiveShadow))
        skinnedDraws++
      } else {
        instances.push(addObject(node.matrixWorld, mat, firstBone, node.receiveShadow))
      }
      groups.push({ geo: geo.id, count, first: firstInstance, cast: node.castShadow })
    }
    for (const child of node.children) visit(child, visible)
  }
  visit(scene, true)

  let sun, ambient
  scene.traverse(o => {
    if (o.isDirectionalLight) sun = o
    if (o.isAmbientLight) ambient = o
  })
  const csm = sun.shadow.shadowNode

  const frame = new Float32Array(196)
  frame.set(camera.projectionMatrix.elements, 0)
  frame.set(camera.matrixWorldInverse.elements, 16)
  frame[32] = ambient.color.r * ambient.intensity
  frame[33] = ambient.color.g * ambient.intensity
  frame[34] = ambient.color.b * ambient.intensity
  frame[36] = sun.color.r * sun.intensity
  frame[37] = sun.color.g * sun.intensity
  frame[38] = sun.color.b * sun.intensity
  const sunPos = new T.Vector3().setFromMatrixPosition(sun.matrixWorld)
  const targetPos = new T.Vector3().setFromMatrixPosition(sun.target.matrixWorld)
  const direction = sunPos.sub(targetPos).normalize().transformDirection(camera.matrixWorldInverse).normalize()
  frame[40] = direction.x; frame[41] = direction.y; frame[42] = direction.z
  frame[44] = camera.near
  frame[45] = Math.min(csm.maxFar, camera.far)
  frame[46] = csm.lights.length
  const breaks = csm.breaks
  for (let i = 0; i < 4; i++) {
    frame[48 + i] = i ? breaks[i - 1] : 0
    frame[52 + i] = breaks[i]
  }
  for (let i = 0; i < 4; i++) {
    const light = csm.lights[i]
    const shadow = light.shadow
    if (i < csm.lights.length) {
      frame.set(shadow.matrix.elements, 56 + i * 16)
      frame[120 + i] = shadow.normalBias
      frame[124 + i] = shadow.bias
      frame[128 + i] = shadow.radius / shadow.mapSize.x
      const vp = new T.Matrix4().multiplyMatrices(shadow.camera.projectionMatrix, shadow.camera.matrixWorldInverse)
      frame.set(vp.elements, 132 + i * 16)
    }
  }

  const geoList = [...geos.values()]
  const w = [0, 0, 1280, 720, 1280, 720, 0]
  const offsets = { offset: 0 }
  const place = (bytes, align = 4) => {
    offsets.offset = Math.ceil(offsets.offset / align) * align
    const at = offsets.offset
    offsets.offset += bytes
    return at
  }
  const geoAddr = geoList.map(g => ({ v: place(g.bytes.byteLength), i: place(g.indices.byteLength) }))
  const frameAddr = place(196 * 4, 16)
  const objectsAddr = place(objects.length * 4)
  const materialsAddr = place(materials.length * 4)
  const bonesAddr = place(bones.length * 4)
  const instancesAddr = place(instances.length * 4)

  for (const g of geoList)
    w.push(10, g.id, low(geoAddr[g.id - 1].v), high(geoAddr[g.id - 1].v), g.bytes.byteLength,
      low(geoAddr[g.id - 1].i), high(geoAddr[g.id - 1].i), g.indices.length, g.skinned ? 1 : 0)
  w.push(11, 0, low(frameAddr), high(frameAddr), 196 * 4, 0, 196 * 4)
  w.push(11, 1, low(objectsAddr), high(objectsAddr), objects.length * 4, 0, objects.length * 4)
  w.push(11, 2, low(materialsAddr), high(materialsAddr), materials.length * 4, 0, materials.length * 4)
  w.push(11, 3, low(bonesAddr), high(bonesAddr), bones.length * 4, 0, bones.length * 4)
  w.push(11, 4, low(instancesAddr), high(instancesAddr), instances.length * 4, 0, instances.length * 4)

  const samples = 4, shadowSize = csm.lights[0].shadow.mapSize.x, cascades = csm.lights.length
  const bg = scene.background
  w.push(12, samples, shadowSize, cascades,
    bits(bg.r), bits(bg.g), bits(bg.b), bits(1), 0)
  const casters = groups.filter(g => g.cast)
  for (let c = 0; c < cascades; c++) {
    w.push(casters.length)
    for (const g of casters) w.push(g.geo, g.count, g.first)
  }
  w.push(groups.length)
  for (const g of groups) w.push(g.geo, g.count, g.first)

  w[0] = 3
  w[1] = w.length
  w[6] = w.length
  const wordsAddr = place(w.length * 4)
  const memory = new ArrayBuffer(offsets.offset)
  for (const g of geoList) {
    const a = geoAddr[g.id - 1]
    new Uint8Array(memory, a.v, g.bytes.byteLength).set(g.bytes)
    new Uint32Array(memory, a.i, g.indices.length).set(g.indices)
  }
  new Float32Array(memory, frameAddr, 196).set(frame)
  new Uint32Array(memory, objectsAddr, objects.length).set(objects)
  new Uint32Array(memory, materialsAddr, materials.length).set(materials)
  new Uint32Array(memory, bonesAddr, bones.length).set(bones)
  new Uint32Array(memory, instancesAddr, instances.length).set(instances)
  const words = new Uint32Array(memory, wordsAddr, w.length)
  words.set(w)
  return { words, floats: new Float32Array(memory, wordsAddr, w.length), memory, skinned: skinnedDraws }
}

function compare(actual, golden) {
  return Promise.all([actual, golden].map(async blob => {
    const bitmap = await createImageBitmap(blob)
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, bitmap.width, bitmap.height)
  })).then(([a, b]) => {
    if (a.width !== b.width || a.height !== b.height) throw Error('Sizes differ')
    let same = 0
    for (let i = 0; i < a.data.length; i += 4) {
      let worst = 0
      for (let j = 0; j < 4; j++) worst = Math.max(worst, Math.abs(a.data[i + j] - b.data[i + j]))
      if (worst <= 8) same++
    }
    return { within: same / (a.width * a.height) }
  })
}

function base64(buffer) {
  const bytes = new Uint8Array(buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

window.runLitTest = async (shots, dump) => {
  const adapter = await navigator.gpu.requestAdapter()
  const device = await adapter.requestDevice()
  device.addEventListener('uncapturederror', e => console.error('GPU ' + e.error.message))
  const canvas = document.createElement('canvas')
  canvas.width = 1280; canvas.height = 720
  document.body.append(canvas)
  const draw = await replay(device, canvas)
  const results = []
  for (const [name, time, options] of shots) {
    const s = await stress(options)
    s.pose(time)
    s.render()
    s.render()
    const frame = translate(s, s.T)
    if (!(options.crowd === false) && !frame.skinned) throw Error('Missing crowd in ' + name)
    device.pushErrorScope('validation')
    const first = draw(frame.words, frame.floats, frame.words.length)
    if (first) await first
    const second = draw(frame.words, frame.floats, frame.words.length)
    if (second) await second
    const actual = await new Promise(done => canvas.toBlob(done, 'image/png'))
    const gpuError = await device.popErrorScope()
    if (gpuError) throw Error(gpuError.message)
    const golden = await (await fetch('/golden/' + name + '.png')).blob()
    const result = await compare(actual, golden)
    results.push({ name, ...result, ...(dump ? { words: Array.from(frame.words), memory: base64(frame.memory) } : {}) })
  }
  draw.dispose()
  device.destroy()
  return results
}
`

try {
  mkdirSync(join(root, 'fixtures'))
  symlinkSync(resolve('test'), join(root, 'test'))
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  symlinkSync('/home/joao/projects/threerust/fixtures/stress', join(root, 'fixtures', 'stress'))
  symlinkSync(resolve('test/stress/golden'), join(root, 'golden'))
  writeFileSync(join(root, 'index.html'), html)
  writeFileSync(join(root, 'page.mjs'), pageScript)
  await browser(root, async page => {
    await page.waitForFunction(() => !!window.runLitTest, null, { timeout: 60000 })
    const results = await page.evaluate(([shots, dump]) => window.runLitTest(shots, dump), [shots, !!dumpPath])
    if (dumpPath) {
      const parts = [Buffer.from('TBLITD1\0', 'ascii'), Buffer.alloc(4)]
      parts[1].writeUInt32LE(results.length)
      for (const r of results) {
        const name = Buffer.from(r.name, 'ascii'), nl = Buffer.alloc(4)
        nl.writeUInt32LE(name.length)
        const words = Buffer.alloc(4 + r.words.length * 4)
        words.writeUInt32LE(r.words.length)
        r.words.forEach((w, i) => words.writeUInt32LE(w >>> 0, 4 + i * 4))
        const memory = Buffer.from(r.memory, 'base64'), ml = Buffer.alloc(8)
        ml.writeBigUInt64LE(BigInt(memory.length))
        parts.push(nl, name, words, ml, memory)
      }
      writeFileSync(dumpPath, Buffer.concat(parts))
    }
    for (const result of results) {
      console.log(result.name, (result.within * 100).toFixed(2) + '%')
      assert(result.within >= 0.99, result.name + ' differs from r188')
    }
  }, () => {})
} finally {
  rmSync(root, { recursive: true, force: true })
}

