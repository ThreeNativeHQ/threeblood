// Checks dist-site in Chromium with a real graphics card: each scene draws, each page is sound on a phone and on a desktop.
//   node site/check.mjs            after site/build.mjs
//   SHOTS=1 node site/check.mjs    also takes the pictures in site/assets/shots again (needs ImageMagick)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'

const out = 'dist-site', failures = [], SITE = 'https://threeblood.com'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const fileOf = path => [join(out, path), join(out, path, 'index.html')].find(file => existsSync(file) && statSync(file).isFile())
const server = createServer((request, response) => {
  const file = fileOf(decodeURI(request.url.split('?')[0]))
  response.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(file ?? '')] ?? 'application/octet-stream' })
  response.end(file && readFileSync(file))
}).listen(0, '127.0.0.1')
await new Promise(ready => server.once('listening', ready))
const origin = `http://127.0.0.1:${server.address().port}`
const paths = [...readFileSync(join(out, 'sitemap.xml'), 'utf8').matchAll(/<loc>(.+?)<\/loc>/g)].map(m => m[1].slice(SITE.length))
const scenes = readdirSync(join(out, 'live'))
const four = async (list, work) => { const waiting = [...list]; await Promise.all(Array.from({ length: 4 }, async () => { while (waiting.length) { const item = waiting.shift(); await work(item).catch(error => failures.push(`${item}: ${error.message}`)) } })) }
const listen = (tab, name) => {
  tab.on('pageerror', error => failures.push(`${name}: ${error.message}`))
  tab.on('console', message => { if (['error', 'warning'].includes(message.type())) failures.push(`${name}: ${message.text()}`) })
}

const titles = new Set(), descriptions = new Set()
for (const path of paths) {
  const html = readFileSync(fileOf(path), 'utf8')
  for (const [, url] of html.matchAll(/(?:href|src)="(\/[^"#]*)/g)) if (!fileOf(url)) failures.push(`${path}: no file for ${url}`)
  for (const [, url] of html.matchAll(/content="https:\/\/threeblood\.com(\/assets[^"]+)"/g)) if (!fileOf(url)) failures.push(`${path}: no file for ${url}`)
  if (html.match(/<h1/g)?.length !== 1) failures.push(`${path}: needs one h1`)
  if (!html.includes(`<link rel="canonical" href="${SITE}${path}">`)) failures.push(`${path}: wrong canonical link`)
  titles.add(html.match(/<title>(.+?)</)[1]); descriptions.add(html.match(/name="description" content="(.+?)"/)[1])
}
if (titles.size !== paths.length || descriptions.size !== paths.length) failures.push('two pages have the same title or description')

const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan'] })
const temp = mkdtempSync(join(tmpdir(), 'shots-'))
try {
  await four(scenes, async name => {
    const tab = await browser.newPage({ viewport: { width: 1600, height: 900 } })
    listen(tab, `live ${name}`)
    await tab.addInitScript(() => addEventListener('message', event => { if (event.data === 'live') window.drawn = true }))
    await tab.goto(`${origin}/live/${name}/`)
    await tab.waitForFunction(() => window.drawn, null, { timeout: 40000 })
    await tab.waitForTimeout(3000)
    const alert = await tab.textContent('p[role=alert]')
    if (alert) failures.push(`live ${name}: ${alert}`)
    const png = join(temp, `${name}.png`)
    await tab.screenshot({ path: png })
    const spread = Number(execFileSync('magick', [png, '-colorspace', 'gray', '-format', '%[fx:standard_deviation]', 'info:']))
    if (!(spread > 0.02)) failures.push(`live ${name}: the picture is blank (${spread})`)
    if (process.env.SHOTS) {
      const to = `site/assets/shots/${name}`
      execFileSync('magick', [png, '-quality', '84', `${to}.webp`])
      execFileSync('magick', [png, '-resize', '800x', '-quality', '80', `${to}-800.webp`])
      execFileSync('magick', [png, '-resize', '1200x630^', '-gravity', 'center', '-extent', '1200x630', '-quality', '86', `${to}-og.jpg`])
    }
    console.log(`live ${name}: draws, spread ${spread.toFixed(3)}`)
    await tab.close()
  })
  await four(paths.flatMap(path => [`390 ${path}`, `1440 ${path}`]), async item => {
    const [width, path] = item.split(' ')
    const tab = await browser.newPage({ viewport: { width: Number(width), height: 900 } })
    listen(tab, item)
    await tab.goto(origin + path)
    const wide = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (wide > 0) failures.push(`${item}: ${wide} px too wide`)
    await tab.close()
  })
  // The start page runs its scene alone, and the wheel over the scene moves the page.
  const home = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  listen(home, 'home')
  await home.goto(origin)
  await home.waitForSelector('.live.on', { timeout: 40000 })
  await home.mouse.move(1100, 400)
  await home.mouse.wheel(0, 400)
  await home.waitForTimeout(800)
  assert(await home.evaluate(() => scrollY) > 100, 'the scene takes the wheel from the page')
  await home.click('[data-toggle]')
  assert.match(await home.textContent('[data-state]'), /Paused/)
} catch (error) { failures.push(error.message) } finally {
  await browser.close()
  server.close()
  rmSync(temp, { recursive: true, force: true })
}
if (failures.length) { console.error([...new Set(failures)].join('\n')); process.exit(1) }
console.log(`${scenes.length} scenes draw, and ${paths.length} pages are sound`)
