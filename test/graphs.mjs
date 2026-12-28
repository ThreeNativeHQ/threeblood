// The node graph against r188: numbers on one adapter, WGSL in Chromium and naga, keys, type errors and speed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadavg, tmpdir } from 'node:os'
import { browser } from './reference/browser.mjs'

const work = mkdtempSync(join(tmpdir(), 'threeblood-graphs-'))
try {
  execFileSync('tools/runtime/build', ['test/graphs', 'graphs_test.root', join(work, 'graphs.wasm')], { stdio: 'inherit' })
  const wasm = readFileSync(join(work, 'graphs.wasm'))
  await browser('.', async page => {
    const { failures, lines, code } = await page.evaluate(compare, [...wasm])
    for (const line of lines) console.log(line)
    assert(!failures.length, '\n' + failures.join('\n'))

    const files = Object.entries(code).map(([name, text]) => {
      writeFileSync(join(work, name + '.wgsl'), text)
      return join(work, name + '.wgsl')
    })
    execFileSync('cargo', ['run', '-q', '--release', '--manifest-path', 'test/graphs/naga/Cargo.toml', '--', ...files],
      { stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: 'dist/naga' } })
    console.log(`${files.length} shaders without a message in Chromium and naga`)
  })
  await checkBuilder(wasm)
} finally {
  rmSync(work, { recursive: true })
}

async function checkBuilder(wasm) {
  const { instance: { exports: e } } = await WebAssembly.instantiate(wasm)
  e.__wasm_call_ctors()
  const lines = call => {
    const at = e.blood_alloc(1 << 16, 16)
    const n = Number(call(at, 1 << 16))
    return new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, n)).trim().split('\n')
  }
  // Uniform values and names keep the key. Every other change of the graph or the state makes a new one.
  const keys = lines(e.keys).map(line => line.match(/^(.*) (\d+)$/).slice(1))
  const same = keys.filter(([name]) => name.startsWith('same'))
  assert.equal(new Set(same.map(([, key]) => key)).size, 1, JSON.stringify(same))
  const all = keys.filter(([name]) => name === 'same' || !name.startsWith('same'))
  assert.equal(new Set(all.map(([, key]) => key)).size, all.length, JSON.stringify(all))
  console.log(`keys: ${same.length} equal graphs share one, ${all.length} different graphs have ${all.length}`)

  const mistakes = lines(e.mistakes).map(line => line.split('|'))
  for (const [name, error] of mistakes) {
    if (name === 'correct') assert.equal(error ?? '', '')
    else assert(error.startsWith('TSL: ') && (name === 'constant' || error.includes(name)), `${name}: ${error}`)
  }
  console.log(`type errors: ${mistakes.length - 1} name their operation, such as "${mistakes[1][1]}"`)

  assert(Number(e.build_chain(1000)) > 100000)
  console.log('chain of 1000 steps: built')

  for (let i = 0; i < 200; i++) e.build_standard(i)
  const times = Array.from({ length: 201 }, (_, i) => {
    const start = performance.now()
    e.build_standard(1000 + i)
    return performance.now() - start
  }).sort((a, b) => a - b)
  console.log(`standard material: ${times[100].toFixed(3)} ms p50, ${times[190].toFixed(3)} ms p95, load ${loadavg()[0].toFixed(1)}`)
  assert(times[100] <= 1)
  const memory = e.memory.buffer.byteLength
  assert.equal(Number(e.lookup_standard(1000)), 0)
  assert.equal(e.memory.buffer.byteLength, memory)
  console.log('cached lookup: 0 allocations in 1000 lookups with a changed uniform')
}

// Runs in the page. r188 and the Blood program use one GPU device.
async function compare(bytes) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { cases } = await import('/test/graphs/cases.mjs')
  const T = THREE.TSL
  const { instance: { exports: e } } = await WebAssembly.instantiate(new Uint8Array(bytes))
  e.__wasm_call_ctors()
  const failures = [], lines = [], code = {}
  const LIMIT = 1e-5, COUNT = 64, SIZE = 32
  const text = (call, ...args) => {
    const at = e.blood_alloc(1 << 16, 16)
    const n = Number(call(...args, at, 1 << 16))
    return new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, n).slice())
  }
  const names = text(e.names).trim().split('\n').map(line => line.split(' '))

  const renderer = new THREE.WebGPURenderer({ canvas: new OffscreenCanvas(SIZE, SIZE) })
  await renderer.init()
  const device = renderer.backend.device
  const problems = []
  device.onuncapturederror = event => problems.push(event.error.message)

  const pixels = new Uint8Array(4 * 8 * 8).map((_, i) => i * 73 % 256)
  const map = new THREE.DataTexture(pixels, 8, 8)
  map.minFilter = map.magFilter = THREE.LinearFilter
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.needsUpdate = true
  const data = { three: THREE, texture: map }
  const blood = device.createTexture({ size: [8, 8], format: 'rgba8unorm', usage: 6 })
  device.queue.writeTexture({ texture: blood }, pixels, { bytesPerRow: 32 }, [8, 8])
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' })
  // The table that r188 uses for the specular light of the standard material.
  const dfg = device.createTexture({ size: [16, 16], format: 'rg16float', usage: 6 })
  device.queue.writeTexture({ texture: dfg }, new Uint32Array((await (await fetch('/src/render/dfg.blood')).text()).match(/0x[0-9a-f]{8}/g)), { bytesPerRow: 64 }, [16, 16])
  const smooth = device.createSampler({ minFilter: 'linear', magFilter: 'linear' })
  const reference = cases(T, data)

  const geometry = new THREE.PlaneGeometry(2, 2, 3, 3)
  const vertices = geometry.attributes.position.count
  geometry.setAttribute('uv1', new THREE.BufferAttribute(geometry.attributes.uv.array.map(x => 1 - x * 0.5), 2))
  geometry.setAttribute('weight', new THREE.BufferAttribute(new Float32Array(vertices).map((_, i) => i * 0.25 - 1), 1))
  const mesh = new THREE.Mesh(geometry)
  mesh.position.set(0.1, -0.2, 0.3)
  mesh.rotation.set(-0.5, 0.4, 0.2)
  mesh.scale.set(1, 1.3, 0.8)
  const scene = new THREE.Scene().add(mesh)
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 20)
  camera.position.set(0.5, 0.4, 3)
  camera.lookAt(0, 0, 0)
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.position.set(1, 2, 3)
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.4))
  const target = new THREE.RenderTarget(SIZE, SIZE, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  renderer.setClearColor(0, 0)

  // Normals of a round surface, so that light changes over the mesh.
  const { position, normal } = geometry.attributes
  for (let i = 0; i < vertices; i++) normal.setXYZ(i, ...new THREE.Vector3(position.getX(i), position.getY(i), 1.5).normalize())
  const vertex = new Map(['position', 'normal', 'uv', 'uv1', 'weight'].map(name => {
    const { array, itemSize } = geometry.attributes[name]
    const buffer = device.createBuffer({ size: array.byteLength, usage: 0x20 | 8 })
    device.queue.writeBuffer(buffer, 0, array)
    return [name, { buffer, itemSize }]
  }))
  const indexBuffer = device.createBuffer({ size: geometry.index.array.byteLength + 3 & ~3, usage: 0x10 | 8 })
  device.queue.writeBuffer(indexBuffer, 0, new Uint8Array(new Uint8Array(geometry.index.array.buffer)), 0, geometry.index.array.byteLength)

  function setInputs() {
    camera.updateMatrixWorld()
    mesh.updateMatrixWorld()
    const numbers = [T.time.value, ...camera.projectionMatrix.elements, ...camera.matrixWorldInverse.elements,
      ...new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), ...mesh.matrixWorld.elements,
      ...new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld).elements]
    const at = e.blood_alloc(numbers.length * 8, 16)
    new Float64Array(e.memory.buffer, at, numbers.length).set(numbers)
    e.inputs(at, numbers.length)
  }
  function graph(index) {
    const all = text(e.graph, index)
    const [head, error] = all.split('\n', 2)
    return { ...JSON.parse(head), error, code: all.slice(head.length + error.length + 2) }
  }
  async function module(program) {
    const shader = device.createShaderModule({ code: program.code })
    const { messages } = await shader.getCompilationInfo()
    if (messages.length) throw Error(messages.map(m => `${m.type} ${m.lineNum}: ${m.message}`).join('\n'))
    return shader
  }
  // The bind groups of a program from its layout.
  function bind(program, result) {
    const groups = [[], [], [], []], layouts = [[], [], [], []]
    const types = [{ buffer: { type: 'uniform' } }, { texture: {} }, { sampler: {} }, { buffer: { type: 'storage' } }]
    for (const [group, binding, kind, visibility, slot, size] of program.bindings) {
      let resource
      if (kind === 0) {
        const slots = e.blood_alloc(program.slots.length * 4, 16), out = e.blood_alloc(size, 16)
        new Uint32Array(e.memory.buffer, slots, program.slots.length).set(program.slots)
        new Uint8Array(e.memory.buffer, out, size).fill(0)
        e.uniforms(program.key, group, slots, program.slots.length, out, size / 4)
        const buffer = device.createBuffer({ size, usage: 0x40 | 8 })
        device.queue.writeBuffer(buffer, 0, new Uint8Array(e.memory.buffer, out, size).slice())
        resource = { buffer }
      } else resource = [, (program.slots[slot] === 2 ? dfg : blood).createView(), program.slots[slot] === 2 ? smooth : sampler, { buffer: result }][kind]
      groups[group].push({ binding, resource })
      layouts[group].push({ binding, visibility, ...types[kind] })
    }
    const made = layouts.map(entries => device.createBindGroupLayout({ entries }))
    return { layout: device.createPipelineLayout({ bindGroupLayouts: made }), groups: made.map((layout, i) => device.createBindGroup({ layout, entries: groups[i] })) }
  }
  async function read(copy, size) {
    const buffer = device.createBuffer({ size, usage: 1 | 8 })
    const encoder = device.createCommandEncoder()
    copy(encoder, buffer)
    device.queue.submit([encoder.finish()])
    await buffer.mapAsync(1)
    return new Float32Array(buffer.getMappedRange().slice())
  }
  // `scale` is the size of the terms. A sum near 0 of larger terms keeps their rounding.
  function check(name, actual, expected, scale = 0) {
    let worst = 0, where = 0, visible = 0
    for (let i = 0; i < expected.length; i++) {
      if (expected[i] !== 0) visible++
      const same = Object.is(actual[i], expected[i]) || actual[i] === expected[i]
      const error = same ? 0 : Math.abs(actual[i] - expected[i]) / Math.max(scale, Math.abs(expected[i]))
      if (!(error <= worst)) { worst = error; where = i }
    }
    if (!visible) failures.push(`${name}: the reference is empty`)
    if (!(worst <= LIMIT)) failures.push(`${name}: ${actual[where]} instead of ${expected[where]} at ${where}`)
    lines.push(`${name}: worst relative error ${worst.toExponential(1)}`)
  }

  for (const [index, [kind, name]] of names.entries()) {
    try {
      if (kind === 'compute') {
        const values = T.instancedArray(COUNT, 'vec4')
        const node = T.Fn(() => { values.element(T.instanceIndex).assign(T.vec4(reference.compute[name]())) })().compute(COUNT)
        await renderer.computeAsync(node)
        const expected = new Float32Array(await renderer.getArrayBufferAsync(values.value))
        setInputs()
        const program = graph(index)
        code[name] = program.code
        if (program.error) throw Error(program.error)
        const shader = await module(program)
        const result = device.createBuffer({ size: COUNT * 16, usage: 0x80 | 4 })
        const { layout, groups } = bind(program, result)
        const pipeline = device.createComputePipeline({ layout, compute: { module: shader, entryPoint: 'computeMain' } })
        const actual = await read((encoder, buffer) => {
          const pass = encoder.beginComputePass()
          pass.setPipeline(pipeline)
          groups.forEach((group, i) => pass.setBindGroup(i, group))
          pass.dispatchWorkgroups(1)
          pass.end()
          encoder.copyBufferToBuffer(result, 0, buffer, 0, COUNT * 16)
        }, COUNT * 16)
        check(name, actual, expected)
      } else {
        const nodes = reference.render[name]()
        const material = mesh.material = nodes.material ?? new THREE.NodeMaterial()
        if (nodes.fragment) material.fragmentNode = nodes.fragment
        if (nodes.position) material.positionNode = nodes.position
        if (nodes.vertex) material.vertexNode = nodes.vertex
        renderer.setRenderTarget(target)
        await renderer.renderAsync(scene, camera)
        const expected = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE)
        setInputs()
        const program = graph(index)
        code[name] = program.code
        if (program.error) throw Error(program.error)
        const shader = await module(program)
        const { layout, groups } = bind(program)
        const formats = [, 'float32', 'float32x2', 'float32x3', 'float32x4']
        const pipeline = device.createRenderPipeline({ layout,
          vertex: { module: shader, entryPoint: 'vertexMain', buffers: program.attributes.map(([name], i) => {
            const { itemSize } = vertex.get(name)
            return { arrayStride: itemSize * 4, attributes: [{ shaderLocation: i, offset: 0, format: formats[itemSize] }] }
          }) },
          fragment: { module: shader, entryPoint: 'fragmentMain', targets: [{ format: 'rgba32float' }] },
          primitive: { cullMode: 'back' } })
        const color = device.createTexture({ size: [SIZE, SIZE], format: 'rgba32float', usage: 0x10 | 1 })
        const actual = await read((encoder, buffer) => {
          const pass = encoder.beginRenderPass({ colorAttachments: [{ view: color.createView(), loadOp: 'clear', storeOp: 'store' }] })
          pass.setPipeline(pipeline)
          groups.forEach((group, i) => pass.setBindGroup(i, group))
          program.attributes.forEach(([name], i) => pass.setVertexBuffer(i, vertex.get(name).buffer))
          pass.setIndexBuffer(indexBuffer, 'uint16')
          pass.drawIndexed(geometry.index.count)
          pass.end()
          encoder.copyTextureToBuffer({ texture: color }, { buffer, bytesPerRow: SIZE * 16 }, [SIZE, SIZE])
        }, SIZE * SIZE * 16)
        check(name, actual, expected, 1)
      }
    } catch (error) { failures.push(`${name}: ${error.message}`) }
    for (const problem of problems.splice(0)) failures.push(`${name}: ${problem}`)
  }
  return { failures, lines, code }
}
