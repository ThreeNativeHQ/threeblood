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
  // One buffer for each storage binding, filled with the seed of its slot.
  function buffersOf(layout, resultSize = 0) {
    const storage = layout.bindings.filter(([, , kind]) => kind === 3).sort((a, b) => a[4] - b[4])
    return storage.map(([, , , visibility, slot, size]) => {
      const bytes = size || resultSize
      const buffer = device.createBuffer({ size: bytes, usage: 0x80 | 0x4 | 0x8 })
      if (bytes) device.queue.writeBuffer(buffer, 0, new Uint8Array(seedWords(bytes / 4, slot).buffer))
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
  async function run(layout, shader, buffers, dispatches) {
    const groups = bindGroup(layout, buffers)
    const pipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: groups.map(g => g.layout) }),
      compute: { module: shader, entryPoint: 'computeMain' },
    })
    const encoder = device.createCommandEncoder()
    for (let i = 0; i < dispatches; i++) {
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      groups.forEach(g => pass.setBindGroup(g.group, g.value))
      pass.dispatchWorkgroups(...layout.dispatch)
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
        const buffs = buffersOf(layout)
        if (buffs.length !== r188.buffers.length) throw Error(`the layout has ${buffs.length} storage buffers, r188 has ${r188.buffers.length}`)
        r188.buffers.forEach(({ node }, slot) => {
          const array = node.value.array
          array.set(typeInfo(layout.storage[slot]).integer ? seedWords(array.length, slot) : new Float32Array(seedWords(array.length, slot).buffer))
        })
        const actual = await run(layout, shader, buffs, row.dispatches)
        for (let i = 0; i < row.dispatches; i++) await renderer.computeAsync(r188.compute)
        for (const [slot, buffer] of buffs.entries()) {
          const expected = await renderer.getArrayBufferAsync(r188.buffers[slot].node.value)
          const info = typeInfo(layout.storage[slot])
          check(row.name, `buffer ${slot} (${layout.storage[slot]})`, actual[slot], expected, info.integer)
        }
      }
    } catch (error) { failures.push(`${row.name}: ${error.message}`) }
    for (const problem of problems.splice(0)) failures.push(`${row.name}: ${problem}`)
  }
  return { failures, lines, rows: rows.length, selfcheck }
}
