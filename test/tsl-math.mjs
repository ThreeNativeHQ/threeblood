// The TSL math library against r188: numbers on one adapter, WGSL in Chromium and naga, and the native host.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { browser } from './reference/browser.mjs'

const work = mkdtempSync(join(tmpdir(), 'threeblood-tsl-math-'))
try {
  execFileSync('tools/runtime/build', ['test/tsl-math', 'tsl_math_test.root', join(work, 'tsl-math.wasm')], { stdio: 'inherit' })
  const wasm = readFileSync(join(work, 'tsl-math.wasm'))
  await browser('.', async page => {
    const { failures, lines, code, rows } = await page.evaluate(compare, { bytes: [...wasm] })
    for (const line of lines) console.log(line)
    assert(!failures.length, '\n' + failures.join('\n'))

    const files = Object.entries(code).map(([name, text]) => {
      writeFileSync(join(work, name + '.wgsl'), text)
      return join(work, name + '.wgsl')
    })
    execFileSync('cargo', ['run', '-q', '--release', '--manifest-path', 'test/graphs/naga/Cargo.toml', '--', ...files],
      { stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: 'dist/naga' } })
    console.log(`${files.length} shaders without a message in Chromium and naga`)

    // The same compute shaders on the native host's wgpu stack.
    writeFileSync(join(work, 'rows.json'), JSON.stringify(rows))
    const native = execFileSync(process.execPath, ['test/tsl-math/native.mjs', work], { encoding: 'utf8' })
    process.stdout.write(native)
  })
} finally {
  rmSync(work, { recursive: true, force: true })
}

// Runs in the page. r188 and the Blood program use one GPU device.
async function compare({ bytes }) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { table, cases } = await import('/test/tsl-math/cases.mjs')
  const { instance: { exports: e } } = await WebAssembly.instantiate(new Uint8Array(bytes))
  e.__wasm_call_ctors()
  const failures = [], lines = [], code = {}, rows = []
  const LIMIT = 1e-5, COUNT = 64, SIZE = 32
  const text = (call, ...args) => {
    const at = e.blood_alloc(1 << 20, 16)
    const n = Number(call(...args, at, 1 << 20))
    return new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, n).slice())
  }
  const names = text(e.names).trim().split('\n')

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
  // The table that r188 uses for the specular light of the standard material, through the host helper.
  const { dfg, builtinBinding } = await import('/host/web/gpu/dfg.js')
  const lut = await dfg(device)
  const reference = cases(THREE.TSL, data)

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
  const turn = mesh.rotation.y
  const ortho = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 20)
  ortho.position.copy(camera.position)
  ortho.lookAt(0, 0, 0)
  const target = new THREE.RenderTarget(SIZE, SIZE, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  renderer.setClearColor(0, 0)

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

  function setInputs(useMesh = mesh, useCamera = camera) {
    useCamera.updateMatrixWorld()
    useMesh.updateMatrixWorld()
    const numbers = [THREE.TSL.time.value, ...useCamera.projectionMatrix.elements, ...useCamera.matrixWorldInverse.elements,
      ...new THREE.Vector3().setFromMatrixPosition(useCamera.matrixWorld), ...useMesh.matrixWorld.elements,
      ...new THREE.Matrix3().getNormalMatrix(useMesh.matrixWorld).elements]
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
  function bind(program, result) {
    const groups = [[], [], [], []], layouts = [[], [], [], []]
    const types = [{ buffer: { type: 'uniform' } }, { texture: {} }, { sampler: {} }, { buffer: { type: 'storage' } }]
    for (const [group, binding, kind, visibility, slot, size, builtin] of program.bindings) {
      let resource
      if (kind === 0) {
        const slots = e.blood_alloc(program.slots.length * 4, 16), out = e.blood_alloc(size, 16)
        new Uint32Array(e.memory.buffer, slots, program.slots.length).set(program.slots)
        new Uint8Array(e.memory.buffer, out, size).fill(0)
        e.uniforms(program.key, group, slots, program.slots.length, out, size / 4)
        const buffer = device.createBuffer({ size, usage: 0x40 | 8 })
        device.queue.writeBuffer(buffer, 0, new Uint8Array(e.memory.buffer, out, size).slice())
        resource = { buffer }
      } else if (kind === 3) {
        resource = { buffer: result }
      } else {
        resource = builtinBinding(lut, builtin, kind) ?? (kind === 1 ? blood.createView() : sampler)
      }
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
  function check(row, actual, expected, scale = 0) {
    let worst = 0, where = 0, visible = 0
    for (const [i, a] of actual.entries()) {
      const e = expected[i]
      if (e !== 0) visible++
      const same = Object.is(a, e) || a === e
      const error = same ? 0 : Math.abs(a - e) / Math.max(scale, Math.abs(e))
      if (!(error <= worst)) { worst = error; where = i }
    }
    if (!visible) failures.push(`${row.name}: the reference is empty`)
    const limit = row.out === 'float' ? LIMIT : 0
    if (!(worst <= limit)) failures.push(`${row.name}: ${actual[where]} instead of ${expected[where]} at ${where}`)
    lines.push(`${row.name}: worst relative error ${worst.toExponential(1)}`)
  }

  for (const [index, round] of table.entries()) {
    const name = round.name
    try {
      if (round.kind === 'compute') {
        const values = THREE.TSL.instancedArray(COUNT, 'vec4')
        const node = THREE.TSL.Fn(() => { values.element(THREE.TSL.instanceIndex).assign(reference.compute[name]()) })().compute(COUNT)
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
        check(round, actual, expected)
        rows.push({ name, out: round.out, code: program.code, bindings: program.bindings, slots: program.slots, expected: [...expected] })
      } else {
        const options = Number(e.options(index))
        const side = options & 8 ? THREE.DoubleSide : options & 4 ? THREE.BackSide : THREE.FrontSide
        mesh.rotation.y = turn + (options & 12 ? Math.PI : 0)
        const activeCamera = options & 2 ? ortho : camera
        const nodes = reference.render[name]()
        const material = mesh.material = nodes.material ?? new THREE.NodeMaterial()
        material.side = side
        if (nodes.fragment) material.fragmentNode = nodes.fragment
        if (nodes.position) material.positionNode = nodes.position
        if (nodes.vertex) material.vertexNode = nodes.vertex
        renderer.setRenderTarget(target)
        await renderer.renderAsync(scene, activeCamera)
        const expected = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE)
        setInputs(mesh, activeCamera)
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
          primitive: { cullMode: side === THREE.DoubleSide ? 'none' : 'back', frontFace: side === THREE.BackSide ? 'cw' : 'ccw' } })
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
        check(round, actual, expected, 1)
      }
    } catch (error) { failures.push(`${name}: ${error.message}`) }
    for (const problem of problems.splice(0)) failures.push(`${name}: ${problem}`)
  }
  // Same shader structure in the same cache, with DFG and app textures in both build orders.
  const DFG_SOURCE = 0x80000000
  const probe = (source, variant) => JSON.parse(text(e.cache_probe, source, variant))
  function checkProbe(p, source, label) {
    const builtin = source === DFG_SOURCE ? DFG_SOURCE : 0
    if (p.slots.length !== 1 || (p.slots[0] >>> 0) !== source) failures.push(`${label}: slots ${JSON.stringify(p.slots)}`)
    const kinds = p.bindings.filter(([kind]) => kind === 1 || kind === 2)
    if (kinds.length !== 2 || kinds.some(([, , b]) => (b >>> 0) !== builtin)) failures.push(`${label}: bindings ${JSON.stringify(p.bindings)}`)
  }
  for (const [variant, first, second] of [[0, DFG_SOURCE, 1], [1, 1, DFG_SOURCE]]) {
    const a = probe(first, variant), b = probe(second, variant)
    checkProbe(a, first, `texture cache order ${variant}a`)
    checkProbe(b, second, `texture cache order ${variant}b`)
    if (a.key === b.key) failures.push(`texture cache order ${variant}: DFG and app texture share key ${a.key}`)
  }
  lines.push('texture cache: DFG and app textures have distinct keys in both build orders')
  return { failures, lines, code, rows }
}
