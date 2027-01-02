import {compare} from './reference/capture.mjs'
import {budget,hook} from './reference/gpu.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, cpSync, readdirSync, symlinkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const cwd = mkdtempSync(tmpdir() + '/threeblood-')

try {
  // Build outside the repository with no node or npm on PATH.
  cpSync('examples/cube', cwd + '/cube', {recursive:true})
  assert.deepEqual(readdirSync(cwd + '/cube').sort(), ['main.blood','package.blood'])
  mkdirSync(cwd + '/bin')
  for (const cmd of ['dirname','grep','sed','mktemp','cat','cut','find','mv','sha256sum','sort','mkdir','rm','cp','clang','clang-23','wasm-ld','ld.lld','lld']) {
    symlinkSync('/usr/bin/' + cmd, cwd + '/bin/' + cmd)
  }
  build()
  await compare(cwd, 'cube', false)
  await budget(cwd)
  for(const failure of ['shader','lost']) await gpuFailure(failure)
  for (const failure of ['gpu', 'adapter', 'device']) await unsupported(failure)

  // One flat color cannot show occlusion or culling errors. Intersect a second box.
  const file = cwd + '/cube/main.blood', source = readFileSync(file, 'utf8')
  const edited = source.replace('    App { scene,', `    let other = three.Mesh.new(three.BoxGeometry.new(1.5, 0.5, 0.75), three.MeshBasicMaterial.new(.{ color: 0xcc3311 }))
    other.position.set(0.4, 0.3, 0.2)
    other.rotation.y = 0.5
    scene.add(other)
    App { scene,`)
  assert.notEqual(edited, source)
  writeFileSync(file, edited)
  build()
  await compare(cwd, 'overlap', true)
} finally {
  rmSync(cwd, {recursive:true})
}

function build() {
  execFileSync(resolve('tools/web/build'), ['cube'], {cwd, env:{PATH:cwd + '/bin', HOME:process.env.HOME}})
}

async function unsupported(failure) {
  await browser(cwd + '/dist', async page => {
    await page.waitForFunction(() => document.querySelector('p').textContent, null, {polling:50, timeout:6000})
    assert.match(await page.locator('p').textContent(), /^WebGPU unavailable\./)
    assert.deepEqual(await page.evaluate(() => ({...window.stats, contexts:window.contexts, ticking:!!window.tick})),
      {calls:0, buffers:0, uploadBytes:0, draws:0, imports:0, contexts:[], ticking:false})
    console.log('Unsupported', failure, 'shows the error with no context and no draw')
  }, async page => {
    await hook(page)
    await page.addInitScript(failure => {
      // With WebGL2 the app draws. test/webgl2.mjs checks that.
      const open = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === 'webgl2' ? null : open.call(this, type, ...rest) }
      if (failure === 'gpu') Object.defineProperty(Navigator.prototype, 'gpu', {get: () => undefined})
      if (failure === 'adapter') GPU.prototype.requestAdapter = async () => null
      if (failure === 'device') GPUAdapter.prototype.requestDevice = async () => { throw Error('denied') }
    }, failure)
  })
}

async function gpuFailure(failure) {
  await browser(cwd+'/dist', async page=>{
    await page.waitForFunction(()=>!!window.tick,null,{polling:50})
    // The first frame makes the shader and the pipeline.
    await page.evaluate(async lost=>{await window.tick(0); if(lost) window.device.destroy()},failure==='lost')
    await page.waitForFunction(()=>document.querySelector('p').textContent,null,{polling:50})
    const error=await page.locator('p').textContent()
    assert.match(error,failure==='lost'?/device lost/i:/shader|wgsl/i)
    const draws=await page.evaluate(async()=>{await window.tick(16); return window.stats.draws})
    assert.equal(draws,failure==='lost'?1:0)
    console.log(failure,'stopped drawing and showed an error')
  },async page=>{
    await hook(page)
    await page.addInitScript(failure=>{
      const request=GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice=async function(...args){
        window.device=await request.apply(this,args)
        if(failure==='shader'){
          const create=device.createShaderModule.bind(device)
          device.createShaderModule=()=>create({code:'invalid WGSL'})
        }
        return device
      }
    },failure)
  })
}
