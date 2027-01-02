// The release check: a new user has only the committed files and the steps of the README. Builds the example apps in an empty folder,
// for the web and for Linux, and looks at a picture of each.
//   node test/release.mjs          takes the compiler archives from .tools, with their checksums, and downloads the native libraries
//   DOWNLOAD=1 node test/release.mjs   downloads them, as a new user does
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const APPS = ['lanterns', 'cube', 'arena', 'stress']
const root = mkdtempSync(join(tmpdir(), 'release-')), sdk = join(root, 'sdk'), bin = join(root, 'bin'), failures = []
try {
  mkdirSync(sdk)
  mkdirSync(bin)
  execFileSync('sh', ['-c', `git archive HEAD | tar x -C '${sdk}'`], { stdio: 'inherit' })
  // The blocks for this host: the one of Linux, and the one for each host.
  const start = readFileSync(join(sdk, 'README.md'), 'utf8').match(/## Quick start\n[\s\S]*?(?=\n## )/)[0]
  const steps = start.split('\n### ').filter(part => !part.startsWith('macOS')).flatMap(part => [...part.matchAll(/```sh\n([\s\S]*?)```/g)].map(block => block[1])).join('')
    .split('\n').filter(line => !line.startsWith('python3 -m http.server')).join('\n')
  assert.match(steps, /blood-0\.0\.23-linux[\s\S]*tools\/web\/setup[\s\S]*tools\/web\/build examples\/lanterns/)
  if (!process.env.DOWNLOAD) {
    const cache = resolve('.tools'), curl = execFileSync('sh', ['-c', 'command -v curl'], { encoding: 'utf8' }).trim()
    writeFileSync(join(bin, 'curl'), `#!/bin/sh\ncase "$*" in *codeload*anomalyco*) cp '${cache}/source.tgz' source.tgz ;; *blood-0.0.23*) cp '${cache}/blood-0.0.23-linux-x86_64.tar.gz' .tools/blood.tar.gz ;; *) exec ${curl} "$@" ;; esac\n`)
    chmodSync(join(bin, 'curl'), 0o755)
  }
  const env = { ...process.env, PATH: bin + ':' + process.env.PATH }
  // The steps of the README end with the web build of the lanterns.
  execFileSync('sh', ['-euc', steps], { cwd: sdk, env, stdio: 'inherit' })
  for (const app of APPS) {
    const dist = join(root, app + '-web'), native = join(root, app + '-linux')
    if (app !== APPS[0]) execFileSync('tools/web/build', ['examples/' + app], { cwd: sdk, env, stdio: 'inherit' })
    renameSync(join(sdk, 'dist'), dist)
    const colors = await look(dist)
    execFileSync('tools/native/build', ['examples/' + app, native], { cwd: sdk, env, stdio: 'inherit' })
    const png = join(root, app + '.png')
    const run = spawnSync(join(native, 'threeblood-host'), [], { cwd: native, encoding: 'utf8', timeout: 120000,
      env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '1', STRESS_FRAMES: '4', STRESS_OUT: png } })
    if (run.status !== 0) failures.push(`${app}: native exit ${run.status} ${run.stderr.slice(0, 1000)}`)
    else {
      if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); copyFileSync(png, join(process.env.SHOTS, app + '-linux.png')) }
      const linux = await look(null, readFileSync(png).toString('base64'))
      console.log(`${app.padEnd(8)} web ${colors} colors, Linux ${linux} colors`)
      if (linux < 2) failures.push(`${app}: the Linux picture is empty`)
    }
    if (colors < 2) failures.push(`${app}: the web picture is empty`)
  }
  assert.deepEqual(failures, [])
  execFileSync(process.execPath, ['tools/api-status.mjs', '--check'], { stdio: 'inherit' })
  const page = readFileSync('README.md', 'utf8')
  const [, done, all] = page.match(/\((\d+) of (\d+) members\)/)
  assert.equal(done, all, 'members of the v1 list without a check')
} finally { rmSync(root, { recursive: true, force: true }) }

// The number of colors in the canvas of a page once it draws, or in a picture.
async function look(dist, png) {
  let colors = 0
  await browser(dist ?? root, async page => {
    const deadline = Date.now() + 30000
    do {
      if (dist) {
        assert.equal(await page.locator('p').textContent(), '', 'the page shows an error')
        const shot = await page.locator('canvas').first().screenshot()
        if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, dist.split('/').at(-1) + '.png'), shot) }
        png = shot.toString('base64')
      }
      colors = await page.evaluate(async png => {
        const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob())
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
        context.drawImage(bitmap, 0, 0)
        const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height)
        bitmap.close()
        return new Set(new Uint32Array(pixels.data.buffer)).size
      }, png)
      if (!dist || colors >= 2) break
      await page.waitForTimeout(250)
    } while (Date.now() < deadline)
  }, dist ? async () => {} : undefined)
  return colors
}
