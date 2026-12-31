import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { browser } from '../reference/browser.mjs'
import { broken, cells, compare, frame, open, shot, shown } from './browser.mjs'

// Draws `frames` frames at one time in the native host. The last one is the picture.
function capture(app, seconds, frames) {
  const out = app + '/frame.png'
  const run = spawnSync(app + '/threeblood-host', [], {
    env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: seconds, STRESS_FRAMES: frames, STRESS_OUT: out },
    encoding: 'utf8', timeout: 60000,
  })
  assert.equal(run.status, 0, run.stderr || run.signal)
  return { image: readFileSync(out).toString('base64'), log: run.stderr, live: +run.stderr.match(/(\d+) live GPU objects/)[1] }
}

// Phase 2: the same program and the cube example in the native host, against Chromium.
// Phase 3: the native errors and object counts.
export async function native(folder, blood) {
  for (const [name, source] of [['gpu', 'test/gpu/app'], ['cube', 'examples/cube']]) {
    execFileSync('tools/native/build', [source, folder + '/' + name], { stdio: 'inherit', timeout: 600000 })
  }
  execFileSync('tools/native/build', ['test/gpu/app', folder + '/gpu'], { stdio: 'inherit', timeout: 600000, env: { ...process.env, NATIVE_TEST: '1' } })
  execFileSync('cargo', ['test', '--release', '--quiet', '--manifest-path', 'host/native/sound/Cargo.toml'], { stdio: 'inherit', timeout: 600000 })
  const picture = capture(folder + '/gpu', '0.5', '3')
  const cube = capture(folder + '/cube', '1', '2')
  const [some, more] = [capture(folder + '/gpu', '2', '3'), capture(folder + '/gpu', '2', '103')]
  assert.deepEqual([some.live, more.live], [picture.live, picture.live])
  console.log('native 100 create and destroy cycles keep', more.live, 'live objects')
  // Without a mode the host opens a window. It runs until the user closes it, here until the timeout.
  for (const name of ['gpu', 'cube']) {
    const app = folder + '/' + name
    const run = spawnSync(app + '/threeblood-host', [], {
      env: { ...process.env, STRESS_MODE: '', WAYLAND_DISPLAY: '' }, encoding: 'utf8', timeout: 3000,
    })
    assert.deepEqual([run.signal, run.stderr], ['SIGTERM', ''], 'The window of ' + name + ' stopped')
  }
  console.log('native windows of both apps run without an error')
  const failed = broken.map(([kind, name, time]) => [kind, name, time, capture(folder + '/gpu', time / 1000 + '', '4')])

  mkdirSync(folder + '/web')
  execFileSync(resolve('tools/web/build'), [resolve('examples/cube')], { cwd: folder + '/web', stdio: 'inherit' })
  let webCube
  await open(folder + '/web/dist', async page => {
    await frame(page, 1000)
    webCube = await shot(page)
  })
  await browser(folder + '/dist', async page => {
    assert.deepEqual(await shown(page, picture.image), cells, 'Readback bytes in the native host')
    await compare(page, picture.image, blood, 'Native against Chromium')
    await compare(page, cube.image, webCube, 'Native cube against Chromium')
    for (const [kind, name, time, result] of failed) {
      const id = +result.log.match(new RegExp(name + ' error, object (\\d+)'))?.[1]
      assert(id > 3, 'No object ID in: ' + result.log)
      assert.equal((await shown(page, result.image))[0], kind | id << 8, 'The app did not get the ' + name + ' error')
      console.log('native', name, 'error at', time, 'names object', id)
    }
  })
}
