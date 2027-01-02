// Builds threeblood.com into dist-site/: static pages, and live Wasm builds of the scenes below.
//   node site/build.mjs            pages and scenes (about a minute, needs the web toolchain of the README)
//   PAGES=1 node site/build.mjs    only the pages, and the scenes of the last build stay
// Speed numbers, port status and setup commands come from benchmarks/stress-scene.csv, README.md and docs/performance, so the site cannot drift from them.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'dist-site')
const SITE = 'https://threeblood.com', REPO = 'https://github.com/ThreeNativeHQ/threeblood', DISCORD = 'https://discord.gg/WbZjUc32D3'
const BLOOD = 'https://github.com/anomalyco/blood', VOLT = 'https://github.com/ThreeNativeHQ/bloodvolt'
const read = path => readFileSync(join(root, path), 'utf8')

const SCENES = [
  { slug: 'lanterns', dir: 'examples/lanterns', name: 'Lanterns', title: 'Lanterns: a Three.js mirror sea with bloom, in Blood',
    lead: 'A tall ship on a night sea, with 1,200 paper lanterns that rise into the Milky Way.',
    text: 'One instanced mesh holds all lanterns, and a TSL shader moves them, so the app does no work for them. The sea is a reflector node that draws the scene again from below. Three point lights on the deck light the sails.',
    credit: 'The <a href="https://polyhaven.com/a/ship_pinnace">ship</a> and the <a href="https://polyhaven.com/a/rogland_clear_night">sky</a> are from Poly Haven, CC0.' },
  { slug: 'clustered-lights-city', dir: 'examples/official/lights_clustered_city', r188: 'webgpu_lights_clustered_city', name: 'City of lights', title: 'Clustered lighting in Three.js: a city with 1,536 lights',
    lead: 'A night street with 1,024 point lights, 512 spot lights and moving traffic.',
    text: 'Clustered lighting sorts the lights into blocks of the view. Each pixel then reads only the lights close to it, and not all 1,536.' },
  { slug: 'raging-sea', dir: 'examples/official/tsl_raging_sea', r188: 'webgpu_tsl_raging_sea', name: 'Raging sea', title: 'Raging sea: a Three.js TSL water shader, in Blood',
    lead: 'A plane of 256 × 256 segments becomes a stormy sea in the vertex shader.',
    text: 'The TSL functions add large sine waves and layers of small noise waves. The shader computes the normals from neighbor points, and the emissive color follows the height of each wave.' },
  { slug: 'galaxy', dir: 'examples/official/tsl_galaxy', r188: 'webgpu_tsl_galaxy', name: 'Galaxy', title: 'Three.js galaxy with TSL: 20,000 stars in one draw',
    lead: 'A spiral galaxy of 20,000 sprites, in one of the shortest examples.',
    text: 'Each star gets its place, size and color from TSL range nodes. The inner stars turn faster than the outer ones, and the graphics card computes all of it.' },
  { slug: 'compute-birds', dir: 'examples/official/compute_birds', r188: 'webgpu_compute_birds', name: 'Birds', title: 'Three.js compute shader birds: GPU flocking in Blood',
    lead: 'A flock of 8,192 birds that avoids your pointer, simulated in WebGPU compute shaders.',
    text: 'Two compute passes update the speed and the place of each bird from its neighbors. The vertex shader reads the same storage buffers and flaps the wings. Move the pointer through the flock.' },
  { slug: 'procedural-terrain', dir: 'examples/official/tsl_procedural_terrain', r188: 'webgpu_tsl_procedural_terrain', name: 'Terrain', title: 'Procedural terrain in Three.js TSL, in Blood',
    files: ['textures/equirectangular/pedestrian_overpass_1k.hdr'],
    lead: 'Hills, rock, snow and water from noise, with no height map.',
    text: 'The vertex shader lifts a plane of 500 × 500 segments with layered noise and computes the normals from neighbor points. Height and slope choose between sand, grass, rock and snow.',
    credit: 'The <a href="https://polyhaven.com/a/pedestrian_overpass">environment map</a> is from Poly Haven, CC0.' },
  { slug: 'tornado', dir: 'examples/official/tsl_vfx_tornado', r188: 'webgpu_tsl_vfx_tornado', name: 'Tornado', title: 'Tornado: a Three.js TSL visual effect with bloom, in Blood',
    files: ['textures/noises/perlin/rgb-256x256.png'],
    lead: 'A burning tornado from two cylinders, one plane and one noise texture.',
    text: 'TSL twists the noise around the cylinders and bends their profile. One cylinder adds light and the other adds dark smoke. Bloom makes the floor glow.' },
  { slug: 'volume-cloud', dir: 'examples/official/volume_cloud', r188: 'webgpu_volume_cloud', name: 'Volume cloud', title: 'Volumetric cloud in Three.js WebGPU, in Blood',
    lead: 'A soft cloud inside one box, drawn by ray marching through a 3D texture.',
    text: 'The app fills a 3D texture with Perlin noise. For each pixel, the shader steps through the box and adds up the density of the cloud.' },
]

// --- text helpers ---
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const KEYWORDS = 'fn|pub|priv|let|mut|const|struct|if|else|for|in|while|return|match|is|namespace|import|from|new|await|function'
function code(source) {
  const token = new RegExp(`(//.*)|("(?:[^"\\\\]|\\\\.)*"|'[^'\\n]*')|\\b(${KEYWORDS})\\b|\\b(0x[0-9a-fA-F]+|\\d[\\d.]*)\\b`, 'g')
  let html = '', at = 0
  for (const m of source.matchAll(token)) {
    html += esc(source.slice(at, m.index)) + `<i class="${m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : 'n'}">${esc(m[0])}</i>`
    at = m.index + m[0].length
  }
  return html + esc(source.slice(at))
}
const block = (source, label) => `<pre tabindex="0" aria-label="${label}"><code>${code(source.trim())}</code></pre>`
const shell = (source, label) => `<pre tabindex="0" aria-label="${label}"><code>${esc(source.trim())}</code></pre>`
// The text of one heading, up to the next heading of the same or a higher level.
function section(markdown, heading) {
  const lines = markdown.split('\n'), start = lines.indexOf(heading)
  assert(start >= 0, `no heading "${heading}"`)
  const level = heading.match(/^#+/)[0].length
  let fence = false
  const end = lines.findIndex((line, i) => {
    if (i <= start) return false
    if (line.startsWith('```')) fence = !fence
    return !fence && /^#+ /.test(line) && line.match(/^#+/)[0].length <= level
  })
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n')
}
const fenced = text => [...text.matchAll(/```\w*\n([\s\S]*?)```/g)].map(m => m[1])
const inline = text => esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>')
  .replace(/\[(.+?)\]\((.+?)\)/g, (_, label, url) => `<a href="${/^https?:/.test(url) ? url : `${REPO}/blob/main/docs/performance/${url}`}">${label}</a>`)

// --- facts from the docs ---
const readme = read('README.md'), performance = read('docs/performance/README.md'), bench = read('benchmarks/README.md')
const [head, ...csvLines] = read('benchmarks/stress-scene.csv').trim().split('\n').map(line =>
  [...line.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map(m => m[1] ?? m[2]))
const rows = csvLines.map(line => Object.fromEntries(line.map((value, i) => [head[i], value]))).map(r => ({
  engine: r.engine, setup: r.setup, host: r.host, fps: +r.fps_median, range: `${r.fps_lowest} to ${r.fps_highest}`, cpu: r.cpu_ms, gpu: r.gpu_ms,
  work: /as it ships|no automatic batching/.test(r.setup) ? 'as it ships' : 'equal work',
}))
assert(rows.length >= 8 && head.includes('setup') && head.includes('fps_median'), 'benchmarks/stress-scene.csv changed its form')
const web = rows.filter(r => r.host.startsWith('Chromium') && r.work === 'equal work')
const native = rows.filter(r => r.host.startsWith('Native') && r.work === 'equal work').sort((a, b) => b.fps - a.fps)
const ship = rows.filter(r => r.work === 'as it ships'), webShip = ship.filter(r => r.host.startsWith('Chromium')), nativeShip = ship.find(r => r.host.startsWith('Native'))
const times = (a, b) => (a.fps / b.fps).toFixed(a.fps / b.fps < 10 ? 1 : 0)
const number = r => Math.round(r.fps).toLocaleString('en-US')
const label = r => {
  const base = r.engine === 'Three.js r188' ? `Three.js r188 ${r.setup.startsWith('no ') ? r.setup.replace(/^no /, 'without ') : r.setup}` : `${r.engine}, ${r.setup}`
  return base.includes(r.work) ? base : `${base}, ${r.work}`
}
const webHost = web[0].host, round = bench.match(/Date: (\d{4}-\d\d-\d\d) for the browser, (\d{4}-\d\d-\d\d) for native/)
assert(round, 'benchmarks/README.md changed its form')
const ported = readme.match(/\((\d+) of (\d+) members\)/).slice(1).map(n => Number(n).toLocaleString('en-US'))
const gains = section(performance, '## When to expect a gain').split('\n').filter(line => line.startsWith('- ')).map(line => inline(line.slice(2)))
const machine = performance.match(/^RTX.*?(?=, 60 s)/m)[0]
const setup = { linux: fenced(section(readme, '### Linux x86-64'))[0], mac: fenced(section(readme, '### macOS arm64'))[0], run: fenced(section(readme, '### Build and run on either host'))[0] }
const counts = read('examples/stress/layout.blood').match(/COUNTS: Counts = Counts \{ trees: (\d+), rocks: (\d+), houses: (\d+), props: (\d+), crowd: (\d+)/).slice(1).map(n => Number(n).toLocaleString('en-US'))
const cube = fenced(section(readme, '## If you know Three.js, you can read this'))[0]

// --- parts of a page ---
const ld = data => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>`
const crumbs = (...items) => ld({ '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) })
function page({ path, title, description, image = 'home', body, data = '' }) {
  assert(title.length <= 65 && description.length <= 165, `${path}: title ${title.length}, description ${description.length}`)
  const nav = [['/examples/', 'Examples'], ['/benchmarks/', 'Benchmarks'], ['/#start', 'Quick start']]
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${path}">
<meta name="theme-color" content="#000000">
<meta property="og:type" content="website">
<meta property="og:site_name" content="ThreeBlood">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/assets/shots/${image}-og.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/mark.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/saira-wide-italic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
${data}
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header>
<a href="/" class="logo"><img src="/assets/logo.svg" alt="ThreeBlood" width="180" height="48"></a>
<nav aria-label="Main">${nav.map(([href, label]) => `<a href="${href}"${href === path || (path.startsWith(href) && href !== '/') ? ' aria-current="page"' : ''}>${label}</a>`).join('')}<a href="${REPO}">GitHub</a><a href="${DISCORD}">Discord</a></nav>
</header>
<main id="main">
${body}
</main>
<footer>
<img src="/assets/mark.svg" alt="" width="56" height="56" loading="lazy">
<p>ThreeBlood is a <a href="https://github.com/ThreeNativeHQ">ThreeNative</a> project with the <a href="${REPO}/blob/main/LICENSE">MIT license</a>. Code ported from Three.js keeps its <a href="${REPO}/blob/main/src/core/LICENSE-three">MIT notice</a>. ThreeBlood is not part of the Three.js project.</p>
<nav aria-label="Footer"><a href="${REPO}">GitHub</a><a href="${REPO}/releases">Releases</a><a href="${REPO}/tree/main/docs/api">API status</a><a href="${REPO}/blob/main/CONTRIBUTING.md">Contributing</a><a href="${DISCORD}">Discord</a></nav>
</footer>
<script type="module" src="/page.js"></script>
</body>
</html>
`
}
const shot = (slug, alt, eager) => `<img src="/assets/shots/${slug}.webp" srcset="/assets/shots/${slug}-800.webp 800w, /assets/shots/${slug}.webp 1600w" sizes="${eager ? '(min-width: 900px) 60vw, 100vw' : '(min-width: 900px) 25vw, 50vw'}" alt="${esc(alt)}" width="1600" height="900"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}>`
const live = scene => `<div class="live" data-live="/live/${scene.slug}/" data-name="${esc(scene.name)}">${shot(scene.slug, scene.lead, true)}</div>`
const bar = scene => `<p class="bar"><button type="button" data-toggle hidden>Run it live</button> <span data-state role="status">A picture of the scene. It runs live in a browser with WebGPU and JavaScript.</span></p>`
const lines = scene => read(`${scene.dir}/main.blood`).trimEnd().split('\n').length
const cards = list => `<ul class="cards">${list.map(s => `<li><a href="/examples/${s.slug}/">${shot(s.slug, '', false)}<span>${s.name}</span></a></li>`).join('')}</ul>`
// The length of each bar is the measured FPS. ThreeBlood is solid and the others are outlines, as in the logo.
const chart = (title, list) => {
  const most = Math.max(...web.map(r => r.fps), ...native.map(r => r.fps))
  return `<h3>${title}</h3><dl class="chart">${list.map(r => `<div${r.engine.startsWith('ThreeBlood') ? ' class="ours"' : ''}><dt>${label(r)}</dt><dd><b style="--w:${(r.fps / most).toFixed(4)}"></b><span>${Math.round(r.fps).toLocaleString('en-US')} FPS</span></dd></div>`).join('')}</dl>`
}

// --- pages ---
const pages = new Map()
const add = options => pages.set(options.path, page(options))
const js = `const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000)
camera.position.z = 2

const geometry = new THREE.BoxGeometry(1, 1, 1)
const material = new THREE.MeshStandardMaterial({ color: 0x44aa88 })
const cube = new THREE.Mesh(geometry, material)
scene.add(cube)`

add({
  path: '/', image: 'home', title: 'ThreeBlood: the Three.js API as fast native code',
  description: 'Write the Three.js that you know in Blood. One source runs in the browser on WebGPU and natively on Linux, Windows, macOS and Android. Open source, MIT.',
  data: ld({ '@type': 'SoftwareSourceCode', name: 'ThreeBlood', url: SITE + '/', codeRepository: REPO, programmingLanguage: 'Blood', license: 'https://opensource.org/license/mit', image: `${SITE}/assets/shots/home-og.jpg`,
    description: 'The Three.js API as fast native code, for WebGPU in the browser and for Linux, Windows, macOS and Android.', author: { '@type': 'Organization', name: 'ThreeNative', url: 'https://threenative.com' } }),
  body: `<section class="hero">
<div class="pitch">
<h1>The Three.js API <em>as fast native code</em></h1>
<p>Write the Three.js that you know in <a href="${BLOOD}">Blood</a>. One source runs in the browser and on Linux, Windows, macOS and Android.</p>
<p class="actions"><a class="button" href="#start">Quick start</a> <a class="button line" href="${REPO}">GitHub</a></p>
</div>
<div class="seam">${live(SCENES[0])}</div>
</section>
<div class="under">${bar(SCENES[0])}<p><a href="/examples/lanterns/">The source of this scene</a>, ${lines(SCENES[0])} lines of Blood</p></div>

<section>
<h2>Scenes that run in your browser</h2>
<p class="lead">Each one is Blood, compiled to WebAssembly and drawn with WebGPU. Open one to turn the camera and read its source.</p>
${cards(SCENES.slice(1).concat(SCENES[0]))}
<p><a href="/examples/">About the live examples</a></p>
</section>

<section>
<h2>If you know Three.js, you can read this</h2>
<div class="pair"><figure><figcaption>Three.js</figcaption>${block(js, 'JavaScript source')}</figure><figure class="ours"><figcaption>ThreeBlood</figcaption>${block(cube, 'Blood source')}</figure></div>
<p class="lead">${ported[0]} of the ${ported[1]} public members on our v1 list are ported and checked against Three.js r188, TSL shaders included. <a href="${REPO}/tree/main/docs/api">See the status of each class</a>, and <a href="${REPO}/blob/main/docs/api/differences.md">where Blood needs another form</a>.</p>
</section>

<section>
<h2>With equal work, ${times(...web)} times the frame rate of batched Three.js in our stress scene</h2>
${chart(webHost, web)}
${chart(native[0].host, native)}
<p class="lead">Measured on ${round[1]} for the browser and ${round[2]} for native, on one desktop (${machine}). Scenes with many separate or animated meshes gain the most. Scenes with few draws can gain little or lose. <a href="/benchmarks/">See all results, with the cases where Three.js is faster</a>.</p>
</section>

<section>
<h2>One source for each platform</h2>
<table><thead><tr><th scope="col">Platform</th><th scope="col">You get</th><th scope="col">Checked on</th></tr></thead><tbody>
<tr><th scope="row">Browser</th><td>A static site with WebAssembly and WebGPU</td><td>Chromium</td></tr>
<tr><th scope="row">Linux x64</th><td>One program</td><td>A desktop with an NVIDIA GPU</td></tr>
<tr><th scope="row">Windows x64</th><td>An .exe and its DLLs</td><td>CI</td></tr>
<tr><th scope="row">macOS arm64</th><td>One program</td><td>CI</td></tr>
<tr><th scope="row">Android arm64</th><td>An .apk</td><td>CI, in the emulator</td></tr>
<tr><th scope="row">iPhone</th><td>An .app, ready for your signature</td><td>CI, in the simulator. Not yet run on a phone</td></tr>
</tbody></table>
</section>

<section id="start">
<h2>Quick start</h2>
<p class="lead">Clone <a href="${REPO}">the repository</a>. Then get Blood 0.0.23, and build the scene at the top of this page.</p>
<h3>1. Get Blood</h3>
<details name="host" open><summary>Linux x86-64, with Clang and wasm-ld 23.1.7</summary>${shell(setup.linux, 'Commands for Linux')}</details>
<details name="host"><summary>macOS arm64, with Clang and wasm-ld 23.1.8</summary>${shell(setup.mac, 'Commands for macOS')}</details>
<h3>2. Build and open it</h3>
${shell(setup.run, 'Build commands')}
<p>Open <code>http://127.0.0.1:8000/</code> in a browser with WebGPU. For a native program, see <a href="${REPO}#build-a-native-app">Build a native app</a>.</p>
</section>

<section class="volt">
<h2>Do you want to make a full game?</h2>
<p class="lead"><a href="${VOLT}">BloodVolt</a> is our game engine on top of ThreeBlood, with the Unity API. A BloodVolt game can call ThreeBlood in the same file.</p>
</section>`,
})

add({
  path: '/examples/', title: 'Three.js WebGPU examples in Blood, live in the browser',
  description: `${SCENES.length} Three.js WebGPU scenes written in Blood: TSL shaders, compute shaders, clustered lights and volumes. Run each one live and read its source.`,
  data: crumbs(['ThreeBlood', '/'], ['Examples', '/examples/']),
  body: `<section class="top"><h1>Three.js examples, <em>in Blood</em></h1>
<p class="lead">These scenes run live with WebAssembly and WebGPU. Most are ports of official Three.js r188 examples, and our tests compare each port with the original, pixel by pixel. The repository has <a href="${REPO}/tree/main/examples/official">all official ports</a>.</p></section>
<section><ul class="list">${SCENES.map(s => `<li><a href="/examples/${s.slug}/">${shot(s.slug, '', false)}</a><div><h2><a href="/examples/${s.slug}/">${s.name}</a></h2><p>${s.lead}</p><p class="dim">${lines(s)} lines of Blood</p></div></li>`).join('')}</ul></section>`,
})

for (const [i, s] of SCENES.entries()) {
  const path = `/examples/${s.slug}/`, next = [1, 2, 3, 4].map(n => SCENES[(i + n) % SCENES.length])
  add({
    path, title: s.title, description: `${s.lead} Run it live in the browser with WebGPU, and read all ${lines(s)} lines of Blood source.`, image: s.slug,
    data: crumbs(['ThreeBlood', '/'], ['Examples', '/examples/'], [s.name, path]),
    body: `<section class="stage">${live(s)}</section>
<div class="under">${bar(s)}<p><a href="/live/${s.slug}/">Open it in the full window</a></p></div>
<section class="top"><h1>${s.title.replace(/^(.+?)([:,]) (.+)$/, '$1$2 <em>$3</em>')}</h1>
<p class="lead">${s.lead} ${s.text}</p>
<p>${s.r188 ? `This is a port of the official Three.js r188 example <a href="https://threejs.org/examples/#${s.r188}">${s.r188}</a>. ` : ''}<a href="${REPO}/tree/main/${s.dir}">See it on GitHub</a>.${s.credit ? ' ' + s.credit : ''}</p></section>
<section><h2>The whole app, ${lines(s)} lines</h2>${block(read(`${s.dir}/main.blood`), 'Blood source of the scene')}
<h3>Build it yourself</h3>${shell(`tools/web/build ${s.dir}      # the web page, in dist/\ntools/native/build ${s.dir} out   # one native program, in out/`, 'Build commands')}
${s.files ? `<p>This scene also loads <a href="https://github.com/mrdoob/three.js/blob/r188/examples/${s.files[0]}">${s.files[0].split('/').at(-1)}</a> from Three.js. Put it in <code>${s.dir}/assets/${s.files[0]}</code> first.</p>` : ''}
<p>The <a href="/#start">quick start</a> has the setup.</p></section>
<section><h2>More scenes</h2>${cards(next)}</section>`,
  })
}

add({
  path: '/benchmarks/', title: 'Three.js vs ThreeBlood vs Godot: WebGPU and Vulkan benchmark',
  description: `One stress scene in Three.js r188, ThreeBlood, Godot and threerust: FPS, CPU and GPU time per frame, and the cases where ThreeBlood is slower.`,
  data: crumbs(['ThreeBlood', '/'], ['Benchmarks', '/benchmarks/']),
  body: `<section class="top"><h1>The same scene <em>in four engines</em></h1>
<p class="lead">In the browser with equal work, ThreeBlood drew our stress scene at ${number(web[0])} FPS and Three.js r188 with ThreeRT batching at ${number(web[1])} FPS. As it ships, ThreeBlood reached ${number(webShip[0])} FPS. Three.js r188 reached ${number(webShip[1])} FPS without automatic batching. As a native program with equal work, ThreeBlood reached ${number(native[0])} FPS, ${times(native[0], native[1])} times the best Godot result. As it ships, ThreeBlood reached ${number(nativeShip)} FPS. <a href="${REPO}/tree/main/bench/threert">Run the comparison yourself</a>. The scene has ${counts[0]} trees, ${counts[1]} rocks, ${counts[2]} houses, ${counts[3]} props and ${counts[4]} walking characters.</p></section>
<section><h2>Frames per second</h2>${chart(webHost, web)}${chart(native[0].host, native)}</section>
<section><h2>All results</h2><div class="scroll" tabindex="0" role="region" aria-label="Benchmark results"><table class="numbers"><thead><tr><th scope="col">Engine</th><th scope="col">Host</th><th scope="col">FPS</th><th scope="col">Lowest to highest</th><th scope="col">CPU ms</th><th scope="col">GPU ms</th></tr></thead><tbody>
${rows.map(r => `<tr${r.engine.startsWith('ThreeBlood') ? ' class="ours"' : ''}><th scope="row">${label(r)}</th><td>${r.host}</td><td>${r.fps}</td><td>${r.range}</td><td>${r.cpu}</td><td>${r.gpu}</td></tr>`).join('\n')}
</tbody></table></div>
<p>Each row is the median of three runs on ${round[1]} for the browser and ${round[2]} for native, on ${machine}. CPU and GPU are the median times per frame.</p></section>
<section><h2>When to expect a gain</h2><ul class="plain">${gains.map(g => `<li>${g}</li>`).join('')}</ul></section>
<section><h2>What is different between the engines</h2><p class="lead">With equal work, ThreeBlood draws the full shadow meshes and the same number of triangles as Three.js with batching. In the native rows, every engine draws all shadows in each frame. In the browser rows, ThreeBlood and ThreeRT keep the shadows of still objects between frames, and Three.js without ThreeRT draws them again in each frame. As it ships, ThreeBlood simplifies the shadow meshes. ThreeBlood has no output pass, and Three.js has one. Godot draws the same objects and poses with its own lighting. <a href="${REPO}/blob/main/docs/performance/README.md">The raw rows, settings and method are on GitHub</a>.</p></section>`,
})

// --- live scenes ---
// The page of a scene stays as tools/web/build makes it. This adds a black background, a pause for the page around it, and
// scrolling: inside another page the wheel and a vertical swipe move that page, and not the camera.
const LIVE = `<meta name="robots" content="noindex"><link rel="icon" href="/assets/mark.svg">
<style>body { background: #000; color: #fff; font: 16px sans-serif } p { position: absolute; top: 1em; left: 1em }</style>
<script>
{
  const next = window.requestAnimationFrame.bind(window)
  let held = null, paused = false, frames = 0
  window.requestAnimationFrame = f => {
    if (paused) { held = f; return 0 }
    if (++frames === 60) parent.postMessage('live', location.origin)
    return next(f)
  }
  window.hold = on => { paused = on; if (!on && held) { const f = held; held = null; next(f) } }
  if (parent !== window) {
    for (const name of ['wheel', 'touchstart', 'touchmove']) addEventListener(name, event => event.stopImmediatePropagation(), { capture: true, passive: true })
    document.head.insertAdjacentHTML('beforeend', '<style>canvas { touch-action: pan-y !important }</style>')
  }
}
</script>
`
async function asset(path) {
  const cached = join(root, '.tools/official-r188', path)
  if (!existsSync(cached)) {
    const answer = await fetch(`https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/${path}`)
    assert(answer.ok, `${path}: ${answer.status}`)
    mkdirSync(dirname(cached), { recursive: true })
    writeFileSync(cached, Buffer.from(await answer.arrayBuffer()))
  }
  return cached
}
async function scene(s) {
  const work = mkdtempSync(join(tmpdir(), 'site-')), to = join(out, 'live', s.slug)
  try {
    const app = join(work, 'app')
    cpSync(join(root, s.dir), app, { recursive: true })
    for (const path of s.files ?? []) cpSync(await asset(path), join(app, 'assets', path))
    await promisify(execFile)(join(root, 'tools/web/build'), [app], { cwd: work, maxBuffer: 1 << 26 })
    rmSync(to, { recursive: true, force: true })
    cpSync(join(work, 'dist'), to, { recursive: true })
  } finally { rmSync(work, { recursive: true, force: true }) }
  const html = readFileSync(join(to, 'index.html'), 'utf8')
  assert(html.includes('<canvas>'), 'host/web/gpu/index.html changed its form')
  writeFileSync(join(to, 'index.html'), html.replace('<title>ThreeBlood</title>', `<title>${s.name}, a live ThreeBlood scene</title>`).replace('<canvas>', LIVE + '<canvas>'))
  console.log(`scene ${s.slug}`)
}

mkdirSync(out, { recursive: true })
if (!process.env.PAGES) {
  const waiting = [...SCENES]
  await Promise.all(Array.from({ length: 4 }, async () => { while (waiting.length) await scene(waiting.shift()) }))
}
for (const [path, html] of pages) {
  mkdirSync(join(out, path), { recursive: true })
  writeFileSync(join(out, path, 'index.html'), html)
}
writeFileSync(join(out, '404.html'), page({ path: '/404', title: 'Page not found | ThreeBlood', description: 'This page does not exist.', body: '<section class="top"><h1>This page <em>does not exist</em></h1><p class="lead"><a href="/">Go to the start page</a>, or <a href="/examples/">see the live examples</a>.</p></section>' })
  .replace(/<link rel="canonical".*\n/, '<meta name="robots" content="noindex">\n'))
writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...pages.keys()].map(path => `<url><loc>${SITE}${path}</loc></url>`).join('\n')}\n</urlset>\n`)
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`)
const benchLines = [['Native', 'Native', 'equal work'], ['Native', 'Native', 'as it ships'], ['Browser', 'Chromium', 'equal work'], ['Browser', 'Chromium', 'as it ships']]
  .map(([name, host, work]) => `- ${name}, ${work}: ${rows.filter(r => r.host.startsWith(host) && r.work === work).map(r => `${r.engine}${r.engine === 'Three.js r188' ? ` ${r.setup.replace(/^no /, 'without ')}` : ''} ${number(r)} FPS`).join(', ')}.`)
writeFileSync(join(out, 'llms.txt'), `# ThreeBlood\n\n> The Three.js r188 API in the Blood language. One source runs in the browser on WebGPU and natively on Linux, Windows, macOS and Android.\n\n- [Source and README](${REPO})\n- [API status](${REPO}/tree/main/docs/api)\n- [Differences from Three.js](${REPO}/blob/main/docs/api/differences.md)\n- [Benchmarks](${SITE}/benchmarks/)\n\n## Benchmarks\n\n${benchLines.join('\n')}\n\n## Examples\n\n${SCENES.map(s => `- [${s.name}](${SITE}/examples/${s.slug}/): ${s.lead}`).join('\n')}\n`)
writeFileSync(join(out, '_headers'), `/assets/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Content-Security-Policy: frame-ancestors 'self'\n`)
for (const file of ['assets', 'style.css', 'page.js']) cpSync(join(root, 'site', file), join(out, file), { recursive: true })
for (const file of ['favicon.ico', 'apple-touch-icon.png']) cpSync(join(root, 'site/assets', file), join(out, file))
console.log(`${pages.size} pages in ${out}`)
