// PRD-039: the packages of threeblood-extras in a build. All five are there without a line in package.blood, a package
// brings the packages that it lists, and nothing builds a tree without a call.
// THREEBLOOD_EXTRAS is the folder of the collection.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const real = resolve(process.env.THREEBLOOD_EXTRAS ?? '../threeblood-extras')
assert(existsSync(join(real, 'mesh_bvh/package.blood')), `no collection at ${real}. Set THREEBLOOD_EXTRAS`)
const temp = mkdtempSync(join(tmpdir(), 'threeblood-extras-'))
try {
  // A collection with the real mesh_bvh and a small bvh_csg that needs it, so this test does not wait for the real one.
  const extras = join(temp, 'collection')
  cpSync(join(real, 'mesh_bvh'), join(extras, 'mesh_bvh'), { recursive: true })
  mkdirSync(join(extras, 'bvh_csg'))
  writeFileSync(join(extras, 'bvh_csg/package.blood'), 'Package { name: "bvh_csg", src: ".", caps: [], deps: [Dep { name: "threeblood", caps: [] }, Dep { name: "mesh_bvh", caps: [] }] }\n')
  writeFileSync(join(extras, 'bvh_csg/csg.blood'), 'namespace bvh_csg\npub fn nodes(g: three.BufferGeometry) -> f64 { if g.boundsTree() is .Some(tree) { tree.rootCount().to_f64() } else { 0.0 } }\n')
  for (const name of ['camera_controls', 'text', 'instanced_mesh']) {
    mkdirSync(join(extras, name))
    writeFileSync(join(extras, name, 'package.blood'), `Package { name: "${name}", src: ".", caps: [], deps: [Dep { name: "threeblood", caps: [] }] }\n`)
    writeFileSync(join(extras, name, 'one.blood'), `namespace ${name}\npub fn one() -> f64 { 1.0 }\n`)
  }
  const all = ['bvh_csg', 'camera_controls', 'instanced_mesh', 'mesh_bvh', 'text']
  // A collection without bvh_csg.
  const less = join(temp, 'less')
  cpSync(join(real, 'mesh_bvh'), join(less, 'mesh_bvh'), { recursive: true })
  const app = (name, deps, call) => {
    const folder = join(temp, name)
    mkdirSync(folder)
    writeFileSync(join(folder, 'package.blood'), `Package {\n    name: "${name}"\n    src: "."\n    entry: "${name}.root"\n    deps: [${['threeblood', ...deps].map(d => `Dep { name: "${d}", caps: [] }`).join(', ')}]\n    caps: []\n}\n`)
    writeFileSync(join(folder, 'main.blood'), `namespace ${name}\npub fn root() {}\n
pub struct App { renderer: three.WebGPURenderer }
pub fn start(width: f64, height: f64) -> App {
    let geometry = three.BoxGeometry.new(1, 1, 1)
    ${call}
    App { renderer: three.WebGPURenderer.new() }
}
pub fn animate(mut app: App, time: f64) { let _ = app; let _ = time }
pub fn resize(mut app: App, width: f64, height: f64) { app.renderer.setSize(width, height) }
`)
    return folder
  }
  const workspace = (name, source, from = extras) => {
    const work = join(temp, name)
    const run = spawnSync('tools/workspace', [work, source, 'wasm'], { encoding: 'utf8', env: { ...process.env, THREEBLOOD_EXTRAS: from } })
    return { ...run, work, packages: existsSync(join(work, 'extras')) ? readdirSync(join(work, 'extras')).sort() : [] }
  }

  // ---------- what the generator copies ----------
  const before = readFileSync('examples/cube/package.blood', 'utf8'), cube = workspace('w1', 'examples/cube')
  assert.deepEqual(cube.packages, all)
  for (const name of all) assert.match(readFileSync(join(cube.work, 'game/package.blood'), 'utf8'), RegExp(`name: "${name}"`))
  assert.equal(readFileSync('examples/cube/package.blood', 'utf8'), before, 'the files of the app do not change')
  const opted = app('opted', ['bvh_csg'], 'let _ = bvh_csg.nodes(geometry)')
  assert.deepEqual(workspace('w2', opted).packages, all, 'a package brings the packages that it lists')
  const listed = workspace('w3', app('listed', ['mesh_bvh'], ''))
  assert.equal(readFileSync(join(listed.work, 'game/package.blood'), 'utf8').match(/mesh_bvh/g).length, 1, 'a listed default is not added again')
  const odd = app('odd', [], '')
  writeFileSync(join(odd, 'package.blood'), 'Package {\n    name: "odd"\n    src: "."\n    entry: "odd.root"\n    // deps: [Dep { name: "text", caps: [] }]\n    deps: [Dep{ caps: [], name: "bvh_csg" }, Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
  assert.deepEqual(workspace('w6', odd).packages, all, 'a comment is not a package, and the name can be at any place')
  const line = app('line', [], '')
  writeFileSync(join(line, 'package.blood'), 'Package { name: "line", home: "https://example.com", src: ".", entry: "line.root", deps: [Dep { name: "bvh_csg", caps: [] }], caps: [] }\n')
  assert.deepEqual(workspace('w7', line).packages, all, 'a // in a string is not a comment')
  const same = workspace('w8', app('text', [], ''))
  assert.deepEqual(same.packages, all.filter(name => name !== 'text'), 'an app can have the name of a default package')
  assert.deepEqual(workspace('w9', 'examples/cube', less).packages, ['mesh_bvh'], 'a default that the collection does not have is not a fault')
  const none = join(temp, 'none')
  mkdirSync(none)
  const without = workspace('w4', 'examples/cube', none)
  assert.equal(without.status, 0, without.stderr)
  assert.deepEqual(without.packages, [], 'an app builds without the collection')
  const missing = workspace('w5', opted, none)
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /uses the package bvh_csg.*Set THREEBLOOD_EXTRAS/)

  // ---------- what the compiler takes, and no tree without a call ----------
  const build = (source, from = extras) => new Promise(done => {
    const cwd = mkdtempSync(join(temp, 'build-'))
    execFile(resolve('tools/web/build'), [source], { cwd, env: { ...process.env, THREEBLOOD_EXTRAS: from }, maxBuffer: 1e8 }, (error, stdout, stderr) => done({ ok: !error, text: stdout + stderr, file: join(cwd, 'dist/app.wasm') }))
  })
  const check = (wanted, call) => `${call}\n    let trees: u32 = if geometry.boundsTree() is .Some(_) { 1 } else { 0 }\n    if trees != ${wanted} { let none: Vec<u32> = Vec.new(); let _ = none[trees.to_u64()] }`
  const [quiet, built, chosen, free, refused, named, twin] = await Promise.all([
    build(app('quiet', [], check(0, 'let _ = geometry'))),
    build(app('built', [], check(1, 'geometry.computeBoundsTree()'))),
    build(opted),
    build(app('free', [], 'let _ = bvh_csg.nodes(geometry) + text.one() + camera_controls.one() + instanced_mesh.one()')),
    build(app('refused', [], 'let _ = bvh_csg.nodes(geometry)'), less),
    // An app can use the names of the packages for its own things, also when the packages are there.
    build(app('named', [], 'let text = "a"\n    let mesh_bvh = text.len()\n    let camera_controls = mesh_bvh\n    let instanced_mesh = camera_controls\n    let bvh_csg = instanced_mesh\n    let _ = bvh_csg')),
    build(join(temp, 'text')),
  ])
  for (const run of [named, twin, free]) assert(run.ok, run.text)
  for (const run of [quiet, built]) {
    assert(run.ok, run.text)
    const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(run.file))
    e.__wasm_call_ctors()
    e.start(100, 100, 0, 1) // traps when the count of trees is wrong
  }
  assert(chosen.ok, chosen.text)
  assert.equal(readFileSync(join(chosen.file, '../LICENSE-mesh_bvh-upstream'), 'utf8'), readFileSync(join(real, 'mesh_bvh/LICENSE-upstream'), 'utf8'), 'the app has the license of a package')
  assert(!refused.ok, 'a package that the collection does not have is not there')
  assert.match(refused.text, /bvh_csg/)
  console.log('all five packages are there by default, nothing builds a tree alone, and a missing collection gives a clear message')
} finally { rmSync(temp, { recursive: true, force: true }) }
