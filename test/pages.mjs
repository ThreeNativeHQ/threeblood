// Opens the pages of _site in Chromium with a real graphics card: each example draws, loads all its files and has no error.
//   node test/pages.mjs            after `node tools/web/pages.mjs build 0 1`. It also checks the catalog, if `index` ran.
//   SHOTS=1 node test/pages.mjs    also takes the pictures in docs/images/examples again (needs ImageMagick)
//   ONLY=cube,mrt node test/pages.mjs, or ONLY=catalog, which needs no graphics card
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'

const out = '_site', shots = 'docs/images/examples', failures = [], only = process.env.ONLY?.split(',')
// Every pixel of this page is the same gray, as in r188.
const FLAT = new Set(['furnace_test'])
const names = readdirSync(out).filter(name => existsSync(join(out, name, 'app.wasm')) && (!only || only.includes(name)))
assert(names.length || only?.includes('catalog'), 'no example in _site')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
// The site has the same path as on GitHub Pages, so a link to the root of the domain fails here too.
const server = createServer((request, response) => {
  const path = decodeURI(request.url.split('?')[0]).match(/^\/threeblood\/(.*)$/)?.[1], file = path === undefined ? '' : join(out, path, path === '' || path.endsWith('/') ? 'index.html' : '')
  const found = existsSync(file) && statSync(file).isFile()
  response.writeHead(found ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(found ? readFileSync(file) : undefined)
}).listen(0, '127.0.0.1')
await new Promise(ready => server.once('listening', ready))
const origin = `http://127.0.0.1:${server.address().port}/threeblood/`
const browser = await chromium.launch({ args: !names.length ? [] : ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'] })
const temp = mkdtempSync(join(tmpdir(), 'pages-'))
const listen = (tab, name) => {
  tab.on('pageerror', error => failures.push(`${name}: ${error.message}`))
  tab.on('console', message => { if (message.type() === 'error') failures.push(`${name}: ${message.text().slice(0, 400)}`) })
  tab.on('response', response => { if (response.status() >= 400) failures.push(`${name}: ${response.status()} ${response.url().replace(origin, '')}`) })
}
async function example(name) {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  try {
    listen(tab, name)
    await tab.addInitScript(() => {
      window.frames60 = 0
      const take = GPUCanvasContext.prototype.getCurrentTexture
      GPUCanvasContext.prototype.getCurrentTexture = function () { window.frames60++; return take.call(this) }
    })
    await tab.goto(`${origin}${name}/`)
    await tab.waitForFunction(() => window.frames60 >= 30, null, { timeout: 30000 })
    await tab.waitForLoadState('networkidle')
    await tab.waitForTimeout(2500)
    const alert = await tab.textContent('p[role=alert]')
    if (alert) failures.push(`${name}: ${alert}`)
    await tab.addStyleTag({ content: 'body > nav, output { display: none !important }' })
    const png = join(temp, `${name}.png`)
    await tab.screenshot({ path: png })
    const spread = Number(execFileSync('magick', [png, '-colorspace', 'gray', '-format', '%[fx:standard_deviation]', 'info:']))
    if (!(spread > 0.004) && !FLAT.has(name)) failures.push(`${name}: the picture is blank (${spread})`)
    if (process.env.SHOTS) execFileSync('magick', [png, '-strip', '-resize', '480x', '-quality', '78', join(shots, `${name}.webp`)])
    console.log(`${name}: spread ${spread.toFixed(3)}`)
  } catch (error) { failures.push(`${name}: ${error.message.split('\n')[0]}`) } finally { await tab.close() }
}
async function catalog() {
  const links = [...readFileSync('README.md', 'utf8').matchAll(/threenativehq\.github\.io\/threeblood\/([\w-]*)\/?(?:#([\w-]+))?/g)]
  for (const width of [390, 1440]) {
    const tab = await browser.newPage({ viewport: { width, height: 900 } })
    listen(tab, `catalog ${width}`)
    await tab.goto(origin)
    const wide = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (wide > 0) failures.push(`catalog ${width}: ${wide} px too wide`)
    const cards = await tab.$$eval('.go', all => all.map(a => a.getAttribute('href').slice(2, -1)))
    assert.deepEqual([...cards].sort(), readdirSync(out).filter(name => existsSync(join(out, name, 'app.wasm'))).sort())
    for (const [, name, id] of links) {
      if (name && !cards.includes(name)) failures.push(`README links ${name}, which is not in the catalog`)
      if (id && !await tab.$(`#${id}`)) failures.push(`README links #${id}, which is not in the catalog`)
    }
    await tab.fill('input', 'InstancedMesh')
    const shown = await tab.$$eval('[data-find]:not([hidden])', all => all.map(card => card.dataset.find))
    assert(shown.length > 3 && shown.length < cards.length / 2 && shown.every(text => text.includes('instancedmesh')), `the search shows ${shown.length} cards`)
    assert.match(tab.url(), /\?q=InstancedMesh/)
    await tab.fill('input', '')
    assert.equal(await tab.$$eval('[data-find]:not([hidden])', all => all.length), cards.length)
    await tab.close()
  }
  console.log('catalog: links, search and width')
}
try {
  if (process.env.SHOTS) mkdirSync(shots, { recursive: true })
  const waiting = [...names]
  await Promise.all(Array.from({ length: 4 }, async () => { while (waiting.length) await example(waiting.shift()) }))
  if ((!only || only.includes('catalog')) && existsSync(join(out, 'index.html'))) await catalog()
} catch (error) { failures.push(error.message) } finally {
  await browser.close()
  server.close()
  rmSync(temp, { recursive: true, force: true })
}
if (failures.length) { console.error([...new Set(failures)].join('\n')); process.exit(1) }
console.log(`${names.length} examples draw`)
