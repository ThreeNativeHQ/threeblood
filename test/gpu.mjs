import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { constants } from './gpu/constants.mjs'
import { failures, picture } from './gpu/browser.mjs'
import { native } from './gpu/native.mjs'

const folder = mkdtempSync(tmpdir() + '/gpu-')
try {
  constants(folder)
  execFileSync(resolve('tools/web/build'), [resolve('test/gpu/app')], { cwd: folder, stdio: 'inherit' })
  const blood = await picture(folder + '/dist')
  await failures(folder + '/dist')
  await native(folder, blood)
} finally { rmSync(folder, { recursive: true, force: true }) }
