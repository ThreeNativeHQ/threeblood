// Times the Wasm build in headless Chromium: the four Draco meshes of IridescentDishWithOlives.glb
// through decodeDracoFile with the BufferGeometry, old against new, seven alternating pairs.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright'
const [oldPath, newPath, folder] = process.argv.slice(2)
const files = { '/': '<!doctype html>', '/old': readFileSync(oldPath), '/new': readFileSync(newPath), '/specs': readFileSync(join(folder, 'specs.json')) }
for (let i = 0; i < 4; i++) files[`/file${i}`] = readFileSync(join(folder, `${i}.drc`))
// With these headers the clock of the page has steps of 5 microseconds.
const server = createServer((q, r) => { r.writeHead(files[q.url] ? 200 : 404, { 'content-type': q.url === '/' ? 'text/html' : 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }); r.end(files[q.url]) })
await new Promise(done => server.listen(0, '127.0.0.1', done))
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  const [olds, news] = await page.evaluate(async () => {
    const bytes = async url => new Uint8Array(await (await fetch(url)).arrayBuffer())
    const meshes = []
    for (let i = 0; i < 4; i++) meshes.push(await bytes('/file' + i))
    const codes = { position: 0, normal: 1, color: 2, uv: 3 }
    const specs = (await (await fetch('/specs')).json()).map(spec => spec.flatMap(a => [codes[a.name], a.id, a.componentType]))
    const load = async url => {
      const { instance: { exports: e } } = await WebAssembly.instantiate(await bytes(url))
      e.__wasm_call_ctors()
      const at = e.blood_alloc(Math.max(...meshes.map(f => f.length)), 16)
      const specAt = e.blood_alloc(4 * 3 * 4, 16)
      const words = (mesh) => new Uint32Array(e.memory.buffer, specAt, specs[mesh].length)
      const call = mesh => {
        const file = meshes[mesh]
        const input = new Uint8Array(e.memory.buffer, at, file.length)
        words(mesh).set(specs[mesh])
        const t = performance.now()
        input.set(file)
        const answer = e.decode(at, file.length, specAt, specs[mesh].length)
        const ms = performance.now() - t
        if (answer === 0) throw new Error('decode failed: ' + mesh)
        return [answer, ms]
      }
      const warm = meshes.map((_, mesh) => call(mesh)[0])
      const round = () => {
        let ms = 0
        for (let mesh = 0; mesh < 4; mesh++) {
          const [answer, spent] = call(mesh)
          if (answer !== warm[mesh]) throw new Error('decode changed: ' + mesh)
          ms += spent
        }
        return ms
      }
      round()
      return { round, warm }
    }
    const oldSide = await load('/old'), newSide = await load('/new')
    if (oldSide.warm.join() !== newSide.warm.join()) throw new Error('the two paths returned different geometry')
    const olds = [], news = []
    for (let p = 0; p < 7; p++) {
      if (p % 2 === 0) { olds.push(oldSide.round()); news.push(newSide.round()) }
      else { news.push(newSide.round()); olds.push(oldSide.round()) }
    }
    return [olds, news]
  })
  const best = a => Math.min(...a), median = a => [...a].sort((x, y) => x - y)[3]
  console.log(`chromium  old ${best(olds).toFixed(1).padStart(7)} ms   new ${best(news).toFixed(1).padStart(7)} ms   ${(best(news) / best(olds) * 100).toFixed(0).padStart(3)}%   median ${median(olds).toFixed(1).padStart(7)} / ${median(news).toFixed(1).padStart(7)} ms   load ${readFileSync('/proc/loadavg', 'utf8').split(' ')[0]}`)
} finally { await browser.close(); server.close() }
