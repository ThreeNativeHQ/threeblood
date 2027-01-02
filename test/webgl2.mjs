// A browser without WebGPU draws the same app with WebGL2 (PRD-048).
//   node test/webgl2.mjs      ONLY=cube,compute,stress   SHOTS=dir   BROWSER=firefox
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import * as playwright from 'playwright'

const LEVELS = 2, SHARE = 0.999, WIDTH = 800, HEIGHT = 600
const only = process.env.ONLY?.split(','), firefox = process.env.BROWSER === 'firefox'
const root = mkdtempSync(join(tmpdir(), 'webgl2-')), run = promisify(execFile)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' }
const server = createServer((request, response) => {
  const path = request.url.split('?')[0]
  try { response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }).end(readFileSync(join(root, path))) }
  catch { response.writeHead(404).end() }
}).listen(0, '127.0.0.1')
await once(server, 'listening')

// Builds an app, with a change of its source.
async function build(name, edit = text => text, source = `examples/${name.split('-')[0]}`) {
  const cwd = join(root, name), app = join(cwd, 'app'), main = join(app, 'main.blood')
  cpSync(resolve(source), app, { recursive: true })
  const before = readFileSync(main, 'utf8'), after = edit(before)
  if (edit.length && name.includes('-')) assert.notEqual(after, before, `${name}: the edit of the source changes nothing`)
  writeFileSync(main, after)
  await run(resolve('tools/web/build'), [app], { cwd, maxBuffer: 1 << 26 })
}
// Takes the WebGPU away in one of three ways, and keeps the frames until the test asks for one.
function before(missing) {
  const gl = window.gl = { used: false }
  crypto.getRandomValues = list => list.fill(7)
  if (missing === 'gpu') Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true })
  if (missing === 'adapter') GPU.prototype.requestAdapter = async () => null
  const open = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    if (type === 'webgl2') gl.used = true
    return missing === 'all' && type === 'webgl2' ? null : open.call(this, type, ...rest)
  }
  const ask = window.requestAnimationFrame
  window.requestAnimationFrame = callback => {
    if (callback.name !== 'tick') return ask.call(window, callback)
    window.tick = callback
    return 1
  }
}
const engine = firefox ? playwright.firefox : playwright.chromium
const browser = await engine.launch(firefox ? { firefoxUserPrefs: { 'dom.webgpu.enabled': false } } : { args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'] })
const judge = await browser.newPage()

// The pictures of an app at some times, its error text, and the files that it asked for.
async function play(name, missing, times, query = '') {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } }), files = [], errors = []
  page.on('request', request => files.push(request.url().split('/').pop().split('?')[0]))
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (['error', 'warning'].includes(message.type()) && !/Failed to load resource|GPU stall due to (ReadPixels|mapping device local buffer)/.test(message.text())) errors.push(message.text()) })
  await page.addInitScript(before, missing)
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/${name}/dist/index.html${query}`)
    await page.waitForFunction(() => window.tick || document.querySelector('p')?.textContent, null, { polling: 50, timeout: 60000 })
    const shots = []
    for (const time of times) {
      if (!await page.evaluate(() => !!window.tick)) break
      await page.evaluate(time => window.tick(time), time)
      shots.push(await page.locator('canvas').screenshot())
    }
    return { shots, files, errors, text: await page.locator('p').textContent(), webgl: await page.evaluate(() => window.gl.used) }
  } finally { await page.close() }
}
async function match(a, b) {
  return judge.evaluate(async ([a, b, levels]) => {
    const read = async data => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
      const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      c.drawImage(bitmap, 0, 0)
      return c.getImageData(0, 0, bitmap.width, bitmap.height).data
    }
    const [x, y] = [await read(a), await read(b)], colors = new Set()
    let good = 0, most = 0
    for (let i = 0; i < x.length; i += 4) {
      const d = Math.max(...[0, 1, 2].map(k => Math.abs(x[i + k] - y[i + k])))
      if (d <= levels) good++
      if (d > most) most = d
      if (colors.size < 1000) colors.add(x[i] << 16 | x[i + 1] << 8 | x[i + 2])
    }
    return { share: x.length === y.length ? good * 4 / x.length : 0, most, colors: colors.size }
  }, [a.toString('base64'), b.toString('base64'), LEVELS])
}
const save = (name, shots) => { if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); shots.forEach((shot, i) => writeFileSync(join(process.env.SHOTS, `${name}-${i}.png`), shot)) } }
async function same(name, want, got, share = SHARE) {
  save(name + '-webgl2', got.shots)
  assert(got.webgl, `${name}: the page did not ask for WebGL2. It shows: ${got.text}`)
  assert.equal(got.text, '', name)
  assert.deepEqual(got.errors, [], name)
  for (const [i, shot] of got.shots.entries()) {
    const result = await match(want.shots[i], shot)
    console.log(name.padEnd(24), `frame ${i}`, `${(result.share * 100).toFixed(3)}%`, `largest difference ${result.most}`, `${result.colors} colors`)
    assert(result.colors > 1, `${name}: the picture has one color`)
    assert(result.share >= share, `${name}: frame ${i} differs from WebGPU`)
  }
  assert.equal(got.shots.length, want.shots.length)
}

const cases = {
  // AC-1 and AC-4.
  async cube() {
    await build('cube')
    await build('cube-force', text => text.replace('three.WebGPURenderer.new()', 'three.WebGPURenderer.new(.{ forceWebGL: true })'))
    const times = [1000, 2600], want = await play('cube', '', times)
    save('cube-webgpu', want.shots)
    assert.equal(want.text, '')
    assert(!want.webgl && !want.files.some(file => /webgl2|shaders\.wasm/.test(file)), 'WebGPU must load nothing of WebGL2')
    assert(want.files.includes('app.wasm'))
    await same('cube, no navigator.gpu', want, await play('cube', 'gpu', times))
    await same('cube, no adapter', want, await play('cube', 'adapter', times))
    await same('cube, forceWebGL', want, await play('cube-force', '', times))
    await same('cube, ?webgl=1', want, await play('cube', '', times, '?webgl=1'))
    const none = await play('cube', 'all', times, '?webgl=1')
    assert.match(none.text, /^WebGPU unavailable\./)
    console.log('Without WebGPU and WebGL2 the page shows:', none.text)
  },
  // AC-6: a compute node fails with one error, and the cube draws.
  async compute() {
    await build('cube')
    await build('cube-compute', text => text.replace('renderer: three.WebGPURenderer }', 'renderer: three.WebGPURenderer, kernel: tsl.Node }')
      .replace('App { scene, camera, cube, renderer }', `let values = tsl.instancedArray(64, "float")
    let kernel = tsl.Fn({ _ => values.element(tsl.instanceIndex).addAssign(1.0) }).call().compute(64)
    App { scene, camera, cube, renderer, kernel }`)
      .replace('    app.renderer.render(', '    app.renderer.compute(app.kernel)\n    app.renderer.render('))
    const times = [1000, 2600], want = await play('cube', '', times), got = await play('cube-compute', 'gpu', times)
    assert.match(got.text, /WebGL2 has no compute shaders/)
    assert.equal(got.errors.filter(text => /compute/.test(text)).length, 1, `one error, not ${got.errors.join('\n')}`)
    console.log('The page shows:', got.text)
    await same('compute and cube', want, { ...got, text: '', errors: got.errors.filter(text => !/compute/.test(text)) })
  },
  // AC-3: the stress scene with shadows, textures, skinned and morphed characters, from both cameras.
  async stress() {
    await build('stress')
    for (const view of ['orbit', 'close']) {
      const query = view === 'close' ? '?view=close' : '?', want = await play('stress', '', [10000, 12000], query)
      save(`stress-${view}-webgpu`, want.shots)
      await same(`stress-${view}`, want, await play('stress', '', [10000, 12000], query + '&webgl=1'))
    }
  }
}
try {
  for (const [name, test] of Object.entries(cases)) if (!only || only.includes(name)) await test()
  console.log('WebGL2 passed')
} finally {
  await browser.close()
  server.close()
  rmSync(root, { recursive: true, force: true })
}
