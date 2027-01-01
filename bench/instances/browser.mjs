// Pass the two dist directories from tools/web/build bench/instances/scene.
import assert from 'node:assert/strict'
import { loadavg } from 'node:os'
import { browser } from '../../test/reference/browser.mjs'

const dirs = process.argv.slice(2)
const grouped = process.env.INSTANCE_GROUPS === '200'
const pairs = grouped ? 7 : 1
const times = dirs.map(() => [])
for (let pair = 0; pair < pairs; pair++) for (const dir of pair%2 ? dirs.slice().reverse() : dirs) {
  const load = loadavg()
  await browser(dir, async page => {
    const result = await page.evaluate(async () => {
      const { open } = await import('./app.js')
      const { executor } = await import('./exec.js')
      const adapter = await navigator.gpu.requestAdapter()
      const device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query'] })
      const app = await open(1280, 720, false, 0)
      const errors = []
      device.onuncapturederror = e => errors.push(e.error.message)
      const exec = executor(device, document.createElement('canvas'), app.memory, () => {}, e => errors.push(e))
      const querySet = device.createQuerySet({ type: 'timestamp', count: 2 })
      const results = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC })
      const read = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
      const begin = GPUCommandEncoder.prototype.beginRenderPass
      GPUCommandEncoder.prototype.beginRenderPass = function(desc) {
        return begin.call(this, { ...desc, timestampWrites: { querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } })
      }
      const bind = GPURenderPassEncoder.prototype.setVertexBuffer, write = GPUQueue.prototype.writeBuffer
      const matrices = new Set()
      let writes = 0, matrixWrites = 0, uploads = 0
      GPURenderPassEncoder.prototype.setVertexBuffer = function(slot, buffer, ...args) {
        if (slot === 2) matrices.add(buffer)
        return bind.call(this, slot, buffer, ...args)
      }
      GPUQueue.prototype.writeBuffer = function(...args) {
        writes++
        if (matrices.has(args[0])) {
          uploads += args[4]
          matrixWrites++
        }
        return write.apply(this, args)
      }
      const cpu = [], gpu = []
      for (let i = 0; i < 150; i++) {
        if (i === 30) writes = matrixWrites = uploads = 0
        const start = performance.now()
        await exec.execute(app.frame(i*16).slice())
        if (i >= 30) cpu.push(performance.now()-start)
        const enc = device.createCommandEncoder()
        enc.resolveQuerySet(querySet, 0, 2, results, 0)
        enc.copyBufferToBuffer(results, 0, read, 0, 16)
        device.queue.submit([enc.finish()])
        await read.mapAsync(GPUMapMode.READ)
        const [a,b] = new BigUint64Array(read.getMappedRange())
        if (i >= 30) gpu.push(Number(b-a)/1e6)
        read.unmap()
      }
      const median = values => values.sort((a,b)=>a-b)[values.length/2]
      return { adapter: adapter.info.vendor, cpu: median(cpu), gpu: median(gpu), writes: writes/120, matrixWrites: matrixWrites/120, uploads: uploads/120, bound: matrices.size > 0, errors }
    })
    console.log(dir, load, result)
    assert.deepEqual(result.errors, [])
    assert.ok(result.bound && result.gpu > 0)
    if (!grouped) assert.equal(result.uploads, 0)
    else assert.ok(result.matrixWrites <= 4, "one upload per pass for the camera and three cascades")
    times[dirs.indexOf(dir)].push(result.cpu)
  })
}
if (grouped) console.log('Median CPU ms', times.map(t => t.sort((a,b) => a-b)[3]))
