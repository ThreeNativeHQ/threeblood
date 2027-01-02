// Draws stress-scene.png from stress-scene.csv: node benchmarks/picture.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const at = path => new URL(path, import.meta.url)
const data = (path, type) => `data:${type};base64,${readFileSync(at(path)).toString('base64')}`
const [head, ...lines] = readFileSync(at('stress-scene.csv'), 'utf8').trim().split('\n').map(line =>
  [...line.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map(m => m[1] ?? m[2]))
const rows = lines.map(line => Object.fromEntries(line.map((value, i) => [head[i], value]))).filter(row => row.in_picture === 'yes')
const most = Math.max(...rows.map(row => +row.fps_median))
const names = { 'with ThreeRT batching': 'Three.js r188 + ThreeRT batching' }
const notes = {
  'equal work': 'automatic batching, full shadow meshes', 'with ThreeRT batching': 'automatic batching from an add-on',
  'as it ships': 'automatic batching, simplified shadow meshes', 'no automatic batching': 'no automatic batching, one draw per mesh',
  'equal work, one thread': 'one thread, full shadow meshes', 'as it ships, one thread': 'one thread, simplified and kept shadows',
  'Godot 4.7.1 separate render thread': 'separate render thread, own lighting', 'threerust one thread': 'one thread',
}
const note = row => notes[row.setup] ?? notes[`${row.engine} ${row.setup}`] ?? assert.fail(`no note for ${row.engine}, ${row.setup}`)
const work = row => row.draw_calls ? `${(+row.draw_calls).toLocaleString('en-US')} draw calls · ${(+row.million_triangles).toFixed(1)} million triangles` : assert.fail(`no draw count for ${row.engine}, ${row.setup}`)
const group = (title, text, pick) => `<h2>${title} <span>${text}</span></h2>` + rows.filter(pick).map(row => `
    <div><b>${names[row.setup] ?? row.engine}</b><small>${note(row)}<br>${work(row)}<br>CPU ${row.cpu_ms} ms · GPU ${row.gpu_ms} ms</small></div>
    <div class="track"><i class="${row.engine === 'ThreeBlood' ? 'ours' : ''}" style="width:${row.fps_median / most * 74}%"></i><strong>${Math.round(row.fps_median).toLocaleString('en-US')} <em>FPS</em></strong></div>`).join('')
const native = row => row.host.startsWith('Native'), equal = row => ['equal work', 'with ThreeRT batching'].includes(row.setup)
const [ours, batched] = rows.filter(equal), times = (ours.fps_median / batched.fps_median).toFixed(0)

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await page.setContent(`<!doctype html><style>
@font-face { font-family: Saira; src: url(${data('../site/assets/fonts/saira.woff2', 'font/woff2')}); font-weight: 100 900 }
@font-face { font-family: Wide; src: url(${data('../site/assets/fonts/saira-wide-italic.woff2', 'font/woff2')}); font-weight: 800; font-style: italic }
* { box-sizing: border-box; margin: 0 }
body { width: 1600px; padding: 42px 64px; background: #000; color: #fff; font: 400 22px/1.3 Saira }
.scene { position: absolute; top: 0; right: 0; width: 900px; height: 430px; background: url(${data('../bench/threert/result.png', 'image/png')}) -700px 0 }
img { display: block; height: 88px }
h1 { margin: 34px 0 44px; font: italic 800 52px/1.16 Wide }
h1 em { color: #ff0008 }
h1 small { display: block; margin-top: 10px; font: 400 22px/1.3 Saira }
main { display: grid; grid-template-columns: 520px 1fr; align-items: center; row-gap: 24px }
h2 { grid-column: 1 / 3; padding-bottom: 10px; border-bottom: 1px solid #3a3a3a; font: italic 800 30px/1.2 Wide }
h2 span { color: #b4b4b4; font: 400 22px Saira }
.track ~ h2 { margin-top: 34px }
b { display: block; font-size: 29px; font-weight: 600; line-height: 1.2 }
small { color: #b4b4b4; font-size: 21px; line-height: 1.3 }
.track { display: flex; align-items: center; gap: 20px }
.track i { height: 54px; min-width: 30px; background: #8c8c8c; clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%) }
.track i.ours { background: #ff0008 }
strong { font: italic 800 38px/1 Wide; white-space: nowrap }
strong em { color: #b4b4b4; font-size: 20px }
footer { margin-top: 44px; padding-top: 20px; border-top: 1px solid #3a3a3a; color: #b4b4b4; font-size: 20px; line-height: 1.45 }
</style><div class="scene"></div><img src="${data('../site/assets/logo.svg', 'image/svg+xml')}">
<h1>One village.<br>4,000 trees.<br>120 people.<br><em>${times}× the FPS.</em><small>Against Three.js with automatic batching,<br>in the browser, with the same triangles.</small></h1>
<main>${group('Browser, equal work', 'the same number of triangles', equal)}${group('Browser, as they ship', 'ThreeBlood draws fewer shadow triangles', row => !equal(row) && !native(row))}${group('Native, equal shadow work', 'Linux, Vulkan. All shadows drawn in each frame', row => native(row) && !row.setup.startsWith('as it ships'))}${group('Native, as it ships', 'ThreeBlood does less shadow work', row => native(row) && row.setup.startsWith('as it ships'))}</main>
<footer>Median of three runs, higher is better. RTX 2080, Ryzen 9 5900X, Chromium 161 with WebGPU, 1280×720, 4× MSAA, 2027-01-01 and 2027-01-02.<br>
Trees and rocks are instanced in Three.js too. Almost all of its 4,508 draw calls come from the houses, props and people, in the view and in four shadow maps.<br>
In the browser, ThreeBlood and ThreeRT keep the shadows of still objects. Three.js has an output pass, and ThreeBlood has none.<br>
We made this scene. It has many separate meshes, where batching helps most. Scenes that you already instance gain little or lose.<br>
All numbers as text: github.com/ThreeNativeHQ/threeblood/tree/main/benchmarks</footer>`)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ fullPage: true, path: at('stress-scene.png').pathname })
} finally { await browser.close() }
