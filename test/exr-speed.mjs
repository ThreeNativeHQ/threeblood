// PRD-045 AC-4: the parse time of EXRLoader in Chromium against r188, on the same files, in alternating runs.
// The Blood side is dist/exr.wasm of test/exr, built like a web app (--release). Its time has two copies more than r188:
// the file into the memory of the program, and the data out of it. Needs the tools of OpenEXR.
// Run: node test/exr-speed.mjs
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'
import { COMPRESSIONS, pack, write } from './exr/make.mjs'

const HALF = 1, FLOAT = 2, HalfFloatType = 1016, FloatType = 1015
const [W, H] = [1024, 768]
const ROUNDS = Number(process.env.ROUNDS ?? 9)
const root = mkdtempSync(join(tmpdir(), 'exr-speed-'))
try {
  mkdirSync('dist', { recursive: true })
  execFileSync('tools/runtime/build', ['test/exr', 'exr_test.root', 'dist/exr.wasm'], { stdio: 'inherit' })
  copyFileSync('dist/exr.wasm', join(root, 'exr.wasm'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  write(join(root, 'half.raw.exr'), W, H, [['R', HALF], ['G', HALF], ['B', HALF], ['A', HALF]])
  write(join(root, 'float.raw.exr'), W, H, [['R', FLOAT], ['G', FLOAT], ['B', FLOAT]])
  const cases = COMPRESSIONS.map(c => [`half-${c}`, 'half', c, HalfFloatType])
  for (const c of ['zip', 'piz', 'dwaa']) cases.push([`float-${c}`, 'float', c, FloatType])
  for (const [name, from, c] of cases) pack(join(root, `${from}.raw.exr`), join(root, `${name}.exr`), c)

  await browser(root, async page => {
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: '/node_modules/three/build/three.module.js' } }) })
    await page.evaluate(async () => {
      const { EXRLoader } = await import('/node_modules/three/examples/jsm/loaders/EXRLoader.js')
      const { instance: { exports: e } } = await WebAssembly.instantiate(await (await fetch('/exr.wasm')).arrayBuffer())
      e.__wasm_call_ctors()
      const IN = e.blood_alloc(16 << 20, 16), OUT = e.blood_alloc(16 * 8, 16), BYTES = e.blood_alloc(16 << 20, 16)
      console.warn = () => {}
      window.time = {
        blood(file, type) {
          const from = performance.now()
          new Uint8Array(e.memory.buffer, IN, file.length).set(file)
          e.exr(IN, file.length, type, 1023, 0, OUT, 16, BYTES, 16 << 20)
          const out = new Float64Array(e.memory.buffer, OUT, 16)
          if (out[0] !== 1) throw Error(new TextDecoder().decode(new Uint8Array(e.memory.buffer, BYTES, out[1]).slice()))
          const data = new Uint8Array(e.memory.buffer, BYTES, out[10]).slice()
          return [performance.now() - from, data.length]
        },
        r188(file, type) {
          const loader = new EXRLoader().setDataType(type)
          const from = performance.now()
          const data = loader.parse(file.buffer).data
          return [performance.now() - from, data.byteLength]
        },
      }
    })
    console.log(`file | bytes | Blood ms | r188 ms | r188/Blood | load   (median of ${ROUNDS} alternating rounds)`)
    for (const [name, , , type] of cases) {
      const [blood, r188] = await page.evaluate(async ([name, type, rounds]) => {
        const file = new Uint8Array(await (await fetch(`/${name}.exr`)).arrayBuffer())
        const times = { blood: [], r188: [] }
        for (let i = -1; i < rounds; i++) {
          const order = i % 2 ? ['blood', 'r188'] : ['r188', 'blood']
          const sizes = []
          for (const side of order) {
            const [ms, size] = window.time[side](file, type)
            sizes.push(size)
            if (i >= 0) times[side].push(ms) // the first round warms both up
          }
          if (sizes[0] !== sizes[1]) throw Error(`${name}: ${sizes}`)
        }
        const median = a => a.sort((x, y) => x - y)[a.length >> 1]
        return [median(times.blood), median(times.r188)]
      }, [name, type, ROUNDS])
      console.log(`${name} | ${statSync(join(root, `${name}.exr`)).size} | ${blood.toFixed(1)} | ${r188.toFixed(1)} | ${(r188 / blood).toFixed(2)}× | ${loadavg()[0].toFixed(1)}`)
    }
  })
} finally {
  rmSync(root, { recursive: true, force: true })
}
