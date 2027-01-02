// Draws stress-scene.png from stress-scene.csv: node benchmarks/picture.mjs
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const at = path => new URL(path, import.meta.url)
const data = (path, type) => `data:${type};base64,${readFileSync(at(path)).toString('base64')}`
const [head, ...lines] = readFileSync(at('stress-scene.csv'), 'utf8').trim().split('\n').map(line =>
  [...line.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map(m => m[1] ?? m[2]))
const rows = lines.map(line => Object.fromEntries(line.map((value, i) => [head[i], value]))).filter(row => row.in_picture === 'yes')
const most = Math.max(...rows.map(row => +row.fps_median))
const names = { 'with ThreeRT batching': 'Three.js + ThreeRT batching', 'equal work': 'ThreeBlood, equal work', 'as it ships': 'ThreeBlood, as it ships' }
const details = row => row.million_triangles ? `${(+row.million_triangles).toFixed(1)} million triangles` + (row.setup === 'as it ships' ? ', simplified shadows' : '') :
  row.setup + (row.engine === 'ThreeBlood' ? ', simplified shadows' : '')
const group = (title, host) => `<h2>${title}</h2>` + rows.filter(row => row.host === host).map(row => `
    <div><b>${names[row.setup] ?? row.engine}</b><small>${details(row)}<br>CPU ${row.cpu_ms} ms · GPU ${row.gpu_ms} ms</small></div>
    <div class="track"><i class="${row.engine === 'ThreeBlood' ? 'ours' : ''}" style="width:${row.fps_median / most * 76}%"></i><strong>${Math.round(row.fps_median).toLocaleString('en-US')} <em>FPS</em></strong></div>`).join('')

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
h1 { margin: 34px 0 76px; font: italic 800 52px/1.16 Wide }
h1 em { color: #ff0008 }
main { display: grid; grid-template-columns: 500px 1fr; align-items: center; row-gap: 24px }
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
<h1>One village.<br>4,000 trees.<br>120 people.<br><em>1,309 FPS.</em></h1>
<main>${group('Native <span>Linux program, Vulkan</span>', 'Native Linux, Vulkan')}${group('Browser <span>WebAssembly, WebGPU, Chromium 161</span>', 'Chromium 161, WebGPU')}</main>
<footer>Median of three runs, higher is better. RTX 2080, Ryzen 9 5900X, 1280×720, 4× MSAA, 2027-01-01.<br>
Equal work: the same number of triangles as Three.js with batching. ThreeBlood and ThreeRT keep the shadows of still objects.<br>
All numbers as text: github.com/ThreeNativeHQ/threeblood/tree/main/benchmarks</footer>`)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ fullPage: true, path: at('stress-scene.png').pathname })
} finally { await browser.close() }
