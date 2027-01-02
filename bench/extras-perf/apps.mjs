// PRD-039 AC-9: a default package that an app does not use costs nothing. Each bench app and each example is built as
// release Wasm with an empty collection and with all five packages. Equal bytes prove equal speed.
//   THREEBLOOD_EXTRAS=<collection> nice node bench/extras-perf/apps.mjs [builds at one time] [app...]
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

const extras = resolve(process.env.THREEBLOOD_EXTRAS ?? '../threeblood-extras'), jobs = Number(process.argv[2] ?? 4)
const names = ['mesh_bvh', 'camera_controls', 'text', 'instanced_mesh', 'bvh_csg']
for (const name of names) if (!existsSync(join(extras, name, 'package.blood'))) throw Error(`no ${name} in ${extras}`)
const has = folder => existsSync(join(folder, 'package.blood'))
const children = folder => readdirSync(folder, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => join(folder, d.name))
const apps = process.argv.length > 3 ? process.argv.slice(3) : ['bench', 'examples', 'examples/official'].flatMap(children).filter(has)
const temp = mkdtempSync(join(tmpdir(), 'extras-apps-size-')), none = join(temp, 'none')
mkdirSync(none)

const build = (app, from, cwd) => new Promise(done => {
  mkdirSync(cwd, { recursive: true })
  execFile(resolve('tools/web/build'), [resolve(app)], { cwd, env: { ...process.env, THREEBLOOD_EXTRAS: from }, maxBuffer: 1e8 }, (error, stdout, stderr) => {
    const wasm = join(cwd, 'dist/app.wasm')
    const out = error ? { error: (stdout + stderr).trim().split('\n').slice(-6).join(' | ').slice(-600) } : { size: readFileSync(wasm).length, sha: createHash('sha256').update(readFileSync(wasm)).digest('hex').slice(0, 16) }
    rmSync(cwd, { recursive: true, force: true })
    done(out)
  })
})
const result = {}, queue = [...apps]
try {
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let app; (app = queue.shift());) {
      const key = app.replace(resolve('.') + '/', ''), at = join(temp, key.replaceAll('/', '-'))
      const without = await build(app, none, join(at, 'without')), all = await build(app, extras, join(at, 'all'))
      result[key] = { without, all }
      console.log(`${key}: ${without.sha && without.sha === all.sha ? `equal ${without.sha} ${without.size}` : without.error && all.error ? 'does not build, with or without the packages' : 'DIFFERENT ' + JSON.stringify({ without, all })}`)
    }
  }))
} finally { rmSync(temp, { recursive: true, force: true }) }
const list = Object.entries(result)
const equal = list.filter(([, r]) => r.without.sha && r.without.sha === r.all.sha)
const broken = list.filter(([, r]) => r.without.error && r.all.error)
const different = list.filter(([name]) => !equal.some(e => e[0] === name) && !broken.some(e => e[0] === name))
console.log(`\n${list.length} apps: ${equal.length} with equal Wasm, ${different.length} different, ${broken.length} that do not build in both cases`)
for (const [name, r] of broken) console.log(`  ${name}: ${r.without.error}`)
for (const [name, r] of different) console.log(`  ${name}: ${JSON.stringify(r)}`)
process.exitCode = different.length ? 1 : 0
