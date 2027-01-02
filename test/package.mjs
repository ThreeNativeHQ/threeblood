// node test/package.mjs   Makes the archive with tools/package, checks its 25,000,000 byte budget, and proves the guard
// stops an archive that is too big or carries the compiler source, the std cache or files of another system.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const version = '0.0.1-test'
const platform = process.platform === 'darwin' ? 'macos-arm64' : 'linux-x64'
const BUDGET = 25000000
const pin = 'c28f09053cb2fdabfd3bd6ee6aa8222ad3614309'
const archive = join(root, 'dist', `threeblood-${version}-${platform}.tar.xz`)

execFileSync(join(root, 'tools/package'), [version], { cwd: root, stdio: 'inherit' })
const size = statSync(archive).size
assert.ok(size <= BUDGET, `the archive is ${size} bytes, over the ${BUDGET} byte budget`)

const dir = mkdtempSync(join(tmpdir(), 'threeblood-package-'))
try {
  const check = file => spawnSync('sh', ['-c', '. "$1"; check_archive "$2"', 'sh', join(root, 'tools/package'), file], { encoding: 'utf8' })
  const make = (name, paths) => {
    const tree = join(dir, name)
    for (const path of paths) {
      mkdirSync(join(tree, path.split('/').slice(0, -1).join('/')), { recursive: true })
      writeFileSync(join(tree, path), 'x')
    }
    const file = join(dir, name + '.tar.xz')
    const tar = spawnSync('tar', ['-cJf', file, '-C', tree, 'threeblood-test'], { encoding: 'utf8' })
    assert.equal(tar.status, 0, tar.stderr)
    return file
  }
  const refuses = (file, message) => {
    const result = check(file)
    assert.notEqual(result.status, 0, `the archive passes: ${message}`)
    assert.match(result.stderr, message)
  }

  const over = join(dir, 'over.tar.xz')
  writeFileSync(over, '')
  truncateSync(over, BUDGET + 1)
  refuses(over, /budget/)

  refuses(make('compiler', [`threeblood-test/.tools/blood-${pin}/compiler/main.blood`]), /compiler source/)
  refuses(make('cache', ['threeblood-test/.tools/std-store/k2-std/backing.pack']), /cache/)
  refuses(make('native', ['threeblood-test/.tools/native-macos-arm64/lib/libwgpu_native.a']), /another system/)
  refuses(make('dll', ['threeblood-test/tools/acl/bin/bad.dll']), /another system/)

  const acl = platform === 'linux-x64' ? 'threeblood-test/tools/acl/bin/libacl.a' : 'threeblood-test/tools/acl/bin/libacl.macos-arm64.a'
  const clean = make('clean', [
    'threeblood-test/src/main.blood',
    `threeblood-test/.tools/blood-${pin}/std/core.blood`,
    `threeblood-test/.tools/blood-${pin}/pkg/image/decode.blood`,
    'threeblood-test/.tools/lower-abc123',
    'threeblood-test/tools/acl/bin/pack',
    acl,
  ])
  const ok = check(clean)
  assert.equal(ok.status, 0, `a clean archive fails:\n${ok.stderr}`)
  console.log(`package: ${size} bytes, and the guard stops an archive over budget and one with the compiler source, the cache or another system`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
