// THREEBLOOD_EXTRAS=<collection> node bench/extras-size/run.mjs [rounds] [checkout of the base commit]
// PRD-039: what each package of threeblood-extras costs an app that does not use it, alone and all five together.
// The app is examples/cube. A row lists its packages in deps, which is all that a default does. Limits, fixed before the
// first run: 1024 bytes, or 512 bytes after gzip -9, for each row and for all five. `used` calls the package, so it
// shows that the package was in the build. The same call without the package must not compile, and an app with all
// five can use their names for its own values.
// Builds run one after the other, and the rows alternate. cold is a new workspace and a new compiler store, as each
// build of an app has. warm is the same workspace again after an edit of main.blood. CPU time moves less than wall time
// on a busy machine.
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const rounds = Number(process.argv[2] ?? 3), base = process.argv[3], extras = resolve(process.env.THREEBLOOD_EXTRAS ?? '../threeblood-extras')
const PACKAGES = {
  mesh_bvh: 'geometry.computeBoundsTree()',
  camera_controls: 'let controls = camera_controls.CameraControls.new(camera, renderer.domElement)\n    controls.update(0.016)',
  text: 'let label = text.Text.new()\n    label.text = "Hi"\n    label.sync()',
  instanced_mesh: 'let many = instanced_mesh.InstancedMesh2.new(geometry, material)\n    scene.add(many.object)',
  bvh_csg: 'let cutter = bvh_csg.Evaluator.new()\n    cutter.evaluate(bvh_csg.Brush.new(geometry), bvh_csg.Brush.new(three.SphereGeometry.new(0.6)), bvh_csg.SUBTRACTION)',
}
const names = Object.keys(PACKAGES), temp = mkdtempSync(join(tmpdir(), 'extras-size-')), cube = readFileSync('examples/cube/main.blood', 'utf8')
const median = list => [...list].sort((a, b) => a - b)[list.length >> 1]
// A package without source files is not free, it is missing.
for (const name of names) if (!readdirSync(join(extras, name), { recursive: true }).some(f => f.endsWith('.blood') && f !== 'package.blood')) throw Error(`${name} has no source in ${extras}`)

const listed = name => [...readFileSync(join(extras, name, 'package.blood'), 'utf8').matchAll(/Dep *\{[^}]*name: *"(\w+)"/g)].map(m => m[1]).filter(d => PACKAGES[d])
// The collection of a row has only its packages and what they need, so the default of tools/workspace adds no other one.
function collection(row, packages) {
  const folder = join(temp, row + '-collection'), add = name => { if (!existsSync(join(folder, name))) { cpSync(join(extras, name), join(folder, name), { recursive: true }); listed(name).forEach(add) } }
  mkdirSync(folder); packages.forEach(add)
  return folder
}
function app(row, packages, calls = []) {
  const folder = join(temp, row + '-app')
  cpSync('examples/cube', folder, { recursive: true })
  const file = join(folder, 'package.blood')
  writeFileSync(file, readFileSync(file, 'utf8').replace('deps: [', 'deps: [' + packages.map(p => `Dep { name: "${p}", caps: [] }, `).join('')))
  if (calls.length) writeFileSync(join(folder, 'main.blood'), cube.replace('    scene.add(cube)\n', `    scene.add(cube)\n    ${calls.map(p => PACKAGES[p] ?? p).join('\n    ')}\n`))
  return folder
}
// The three steps of tools/web/build that make app.wasm.
function build(root, folder, from, keep) {
  const work = keep ?? mkdtempSync(join(temp, 'work-')), run = (...c) => {
    const at = performance.now(), r = spawnSync('/bin/sh', ['-c', '"$@" 1>&2; code=$?; times; exit $code', 'sh', ...c], { encoding: 'utf8', env: { ...process.env, THREEBLOOD_EXTRAS: from }, maxBuffer: 1e8 })
    if (r.status) throw Error(r.stderr.slice(-3000))
    const children = r.stdout.trim().split('\n').pop().split(/\s+/).map(t => { const [m, s] = t.slice(0, -1).split('m'); return m * 60 + Number(s) })
    return { wall: (performance.now() - at) / 1000, cpu: children[0] + children[1] }
  }
  if (!keep) { run(join(root, 'tools/workspace'), work, folder, 'wasm'); run(join(root, 'tools/acl/link'), work, join(work, 'tools/entry'), 'wasm') }
  const time = run(join(root, 'tools/lower/build'), work, 'game', 'web.root', '--release', '--emit', 'cdylib', '--target', 'wasm32-unknown-unknown', '-o', 'app.wasm')
  return { ...time, work, wasm: readFileSync(join(work, 'app.wasm')), source: readFileSync(join(work, 'game/main.blood'), 'utf8') }
}
const sha = data => createHash('sha256').update(data).digest('hex').slice(0, 16)
// 120 frames without a browser: memory, and every command word that the app sends to the GPU.
async function play(wasm) {
  const { instance: { exports: e } } = await WebAssembly.instantiate(wasm)
  const fresh = e.memory.buffer.byteLength
  e.__wasm_call_ctors()
  const handle = e.start(640, 480, 0, 1), started = e.memory.buffer.byteLength, out = e.blood_alloc(4 << 20, 16), words = createHash('sha256'), ms = []
  for (let i = 0; i < 120; i++) { const at = performance.now(), n = e.frame(handle, i * 16, out, 1 << 20); ms.push(performance.now() - at); words.update(new Uint8Array(e.memory.buffer, out, n * 4)) }
  return { memory: [fresh, started, e.memory.buffer.byteLength].join('/'), words: words.digest('hex').slice(0, 16), frame: median(ms) }
}
try {
  const rows = Object.fromEntries([['none', []], ...names.map(n => [n, [n]]), ['all', names]].map(([row, packages]) => [row, { packages, from: collection(row, packages), folder: app(row, packages), cold: [], warm: [] }]))
  console.log(`${cpus()[0].model}, node ${process.version}, ${execFileSync('.tools/blood', ['--version'], { encoding: 'utf8' }).trim()}, ${execFileSync('clang', ['--version'], { encoding: 'utf8' }).split('\n')[0]}`)
  for (const name of names) console.log(`source of ${name}: ${sha(execFileSync('sh', ['-c', 'find . -name "*.blood" | sort | xargs cat'], { cwd: join(extras, name) }))}`)
  console.log(`load at the start ${loadavg().map(v => v.toFixed(1))}`)
  for (let round = 0; round < rounds; round++) for (const row of round % 2 ? Object.values(rows).reverse() : Object.values(rows)) {
    const cold = build(resolve('.'), row.folder, row.from)
    row.wasm ??= cold.wasm; row.source ??= cold.source
    if (sha(row.wasm) !== sha(cold.wasm)) throw Error('two builds of one row differ')
    row.cold.push(cold)
    writeFileSync(join(cold.work, 'game/main.blood'), cube.replace('time / 2000', `time / ${2001 + round}`))
    row.warm.push(build(resolve('.'), row.folder, row.from, cold.work))
    rmSync(cold.work, { recursive: true, force: true })
  }
  const size = w => [w.length, gzipSync(w, { level: 9 }).length, brotliCompressSync(w, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length]
  const none = size(rows.none.wasm), failures = [], plain = await play(rows.none.wasm), show = list => `${median(list.map(t => t.wall)).toFixed(1)} s (CPU ${median(list.map(t => t.cpu)).toFixed(1)})`
  if (base) console.log(`base commit without the hook: ${size(build(resolve(base), join(resolve(base), 'examples/cube'), rows.none.from).wasm).join(' / ')}`)
  for (const [name, row] of Object.entries(rows)) {
    const own = size(row.wasm), more = own.map((v, i) => v - none[i]), at = await play(row.wasm)
    console.log(`${name.padEnd(16)} raw/gzip/brotli ${own.join(' / ')}, more ${more.join(' / ')}, sha ${sha(row.wasm)}, cold ${show(row.cold)}, warm ${show(row.warm)}, memory ${at.memory}, commands ${at.words}, frame ${at.frame.toFixed(3)} ms`)
    if (more[0] > 1024 || more[1] > 512) failures.push(`${name} is material`)
    if (at.words !== plain.words || at.memory !== plain.memory) failures.push(`${name} changes what the cube does`)
    if (row.source !== rows.none.source) failures.push(`${name} changes how the build rewrites the cube`)
  }
  for (const [name, row] of Object.entries(rows)) if (row.packages.length) {
    const own = size(build(resolve('.'), app(name + '-used', row.packages, row.packages), row.from).wasm)
    console.log(`${(name + ' used').padEnd(20)} more ${own.map((v, i) => v - none[i]).join(' / ')}`)
    if (own[0] - none[0] < 2048) failures.push(`the call of ${name} adds no code, so this row proves nothing`)
  }
  // Each package is a default, so the control without it has a collection without it.
  for (const name of names) {
    let refused = ''
    try { build(resolve('.'), app(name + '-missing', [], [name]), rows.none.from) } catch (error) { refused = error.message }
    console.log(`${(name + ' missing').padEnd(24)} ${refused ? 'refused' : 'builds'}`)
    // mesh_bvh adds a method to BufferGeometry, so its refusal names the method.
    if (!refused.includes(name === 'mesh_bvh' ? 'computeBoundsTree' : name)) failures.push(`a call of ${name} without the package is not refused by its name: ${refused.slice(0, 200)}`)
  }
  build(resolve('.'), app('own-names', names, names.map((n, i) => `let ${n}: u32 = ${i}\n    let _ = ${n}`)), rows.all.from)
  console.log('an app with all five uses their names for its own values')
  console.log(`load at the end ${loadavg().map(v => v.toFixed(1))}`)
  console.log(failures.length ? failures.join('\n') : 'no row is material')
  process.exitCode = failures.length ? 1 : 0
} finally { rmSync(temp, { recursive: true, force: true }) }
