// Exercise the preflight without installing two OS toolchains. Stop at workspace setup.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'web toolchain-'))
const write = (name, body) => writeFileSync(join(root, name), '#!/bin/sh\n' + body + '\n', {mode:0o755})
try {
  mkdirSync(join(root, 'tools'))
  write('tools/workspace', 'exit 42')
  write('blood', 'echo "$compiler"')
  write('clang', 'echo "$cc"; echo "Target: second line"')
  write('wasm-ld', 'echo "$ld"')
  write('other', 'echo "other 1.0"')
  const linux = {compiler:'blood 0.0.30 (#b47e811c, store vintage #test)', cc:'Debian clang version 23.1.7', ld:'LLD 23.1.7'}
  const mac = {compiler:'blood 0.0.30 (#76630ce8, store vintage #test)', cc:'Homebrew clang version 23.1.8', ld:'Homebrew LLD 23.1.8'}
  function check(versions, error) {
    const env = {PATH:root + ':' + process.env.PATH, ENGINE:root, BLOOD:join(root, 'blood'), ...versions}
    const result = spawnSync(resolve('tools/web/build'), ['example'], {cwd:root, env, encoding:'utf8'})
    assert.equal(result.status, error ? 1 : 42, result.stderr)
    if (error) assert.match(result.stderr, error)
  }
  check(linux)
  check(mac)
  check({...linux, compiler:'blood 0.0.30 (#different, store vintage #test)'}, /need Blood 0\.0\.30.*#different/)
  check({...mac, compiler:'blood 0.0.30'}, /need Blood 0\.0\.30.*0\.0\.30/)
  check({...mac, BLOOD:join(root, 'missing')}, /cannot run .*missing --version/)
  check({...linux, cc:mac.cc}, /need clang version 23\.1\.7.*23\.1\.8/)
  check({...mac, BLOOD_CC:join(root, 'other')}, /need clang version 23\.1\.8.*other 1\.0/)
  check({...mac, ld:linux.ld}, /need LLD 23\.1\.8.*23\.1\.7/)
  check({...linux, ld:'LLD 23.1.70'}, /need LLD 23\.1\.7.*23\.1\.70/)

  // A checkout upgraded from 0.0.23 still has the previous source archive.
  mkdirSync(join(root, 'tools/web'))
  copyFileSync('tools/web/setup', join(root, 'tools/web/setup'))
  mkdirSync(join(root, '.tools'))
  writeFileSync(join(root, '.tools/source.tgz'), 'old Blood source')
  write('curl', 'case "$*" in *anomalyco/blood/tar.gz/c28f09053cb2fdabfd3bd6ee6aa8222ad3614309*) exit 42;; *) exit 1;; esac')
  const setup = spawnSync('tools/web/setup', [], {cwd:root, env:{PATH:root + ':' + process.env.PATH}, encoding:'utf8'})
  assert.equal(setup.status, 42, setup.stderr)
} finally {
  rmSync(root, {recursive:true, force:true})
}
