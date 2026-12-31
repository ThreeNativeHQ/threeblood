// An engine on top of ThreeBlood builds its game with ENGINE=<folder> tools/native/build. The game here uses a package
// that only the engine has, so the build without the engine fails.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const folder = mkdtempSync(tmpdir() + '/engine-')
const edit = (path, from, to) => {
  const text = readFileSync(path, 'utf8')
  assert(text.includes(from), `${path} has no ${from}`)
  writeFileSync(path, text.replace(from, to))
}
try {
  const engine = join(folder, 'engine'), game = join(folder, 'game')
  mkdirSync(join(engine, 'tools/lower'), { recursive: true })
  mkdirSync(join(engine, 'extra'))
  writeFileSync(join(engine, 'extra/package.blood'), 'Package {\n    name: "extra"\n    src: "."\n    deps: []\n    caps: []\n}\n')
  writeFileSync(join(engine, 'extra/main.blood'), 'namespace extra\npub fn size() -> u32 { 1 }\n')
  writeFileSync(join(engine, 'tools/workspace'), `#!/bin/sh
set -eu
"${resolve('tools/workspace')}" "$@"
cp -R "${engine}/extra" "$1/"
sed -i.bak 's/"src", /"src", "extra", /' "$1/workspace.blood"
`, { mode: 0o755 })
  writeFileSync(join(engine, 'tools/lower/build'), `#!/bin/sh\nexec "${resolve('tools/lower/build')}" "$@"\n`, { mode: 0o755 })
  cpSync('examples/cube', game, { recursive: true })
  edit(join(game, 'package.blood'), 'deps: [', 'deps: [Dep { name: "extra", caps: [] }, ')
  edit(join(game, 'main.blood'), 'pub fn start(width: f64, height: f64) -> App {', 'pub fn start(width: f64, height: f64) -> App {\n    assert extra.size() == 1')

  const build = (name, env) => spawnSync('tools/native/build', [game, join(folder, name)], { env: { ...process.env, ...env }, encoding: 'utf8' })
  const alone = build('alone', {})
  assert.notEqual(alone.status, 0, 'the game was built without its engine')
  assert.match(alone.stdout + alone.stderr, /extra/)
  const built = build('built', { ENGINE: engine })
  assert.equal(built.status, 0, built.stdout + built.stderr)
  assert(existsSync(join(folder, 'built/threeblood-host')))
  console.log('a game with a package of its engine builds with ENGINE, and not without it')
} finally { rmSync(folder, { recursive: true, force: true }) }
