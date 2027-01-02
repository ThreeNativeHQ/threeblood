// A browser without WebGPU draws the same app with WebGL2 (PRD-048).
//   node test/webgl2.mjs      ONLY=cube,compute,stress   SHOTS=dir   BROWSER=firefox
//   SOFTWARE=1 node test/webgl2.mjs   Without a graphics card, as in the CI job `web`. The pictures in test/webgl2 are the reference.
//   node test/webgl2.mjs --speed   The stress scene against r188 with forceWebGL, in ROUNDS=7 rounds. Run it alone on the card.
//                                  DIST=dir takes a finished build.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import * as playwright from 'playwright'

const LEVELS = 2, SHARE = 0.999, WIDTH = 800, HEIGHT = 600
const speed = process.argv.includes('--speed'), only = speed ? ['speed'] : process.env.ONLY?.split(','), firefox = process.env.BROWSER === 'firefox'
const root = mkdtempSync(join(tmpdir(), 'webgl2-')), run = promisify(execFile)
// The stress page of r188 takes its files from here.
const R188 = { '/test/stress/': 'test/stress', '/three/': 'node_modules/three', '/fixtures/stress/': join(process.env.THREERUST || join(homedir(), 'projects/threerust'), 'fixtures/stress') }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' }
const server = createServer((request, response) => {
  const path = request.url.split('?')[0]
  const headers = { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
  const [folder] = Object.entries(speed ? R188 : {}).filter(([start]) => path.startsWith(start)).map(([start, to]) => join(to, path.slice(start.length)))
  try { const data = readFileSync(folder ?? join(root, path)); response.writeHead(200, headers).end(data) }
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
  if (missing === 'adapter' && window.GPU) GPU.prototype.requestAdapter = async () => null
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
// SOFTWARE=1 draws with SwiftShader, for a machine without a graphics card and without a Vulkan driver.
const CARD = process.env.SOFTWARE ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : ['--use-angle=vulkan', '--enable-features=Vulkan']
const chromium = await playwright.chromium.launch({ args: ['--enable-unsafe-webgpu', ...CARD, ...speed ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []] })
// The WebGPU pictures always come from Chromium.
const browser = firefox ? await playwright.firefox.launch({ firefoxUserPrefs: { 'dom.webgpu.enabled': false, 'webgl.force-enabled': !!process.env.SOFTWARE } }) : chromium
const judge = await chromium.newPage()

// The pictures of an app at some times, its error text, and the files that it asked for.
async function play(name, missing, times, query = '', from = browser) {
  const page = await from.newPage({ viewport: { width: WIDTH, height: HEIGHT } }), files = [], errors = []
  page.on('request', request => files.push(request.url().split('/').pop().split('?')[0]))
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (['error', 'warning'].includes(message.type()) && !/Failed to load resource|GPU stall due to (ReadPixels|mapping device local buffer)|Depth texture comparison requests/.test(message.text())) errors.push(message.text()) })
  await page.addInitScript(before, missing)
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/${name}/dist/index.html${query}`)
    await page.waitForFunction(() => window.tick || document.querySelector('p')?.textContent, null, { polling: 50, timeout: 60000 })
    const shots = []
    for (const time of times) {
      if (!await page.evaluate(() => !!window.tick)) break
      // With a worker, a call asks for a frame and draws the one of the call before.
      for (let turn = query.includes('threads=2') ? 3 : 1; turn; turn--) {
        await page.waitForFunction(() => window.tick, null, { polling: 20, timeout: 20000 })
        await page.evaluate(time => { const tick = window.tick; window.tick = undefined; return tick(time) }, time)
      }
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
const save = (name, shots) => { if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); shots.forEach((shot, i) => writeFileSync(join(process.env.SHOTS, `${name.replace(/\W+/g, '-')}-${i}.png`), shot)) } }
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

// ---------- speed (AC-5) ----------
const PAGE = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.webgpu.js","three/webgpu":"/three/build/three.webgpu.js","three/tsl":"/three/build/three.tsl.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import { stress } from '/test/stress/stress.mjs'
const s = await stress({ forceWebGL: true })
document.body.append(s.renderer.domElement)
function frame(time) { s.pose(time / 1000); s.render(); requestAnimationFrame(frame) }
requestAnimationFrame(frame)
</script>`
// Runs before both pages. It counts draws for SETTLE ms, takes its counters away, and then times the frames.
// A frame counts when it draws to the canvas. The time of a callback without a picture belongs to the next frame.
function timer({ SETTLE, MEASURE }) {
  const gl = WebGL2RenderingContext.prototype, names = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'], kept = {}
  const first = [], rows = [], { bindFramebuffer } = gl
  let draws = 0, drew = false, start = 0, last = 0, cpu = 0
  window.progress = () => `${first.length + rows.length} frames with a picture on ${window.card}, the page shows: ${document.querySelector('p')?.textContent}`
  for (const name of names) { kept[name] = gl[name]; gl[name] = function (...args) { draws++; return kept[name].apply(this, args) } }
  gl.bindFramebuffer = function (target, handle) { if (!handle) { drew = true; window.card ??= this.getParameter(this.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? this.RENDERER) } bindFramebuffer.call(this, target, handle) }
  const ask = window.requestAnimationFrame
  window.requestAnimationFrame = callback => ask.call(window, time => {
    const from = performance.now()
    drew = false
    draws = 0
    callback(time)
    const now = performance.now()
    cpu += now - from
    if (!drew) return
    start ||= now
    if (now - start < SETTLE) first.push([now, draws])
    else if (!rows.length && gl.drawArrays !== kept.drawArrays) Object.assign(gl, kept)
    else if (last) rows.push([from - last, cpu])
    last = from
    cpu = 0
    if (now - start > SETTLE + MEASURE) window.speed ??= { first, rows, card: window.card }
  })
}
const middle = list => list.toSorted((a, b) => a - b)[list.length >> 1]
async function measure(path) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }), page = await context.newPage(), errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text()) })
  await page.addInitScript(timer, { SETTLE: 6000, MEASURE: 10000 })
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}${path}`)
    await page.waitForFunction(() => window.speed, null, { polling: 500, timeout: 90000 }).catch(async error => { throw Error(`${path}: ${error.message}\n${await page.evaluate(() => window.progress())}\n${errors.join('\n')}`) })
    const { first, rows, card } = await page.evaluate(() => window.speed), draws = middle(first.slice(-20).map(row => row[1]))
    assert.deepEqual(errors, [], path)
    assert(!/swiftshader|llvmpipe|software/i.test(card), `${path} runs on ${card}`)
    // The first picture with all objects: pipelines that are not ready leave out their draws.
    return { first: first.find(row => row[1] >= draws * 0.95)[0], frame: middle(rows.map(row => row[0])), cpu: middle(rows.map(row => row[1])), draws, frames: rows.length, card }
  } finally { await context.close() }
}

// The WebGPU pictures of the cube. A machine without a graphics card takes the stored ones.
const TIMES = [1000, 2600]
const reference = async () => process.env.SOFTWARE ? { shots: TIMES.map((_, i) => readFileSync(`test/webgl2/cube-${i}.png`)) } : play('cube', '', TIMES, '', chromium)
const cases = {
  async speed() {
    if (process.env.DIST) cpSync(process.env.DIST, join(root, 'stress/dist'), { recursive: true })
    else await build('stress')
    writeFileSync(join(root, 'r188.html'), PAGE)
    const arms = { ThreeBlood: '/stress/dist/index.html?webgl=1', r188: '/r188.html' }, results = { ThreeBlood: [], r188: [] }
    for (let round = 0; round < +(process.env.ROUNDS ?? 7); round++) for (const name of round % 2 ? ['r188', 'ThreeBlood'] : ['ThreeBlood', 'r188']) {
      const row = await measure(arms[name])
      if (!round && name === 'ThreeBlood') console.log('Chromium', browser.version())
      results[name].push(row)
      console.log(`round ${round + 1}`, name.padEnd(10), `frame ${row.frame.toFixed(2)} ms  CPU ${row.cpu.toFixed(2)} ms  first full picture ${row.first.toFixed(0)} ms  ${row.draws} draws  ${row.frames} frames  ${row.card}`)
    }
    const all = (name, key) => middle(results[name].map(row => row[key]))
    for (const name in results) console.log(name.padEnd(10), `median of ${results[name].length} rounds: frame ${all(name, 'frame').toFixed(2)} ms, CPU ${all(name, 'cpu').toFixed(2)} ms, first full picture ${all(name, 'first').toFixed(0)} ms`)
    assert(all('ThreeBlood', 'frame') <= all('r188', 'frame'), 'ThreeBlood is slower than r188')
  },
  // AC-1 and AC-4.
  async cube() {
    await build('cube')
    await build('cube-force', text => text.replace('three.WebGPURenderer.new()', 'three.WebGPURenderer.new(.{ forceWebGL: true })'))
    const times = TIMES, want = await reference()
    save('cube-webgpu', want.shots)
    if (!process.env.SOFTWARE) {
      assert.equal(want.text, '')
      assert(!want.webgl && !want.files.some(file => /webgl2|shaders\.wasm/.test(file)), 'WebGPU must load nothing of WebGL2')
      assert(want.files.includes('app.wasm'))
    }
    await same('cube, no navigator.gpu', want, await play('cube', 'gpu', times))
    await same('cube, no adapter', want, await play('cube', 'adapter', times))
    await same('cube, forceWebGL', want, await play('cube-force', '', times))
    await same('cube, ?webgl=1', want, await play('cube', '', times, '?webgl=1'))
    await same('cube, two threads', want, await play('cube', 'gpu', times, '?threads=2'))
    await same('cube, two threads, force', want, await play('cube-force', '', times, '?threads=2'))
    const none = await play('cube', 'all', times, '?webgl=1')
    assert.match(none.text, /^WebGPU unavailable\./)
    console.log('Without WebGPU and WebGL2 the page shows:', none.text)
  },
  // AC-6: a compute node fails with one error, and the cube draws.
  async compute() {
    if (!process.env.SOFTWARE) await build('cube')
    await build('cube-compute', text => text.replace('renderer: three.WebGPURenderer }', 'renderer: three.WebGPURenderer, kernel: tsl.Node }')
      .replace('App { scene, camera, cube, renderer }', `let values = tsl.instancedArray(64, "float")
    let kernel = tsl.Fn({ _ => values.element(tsl.instanceIndex).addAssign(1.0) }).call().compute(64)
    App { scene, camera, cube, renderer, kernel }`)
      .replace('    app.renderer.render(', '    app.renderer.compute(app.kernel)\n    app.renderer.render('))
    const want = await reference(), got = await play('cube-compute', 'gpu', TIMES)
    assert.match(got.text, /WebGL2 has no compute shaders/)
    assert.equal(got.errors.filter(text => /compute/.test(text)).length, 1, `one error, not ${got.errors.join('\n')}`)
    console.log('The page shows:', got.text)
    await same('compute and cube', want, { ...got, text: '', errors: got.errors.filter(text => !/compute/.test(text)) })
  },
  // AC-3: the stress scene with shadows, textures, skinned and morphed characters, from both cameras.
  async stress() {
    await build('stress')
    for (const view of ['orbit', 'close']) {
      const query = view === 'close' ? '?view=close' : '?'
      // Too big for a stored picture: WebGPU on SwiftShader leaves the sRGB step out, so it gives no reference.
      if (process.env.SOFTWARE) {
        const got = await play('stress', '', [10000], query + '&webgl=1')
        save(`stress-${view}-webgl2`, got.shots)
        assert(got.webgl)
        assert.equal(got.text, '')
        assert.deepEqual(got.errors, [])
        const { colors } = await match(got.shots[0], got.shots[0])
        console.log(`stress-${view}`.padEnd(24), `drawn without an error, ${colors} colors, not compared`)
        assert.equal(colors, 1000, 'The stress scene has too few colors')
        continue
      }
      const want = await play('stress', '', [10000, 12000], query, chromium)
      save(`stress-${view}-webgpu`, want.shots)
      await same(`stress-${view}`, want, await play('stress', '', [10000, 12000], query + '&webgl=1'))
    }
  }
}
try {
  for (const [name, test] of Object.entries(cases)) if (only ? only.includes(name) : name !== 'speed') await test()
  console.log('WebGL2 passed')
} finally {
  await browser.close()
  await chromium.close()
  server.close()
  rmSync(root, { recursive: true, force: true })
}
