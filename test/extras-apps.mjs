// PRD-039: an available package does not change another app. The build reads the sources of the packages to rewrite the
// property syntax of an app, so each example must get the same text with all five packages and without them.
//   THREEBLOOD_EXTRAS=<collection> node test/extras-apps.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const extras = resolve(process.env.THREEBLOOD_EXTRAS ?? '../threeblood-extras'), names = ['mesh_bvh', 'camera_controls', 'text', 'instanced_mesh', 'bvh_csg'].filter(n => existsSync(join(extras, n, 'package.blood')))
const temp = mkdtempSync(join(tmpdir(), 'extras-apps-'))
try {
  // tools/lower/build makes this program from the newest sources, and the newest file is the one in use.
  const lower = resolve('.tools', execFileSync('sh', ['-c', 'echo lower-$(cat tools/lower/*.blood | sha256sum | cut -c1-12)'], { encoding: 'utf8' }).trim())
  assert(existsSync(lower), 'run one build first: it makes ' + lower)
  const blood = dir => readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.blood') && !f.endsWith('package.blood')).sort().map(f => join(dir, f))
  const engine = blood('src').map(f => resolve(f)), packages = names.flatMap(n => blood(join(extras, n)))
  const apps = ['examples', 'test'].flatMap(root => readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(join(root, d.name, 'package.blood'))).map(d => join(root, d.name)))
  const wrong = []
  let files = 0
  for (const app of apps) {
    const text = [[], packages].map((more, i) => {
      const copy = join(temp, String(i), app)
      cpSync(app, copy, { recursive: true })
      const own = blood(copy)
      try { execFileSync(lower, ['rewrite', ...engine, ...more, '--', ...own], { stdio: 'pipe' }) } catch (error) { return String(error.stderr).replaceAll(copy, '') }
      return own.map(f => readFileSync(f, 'utf8')).join('\n')
    })
    files += blood(app).length
    if (text[0] !== text[1]) { const a = text[0].split('\n'), b = text[1].split('\n'), i = a.findIndex((line, k) => line !== b[k]); wrong.push(`${app}: "${a[i]}" becomes "${b[i]}"`) }
  }
  assert.deepEqual(wrong, [])
  console.log(`${names.join(', ')}: ${apps.length} apps with ${files} files get the same text with and without them`)
} finally { rmSync(temp, { recursive: true, force: true }) }
