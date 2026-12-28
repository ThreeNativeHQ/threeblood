// The compute table against r188: storage buffers, atomics, barriers, subgroups and the compute functions,
// as compute shaders on one GPU adapter.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { browser } from './reference/browser.mjs'

const work = mkdtempSync(join(tmpdir(), 'threeblood-tsl-compute-'))
try {
  execFileSync('tools/runtime/build', ['test/tsl-compute', 'tsl_compute_test.root', join(work, 'tsl-compute.wasm')], { stdio: 'inherit' })
  const wasm = readFileSync(join(work, 'tsl-compute.wasm'))
  await browser('.', async page => {
    const { failures, lines, rows, selfcheck } = await page.evaluate(compare, [...wasm])
    const selfcheckExpected = {
      keys: 'keyA 0 bindingsA 2 keyB 1 bindingsB 1',
      zero: 'zero 0 1 1 guard 1',
      big: 'big 65535 1025 1',
      kernel: 'kernel 1 1 1',
      error: 'error TSL: assign(): a read-only storage buffer cannot be written',
      alias: 'alias TSL: assign(): a read-only storage buffer cannot be written',
      atomic: 'atomic ok',
      slots: 'slots 2147483664 2147483665 hit 1',
      rotate: 'rotate TSL: rotate(): a vec2 position takes a number rotation, got vec3',
      vertexWrite: 'vertexWrite TSL: assign(): only a compute shader can write a storage buffer',
    }
    for (const line of lines) console.log(line)
    assert(!failures.length, '\n' + failures.join('\n'))
    console.log(`${rows} rows, ${lines.length} comparisons match r188 on the same adapter`)
    for (const [name, value] of Object.entries(selfcheck)) assert(value === selfcheckExpected[name], `${name}: ${value}`)
  })
} finally {
  rmSync(work, { recursive: true })
}

// Runs in the page. r188 and the Blood program use one GPU device.
async function compare(bytes) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { cases } = await import('/test/tsl-compute/cases.mjs')
  const T = THREE.TSL
  const { instance: { exports: e } } = await WebAssembly.instantiate(new Uint8Array(bytes))
  e.__wasm_call_ctors()
  const failures = [], lines = []
  const LIMIT = 1e-5
  const text = (call, ...args) => {
    const at = e.blood_alloc(1 << 16, 16)
    const n = Number(call(...args, at, 1 << 16))
    return new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, n).slice())
  }
  const rows = text(e.names).trim().split('\n').map(line => {
    const [kind, name, output, dispatches] = line.split(' ')
    return { kind, name, output, dispatches: Number(dispatches) }
  })

  const renderer = new THREE.WebGPURenderer({ canvas: new OffscreenCanvas(4, 4) })
  await renderer.init()
  const device = renderer.backend.device
  const problems = []
  device.onuncapturederror = event => problems.push(event.error.message)
  const reference = cases(T, { three: THREE })

  // The starting contents of a storage buffer: small numbers that are the same in both programs.
  function seedWords(length, salt) {
    const words = new Uint32Array(length)
    let x = (188 + salt * 977) >>> 0
    for (let i = 0; i < length; i++) {
      x = (Math.imul(1664525, x) + 1013904223) >>> 0
      words[i] = (x >>> 8) % 97
    }
    return words
  }
  // Words in a buffer element and whether they are integers.
  function typeInfo(type) {
    const integer = type === 'int' || type === 'uint' || type.startsWith('ivec') || type.startsWith('uvec')
    const length = type.endsWith('2') ? 2 : type.endsWith('3') ? 3 : type.endsWith('4') ? 4 : 1
    return { integer, length }
  }
  const program = index => {
    const all = text(e.graph, index)
    const [head, error] = all.split('\n', 2)
    return { ...JSON.parse(head), error, code: all.slice(head.length + error.length + 2) }
  }
  async function module(code) {
    const shader = device.createShaderModule({ code })
    const { messages } = await shader.getCompilationInfo()
    if (messages.length) throw Error(messages.map(m => `${m.type} ${m.lineNum}: ${m.message}`).join('\n'))
    return shader
  }
  // The storage bindings in slot order.
  function storageBindings(layout) {
    return layout.bindings.filter(([, , kind]) => kind === 3).sort((a, b) => a[4] - b[4])
  }
  // One buffer for each storage binding, filled with the seed of its salt.
  function buffersOf(layout, resultSize = 0, saltOf = index => index, sizeOf = () => 0) {
    return storageBindings(layout).map(([, , , visibility, slot, size], index) => {
      const bytes = size || resultSize || sizeOf(index)
      const buffer = device.createBuffer({ size: bytes, usage: 0x80 | 0x4 | 0x8 })
      if (bytes) device.queue.writeBuffer(buffer, 0, new Uint8Array(seedWords(bytes / 4, saltOf(index)).buffer))
      return { buffer, visibility, slot, size: bytes }
    })
  }
  function bindGroup(layout, buffers) {
    const groups = new Map()
    for (const [group, binding, kind, visibility, slot, , readOnly] of layout.bindings) {
      if (kind !== 3) throw Error(`binding kind ${kind} is not a storage buffer`)
      const resource = buffers.find(b => b.slot === slot)
      if (!groups.has(group)) groups.set(group, { entries: [], layout: [] })
      const entry = groups.get(group)
      entry.entries.push({ binding, resource: { buffer: resource.buffer } })
      entry.layout.push({ binding, visibility, buffer: { type: readOnly ? 'read-only-storage' : 'storage' } })
    }
    // The layout needs a group for every index up to the last one that the shader reads.
    return [0, 1, 2, 3].map(group => {
      const entries = groups.get(group)?.entries ?? []
      const made = device.createBindGroupLayout({ entries: groups.get(group)?.layout ?? [] })
      return { group, layout: made, value: device.createBindGroup({ layout: made, entries }) }
    })
  }
  async function run(layout, shader, buffers, dispatches, indirect) {
    const groups = bindGroup(layout, buffers)
    const pipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: groups.map(g => g.layout) }),
      compute: { module: shader, entryPoint: 'computeMain' },
    })
    // The last slot of an indirect dispatch is the handle of the buffer with the grid.
    let grid
    if (layout.indirect) {
      if (layout.slots.at(-1) !== (0x80000000 | 77) >>> 0) throw Error('the last slot is not the indirect buffer')
      grid = device.createBuffer({ size: 12, usage: 0x100 | 0x8 })
      device.queue.writeBuffer(grid, 0, new Uint32Array(indirect))
    }
    const encoder = device.createCommandEncoder()
    for (let i = 0; i < dispatches; i++) {
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      groups.forEach(g => pass.setBindGroup(g.group, g.value))
      if (layout.indirect) pass.dispatchWorkgroupsIndirect(grid, 0)
      else pass.dispatchWorkgroups(...layout.dispatch)
      pass.end()
    }
    device.queue.submit([encoder.finish()])
    const out = []
    for (const { buffer, size } of buffers) {
      const read = device.createBuffer({ size, usage: 0x1 | 0x8 })
      const copy = device.createCommandEncoder()
      copy.copyBufferToBuffer(buffer, 0, read, 0, size)
      device.queue.submit([copy.finish()])
      await read.mapAsync(1)
      out.push(read.getMappedRange().slice())
      read.unmap()
    }
    return out
  }
  // Compares the numbers of one buffer. `integer` buffers must be equal bit for bit.
  function check(name, what, actual, expected, integer) {
    const a = integer ? new Uint32Array(actual) : new Float32Array(actual)
    const b = integer ? new Uint32Array(expected) : new Float32Array(expected)
    let worst = 0, where = 0
    if (a.length !== b.length) { failures.push(`${name}: ${what} has ${a.length} words instead of ${b.length}`); return }
    for (let i = 0; i < b.length; i++) {
      const error = integer ? (Object.is(a[i], b[i]) ? 0 : 1) : Math.abs(a[i] - b[i]) / Math.max(1, Math.abs(b[i]))
      if (!(error <= worst)) { worst = error; where = i }
    }
    if (!(worst <= LIMIT)) failures.push(`${name}: ${what} is ${a[where]} instead of ${b[where]} at ${where}`)
    lines.push(`${name}: ${what} worst relative error ${worst.toExponential(1)}${worst > 0 ? ` (${a[where]} vs ${b[where]} at ${where})` : ''}`)
  }

  const checks = text(e.selfcheck).trim().split('\n')
  const selfcheck = {
    keys: checks[0],
    zero: checks[1],
    big: checks[2],
    kernel: checks[3],
    error: checks[4],
    alias: checks[5],
    atomic: checks[6],
    slots: checks[7],
    rotate: checks[8],
    vertexWrite: checks[9],
  }
  for (const [index, row] of rows.entries()) {
    try {
      const layout = program(index)
      if (layout.error) throw Error(layout.error)
      const shader = await module(layout.code)
      const r188 = reference[row.name]()
      if (row.kind === 'value') {
        // The result of a compute shader: Blood writes `result`, r188 writes its own vec4 buffer.
        const buffs = buffersOf(layout, 64 * 16)
        if (buffs.length !== 1) throw Error('a value row needs one result buffer')
        const actual = await run(layout, shader, buffs, 1)
        const out = T.instancedArray(64, 'vec4')
        await renderer.computeAsync(T.Fn(() => { out.element(T.instanceIndex).assign(r188) })().compute(64))
        const expected = await renderer.getArrayBufferAsync(out.value)
        check(row.name, row.output, actual[0], expected, false)
      } else {
        // Storage buffers: the same starting words, the same dispatches, then the whole buffers.
        // An instancedArray row seeds buffer i with salt i; a handles row resolves each slot to its handle
        // through the slots of build() and then to the salt of that handle.
        const bindings = storageBindings(layout)
        if (bindings.length !== r188.buffers.length) throw Error(`the layout has ${bindings.length} storage buffers, r188 has ${r188.buffers.length}`)
        const salts = row.kind === 'handles' ? bindings.map(b => {
          const handle = layout.slots[b[4]]
          const salt = r188.handles[handle]
          if (salt === undefined) throw Error(`slot ${b[4]} binds handle ${handle}, which r188 has no buffer for`)
          return salt
        }) : bindings.map((_, index) => index)
        // A host buffer has no count in storage(), so its binding size is 0: the test knows it from r188.
        const buffs = buffersOf(layout, 0, index => salts[index], index => r188.buffers[salts[index]].node.value.array.byteLength)
        r188.buffers.forEach(({ node }, index) => {
          const array = node.value.array
          array.set(typeInfo(layout.storage[index]).integer ? seedWords(array.length, index) : new Float32Array(seedWords(array.length, index).buffer))
        })
        const actual = await run(layout, shader, buffs, row.dispatches, r188.indirect)
        if (r188.prepare) await renderer.computeAsync(r188.prepare)
        for (let i = 0; i < row.dispatches; i++) await renderer.computeAsync(r188.compute)
        for (const [index, buffer] of buffs.entries()) {
          const expected = await renderer.getArrayBufferAsync(r188.buffers[salts[index]].node.value)
          const info = typeInfo(layout.storage[index])
          const what = row.kind === 'handles' ? `handle ${layout.slots[bindings[index][4]]}` : `buffer ${index} (${layout.storage[index]})`
          check(row.name, what, actual[index], expected, info.integer)
        }
      }
    } catch (error) { failures.push(`${row.name}: ${error.message}`) }
    for (const problem of problems.splice(0)) failures.push(`${row.name}: ${problem}`)
  }
  // One picture from r188 and one from Blood with the same geometry and the same storage buffers.
  async function picture(name, index, geometry, vertexNode, fragmentNode, count = 1, sources = {}) {
    try {
      const SIZE = 64
      const material = new THREE.NodeMaterial()
      material.vertexNode = vertexNode
      material.fragmentNode = fragmentNode
      const mesh = new THREE.Mesh(geometry, material)
      mesh.count = count
      mesh.frustumCulled = false
      const target = new THREE.RenderTarget(SIZE, SIZE, { type: THREE.FloatType, depthBuffer: false })
      renderer.setRenderTarget(target)
      await renderer.renderAsync(new THREE.Scene().add(mesh), new THREE.PerspectiveCamera())
      const expected = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE)
      const all = text(e.picture, index), [head, error] = all.split('\n', 2), layout = JSON.parse(head)
      if (error) throw Error(error)
      const shader = await module(all.slice(head.length + error.length + 2))
      const upload = (data, usage) => {
        const buffer = device.createBuffer({ size: data.byteLength, usage: usage | 0x8 })
        device.queue.writeBuffer(buffer, 0, data)
        return buffer
      }
      // The only uniforms here are matrices of an object at the origin.
      const identity = new Float32Array(16).map((_, i) => i % 5 ? 0 : 1)
      const layouts = [[], [], [], []], entries = [[], [], [], []]
      for (const [group, binding, kind, visibility, slot, size, readOnly] of layout.bindings) {
        if (kind !== 3 && size !== 64) throw Error(`unexpected binding of kind ${kind}`)
        const buffer = kind === 3 ? upload(await renderer.getArrayBufferAsync(sources[layout.slots[slot]].value), 0x80) : upload(identity, 0x40)
        layouts[group].push({ binding, visibility, buffer: { type: kind !== 3 ? 'uniform' : readOnly ? 'read-only-storage' : 'storage' } })
        entries[group].push({ binding, resource: { buffer } })
      }
      const made = layouts.map(entries => device.createBindGroupLayout({ entries }))
      const pipeline = device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: made }),
        vertex: { module: shader, entryPoint: 'vertexMain', buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        fragment: { module: shader, entryPoint: 'fragmentMain', targets: [{ format: 'rgba32float' }] },
      })
      const color = device.createTexture({ size: [SIZE, SIZE], format: 'rgba32float', usage: 0x10 | 1 })
      const read = device.createBuffer({ size: SIZE * SIZE * 16, usage: 1 | 8 })
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: color.createView(), loadOp: 'clear', storeOp: 'store' }] })
      pass.setPipeline(pipeline)
      made.forEach((layout, group) => pass.setBindGroup(group, device.createBindGroup({ layout, entries: entries[group] })))
      pass.setVertexBuffer(0, upload(geometry.attributes.position.array, 0x20))
      pass.setIndexBuffer(upload(geometry.index.array, 0x10), 'uint16')
      pass.drawIndexed(geometry.index.count, count)
      pass.end()
      encoder.copyTextureToBuffer({ texture: color }, { buffer: read, bytesPerRow: SIZE * 16 }, [SIZE, SIZE])
      device.queue.submit([encoder.finish()])
      await read.mapAsync(1)
      if (new Set(expected).size < 16) throw Error('the r188 picture is empty')
      check(name, 'picture', read.getMappedRange().slice(0), expected.buffer, false)
    } catch (error) { failures.push(`${name}: ${error.message}`) }
    for (const problem of problems.splice(0)) failures.push(`${name}: ${problem}`)
  }
  // Particles whose place and color a compute shader wrote. Both programs read the same numbers.
  {
    const COUNT = 16, places = T.instancedArray(COUNT, 'vec4'), colors = T.instancedArray(COUNT, 'vec4')
    await renderer.computeAsync(T.Fn(() => {
      const i = T.float(T.instanceIndex)
      places.element(T.instanceIndex).assign(T.vec4(i.mod(4).mul(0.45).sub(0.7), i.div(4).floor().mul(0.45).sub(0.7), 0.5, 1))
      colors.element(T.instanceIndex).assign(T.vec4(i.div(16), i.mod(3).div(3), 0.25, 1))
    })().compute(COUNT))
    await picture('particles', 0, new THREE.PlaneGeometry(0.3, 0.3), T.vec4(places.element(T.instanceIndex).xyz.add(T.positionGeometry), 1),
      colors.element(T.instanceIndex), COUNT, { 2147483664: places, 2147483665: colors })
  }
  // Vertices at different distances: the direction is normalized before and after the interpolation.
  const uneven = new THREE.PlaneGeometry(1, 1)
  uneven.attributes.position.array.set([-0.9, 0.9, 3, 0.2, 0.8, 0.1, -0.3, -0.2, 0.4, 0.9, -0.9, 2])
  await picture('equirectDefault', 1, uneven, T.vec4(T.positionGeometry.xy, 0.5, 1), T.vec4(T.equirectUV(), 0, 1))
  return { failures, lines, rows: rows.length, selfcheck }
}
