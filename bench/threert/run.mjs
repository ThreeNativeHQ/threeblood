#!/usr/bin/env node
// ThreeBlood against Three.js r188 with the batching of ThreeRT, in the stress scene. See README.md in this folder.
//   node bench/threert/run.mjs             builds, checks the pictures, measures, and prints the table (about 15 minutes)
//   SHADOWS=0 node bench/threert/run.mjs   the same without shadows
//   RUNS=1 SETTLE=3 PROFILE=5 node ...     a short trial, not a result
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { cpus, loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { decodePNG } from '../../test/reference/png.mjs'
import { COUNTS, STATES } from '../../test/stress/layout.mjs'

const THREERT = '3598746fea52b5b6588246e4ffa1327d775bc29a', BUN = '1.4.2'
const ROOT = resolve(import.meta.dirname, '../..'), WORK = resolve(process.env.WORK || join(ROOT, '.tools/threert-bench'))
const { RUNS = 3, SETTLE = 15, PROFILE = 40, SHADOWS = '1' } = process.env
const OUT = join(WORK, SHADOWS === '0' ? 'out-no-shadows' : 'out')
const sh = (file, args, options = {}) => execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...options }).trim()
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const median = list => [...list].sort((a, b) => a - b)[list.length >> 1]

// The windows open on an invisible screen when gamescope is there.
if (!process.env.HIDDEN_DISPLAY && process.env.STRESS_VISIBLE !== '1' && spawnSync('gamescope', ['--version']).status === 0)
  process.exit(spawnSync(join(ROOT, 'tools/hidden-display'), [process.execPath, ...process.argv.slice(1)], { stdio: 'inherit' }).status ?? 1)

// ---------- the rival, the browser and the two builds ----------
assert.equal(sh('git', ['status', '--porcelain', '--', 'src', 'host', 'examples/stress', 'tools', 'vendor']), '', 'commit the engine changes first: the builds come from a commit')
// The last commit that changed the engine or the scene.
const commit = sh('git', ['log', '-1', '--format=%H', '--', 'src', 'host', 'examples/stress', 'tools', 'vendor']), rival = join(WORK, 'ThreeRT'), bundle = join(WORK, 'batching.js')
mkdirSync(WORK, { recursive: true })
if (!existsSync(rival)) {
  sh('git', ['init', '-q', rival])
  sh('git', ['-C', rival, 'sparse-checkout', 'set', 'packages/three'])
}
if (spawnSync('git', ['-C', rival, 'checkout', '-q', THREERT], { stdio: 'ignore' }).status !== 0) {
  sh('git', ['-C', rival, 'fetch', '-q', '--depth=1', '--filter=blob:none', 'https://github.com/meshy-dev/ThreeRT', THREERT])
  sh('git', ['-C', rival, 'checkout', '-q', THREERT])
}
assert.equal(sh('git', ['-C', rival, 'rev-parse', 'HEAD']) + sh('git', ['-C', rival, 'status', '--porcelain']), THREERT, 'the ThreeRT checkout has changes')
sh('npx', ['--yes', `bun@${BUN}`, 'build', join(rival, 'packages/three/src/batching/index.ts'), '--external', 'three/*', '--outfile', bundle])

// The Chromium of the pinned Playwright, in a folder of its own, so each computer measures the same version.
process.env.PLAYWRIGHT_BROWSERS_PATH = join(WORK, 'browsers')
sh('npx', ['playwright', 'install', 'chromium'])
assert(existsSync((await import('playwright')).chromium.executablePath()), 'Playwright has no Chromium for this system')

const builds = { normal: join(WORK, `normal-${commit}`), equal: join(WORK, `equal-${commit}`) }
if (!existsSync(builds.normal) || !existsSync(builds.equal)) {
  const tree = join(WORK, 'tree')
  rmSync(tree, { recursive: true, force: true })
  mkdirSync(tree)
  sh('sh', ['-c', 'git archive "$1" | tar x -C "$2"', 'sh', commit, tree])
  symlinkSync(join(ROOT, '.tools'), join(tree, '.tools'))
  for (const name of ['normal', 'equal']) {
    if (name === 'equal') sh('patch', ['-p1', '--fuzz=0', '-i', join(ROOT, 'bench/threert/equal.patch')], { cwd: tree })
    rmSync(join(tree, 'dist'), { recursive: true, force: true })
    sh(join(tree, 'tools/web/build'), ['examples/stress'], { cwd: tree })
    // The build packs the walk clip. Equal work plays the clip file that Three.js reads.
    if (name === 'equal') copyFileSync(join(tree, 'examples/stress/assets/mannequin.glb'), join(tree, 'dist/assets/mannequin.glb'))
    rmSync(builds[name], { recursive: true, force: true })
    renameSync(join(tree, 'dist'), builds[name])
  }
  rmSync(tree, { recursive: true })
}
assert.notEqual(sha(join(builds.normal, 'app.wasm')), sha(join(builds.equal, 'app.wasm')), 'the patch changed nothing')

// ---------- one run of one engine ----------
const ARMS = {
  'ThreeBlood': ['threeblood', builds.normal],
  'ThreeBlood, equal work': ['threeblood', builds.equal],
  'Three.js r188 with ThreeRT batching': ['r188-batched'],
  'Three.js r188': ['r188'],
}
const names = Object.keys(ARMS), R188 = names.at(-1)
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
function launch(name, file, env) {
  const [arm, dist = ''] = ARMS[name], out = join(OUT, `${names.indexOf(name)}-${file}`)
  const run = spawnSync(process.execPath, [join(ROOT, 'test/reference/arm.mjs'), arm], {
    encoding: 'utf8', timeout: 300000,
    env: { ...process.env, STRESS_ADAPTER: '', STRESS_THREADS: '1', STRESS_SHADOWS: SHADOWS, THREERT_BATCHING: bundle, ...dist && { STRESS_DIST: dist }, STRESS_OUT: out, ...env },
  })
  if (run.status !== 0) throw Error(`${name} failed\n${run.stdout}${run.stderr}`)
  return out
}
function measure(name, file, env) {
  const out = launch(name, file + '.csv', { STRESS_MODE: 'measure', STRESS_UNCAPPED: '1', ...env })
  const meta = JSON.parse(readFileSync(out.replace('.csv', '.meta.json'))), rows = readFileSync(out, 'utf8').trim().split('\n').slice(1).map(l => l.split(',').map(Number))
  for (const key in COUNTS) assert.equal(Number(meta.built[key]), COUNTS[key], `${name} has another number of ${key}`)
  assert.equal(Number(meta.randomState), STATES.crowd)
  return { meta, rows }
}

// ---------- pictures against r188, and the work of a moving frame ----------
const VIEWS = { far: ['orbit', 10, '1'], empty: ['orbit', 10, '0'], close: ['close', 10, '1'], later: ['close', 25, '1'] }
const shots = {}, work = {}, pictures = {}
for (const name of names.toReversed()) {
  shots[name] = {}
  for (const [view, [STRESS_VIEW, STRESS_FREEZE, STRESS_CROWD]] of Object.entries(VIEWS)) if (view !== 'empty' || name === R188)
    shots[name][view] = decodePNG(launch(name, view + '.png', { STRESS_MODE: 'capture', STRESS_VIEW, STRESS_FREEZE: String(STRESS_FREEZE), STRESS_CROWD })).data
  work[name] = measure(name, 'work', { STRESS_DRAWS: '1', STRESS_SETTLE: '5', STRESS_PROFILE: '3' }).meta
}
/** The share of pixels within 8 of 255 levels. `mask` keeps the pixels that count. */
function near(a, b, mask = () => true) {
  let all = 0, same = 0
  for (let i = 0; i < a.length; i += 4) if (mask(i)) {
    all++
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) <= 8) same++
  }
  assert(all > 0, 'no pixels to compare')
  return same / all
}
const truth = shots[R188], people = i => [0, 1, 2].some(k => Math.abs(truth.far[i + k] - truth.empty[i + k]) > 8)
for (const name of names) {
  const s = shots[name]
  pictures[name] = { far: near(s.far, truth.far), people: near(s.far, truth.far, people), close: near(s.close, truth.close), later: near(s.later, truth.later) }
  console.log(name, 'against r188:', Object.entries(pictures[name]).map(([k, v]) => `${k} ${(100 * v).toFixed(2)}%`).join(', '))
  assert(pictures[name].far >= 0.99 && pictures[name].close >= 0.99 && pictures[name].later >= 0.99 && pictures[name].people >= 0.9, `${name} draws another picture`)
}
const [, EQUAL, BATCHED] = names, ratio = work[EQUAL].triangles.median / work[BATCHED].triangles.median
assert(work[BATCHED].batching.batched > 800 && (SHADOWS === '0' || work[BATCHED].batching.kept > 0), 'ThreeRT does not batch')
assert(Math.abs(ratio - 1) < 0.03, `equal work draws ${ratio.toFixed(3)} times the triangles of ThreeRT`)

// ---------- speed ----------
const runs = [], dropped = [], LOAD = 10
for (let started = Date.now(); loadavg()[0] > 3 && Date.now() - started < 60000;) await sleep(1000)
for (let run = 1; run <= RUNS; run++) for (const name of run % 2 ? names : names.toReversed()) {
  // Another program can slow down one engine only, so such a run starts again. The load of the benchmark itself is about 5,
  // and higher for a fast engine than for a slow one, so a limit near 5 would drop the runs of one engine only.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const before = loadavg()[0], { rows, meta } = measure(name, run, { STRESS_SETTLE: String(SETTLE), STRESS_PROFILE: String(PROFILE) })
    const windows = [], gpu = rows.map(r => r[2]).filter(t => t > 0), load = Math.max(before, loadavg()[0])
    for (let i = 0; i + 120 <= rows.length; i += 120) windows.push(120000 / rows.slice(i, i + 120).reduce((sum, r) => sum + r[0], 0))
    const result = { name, run, load, chromium: meta.chromium, adapter: meta.adapter, fps: median(windows), meanFps: 1000 * rows.length / rows.reduce((sum, r) => sum + r[0], 0),
      cpu: median(rows.map(r => r[1])), gpu: median(gpu), gpuShare: gpu.length / rows.length }
    if (load > LOAD && attempt < 3) { dropped.push(result); console.log('disturbed, again:', JSON.stringify(result)) } else { runs.push(result); break }
  }
  console.log(JSON.stringify(runs.at(-1)))
}

// ---------- result ----------
const n = (value, digits) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
let table = '| Engine | FPS (lowest to highest) | Mean FPS | CPU ms | GPU ms | GPU samples | Draws | Million triangles |\n|---|---:|---:|---:|---:|---:|---:|---:|\n'
for (const name of names) {
  const mine = runs.filter(r => r.name === name), of = key => mine.map(r => r[key])
  table += `| ${name} | ${n(median(of('fps')), 0)} (${n(Math.min(...of('fps')), 0)} to ${n(Math.max(...of('fps')), 0)}) | ${n(median(of('meanFps')), 0)} | ${n(median(of('cpu')), 2)} | ${n(median(of('gpu')), 2)} `
    + `| ${n(100 * median(of('gpuShare')), 0)}% | ${n(work[name].draws.median, 0)} | ${n(work[name].triangles.median / 1e6, 2)} |\n`
}
writeFileSync(join(OUT, 'result.json'), JSON.stringify({
  date: new Date().toISOString(), commit, threert: THREERT, chromium: runs[0].chromium, adapter: runs[0].adapter, cpu: cpus()[0].model, shadows: SHADOWS !== '0', settle: Number(SETTLE), profile: Number(PROFILE),
  hashes: Object.fromEntries([bundle, join(builds.normal, 'app.wasm'), join(builds.equal, 'app.wasm'), join(ROOT, 'node_modules/three/build/three.webgpu.js')].map(f => [f.replace(WORK, '').replace(ROOT, ''), sha(f)])),
  pictures, work: Object.fromEntries(names.map(k => [k, { draws: work[k].draws, triangles: work[k].triangles, batching: work[k].batching }])), runs, dropped,
}, null, 1))
if (runs.some(r => r.load > LOAD)) console.log('\nOther programs used the computer during this round. Close them and run it again.')
console.log(`\n${runs[0].adapter}, ${cpus()[0].model}, Chromium ${runs[0].chromium}, ThreeBlood ${commit.slice(0, 7)}, ThreeRT ${THREERT.slice(0, 7)}\n\n${table}\n${join(OUT, 'result.json')}`)
