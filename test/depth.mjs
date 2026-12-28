import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

// Two overlapping quads in one GLB: red near material, blue far material.
function quadGlb() {
  const chunks = []
  let length = 0
  const views = [], accessors = []
  const view = bytes => {
    while (length % 4) { chunks.push(Buffer.alloc(1)); length++ }
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length })
    chunks.push(bytes)
    length += bytes.length
    return views.length - 1
  }
  const f32 = values => Buffer.from(new Float32Array(values).buffer)
  const accessor = (bytes, componentType, type, count) => {
    accessors.push({ bufferView: view(bytes), componentType, count, type })
    return accessors.length - 1
  }
  const positions = f32([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0])
  const normals = f32([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])
  const indices = Buffer.from(new Uint16Array([0, 1, 2, 0, 2, 3]).buffer)
  const pos = accessor(positions, 5126, 'VEC3', 4)
  accessors[pos].min = [-0.5, -0.5, 0]; accessors[pos].max = [0.5, 0.5, 0]
  const primitive = {
    attributes: { POSITION: pos, NORMAL: accessor(normals, 5126, 'VEC3', 4) },
    indices: accessor(indices, 5123, 'SCALAR', 6), mode: 4
  }
  const pad = (4 - length % 4) % 4
  if (pad) { chunks.push(Buffer.alloc(pad)); length += pad }
  const bin = Buffer.concat(chunks)
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ name: 'Near', mesh: 0 }, { name: 'Far', mesh: 1 }],
    meshes: [
      { name: 'NearMesh', primitives: [{ ...primitive, material: 0 }] },
      { name: 'FarMesh', primitives: [{ ...primitive, material: 1 }] }
    ],
    materials: [
      { name: 'Red', pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1], metallicFactor: 0, roughnessFactor: 1 } },
      { name: 'Blue', pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1], metallicFactor: 0, roughnessFactor: 1 } }
    ],
    buffers: [{ byteLength: bin.length }], bufferViews: views, accessors
  }
  const jsonText = Buffer.from(JSON.stringify(json))
  const jsonChunk = Buffer.concat([jsonText, Buffer.alloc((4 - jsonText.length % 4) % 4, 0x20)])
  const out = Buffer.alloc(12 + 8 + jsonChunk.length + 8 + bin.length)
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(jsonChunk.length, 12); out.writeUInt32LE(0x4e4f534a, 16); jsonChunk.copy(out, 20)
  const binAt = 20 + jsonChunk.length
  out.writeUInt32LE(bin.length, binAt); out.writeUInt32LE(0x004e4942, binAt + 4); bin.copy(out, binAt + 8)
  return out
}
const glb = quadGlb()

// Overlapping red near and blue far meshes through the basic and lit paths, normal and reversed depth.
const root = mkdtempSync(join(tmpdir(), 'depth-'))
try {
  execFileSync(resolve('tools/runtime/build'), ['test/cameras', 'cameras_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  writeFileSync(join(root, 'quad.glb'), glb)
  symlinkSync(resolve('host'), join(root, 'host'))
  writeFileSync(join(root, 'index.html'), '<!doctype html><meta charset="utf-8"><script type="module" src="/page.mjs"></script>')
  writeFileSync(join(root, 'page.mjs'), `
import { replay } from '/host/web/gpu/replay.js'

window.runDepthTest = async () => {
  const adapter = await navigator.gpu.requestAdapter()
  const device = await adapter.requestDevice()
  device.addEventListener('uncapturederror', event => console.error('GPU ' + event.error.message))
  const canvas = document.createElement('canvas')
  const draw = await replay(device, canvas)
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const glb = new Uint8Array(await (await fetch('/quad.glb')).arrayBuffer())
  const glbPtr = e.blood_alloc(glb.length, 1)
  new Uint8Array(e.memory.buffer, glbPtr, glb.length).set(glb)
  const input = e.blood_alloc(2 * 8, 8)
  const out = e.blood_alloc(4096 * 8, 8)
  const results = []
  for (const mode of [0, 1]) {
    for (const reversed of [false, true]) {
      new Float64Array(e.memory.buffer, input, 2).set([mode, reversed ? 1 : 0])
      const n = Number(e.depth(glbPtr, glb.length, input, 2, out, 4096))
      const raw = new Float64Array(e.memory.buffer, out, n)
      const words = new Uint32Array(n)
      for (let i = 0; i < n; i++) words[i] = raw[i] >>> 0
      // The frame's buffer addresses point into Wasm memory, so replay reads a copy with the words at its start.
      const memory = e.memory.buffer.slice(0)
      new Uint32Array(memory, 0, n).set(words)
      const frameWords = new Uint32Array(memory, 0, n)
      const floats = new Float32Array(memory)
      device.pushErrorScope('validation')
      for (let pass = 0; pass < 2; pass++) {
        const pending = draw(frameWords, floats, n)
        if (pending) await pending
      }
      const error = await device.popErrorScope()
      if (error) throw Error(error.message)
      await device.queue.onSubmittedWorkDone()
      const context = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')
      context.drawImage(canvas, 0, 0)
      const pixel = (x, y) => Array.from(context.getImageData(x, y, 1, 1).data)
      results.push({
        mode, reversed,
        command: words[7],
        center: pixel(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2)),
        farOnly: pixel(Math.round(canvas.width * 22 / 64), Math.floor(canvas.height / 2))
      })
    }
  }
  draw.dispose()
  device.destroy()
  return results
}
`)
  await browser(root, async page => {
    await page.waitForFunction(() => !!window.runDepthTest, null, { timeout: 60000 })
    const results = await page.evaluate(() => window.runDepthTest())
    for (const { mode, reversed, command, center, farOnly } of results) {
      const label = `${mode === 0 ? 'basic' : 'lit'} ${reversed ? 'reversed' : 'normal'}`
      if (mode === 0) assert(command === 1 || command === 2 || command === 4, `${label}: not a basic command ${command}`)
      else assert.equal(command, 10, `${label}: not a lit command ${command}`)
      assert(center[0] > center[2] + 40, `${label}: near red is hidden, center ${center}`)
      assert(farOnly[2] > farOnly[0] + 40, `${label}: far blue is missing, corner ${farOnly}`)
    }
    console.log(`${results.length} depth scenes kept the near mesh visible`)
  }, () => {})
} finally { rmSync(root, { recursive: true, force: true }) }
