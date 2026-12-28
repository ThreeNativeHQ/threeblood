import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { constants } from './gpu/constants.mjs'

const folder = mkdtempSync(tmpdir() + '/gpu-')
try {
  constants(folder)
} finally { rmSync(folder, { recursive: true, force: true }) }
