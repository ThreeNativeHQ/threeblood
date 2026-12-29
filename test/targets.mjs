// PRD-020 AC-2: what the renderer draws into each kind of render target, against r188 on one adapter.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const NAMES = ['plain', 'samples', 'half float', 'float', 'sRGB with samples', 'no depth', 'own depth texture', 'stencil', 'two colors', 'two colors with samples', 'viewport', 'scissor',
  'one cube face', 'all cube faces', '3D slice', 'layer with samples', 'mipmaps', 'two calls without clear', 'new size', 'clear()', 'MRT by name', 'MRT with another first color', 'MRT with material values', 'storage vertices', 'indexed storage vertices', 'indirect storage instances', 'replace and update storage']
const root = mkdtempSync(join(tmpdir(), 'targets-'))
try {
  execFileSync('tools/runtime/build', ['test/targets', 'targets_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  await browser(root, async page => {
    const failures = [], only = process.env.KIND?.split(',').map(Number)
    for (const [kind, name] of NAMES.entries()) {
      if (only && !only.includes(kind)) continue
      const { shares, sizes, live, contents, errors } = await page.evaluate(compare, kind)
      console.log(`${String(kind).padStart(2)} ${name.padEnd(26)} ${shares.map(s => (s * 100).toFixed(2) + '%').join(' ')}`)
      if (errors.length) failures.push(`${name}: ${errors.slice(0, 3).join('\n')}`)
      if (sizes.some(([ours, theirs]) => ours !== theirs)) failures.push(`${name}: sizes ${sizes.join(' ')}`)
      if (shares.some(s => s < 0.999)) failures.push(`${name}: ${shares.join(' ')}`)
      // A second color is one flat color in both engines.
      if (contents[0] < (name === 'clear()' ? 1 : 8)) failures.push(`${name}: the picture has ${contents[0]} colors`)
      if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
    }
    assert.deepEqual(failures, [])
    const { ours, theirs } = await page.evaluate(values)
    assert.equal(ours.length, theirs.length)
    theirs.forEach((v, i) => assert(Math.abs(v - ours[i]) < 1e-9, `value ${i} is ${ours[i]}, r188 has ${v}`))
    console.log(`${theirs.length} values of the renderer and of MRTNode match r188`)
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// Runs in the page.
async function values() {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const out = e.blood_alloc(4096, 16), count = e.facts(out, 512), ours = [...new Float64Array(e.memory.buffer, out, count)]
  const renderer = new THREE.WebGPURenderer(), theirs = [], target = new THREE.CubeRenderTarget(16)
  await renderer.init()
  renderer.initRenderTarget(target)
  theirs.push(renderer.getRenderTarget() === null, renderer.getMRT() === null)
  renderer.setRenderTarget(target, 3, 2)
  theirs.push(renderer.getActiveCubeFace(), renderer.getActiveMipmapLevel(), renderer.getRenderTarget() === target)
  renderer.setRenderTarget(target)
  theirs.push(renderer.getActiveCubeFace(), renderer.getActiveMipmapLevel())
  const a = new THREE.MRTNode({ output: T.output, normal: T.normalView }), b = T.mrt({ normal: T.normalWorld, emissive: T.positionView })
  a.setBlendMode('normal', new THREE.BlendMode(THREE.AdditiveBlending)).setClearColor('normal', 0x804020, 0.5).setClearColor('output', 0x102030)
  b.setClearColor('normal', 0xffffff).setBlendMode('emissive', new THREE.BlendMode(THREE.MultiplyBlending))
  const c = a.merge(b)
  renderer.setMRT(a)
  theirs.push(renderer.getMRT() === a && a.isMRTNode)
  for (const m of [a, b, c]) for (const name of ['output', 'normal', 'emissive', 'mask']) {
    const clear = m.getClearColor(name)
    theirs.push(m.has(name), [undefined, T.output, T.normalView, T.normalWorld, T.positionView].indexOf(m.get(name)), m.getBlendMode(name).blending, ...(clear ? [clear.r, clear.g, clear.b, clear.a] : [-1]))
  }
  await renderer.dispose()
  return { ours, theirs: theirs.map(Number) }
}

// Runs in the page. The share of the values that are the same within one level of 255, for each read.
async function compare(kind) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const LIMIT = 65536, out = e.blood_alloc(LIMIT * 4, 16), errors = []
  const device = await (await navigator.gpu.requestAdapter()).requestDevice()
  device.onuncapturederror = event => errors.push(event.error.message)
  // Attachment, layer, x, y, width, height.
  const reads = kind >= 23 ? Array(2).fill([0, 0, 0, 0, 70, 48]) : kind >= 20 && kind <= 22 ? [0, 1, 2].map(i => [i, 0, 0, 0, 70, 48]) : kind === 8 || kind === 9 ? [[0, 0, 0, 0, 70, 48], [1, 0, 0, 0, 70, 48]] : kind === 12 ? [[0, 4, 0, 0, 48, 48]] : kind === 13 ? [0, 1, 2, 3, 4, 5].map(i => [0, i, 0, 0, 48, 48])
    : kind === 14 ? [[0, 2, 0, 0, 70, 48]] : kind === 15 ? [[0, 1, 0, 0, 70, 48]] : kind === 18 ? [[0, 0, 0, 0, 100, 60]] : [[0, 0, 0, 0, 70, 48], [0, 0, 7, 5, 31, 20]]
  const typed = buffer => kind === 2 ? [...new Uint16Array(buffer)].map(THREE.DataUtils.fromHalfFloat) : kind === 3 ? [...new Float32Array(buffer)] : [...new Uint8Array(buffer)].map(v => v / 255)

  async function ours() {
    let records = []
    const exec = executor(device, document.createElement('canvas'), e.memory, (code, payload) => records.push([code, payload.length + 2, ...payload]), text => errors.push(text))
    const app = e.make(kind), results = []
    async function draw(...read) {
      const input = records.flat()
      records = []
      if (input.length) new Uint32Array(e.memory.buffer, out).set([0x4e494254, input.length + 2, ...input])
      if (e.draw(app, ...read, out, LIMIT) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    }
    await draw(0, 0, 0, 0, 0)
    await draw(0, 0, 0, 0, 0)
    for (const [index, layer, ...area] of reads) {
      await draw((index + 1) | layer << 8, ...area)
      let count = 0
      for (let n = 0; n < 200 && !count; n++) {
        await device.queue.onSubmittedWorkDone()
        await new Promise(done => setTimeout(done, 5))
        await draw(0xffff, 0, 0, 0, 0)
        count = e.words(app, out, LIMIT)
      }
      if (!count) throw Error('No pixels: ' + errors.slice(0, 2).join('\n'))
      results.push(typed(e.memory.buffer.slice(out, out + count * 4)))
    }
    e.finish(app, out, LIMIT)
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    const live = exec.live()
    exec.dispose()
    return { results, live }
  }
  async function theirs() {
    const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas') })
    await renderer.init()
    renderer.setSize(32, 32)
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 70 / 48, 0.1, 20), sun = new THREE.DirectionalLight(0xffffff, 2), boxes = []
    camera.position.z = 5
    sun.position.set(2, 3, 4)
    scene.add(sun)
    for (const [i, color] of [0xff8040, 0x40a0ff, 0x60ff60].entries()) {
      const node = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), new THREE.MeshStandardMaterial({ color }))
      node.position.set(i * 1.1 - 1.1, i * 0.3 - 0.3, i * -0.8)
      scene.add(node)
      boxes.push(node)
    }
    renderer.setClearColor(0x204060, 0.5)
    const options = kind >= 20 && kind <= 22 ? { [kind]: { count: 3, samples: kind === 21 ? 4 : 0 } } : [{}, { samples: 4 }, { type: THREE.HalfFloatType }, { type: THREE.FloatType }, { colorSpace: THREE.SRGBColorSpace, samples: 4 }, { depthBuffer: false }, { depthTexture: new THREE.DepthTexture(70, 48) },
      { stencilBuffer: true }, { count: 2 }, { count: 2, samples: 4 }]
    options[15] = { depth: 3, samples: 4 }
    options[16] = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }
    const target = kind === 12 || kind === 13 ? new THREE.CubeRenderTarget(48) : kind === 14 ? new THREE.RenderTarget3D(70, 48, 4) : new THREE.RenderTarget(70, 48, options[kind] ?? {})
    if (kind >= 20 && kind <= 22) {
      const { mrt, output, normalView, positionView, vec4, diffuseColor, metalness, roughness } = THREE.TSL
      target.textures.forEach((texture, i) => { texture.name = ['output', 'normal', 'other'][i] })
      if (kind === 20) renderer.setMRT(mrt({ output, normal: normalView }).setClearColor('normal', 0x8080ff, 0.5))
      if (kind === 21) renderer.setMRT(mrt({ output: vec4(normalView.mul(0.5).add(0.5), 1), normal: output.mul(0.5), other: vec4(positionView.mul(-0.1), 1) }))
      if (kind === 22) renderer.setMRT(mrt({ output, normal: diffuseColor, other: vec4(metalness.add(0.25), roughness.mul(0.5), 0, 1) }).setBlendMode('normal', new THREE.BlendMode(THREE.AdditiveBlending)))
    }
    if (kind === 10) target.viewport.set(8, 4, 40, 30)
    if (kind === 11) { target.scissor.set(10, 6, 33, 20); target.scissorTest = true }
    let update, storageGeometry
    if (kind >= 23) {
      scene.clear()
      const { Fn, storage, vec3, vec4, attributeArray, instancedArray, attribute } = THREE.TSL
      const g = kind === 25 ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry()
      const pos = kind === 25 ? attributeArray(3, 'vec4') : storage(new THREE.StorageBufferAttribute(3, 4), 'vec4')
      const rgb = storage(new THREE.StorageBufferAttribute(3, 3), 'vec3')
      storageGeometry = g
      g.setAttribute('color', rgb.value).setAttribute('position', pos.value)
      if (kind === 24) g.setIndex([0, 2, 1])
      if (kind === 25) {
        g.setAttribute('offset', instancedArray(new Float32Array([-1.5, 0, 0, 1.5, 0, 0]), 'vec3').value)
        g.instanceCount = 2
        g.setIndirect(new THREE.IndirectStorageBufferAttribute(new Uint32Array([3, 2, 0, 0]), 4))
        const material = new THREE.MeshBasicNodeMaterial({ vertexColors: true })
        material.positionNode = attribute('position', 'vec3').add(attribute('offset', 'vec3'))
        scene.add(new THREE.Mesh(g, material))
      } else scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true })))
      const sign = kind === 24 ? -1 : 1
      update = x => renderer.compute(Fn(() => {
        pos.element(0).assign(vec4(x - sign, -1, 0, 1))
        pos.element(1).assign(vec4(x + sign, -1, 0, 1))
        pos.element(2).assign(vec4(x, 1, 0, 1))
        rgb.element(0).assign(vec3(x, 0, 0))
        rgb.element(1).assign(vec3(0, 1, 0))
        rgb.element(2).assign(vec3(0, 0, 1))
      })().compute(1))
    }
    let frames = 0
    function picture() {
      frames++
      if (kind === 26 && frames === 3) storageGeometry.setAttribute('color', new THREE.StorageBufferAttribute(new Float32Array([1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 0, 1]), 4))
      if (kind === 26 && frames === 4) {
        storageGeometry.attributes.color.setXYZ(0, 0, 0, 0)
        storageGeometry.attributes.color.needsUpdate = true
      }
      update?.(frames % 2)
      boxes.forEach((box, i) => box.rotation.set(0.3 * frames, 0.5 * i, 0))
      const face = { 12: 4, 14: 2, 15: 1 }[kind] ?? 0
      if (kind === 18 && frames === 2) target.setSize(100, 60)
      if (kind === 13) for (let side = 0; side < 6; side++) {
        boxes[0].rotation.z = side * 0.2
        renderer.setRenderTarget(target, side)
        renderer.render(scene, camera)
      } else if (kind === 17) {
        renderer.setRenderTarget(target)
        renderer.autoClear = false
        renderer.clear()
        boxes[2].visible = false
        renderer.render(scene, camera)
        boxes[2].visible = true
        boxes[0].visible = false
        renderer.render(scene, camera)
        boxes[0].visible = true
        renderer.autoClear = true
      } else {
        renderer.setRenderTarget(target, face)
        renderer.render(scene, camera)
      }
      if (kind === 19) {
        renderer.setClearColor(0xff0000, 0.25)
        renderer.clear()
        renderer.setClearColor(0x204060, 0.5)
      }
      renderer.setRenderTarget(null)
      const mrt = renderer.getMRT()
      renderer.setMRT(null)
      renderer.render(scene, camera)
      renderer.setMRT(mrt)
    }
    picture()
    picture()
    const results = []
    for (const [index, layer, ...area] of reads) {
      picture()
      const pixels = await renderer.readRenderTargetPixelsAsync(target, ...area, index, layer)
      results.push(typed(pixels.buffer.slice(pixels.byteOffset, pixels.byteOffset + pixels.byteLength)))
    }
    target.dispose()
    await renderer.dispose()
    return results
  }
  const mine = await ours(), other = await theirs()
  device.destroy()
  return {
    shares: mine.results.map((list, i) => list.filter((v, n) => Math.abs(v - other[i][n]) <= 1.01 / 255).length / list.length),
    sizes: mine.results.map((list, i) => [list.length, other[i].length]), live: mine.live, errors,
    contents: mine.results.map(list => { const seen = new Set(); for (let n = 0; n < list.length; n += 4) seen.add(list.slice(n, n + 3).join()); return seen.size })
  }
}
