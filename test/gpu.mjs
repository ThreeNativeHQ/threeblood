import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { constants } from './gpu/constants.mjs'
import { picture } from './gpu/browser.mjs'

const folder = mkdtempSync(tmpdir() + '/gpu-')
try {
  constants(folder)
  execFileSync(resolve('tools/web/build'), [resolve('test/gpu/app')], { cwd: folder, stdio: 'inherit' })
  await picture(folder + '/dist')
} finally { rmSync(folder, { recursive: true, force: true }) }
