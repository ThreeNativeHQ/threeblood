// PRD-003 AC-6: renderer.compute(), the storage attributes and the readback, against r188 on one adapter.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const root = mkdtempSync(join(tmpdir(), 'compute-'))
try {
  execFileSync('tools/runtime/build', ['test/compute', 'compute_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  await browser(root, async page => {
    const { cases, addons } = await page.evaluate(compare)
    for (const { name, ours, theirs } of addons) {
      assert.equal(ours.length, 256)
      assert(ours.some(v => v !== ours[0]))
      assert.deepEqual(ours, theirs, name)
      console.log(name, ours.length, 'uint words match r188')
    }
    for (const { kind, ours, theirs } of cases) {
      assert.deepEqual(ours.facts, theirs.facts, `case ${kind}: facts`)
      assert.equal(ours.early, 0, `case ${kind}: the second read is ready before the GPU wrote it`)
      for (const name of ['all', 'part', 'first', 'again']) {
        assert.equal(ours[name].length, theirs[name].length, `case ${kind}: length of ${name}`)
        ours[name].forEach((v, i) => assert(Math.abs(v - theirs[name][i]) <= 1e-5 * Math.max(1, Math.abs(v)), `case ${kind}: ${name}[${i}] is ${v}, r188 has ${theirs[name][i]}`))
      }
      assert(ours.all.some(v => v !== ours.all[0]), `case ${kind}: no content`)
      assert.notDeepEqual(ours.part, ours.all.slice(4, 12), `case ${kind}: the second read has the content of the first one`)
      assert.notDeepEqual(ours.again, ours.first, `case ${kind}: the read in the frame of an arrival has the old content`)
      assert.equal(ours.live, 0, `case ${kind}: GPU objects after dispose()`)
    }
    console.log(`${cases.length} compute cases match r188 after 100 dispatches each`)
    // The native host: the picture of test/compute/native has one gray pixel for each byte of the buffers.
    const out = join(root, 'native'), png = join(out, 'out.png')
    execFileSync('tools/native/build', ['test/compute/native', out], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 600000 })
    const run = spawnSync(join(out, 'threeblood-host'), [], { encoding: 'utf8', timeout: 60000,
      env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '0', STRESS_FRAMES: '102', STRESS_OUT: png } })
    assert.equal(run.status, 0, run.stderr || run.signal)
    assert.doesNotMatch(run.stderr, /error/i)
    const { width, bytes } = await page.evaluate(gray, readFileSync(png).toString('base64'))
    let worst = 0
    for (const [kind, row, count] of [[0, 0, 256], [1, 16, 256], [2, 32, 64], [5, 36, 16]]) {
      const theirs = cases[kind].theirs.all
      for (let i = 0; i < count; i++) {
        const word = Uint8Array.from({ length: 4 }, (_, k) => bytes[(row + (i >> 4)) * width + (i % 16) * 4 + k]), view = new DataView(word.buffer)
        // r188 pads a vec3 to four words. The picture has 0 in the fourth one.
        if (kind === 1 && i % 4 === 3) continue
        const native = kind < 2 ? view.getFloat32(0, true) : view.getUint32(0, true)
        const expected = theirs[kind === 1 && theirs.length === 192 ? (i >> 2) * 3 + i % 4 : i]
        const error = Math.abs(native - expected) / Math.max(1, Math.abs(expected))
        assert(error <= (kind < 2 ? 1e-5 : 0), `native case ${kind}: word ${i} is ${native}, r188 has ${expected}`)
        worst = Math.max(worst, error)
      }
    }
    console.log(`4 of them give the same words in the native host (worst relative error ${worst.toExponential(1)})`)
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// Runs in the page.
async function gray(png) {
  const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob(), { colorSpaceConversion: 'none' })
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, image.width, image.height)
  return { width: image.width, bytes: Array.from({ length: data.length / 4 }, (_, i) => data[i * 4]) }
}
async function compare() {
  const map = document.createElement('script')
  map.type = 'importmap'
  map.textContent = JSON.stringify({ imports: {
    'three/webgpu': '/node_modules/three/build/three.webgpu.js',
    'three/tsl': '/node_modules/three/build/three.tsl.js'
  } })
  document.head.appendChild(map)
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const LIMIT = 300, out = e.blood_alloc(LIMIT * 4, 16), errors = []
  const device = await (await navigator.gpu.requestAdapter()).requestDevice()
  device.onuncapturederror = event => errors.push(event.error.message)
  const integer = kind => kind === 2 || kind === 3 || kind === 5 || kind >= 8
  const typed = (kind, buffer) => [...new (integer(kind) ? Uint32Array : Float32Array)(buffer)]

  async function ours(kind) {
    let records = []
    const exec = executor(device, document.createElement('canvas'), e.memory, (code, payload) => records.push([code, payload.length + 2, ...payload]), text => errors.push(`case ${kind}: ${text}`))
    const app = e.make(kind)
    async function draw(read) {
      const input = records.flat()
      records = []
      if (input.length) new Uint32Array(e.memory.buffer, out).set([0x4e494254, input.length + 2, ...input])
      if (e.draw(app, read, out, LIMIT) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    }
    async function wait() {
      for (let n = 0; n < 100; n++) {
        await device.queue.onSubmittedWorkDone()
        await new Promise(done => setTimeout(done, 5))
        await draw(3)
        const count = e.words(app, out, LIMIT)
        if (count) return typed(kind, e.memory.buffer.slice(out, out + count * 4))
      }
      throw Error('No readback')
    }
    if (kind >= 10) await draw(0)
    if (kind >= 8) {
      await draw(1)
      const result = await wait()
      e.finish(app, out, LIMIT)
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
      exec.dispose()
      return result
    }
    for (let i = 0; i < 99; i++) await draw(0)
    await draw(1)
    const all = await wait()
    await draw(2)
    const part = await wait()
    await draw(1)
    let first = []
    for (let n = 0; n < 100 && !first.length; n++) {
      await device.queue.onSubmittedWorkDone()
      await new Promise(done => setTimeout(done, 5))
      await draw(4)
      first = typed(kind, e.memory.buffer.slice(out, out + e.first(app, out, LIMIT) * 4))
    }
    const early = e.words(app, out, LIMIT)
    const again = early ? [] : await wait()
    const count = e.facts(app, out, LIMIT)
    const facts = [...new Uint32Array(e.memory.buffer, out, count)]
    e.finish(app, out, LIMIT)
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    const live = exec.live()
    exec.dispose()
    return { all, part, first, early, again, facts, live }
  }
  async function theirs(kind) {
    const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas') })
    await renderer.init()
    if (kind >= 8) {
      const input = new THREE.StorageBufferAttribute(Uint32Array.from({ length: 256 }, (_, i) => (i * 73 + 17) % 97), 1)
      let output = input
      if (kind === 8) {
        const { BitonicSort } = await import('/node_modules/three/examples/jsm/gpgpu/BitonicSort.js')
        const sort = new BitonicSort(T.storage(input, 'uint', input.count))
        for (let i = 0; i < sort.stepCount; i++) sort.computeStep(renderer)
      } else {
        const { PrefixSum } = await import('/node_modules/three/examples/jsm/gpgpu/PrefixSum.js')
        const sum = new PrefixSum(input, { isInclusive: false })
        sum.compute(renderer)
        output = sum._storageBuffers.unvectorizedOutputBuffer.value
      }
      const result = typed(kind, await renderer.getArrayBufferAsync(output))
      await renderer.dispose()
      return result
    }
    const numbers = count => Float32Array.from({ length: count }, (_, i) => i * 0.5)
    const speed = T.uniform(0.25), i = T.instanceIndex, nodes = []
    const data = kind === 1 ? new THREE.StorageBufferAttribute(numbers(192), 3) : kind === 5 ? new THREE.StorageInstancedBufferAttribute(16, 1, Uint32Array) : new THREE.StorageBufferAttribute(numbers(256), 4)
    const list = T.instancedArray(64, 'uint')
    let target = kind === 2 || kind === 3 ? list.value : data
    if (kind === 0 || kind === 4 || kind === 6) {
      const place = T.storage(data, 'vec4', data.count)
      nodes.push(T.Fn(() => { place.element(i).assign(place.element(i).mul(1.01).add(speed)) })().compute(64))
    }
    if (kind === 1) {
      const place = T.storage(data, 'vec3', data.count)
      nodes.push(T.Fn(() => { place.element(i).assign(place.element(i).add(speed)) })().compute(64))
    }
    if (kind === 2) {
      nodes.push(T.Fn(() => { list.element(i).assign(list.element(i).add(i).add(T.uint(1))) })().compute(64))
      nodes.push(T.Fn(() => { list.element(i).assign(list.element(i).mul(T.uint(3))) })().compute(32))
    }
    if (kind === 3) nodes.push(T.Fn(() => { list.element(i).addAssign(T.uint(5)) })().computeKernel([8]))
    if (kind === 5) {
      const count = T.storage(data, 'uint', data.count).toAtomic()
      nodes.push(T.Fn(() => { T.atomicAdd(count.element(i), T.uint(1)) })().compute(new THREE.IndirectStorageBufferAttribute(Uint32Array.of(3, 1, 1), 1), [4]))
    }
    const bones = [new THREE.Bone(), new THREE.Bone()]
    if (kind === 7) {
      const geometry = new THREE.BoxGeometry(1, 2, 1), each = f => Array.from({ length: 24 }, (_, k) => f(k % 5 / 4)).flat()
      geometry.setAttribute('skinIndex', new THREE.Float32BufferAttribute(each(() => [0, 1, 1, 0]), 4))
      geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(each(w => [w * 0.75, 1 - w, w * 0.25, 0]), 4))
      const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial())
      bones[0].add(bones[1])
      bones[1].position.y = 0.5
      mesh.add(bones[0])
      mesh.position.x = 2
      mesh.updateMatrixWorld(true)
      mesh.bind(new THREE.Skeleton(bones))
      const place = T.storage(data, 'vec4', data.count)
      nodes.push(T.Fn(() => { const moved = T.vec3(0).toVar(), same = T.computeSkinning(mesh, moved); place.element(i).assign(T.vec4(moved, same.x)) })().compute(24))
    }
    let frames = 0
    const other = new THREE.WebGPURenderer({ canvas: document.createElement('canvas') })
    await other.init()
    async function draw() {
      frames++
      // r188 sends the bones once for each animation frame.
      if (kind === 7) await new Promise(requestAnimationFrame)
      speed.value = frames * 0.125
      bones[0].rotation.z = frames * 0.01
      bones[1].rotation.x = frames * 0.02
      bones[0].updateMatrixWorld(true)
      if (kind === 3) renderer.compute(nodes[0], [2, 2])
      else if (kind === 4) {
        await renderer.compileComputeAsync(nodes)
        renderer.compute(nodes)
        if (frames === 3) { data.array.set(numbers(128)); data.needsUpdate = true }
        await renderer.computeAsync(nodes[0])
      } else renderer.compute(nodes)
      if (kind === 6 && frames < 50) other.compute(nodes)
      if (kind === 6 && frames === 50) await other.dispose()
    }
    const readback = new THREE.ReadbackBuffer(1024)
    readback.name = 'result'
    for (let n = 0; n < 100; n++) await draw()
    await renderer.getArrayBufferAsync(target, readback)
    const all = typed(kind, readback.buffer.slice())
    readback.release()
    await draw()
    await renderer.getArrayBufferAsync(target, readback, 16, 32)
    const part = typed(kind, readback.buffer.slice())
    readback.release()
    const more = []
    for (let n = 0; n < 2; n++) {
      await draw()
      await renderer.getArrayBufferAsync(target, readback)
      more.push(typed(kind, readback.buffer.slice()))
      readback.release()
    }
    const grid = new THREE.IndirectStorageBufferAttribute(3, 1), each = new THREE.StorageInstancedBufferAttribute(3, 4), flat = new THREE.StorageBufferAttribute(7, 2)
    const facts = [flat.isStorageBufferAttribute, grid.isStorageBufferAttribute, grid.isIndirectStorageBufferAttribute, each.isStorageInstancedBufferAttribute, readback.isReadbackBuffer,
      readback.name === 'result', flat.count, flat.itemSize, each.count, each.itemSize, readback.maxByteLength, renderer.info.calls, renderer.info.compute.calls].map(Number)
    readback.dispose()
    await renderer.dispose()
    if (kind !== 6) await other.dispose()
    return { all, part, first: more[0], again: more[1], facts }
  }
  for (const kind of [10, 11]) {
    const fragment = await ours(kind)
    if (fragment[0] !== 37) throw Error(`case ${kind} fragment atomicExchange returned ${fragment}, expected 37. ${errors.join("\n")}`)
  }
  const cases = []
  for (let kind = 0; kind < 8; kind++) cases.push({ kind, ours: await ours(kind), theirs: await theirs(kind) })
  const addons = []
  for (const [kind, name] of [[8, 'BitonicSort'], [9, 'PrefixSum']]) addons.push({ name, ours: await ours(kind), theirs: await theirs(kind) })
  device.destroy()
  if (errors.length) throw Error(errors.join('\n'))
  return { cases, addons }
}
