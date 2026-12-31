// Times the Wasm build in headless Chromium. It needs no GPU.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright'

const files = { '/': '<!doctype html>', '/wasm': readFileSync(process.argv[2]), '/glb': readFileSync(process.argv[2] + '.assets/mannequin.glb') }
// With these headers the clock of the page has steps of 5 microseconds.
const server = createServer((q, r) => { r.writeHead(files[q.url] ? 200 : 404, { 'content-type': q.url === '/' ? 'text/html' : 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }); r.end(files[q.url]) })
await new Promise(done => server.listen(0, '127.0.0.1', done))
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  for (const [count, clip, files] of [[120, 0, 1], [1000, 0, 1], [1000, 1000, 15], [5000, 1000, 15]]) {
    const [old, now] = await page.evaluate(async ([count, clip, files]) => {
      const bytes = async url => new Uint8Array(await (await fetch(url)).arrayBuffer())
      const { instance: { exports: e } } = await WebAssembly.instantiate(await bytes('/wasm'))
      e.__wasm_call_ctors()
      const glb = await bytes('/glb'), at = e.blood_alloc(glb.length, 16)
      new Uint8Array(e.memory.buffer, at, glb.length).set(glb)
      const app = e.start(at, glb.length, count, clip, files)
      if (!app) throw new Error('the model did not load')
      const times = [[], []]
      for (let i = 0; i < Math.max(60, 60000 / count); i++) {
        const on = Math.floor(i / 5) % 2
        e.set_enabled(on)
        e.advance(app, 1 / 60)
        const t = performance.now()
        e.pose(app)
        if (i >= 10 && i % 5) times[on].push(performance.now() - t)
      }
      return times.map(t => t.sort((a, b) => a - b)[Math.floor(t.length / 10)])
    }, [count, clip, files])
    console.log(`browser ${String(count).padStart(5)} characters ${String(clip ? files * 7 : 1).padStart(4)} clips   tracks ${old.toFixed(3).padStart(7)} ms   packed ${now.toFixed(3).padStart(7)} ms   ${(now / old * 100).toFixed(0).padStart(3)}%`)
  }
} finally { await browser.close(); server.close() }
