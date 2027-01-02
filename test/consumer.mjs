import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, cpSync, readdirSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const cwd = mkdtempSync(tmpdir() + '/threeblood-')
try {
  cpSync('examples/probe', cwd + '/probe', {recursive:true})
  assert.deepEqual(readdirSync(cwd + '/probe'), ['main.blood','package.blood'])
  for (const cmd of ['dirname','grep','mktemp','cat','cut','find','mv','sha256sum','sort','mkdir','rm','cp','sed','tr','clang','clang-23','wasm-ld','ld.lld','lld']) {
    symlinkSync('/usr/bin/' + cmd, cwd + '/' + cmd)
  }
  execFileSync(resolve('tools/web/build'), ['probe'], {cwd,env:{...process.env,PATH:cwd}})
  // CI has no graphics card, so it stops after the build.
  if (process.argv[2] !== 'build') await browser(cwd + "/dist", check, before)
} finally {
  rmSync(cwd, {recursive:true})
}

async function check(page) {
  await page.waitForFunction(() => !!window.tick || document.querySelector('p').textContent, null, {polling:100,timeout:6000})
  assert.equal(await page.locator('p').textContent(), '')
  for (const x of [20, 180]) {
    await page.evaluate(x => window.tick(x * 10), x)
    const png = await page.locator('canvas').screenshot()
    const pixels = await page.evaluate(async base64 => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + base64)).blob())
      const ctx = new OffscreenCanvas(256,64).getContext('2d')
      ctx.drawImage(bitmap,0,0)
      const row = ctx.getImageData(0,32,256,1).data
      return Array.from({length:256},(_,i)=>i).filter(i => row[i*4+1] > 240)
    }, png.toString('base64'))
    assert.deepEqual(pixels, Array.from({length:16}, (_,i)=>x+i))
    if (process.env.CAPTURE) await page.locator('canvas').screenshot({path:process.env.CAPTURE + '/' + x + '.png'})
  }
  assert.equal(await page.evaluate(() => window.instances), 1)
  console.log('One Wasm instance, marker moved from 20 to 180')
}
function before(page) { return page.addInitScript(() => {
  window.instances = 0
  const instantiate = WebAssembly.instantiate
  WebAssembly.instantiate = (...args) => { window.instances++; return instantiate(...args) }
  const raf = window.requestAnimationFrame
  window.requestAnimationFrame = callback => {
    if (callback.name === 'tick') { window.tick = callback; return 1 }
    return raf.call(window, callback)
  }
}) }
