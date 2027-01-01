// Times the Wasm build in headless Chromium: the five KTX2 images of coffeemat.glb, old against new, seven alternating pairs.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright'
const [oldPath, newPath, folder] = process.argv.slice(2)
const files = { '/': '<!doctype html>', '/old': readFileSync(oldPath), '/new': readFileSync(newPath) }
for (let i = 0; i < 5; i++) files[`/file${i}`] = readFileSync(join(folder, `${i}.ktx2`))
// With these headers the clock of the page has steps of 5 microseconds.
const server = createServer((q, r) => { r.writeHead(files[q.url] ? 200 : 404, { 'content-type': q.url === '/' ? 'text/html' : 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }); r.end(files[q.url]) })
await new Promise(done => server.listen(0, '127.0.0.1', done))
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  const [olds, news] = await page.evaluate(async () => {
    const bytes = async url => new Uint8Array(await (await fetch(url)).arrayBuffer())
    const ktx2 = []
    for (let i = 0; i < 5; i++) ktx2.push(await bytes('/file' + i))
    const load = async url => {
      const { instance: { exports: e } } = await WebAssembly.instantiate(await bytes(url))
      e.__wasm_call_ctors()
      e.setFeatures(0)
      const at = e.blood_alloc(Math.max(...ktx2.map(f => f.length)), 16)
      const round = () => {
        let ms = 0
        for (const file of ktx2) {
          const input = new Uint8Array(e.memory.buffer, at, file.length)
          const t = performance.now()
          input.set(file)
          const format = e.decode(at, file.length)
          ms += performance.now() - t
          if (format !== 1023) throw new Error('RGBA decode failed: ' + format)
        }
        return ms
      }
      round()
      return round
    }
    const oldRound = await load('/old'), newRound = await load('/new')
    const olds = [], news = []
    for (let p = 0; p < 7; p++) {
      if (p % 2 === 0) { olds.push(oldRound()); news.push(newRound()) }
      else { news.push(newRound()); olds.push(oldRound()) }
    }
    return [olds, news]
  })
  const best = a => Math.min(...a), median = a => [...a].sort((x, y) => x - y)[3]
  console.log(`chromium  old ${best(olds).toFixed(1).padStart(7)} ms   new ${best(news).toFixed(1).padStart(7)} ms   ${(best(news) / best(olds) * 100).toFixed(0).padStart(3)}%   median ${median(olds).toFixed(1).padStart(7)} / ${median(news).toFixed(1).padStart(7)} ms   load ${readFileSync('/proc/loadavg', 'utf8').split(' ')[0]}`)
} finally { await browser.close(); server.close() }
