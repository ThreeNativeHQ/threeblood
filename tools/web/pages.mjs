// The live examples on GitHub Pages: https://threenativehq.github.io/threeblood/
//   node tools/web/pages.mjs build 0 8    builds share 0 of 8 of the examples into _site/<name>/, with the tools of tools/web/build
//   node tools/web/pages.mjs index        writes the catalog of everything in _site
// test/pages.mjs opens each page, and takes the pictures of the catalog.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), out = join(root, '_site')
const REPO = 'https://github.com/ThreeNativeHQ/threeblood', R188 = 'https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/'
const FILES = JSON.parse(readFileSync(join(root, 'test/official/files.json'), 'utf8'))
const OWN = ['lanterns', 'arena', 'stress', 'cube']
// The first one plays a clip of a film that is not free to publish. The others draw to more than one canvas, and the web host shows only the first.
const SKIP = ['textures_2d-array_compressed', 'multiple_canvas', 'reversed_depth_buffer', 'camera_logarithmicdepthbuffer']
const names = [...OWN, ...readdirSync(join(root, 'examples/official')).filter(name => !SKIP.includes(name)).sort()]
const dirOf = name => OWN.includes(name) ? `examples/${name}` : `examples/official/${name}`
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// --- names and categories ---
// The first rule that fits gives the category, so a new example finds its place without an edit here.
const CATEGORIES = [
  ['showcase', 'Showcase', 'Our own scenes: a mirror sea, a small game, the benchmark scene and the smallest app.', new RegExp(`^(${OWN.join('|')})$`)],
  ['effects', 'Effects and TSL shaders', 'Water, fire, clouds and galaxies, written as shader nodes.', /^(tsl_(?!compute)|volume_|caustics|sky$|fog_|custom_fog|procedural_)/],
  ['lights', 'Lights and shadows', 'Point, spot, area and clustered lights, light probes and shadow maps.', /^(lights_|lightprobes|baking_|shadow)/],
  ['materials', 'Materials', 'Physical, toon, transmissive and displaced surfaces.', /^(materials|parallax|refraction|furnace|sandbox)/],
  ['models', 'Models and animation', 'glTF files with their extensions, skinning and morph targets.', /^(loader_|skinning|morph|instancing_morph)/],
  ['compute', 'Compute', 'Particles, cloth, flocks and textures that compute shaders move.', /^(compute_|tsl_compute|storage_|struct_)/],
  ['post', 'Post-processing', 'Bloom, antialiasing, tone mapping and other passes over the picture.', /^(postprocessing|color_grading|tonemapping)/],
  ['textures', 'Textures and environments', 'Texture arrays, filters, cube maps and filtered environment maps.', /^(texture|cubemap|pmrem|equirect|depth_texture)/],
  ['instances', 'Instances, points and lines', 'Many copies in one draw, sprites, particles and wide lines.', /^(instance|particles|lines)/],
  ['rendering', 'Cameras and render targets', 'Mirrors, portals, clipping, multiple targets and depth.', /./],
]
const categoryOf = name => CATEGORIES.find(([, , , rule]) => rule.test(name))[0]
const WORDS = { gltf: 'glTF', tsl: 'TSL', vfx: '', mrt: 'MRT', rtt: 'Render to texture', pmrem: 'PMREM', uv: 'UV', vsm: 'VSM', ca: 'chromatic aberration', fxaa: 'FXAA', smaa: 'SMAA', ssaa: 'SSAA', traa: 'TRAA', ssr: 'SSR', bpcem: 'box projected', '3d': '3D', '2d-array': '2D array',
  loader: '', postprocessing: 'post-processing', logarithmicdepthbuffer: 'logarithmic depth buffer', lightprobes: 'light probes', rectarealight: 'rect area light', spotlight: 'spot light', sunlight: 'sun light', pointlight: 'point light', shadowmap: 'shadow map', envmaps: 'environment maps',
  displacementmap: 'displacement map', alphahash: 'alpha hash', lightmap: 'light map', manualmipmap: 'manual mipmaps', morphtargets: 'morph targets', rendertargets: 'render targets', drawindirect: 'draw indirect', texturegather: 'texture gather', texturegrad: 'texture gradient', partialupdate: 'partial update',
  tonemapping: 'tone mapping', linkedparticles: 'linked particles', prefix: 'prefix', pingpong: 'ping-pong', renderbuffers: 'render buffers' }
const TITLES = { lightprobes_complex: 'Two probe volumes', lights_clustered: 'Clustered lights', shadowmap_vsm: 'Variance shadow map', materials_envmaps_bpcem: 'Box projected environment', lines_fat: 'Wide lines', textures_anisotropy: 'Anisotropic filtering', lights_projector: 'Projector light', lights_physical: 'Physical units', compute_geometry: 'Jelly', volume_perlin: 'Perlin volume', lanterns: 'Lanterns', arena: 'Arena, a small game', stress: 'Stress scene', cube: 'Cube', postprocessing: 'Post-processing', lights_clustered_city: 'City of lights' }
function titleOf(name) {
  if (TITLES[name]) return TITLES[name]
  const text = name.replace(/^(postprocessing|tsl|lights|materials|compute|textures|loader)_/, '').split('_').map(word => WORDS[word] ?? word).filter(Boolean).join(' ')
  return text.startsWith('glTF') ? text : text[0].toUpperCase() + text.slice(1)
}

// --- build ---
async function asset(path) {
  const cached = join(root, '.tools/official-r188', path)
  if (!existsSync(cached)) {
    // One network error among many downloads must not stop the deploy.
    for (let left = 3; ; left--) {
      try {
        const answer = await fetch(R188 + path)
        assert(answer.ok, `${path}: ${answer.status}`)
        mkdirSync(dirname(cached), { recursive: true })
        writeFileSync(cached, Buffer.from(await answer.arrayBuffer()))
        break
      } catch (error) {
        if (!left) throw error
        await new Promise(done => setTimeout(done, 5000))
      }
    }
  }
  return cached
}
// Each build has its own folder, so two shares can run side by side.
async function build(name) {
  const work = mkdtempSync(join(tmpdir(), 'pages-')), to = join(out, name), app = join(work, 'app')
  try {
    if (name === 'stress') execFileSync(join(root, 'tools/demo'), [join(work, 'dist')], { stdio: 'inherit' })
    else {
      cpSync(join(root, dirOf(name)), app, { recursive: true })
      for (const path of FILES[name] ?? []) cpSync(await asset(path), join(app, 'assets', path))
      execFileSync(join(root, 'tools/web/build'), [app], { cwd: work, stdio: 'inherit' })
    }
    // Some scenes are transparent, and the r188 pages are black behind them.
    const file = join(work, 'dist/index.html'), html = readFileSync(file, 'utf8'), title = `<title>${titleOf(name)} | ThreeBlood</title><link rel="icon" href="../mark.svg"><style>body { background: #000; color: #fff }</style>`
    assert(/<title>.*?<\/title>/.test(html) && html.includes('<canvas>'), 'host/web/gpu/index.html changed its form')
    writeFileSync(file, html.replace(/<title>.*?<\/title>/, title) + `<nav style="position:fixed;right:12px;bottom:12px;padding:6px 12px;font:14px system-ui,sans-serif;background:#000b;border-radius:8px"><a href="../" style="color:#fff">All examples</a> &nbsp; <a href="${REPO}/tree/main/${dirOf(name)}" style="color:#fff">Source</a></nav>\n`)
    rmSync(to, { recursive: true, force: true })
    cpSync(join(work, 'dist'), to, { recursive: true })
  } finally { rmSync(work, { recursive: true, force: true }) }
}

const [mode, share, shares] = process.argv.slice(2)
if (mode === 'build') {
  mkdirSync(out, { recursive: true })
  const failed = []
  for (const name of names.filter((_, i) => i % Number(shares) === Number(share))) {
    const start = Date.now()
    try { await build(name); console.log(`${name} ${((Date.now() - start) / 1000).toFixed(0)} s`) } catch (error) { failed.push(name); console.log(`::error::${name}: ${error.message}`) }
  }
  if (failed.length) process.exit(1)
}

// --- catalog ---
const DESCRIPTIONS = {
  lanterns: 'A tall ship on a night sea, with 1,200 paper lanterns that rise into the Milky Way.', arena: 'A small game with an animated character that you control.',
  stress: 'The scene of our benchmarks, with a frame counter.', cube: 'The smallest complete app. Start here.',
  lines_fat: 'Lines with a width in pixels or in world units.', materials_alphahash: 'Transparency without sorting, from a hashed pattern.', materials_lightmap: 'A baked light map on a static scene.',
  morphtargets_face: 'A face that blends between recorded expressions.', pmrem_cubemap: 'A filtered environment map from a cube map.',
  pmrem_equirectangular: 'A filtered environment map from an equirectangular picture.', storage_buffer: 'A compute shader that inverts a storage buffer, and a material that shows it.',
  materials_texture_manualmipmap: 'A texture with mipmaps from the app, next to the automatic ones.', lights_rectarealight: 'Lights with the shape of a rectangle.', equirectangular: 'A panorama as the background.',
  materials_envmaps: 'Reflections from a cube map or an equirectangular picture.', lights_sunlight: 'A sun with cascaded shadows and a sky. W, A, S and D move, and the mouse looks around.', parallax_uv: 'Ice with depth below its surface.',
  reflection: 'A mirror floor below a tree of cubes.', tsl_galaxy: 'A spiral galaxy of 20,000 sprites.', tsl_raging_sea: 'A plane that becomes a stormy sea in the vertex shader.', tsl_procedural_terrain: 'Hills, rock, snow and water from noise.',
  tsl_angular_slicing: 'A model that opens along an angle and shows its inside.', tsl_vfx_flames: 'Stylized flames from noise textures.', tsl_vfx_linkedparticles: 'Particles that draw links to their neighbors.', tsl_vfx_tornado: 'A burning tornado from cylinders and noise.',
  tonemapping: 'The tone mapping curves on one model.', textures_partialupdate: 'New data for a part of a texture.', texturegather: 'Four texels from one texture read.', texturegrad: 'A texture read with its own gradients.',
  loader_gltf_anisotropy: 'Brushed metal with the KHR_materials_anisotropy extension.', loader_gltf_dispersion: 'Glass that splits light, with KHR_materials_dispersion.', loader_gltf_iridescence: 'Thin film colors, with KHR_materials_iridescence.',
  loader_gltf_sheen: 'Velvet, with KHR_materials_sheen.', loader_gltf_transmission: 'Glass with KHR_materials_transmission.', loader_gltf_diffuse_roughness: 'A sweep of KHR_materials_diffuse_roughness.',
  lights_physical: 'A light bulb with physical units.', shadowmap_vsm: 'Soft shadows from variance shadow maps.', postprocessing_bloom: 'Bloom over the bright parts of a model.', postprocessing_ssaa: 'Antialiasing from many shifted pictures.', postprocessing_ssr_mirror: 'Mirrors that trace the picture, with a blur for rough parts.',
  pmrem_test: 'Spheres that compare filtered environments with a direct light.', camera: 'A perspective and an orthographic camera, with their helpers.',
  tsl_halftone: 'Shading with a pattern of printed dots.',
  tsl_noise_smoothing: 'Spatial smoothing and accumulation over time, against the noise of a dithered sphere.',
  compute_birds: 'A flock of birds that avoids your pointer.',
  compute_particles: '500,000 particles that a compute shader moves.',
  compute_particles_snow: '100,000 snowflakes that fall and pile up.',
  compute_points: '300,000 points that follow your pointer.',
  compute_geometry: 'A head that wobbles like jelly. Move the pointer over it.',
  compute_prefix_sum: 'A running sum over a large buffer, in parallel.',
  compute_texture: 'A compute shader that paints a texture.',
  compute_texture_3d: 'A compute shader that fills a 3D texture with a cloud.',
  compute_texture_pingpong: 'Two textures that a compute shader reads and writes in turns.',
  struct_drawindirect: 'The GPU decides how much it draws, with an indirect buffer made from a TSL struct.',
  tsl_compute_attractors_particles: 'Particles that orbit three attractors.',
  color_grading: 'A color lookup table, exported as a CUBE file and read back.',
  postprocessing_bloom_selective: 'Bloom on the objects that you choose, with multiple render targets.',
  postprocessing_bloom_emissive: 'Bloom on the emissive parts of a material only.',
  postprocessing_ca: 'Color fringes toward the edges of the picture.',
  postprocessing_direct: 'A color effect in the material pass, without an extra target.',
  postprocessing_masking: 'Pictures that show only inside a box and a torus.',
  postprocessing_difference: 'Color that appears only where the picture changes.',
  postprocessing_fog: 'Volumetric cloud fog, from the depth of the scene.',
  postprocessing_radial_blur: 'Light shafts from a radial blur.',
  postprocessing_anamorphic: 'Wide horizontal flares, as from a film lens.',
  postprocessing_sobel: 'Edges, found with a Sobel operator.',
  postprocessing_fxaa: 'Fast approximate antialiasing.',
  postprocessing_smaa: 'Subpixel morphological antialiasing.',
  postprocessing_traa: 'Antialiasing that reuses earlier frames.',
  postprocessing: 'A mix of simple effects.',
  centroid_sampling: 'How a texture atlas bleeds at the edges with MSAA, and how centroid sampling stops it.',
  furnace_test: 'White spheres in a white room. They must disappear, or the material loses energy.',
  mrt: 'One pass that writes color, normals, emissive and diffuse.',
  mrt_mask: 'A blur on selected materials only, with a mask from the same pass.',
  multiple_rendertargets: 'One pass that writes color and normals.',
  multiple_rendertargets_readback: 'The pixels of two targets, read back to the app.',
  multisampled_renderbuffers: 'A render target with multisample antialiasing.',
  backdrop: 'Objects that change the color of what is behind them.',
  backdrop_area: 'Glass boxes that blur what is behind them, by depth.',
  camera_array: 'Many cameras in one render call.',
  volume_lighting: 'Fog in the beams of lights, with their shadows.',
  volume_caustics: 'Light that glass bends through fog.',
  volume_cloud: 'A soft cloud inside one box, from a 3D texture.',
  volume_perlin: 'A solid from 3D Perlin noise, drawn by ray marching.',
  caustics: 'Light patterns below a glass duck.',
  custom_fog_background: 'A fog that fades into the background picture.',
  fog_height: 'Fog that gets thicker near the ground.',
  sky: 'A sky with a sun, scattering and clouds.',
  procedural_texture: 'A texture that a shader draws.',
  lights_selective: 'Lights that affect only the materials that you choose.',
  lights_custom: 'A lighting model of your own.',
  lights_phong: 'Selected lights on Phong materials.',
  lights_clustered: 'Many point lights, sorted into blocks of the view.',
  lights_clustered_city: 'A night street with 1,024 point lights and 512 spot lights.',
  lights_dynamic: 'Lights that come and go without a new shader.',
  lights_projector: 'A light that projects a picture, a pattern or a video.',
  lights_spotlight: 'A spot light with a picture in its beam.',
  lightprobes: 'Indirect light from a grid of probes.',
  lightprobes_complex: 'Two rooms, each with its own probe volume.',
  shadowmap: 'Shadows of a spot light and a directional light.',
  shadowmap_opacity: 'Shadows with color and opacity from the material.',
  shadowmap_pointlight: 'Shadows in all directions from moving point lights.',
  shadow_contact: 'Soft shadows on the floor below objects.',
  materials: 'The built-in materials and node materials on one page.',
  materials_basic: 'Unlit spheres that reflect a cube map.',
  materials_displacementmap: 'A head with normal, occlusion and displacement maps.',
  materials_cubemap_mipmaps: 'Automatic mipmaps of a cube map, next to mipmaps from files.',
  materials_envmaps_bpcem: 'Reflections that fit the walls of a room.',
  materials_toon: 'Toon shading with an outline.',
  materials_transmission: 'A glass sphere that bends the background.',
  refraction: 'A window that distorts the scene behind it.',
  sandbox: 'Many small features in one test scene.',
  morphtargets: 'A box that blends into a sphere and twists.',
  skinning: 'An animated character.',
  skinning_points: 'A character drawn as points, colored by speed.',
  skinning_instancing_individual: 'Many characters in one draw, each with its own pose.',
  instancing_morph: 'A herd of horses, each at its own point of the animation.',
  loader_gltf_compressed: 'A model with KTX2 textures and Meshopt geometry.',
  instance_mesh: 'A grid of copies in one draw.',
  instance_path: 'Copies that travel along a path.',
  instance_points: 'Wide points from instanced sprites.',
  instance_sprites: 'Thousands of sprites in one draw.',
  cubemap_dynamic: 'Reflections that a cube camera renders in each frame.',
  cubemap_mix: 'A blend between two environments.',
  depth_texture: 'The depth of a scene, shown as a picture.',
  pmrem_scene: 'A filtered environment map from a scene.',
  'textures_2d-array': 'Slices of a head scan, in one array texture.',
  textures_anisotropy: 'A floor with and without anisotropic filtering.',
  clipping: 'Planes that cut objects open.',
  clipping_stencil: 'Cut objects that look solid inside.',
  deferred: 'Lighting after the geometry pass, from a custom pipeline.',
  layers: 'Groups of objects that a camera shows or hides.',
  mirror: 'Mirrors with effects on the reflection.',
  portal: 'A window into another scene.',
  occlusion: 'A plane that turns green when the sphere is hidden.',
  reflection_blurred: 'A floor with a blurred reflection.',
  reflection_roughness: 'A floor whose roughness map blurs the reflection.',
  rtt: 'A scene drawn into a texture.',
  baking_lightprobes: 'Indirect light, baked into a probe grid.',
  tsl_occlusion_dither: 'Walls that fade when they hide the character.',
  volume_aurora: 'Northern lights from an emissive volume.',
}
// The first sentence of the r188 page, if this file has no better one.
function describe(name) {
  if (DESCRIPTIONS[name]) return DESCRIPTIONS[name]
  const text = readFileSync(join(root, `test/official/${name}.html`), 'utf8').match(/<small>([\s\S]*?)<\/small>/)?.[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
  return text?.match(/^.+?[.!](?= |$)/)?.[0] ?? text ?? ''
}
function index() {
  const list = names.filter(name => existsSync(join(out, name, 'app.wasm')))
  for (const name of OWN) assert(list.includes(name), `${name} is not in _site`)
  const sources = new Map(list.map(name => [name, readdirSync(join(root, dirOf(name))).filter(file => file.endsWith('.blood') && file !== 'package.blood').map(file => readFileSync(join(root, dirOf(name), file), 'utf8')).join('\n')]))
  // The classes and TSL functions that a source names. A card shows the ones that few other examples use.
  const used = new Map(list.map(name => [name, [...new Set([...sources.get(name).matchAll(/\b(?:three\.([A-Z]\w+)(?=\.)|tsl\.([a-z]\w+)(?=\())/g)].map(m => m[1] ?? m[2]))]]))
  const count = new Map()
  for (const api of used.values()) for (const word of api) count.set(word, (count.get(word) ?? 0) + 1)
  const GENERIC = new Set(['Object3D', 'Material', 'Vector2', 'Vector3', 'Vector4', 'Matrix4', 'Color', 'Group', 'Image', 'Texture', 'Element', 'BufferGeometry', 'BufferAttribute', 'MathUtils', 'mix', 'range', 'rotate'])
  const isClass = word => /^[A-Z]/.test(word)
  const chips = name => used.get(name).filter(word => !GENERIC.has(word) && count.get(word) < list.length / 6).sort((a, b) => isClass(b) - isClass(a) || count.get(a) - count.get(b) || (a < b ? -1 : 1)).slice(0, 3)
  const card = name => {
    const own = OWN.includes(name), title = titleOf(name), picture = `docs/images/examples/${name}.webp`
    assert(existsSync(join(root, picture)), `no ${picture}: run SHOTS=1 node test/pages.mjs`)
    return `<li data-find="${esc([title, name, ...used.get(name)].join(' ').toLowerCase())}"><a class="go" href="./${name}/"><img src="shots/${name}.webp" alt="" width="480" height="270" loading="lazy"><h3>${esc(title)}</h3></a>
<p>${esc(describe(name))}</p><p class="api">${chips(name).map(word => `<button type="button">${word}</button>`).join('')}</p>
<p class="from"><a href="${REPO}/tree/main/${dirOf(name)}">Source</a>${own ? '' : `<a href="https://github.com/mrdoob/three.js/blob/r188/examples/webgpu_${name}.html">Original</a>`}</p></li>`
  }
  const groups = CATEGORIES.map(([id, title, text]) => [id, title, text, list.filter(name => categoryOf(name) === id)]).filter(([, , , all]) => all.length)
  const words = [...count.keys()].filter(isClass).sort()
  const site = 'https://threeblood.com'
  writeFileSync(join(out, 'index.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${list.length} live Three.js WebGPU examples in Blood | ThreeBlood</title>
<meta name="description" content="A catalog of ${list.length} live ThreeBlood scenes. Search by name or by Three.js class, run each one in the browser and read its source.">
<meta name="theme-color" content="#000000">
<link rel="icon" href="mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="style.css">
<style>
html { scroll-padding-top: 9rem }
.find { position: sticky; top: 0; z-index: 2; padding: 1rem var(--pad); background: #000; border-bottom: 2px solid #fff; margin-top: 2rem }
.find label { display: flex; align-items: center; gap: 1rem; font-weight: 600 }
.find input { flex: 1; min-width: 0; max-width: 34rem; font: 400 1.05rem Saira, sans-serif; color: #fff; background: #0d0d0d; border: 2px solid #fff; padding: .55em .8em }
.find output { color: var(--dim); font-weight: 400; white-space: nowrap }
.find nav { gap: 0 1.5rem; margin-top: .4rem; font-size: 1rem }
.find nav a { white-space: nowrap }
.find nav b { color: var(--dim); font-weight: 400 }
main section.group { padding-top: 3rem }
.group h2 { max-width: none }
.group > p { margin: .5rem 0 0; color: var(--dim) }
.demos { list-style: none; margin: 1.5rem 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 16.5rem), 1fr)); gap: 2.25rem 1.5rem }
.demos li { display: flex; flex-direction: column; min-width: 0 }
.demos .go { text-decoration: none }
.demos img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; background: #0d0d0d; outline: 2px solid var(--rule); outline-offset: -2px }
.demos .go:hover img { outline-color: var(--red) }
.demos h3 { margin: .7rem 0 0; font-size: 1.05rem; line-height: 1.25; hyphens: auto; overflow-wrap: anywhere }
.demos .go:hover h3 { color: #ff5a5f }
.demos p { margin: .35rem 0 0; font-size: .98rem; line-height: 1.4; overflow-wrap: anywhere }
.demos .api { display: flex; flex-wrap: wrap; gap: .35rem; margin-top: .6rem }
.demos .api button { font: 400 .74rem/1.2 'JetBrains Mono', monospace; border: 1px solid #5a5a5a; padding: .4em .55em; margin: 0; max-width: 100%; overflow-wrap: anywhere }
.demos .from { display: flex; gap: 1.1rem; margin-top: auto; padding-top: .6rem; color: var(--dim); font-size: .92rem }
[hidden] { display: none !important }
@media (max-width: 899px) { .find nav { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none } .find label span { position: absolute; left: -999rem } .demos { grid-template-columns: repeat(auto-fill, minmax(min(100%, 10rem), 1fr)); gap: 1.75rem 1rem } .demos h3 { font-size: .92rem } }
</style>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header>
<a href="${site}/" class="logo"><img src="logo.svg" alt="ThreeBlood" width="180" height="48"></a>
<nav aria-label="Main"><a href="./" aria-current="page">Live examples</a><a href="${site}/benchmarks/">Benchmarks</a><a href="${site}/#start">Quick start</a><a href="${REPO}">GitHub</a></nav>
</header>
<main id="main">
<section class="top"><h1>${list.length} Three.js scenes, <em>live in Blood</em></h1>
<p class="lead">Each scene is Blood, compiled to WebAssembly and drawn with WebGPU. Open one to run it, or select a class to see each scene that uses it.</p>
<p data-gpu hidden>This browser has no WebGPU, so the scenes do not run here. Use a current Chrome or Edge, or Safari 26.</p></section>
<div class="find">
<label><span>Search</span><input type="search" list="api" placeholder="InstancedMesh, bloom, shadow…" aria-label="Search by name or Three.js class" autocomplete="off"><output></output></label>
<datalist id="api">${words.map(word => `<option>${word}</option>`).join('')}</datalist>
<nav aria-label="Categories">${groups.map(([id, title, , all]) => `<a href="#${id}">${title} <b>${all.length}</b></a>`).join('')}</nav>
</div>
${groups.map(([id, title, text, all]) => `<section class="group" id="${id}"><h2>${title}</h2><p>${text}</p>
<ul class="demos">${all.map(card).join('\n')}</ul></section>`).join('\n')}
<section data-none hidden><p class="lead">No scene has this name or class.</p></section>
</main>
<footer>
<img src="mark.svg" alt="" width="56" height="56">
<p>The ports, models and textures come from the <a href="https://github.com/mrdoob/three.js/tree/r188/examples">Three.js r188 examples</a>. The page of each original names the authors of its models. ThreeBlood is not part of the Three.js project.</p>
<nav aria-label="Footer"><a href="${REPO}">GitHub</a><a href="${site}/">threeblood.com</a></nav>
</footer>
<script type="module">
const input = document.querySelector('input'), cards = [...document.querySelectorAll('[data-find]')], groups = [...document.querySelectorAll('.group')]
// Every word must be in the name, the title or the classes of a card.
function find() {
  const words = input.value.toLowerCase().split(/\\s+/).filter(Boolean)
  for (const card of cards) card.hidden = !words.every(word => card.dataset.find.includes(word))
  for (const group of groups) {
    const shown = group.querySelectorAll('li:not([hidden])').length, link = document.querySelector(\`.find nav a[href="#\${group.id}"]\`)
    group.hidden = link.hidden = !shown
    link.lastElementChild.textContent = shown
  }
  const shown = cards.filter(card => !card.hidden).length
  document.querySelector('output').textContent = words.length ? \`\${shown} of \${cards.length}\` : ''
  document.querySelector('[data-none]').hidden = shown > 0
  const url = new URL(location.href)
  words.length ? url.searchParams.set('q', input.value.trim()) : url.searchParams.delete('q')
  history.replaceState(null, '', url)
}
input.value = new URLSearchParams(location.search).get('q') ?? ''
if (input.value) find()
input.addEventListener('input', find)
document.addEventListener('click', event => {
  if (!event.target.matches('.api button')) return
  input.value = event.target.textContent
  find()
  document.querySelector('.find').scrollIntoView()
})
document.querySelector('[data-gpu]').hidden = !!await navigator.gpu?.requestAdapter().catch(() => null)
</script>
</body>
</html>
`)
  writeFileSync(join(out, 'style.css'), readFileSync(join(root, 'site/style.css'), 'utf8').replaceAll('url(/assets/', 'url('))
  for (const file of ['fonts', 'logo.svg', 'mark.svg']) cpSync(join(root, 'site/assets', file), join(out, file), { recursive: true })
  cpSync(join(root, 'docs/images/examples'), join(out, 'shots'), { recursive: true })
  console.log(`${list.length} examples in ${groups.length} categories, ${words.length} classes`)
}
if (mode === 'index') index()
