// PRD-039 AC-9: the speed of core after the changes of this PRD, against the base commit. The work of each test is that of
// test/render-speed.mjs, test/scene-speed.mjs and the native stress scene of the README, with its source read from those
// files. This script only builds each tree one time and then alternates the two builds.
//   flock /tmp/threeblood-gpu.lock node bench/extras-perf/core.mjs <base tree> <head tree> <work folder> [rounds]
// A tree is `git archive <commit>` with links to .tools and node_modules. The native rows also need a git repository in
// each tree, for tools/stress-gate.py. The head build takes THREEBLOOD_EXTRAS.
// `again` is the base build measured a second time in the same round. A row holds when the median of head - base is not
// above the largest again - base.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [base, head, work] = process.argv.slice(2, 5).map(p => resolve(p)), rounds = Number(process.argv[5] ?? 7)
const part = (process.env.PARTS ?? 'render,stress,scene,rays,native').split(',')
const TREES = { base, head }, ARMS = ['base', 'head', 'again'], tree = arm => arm === 'head' ? 'head' : 'base'
const { browser } = await import(pathToFileURL(join(head, 'test/reference/browser.mjs')))
const { hook, ready } = await import(pathToFileURL(join(head, 'test/reference/gpu.mjs')))
const between = (file, from, to) => { const text = readFileSync(join(head, file), 'utf8'), a = text.indexOf(from), b = text.indexOf(to, a + from.length); if (a < 0 || b < 0) throw Error(`${file} has no ${from}`); return text.slice(a + from.length, b) }
const median = list => [...list].sort((a, b) => a - b)[list.length >> 1]
const load = () => loadavg().map(v => v.toFixed(1)).join(' ')
const order = round => ARMS.map((_, i) => ARMS[(i + round) % 3])
const rows = new Map()
const add = (name, arm, value, higherIsBetter = false) => {
  if (!rows.has(name)) rows.set(name, { base: [], head: [], again: [], higherIsBetter })
  rows.get(name)[arm].push(value)
  console.log(`value | ${name} | ${arm} | ${value}`) // a run that a time limit stops keeps its numbers
}

// ---------- rays without a tree ----------
const RAYS = `namespace rays
pub fn root() {}
pub struct App { meshes: Vec<three.Object3D>, caster: three.Raycaster, scene: three.Object3D, camera: three.Object3D, mark: three.Object3D, renderer: three.WebGPURenderer }
pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    let scene = three.Scene.new()
    let camera = three.PerspectiveCamera.new(75, width / height, 0.1, 1000)
    camera.position.z = 2
    let material = three.MeshBasicMaterial.new()
    let mark = three.Mesh.new(three.BoxGeometry.new(0.1, 0.1, 0.1), material)
    scene.add(mark)
    let knot = three.TorusKnotGeometry.new(1.0, 0.35, 1000.0, 40.0)
    let many = three.InstancedMesh.new(three.BoxGeometry.new(0.2, 0.2, 0.2), material, 1000)
    let m = three.Matrix4.new()
    for i: u32 in 0..1000 {
        m.makeTranslation((i % 10).to_f64() * 0.3 - 1.35, (i / 10 % 10).to_f64() * 0.3 - 1.35, (i / 100).to_f64() * 0.3 - 1.35)
        many.setMatrixAt(i, m)
    }
    let meshes: Vec<three.Object3D> = []
    meshes.push(three.Mesh.new(knot, material))
    meshes.push(three.Mesh.new(knot.toNonIndexed(), material))
    meshes.push(three.Mesh.new(three.BoxGeometry.new(1, 1, 1), material))
    meshes.push(many)
    for mesh in meshes { mesh.updateMatrixWorld() }
    App { meshes, caster: three.Raycaster.new(), scene, camera, mark, renderer }
}
pub fn animate(mut app: App, time: f64) {
    let mode = time.to_u32()
    let count: u32 = if mode == 2 { 2000 } else { 20 }
    let total = 0.0
    for i: u32 in 0..count {
        let a = i.to_f64() * 2.399963
        let h = 1.0 - 2.0 * (i.to_f64() + 0.5) / count.to_f64()
        let r = std.f64.sqrt(1.0 - h * h)
        let from = three.Vector3.new(r * std.f64.cos(a) * 5.0, h * 5.0, r * std.f64.sin(a) * 5.0)
        let to = three.Vector3.new(0.31 - from.x, 0.17 - from.y, 0.09 - from.z).normalize()
        app.caster.set(from, to)
        let found = app.caster.intersectObject(app.meshes[mode.to_u64()])
        total += found.len().to_f64()
        for hit in found { total += hit.distance }
    }
    app.mark.position.x = total * 0.000001
    app.renderer.render(app.scene, app.camera)
}
pub fn resize(mut app: App, width: f64, height: f64) { app.renderer.setSize(width, height) }
`
const RAY_NAMES = ['20 rays, knot of 80,000 triangles', '20 rays, the same without an index', '2,000 rays, box of 12 triangles', '20 rays, InstancedMesh of 1,000 boxes']
async function rayApp(wasm) {
  const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync(wasm))
  e.__wasm_call_ctors()
  const handle = e.start(640, 480, 0, 1), out = e.blood_alloc(4 << 20, 16)
  return RAY_NAMES.map((_, mode) => {
    const times = []
    for (let i = -5; i < 31; i++) {
      const at = performance.now()
      e.frame(handle, mode, out, 1 << 20)
      if (i >= 0) times.push(performance.now() - at)
    }
    return median(times)
  })
}

// ---------- build, one time for each tree ----------
const out = (name, file) => join(work, name, file)
for (const [name, root] of Object.entries(TREES)) {
  mkdirSync(join(work, name), { recursive: true })
  const run = (command, args, cwd = root) => execFileSync(resolve(root, command), args, { cwd, stdio: 'pipe', maxBuffer: 1e8 })
  const app = (folder, source) => {
    mkdirSync(out(name, `src/${folder}`), { recursive: true })
    writeFileSync(out(name, `src/${folder}/main.blood`), source)
    writeFileSync(out(name, `src/${folder}/package.blood`), readFileSync(join(head, 'examples/cube/package.blood'), 'utf8').replaceAll('cube', folder))
    rmSync(out(name, `${folder}-dist`), { recursive: true, force: true })
    run('tools/web/build', [folder], out(name, 'src'))
    renameSync(out(name, 'src/dist'), out(name, `${folder}-dist`))
  }
  if (part.includes('render') && !existsSync(out(name, 'meshes-dist'))) app('meshes', between('test/render-speed.mjs', 'const APP=`', '`\nasync function reference'))
  if (part.includes('rays') && !existsSync(out(name, 'rays-dist'))) app('rays', RAYS)
  if (part.includes('stress') && !existsSync(out(name, 'stress-dist'))) {
    run('tools/web/build', ['stress'], join(root, 'examples'))
    renameSync(join(root, 'examples/dist'), out(name, 'stress-dist'))
  }
  if (part.includes('scene') && !existsSync(out(name, 'live.wasm'))) run('tools/runtime/build', ['bench/live', 'scene_speed.root', out(name, 'live.wasm')])
  if (part.includes('native') && !existsSync(join(root, 'dist-stress-native/threeblood-host'))) run('tools/native/build', ['examples/stress', 'dist-stress-native'])
  console.log(`${name} is built, load ${load()}`)
}
// NATIVE_ARGS='--settle 15 --profile 10' makes a native run shorter. With the defaults it takes 2.5 minutes.
// BUILD_ONLY=1 builds both trees, so that the lock of the graphics card is held for the measurement only.
if (process.env.BUILD_ONLY) process.exit(0)

// ---------- the frame of test/render-speed.mjs, the Blood arm ----------
if (part.includes('render')) {
  const MODES = ['still', 'camera', '1% of the meshes', 'all meshes']
  const queue = () => {
    const request = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (...args) { const device = await request.apply(this, args); window.queue = device.queue; return device }
  }
  const cpu = (page, mode, frames) => page.evaluate(async ([mode, frames]) => {
    const times = []
    for (let i = 0; i < frames; i++) {
      const start = performance.now()
      const done = window.tick(mode + (i % 900 + 1) / 1000)
      times.push(performance.now() - start)
      await done
      await window.queue.onSubmittedWorkDone()
    }
    return times.sort((a, b) => a - b)[frames >> 1]
  }, [mode, frames])
  const before = async page => { await hook(page); await page.addInitScript(queue) }
  await browser(out('base', 'meshes-dist'), async first => browser(out('head', 'meshes-dist'), async second => {
    const pages = { base: first, head: second }
    for (const page of Object.values(pages)) { await ready(page); for (const mode of MODES.keys()) await cpu(page, mode, 100) }
    for (let round = 0; round < rounds; round++) for (const [mode, name] of MODES.entries()) for (const arm of order(round)) {
      const page = pages[tree(arm)]
      await page.bringToFront()
      add(`browser frame, 10,000 meshes, ${name}: CPU ms`, arm, await cpu(page, mode, 200))
    }
    console.log(`render done, load ${load()}`)
  }, before), before)
}

// ---------- the stress scene in the browser, as stress() of test/render-speed.mjs ----------
if (part.includes('stress')) for (let round = 0; round < rounds; round++) for (const arm of order(round)) {
  execFileSync('node', [join(head, 'test/reference/arm.mjs'), 'threeblood'], { stdio: 'pipe', env: { ...process.env, STRESS_DIST: out(tree(arm), 'stress-dist'),
    STRESS_MODE: 'measure', STRESS_OUT: join(work, 'stress.csv'), STRESS_SETTLE: '4', STRESS_PROFILE: '6', STRESS_UNCAPPED: '1', STRESS_VIEW: 'orbit' } })
  const frames = readFileSync(join(work, 'stress.csv'), 'utf8').trim().split('\n').slice(1).map(l => l.split(',').map(Number))
  add('browser stress scene: CPU ms', arm, median(frames.map(r => r[1])))
  add('browser stress scene: GPU ms', arm, median(frames.map(r => r[2]).filter(t => t > 0)))
  console.log(`stress round ${round} ${arm}, load ${load()}`)
}

// ---------- the scene updates of test/scene-speed.mjs, the Blood arm ----------
if (part.includes('scene')) {
  const prepare = (0, eval)(`(async function prepare(${between('test/scene-speed.mjs', 'async function prepare(', '\nawait browser(')})`)
  await browser(join(head, 'node_modules/three/build'), async page => {
    const pages = {}
    for (const name of Object.keys(TREES)) {
      const p = pages[name] = await page.context().browser().newPage()
      await p.goto(page.url())
      await p.route('**/live.wasm', r => r.fulfill({ path: out(name, 'live.wasm'), contentType: 'application/wasm' }))
      await p.evaluate(async () => {
        const { instance } = await WebAssembly.instantiateStreaming(fetch('/live.wasm'))
        window.engine = instance.exports
        window.engine.__wasm_call_ctors()
      })
    }
    for (let round = 0; round < rounds; round++) {
      for (const count of [16, 10000]) for (const depth of [2, 64]) for (const stride of [1, 100, 0]) for (const arm of order(round)) {
        const p = pages[tree(arm)]
        await p.bringToFront()
        await p.evaluate(prepare, { count, depth, stride, wasm: true })
        add(`scene update, ${count} nodes, depth ${depth}, stride ${stride}: ms`, arm, (await p.evaluate(() => window.measure())).p50)
        await p.evaluate(() => window.release())
      }
      console.log(`scene round ${round}, load ${load()}`)
    }
  })
}

// ---------- rays without a tree ----------
if (part.includes('rays')) {
  const apps = {}
  for (const name of Object.keys(TREES)) apps[name] = out(name, 'rays-dist/app.wasm')
  for (let round = 0; round < rounds; round++) for (const arm of order(round)) {
    const got = await rayApp(apps[tree(arm)])
    for (const [mode, ms] of got.entries()) add(`raycast without a tree, ${RAY_NAMES[mode]}: ms`, arm, ms)
  }
}

// ---------- the native stress scene, as the round of the README ----------
if (part.includes('native')) {
  const count = Math.min(rounds, 5)
  mkdirSync(join(work, 'tmp'), { recursive: true })
  for (let round = 0; round < count; round++) for (const arm of order(round)) {
    const root = TREES[tree(arm)], run = `${arm}${round}`
    // TMPDIR keeps the launchers of this run apart from those of another checkout.
    execFileSync('python3', ['tools/stress-gate.py', 'measure', 'threeblood-native', '--run', run, ...(round > 0 || arm === 'again' ? ['--checked'] : []), ...(process.env.NATIVE_ARGS?.split(' ') ?? [])], { cwd: root, stdio: 'pipe', env: { ...process.env, TMPDIR: join(work, 'tmp') } })
    const row = JSON.parse(readFileSync(join(root, `docs/performance/rows/threeblood-native-${run}.json`), 'utf8'))
    console.log(`native ${arm} ${round}: ${JSON.stringify(row)}, load ${load()}`)
    add('native stress scene: CPU ms', arm, row.cpuP50)
    add('native stress scene: GPU ms', arm, row.gpuP50)
    add('native stress scene: FPS', arm, row.fps, true)
  }
}

// ---------- the table ----------
const show = v => v >= 100 ? v.toFixed(1) : v.toFixed(3)
const percent = (d, of) => `${d >= 0 ? '+' : ''}${(100 * d / of).toFixed(1)}%`
console.log('\n| Test | Pairs | base: median (lowest to highest) | head | head - base | again - base: lowest to highest | Result |')
console.log('| --- | --- | --- | --- | --- | --- | --- |')
const spread = list => `${show(median(list))} (${show(Math.min(...list))} to ${show(Math.max(...list))})`
for (const [name, r] of rows) {
  const sign = r.higherIsBetter ? -1 : 1, of = median(r.base)
  // Positive is slower.
  const d = median(r.head.map((v, i) => sign * (v - r.base[i]))), aa = r.again.map((v, i) => sign * (v - r.base[i]))
  const result = d > Math.max(...aa, 0) ? 'SLOWER' : d < Math.min(...aa, 0) ? 'faster' : 'holds'
  console.log(`| ${name} | ${r.base.length} | ${spread(r.base)} | ${spread(r.head)} | ${percent(sign * d, of)} | ${percent(sign * Math.min(...aa), of)} to ${percent(sign * Math.max(...aa), of)} | ${result} |`)
}
console.log(`load at the end ${load()}`)
