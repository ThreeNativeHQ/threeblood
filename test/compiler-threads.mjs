// tools/compiler/build --threads: four workers share one heap. Each one allocates, frees, reads zeroed memory and traps.
// Without --threads, the driver gives the bytes of the pinned compiler.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const build = resolve('tools/compiler/build')
const std = `.tools/blood-${readFileSync(build, 'utf8').match(/^pin=(\w+)/m)[1]}/std`
const dir = mkdtempSync(join(tmpdir(), 'compiler-threads-'))
try {
  cpSync(std, join(dir, 'std'), { recursive: true })
  writeFileSync(join(dir, 'std/probe.blood'), `namespace std.probe
pub fn increment(at: u64) {
    provide { std.Unsafe } { let _ = std.rt.atomic_fetch_add_at<u32>(at, 1u32, std.sync.Ordering.SeqCst) }
}`)
  mkdirSync(join(dir, 'probe'))
  writeFileSync(join(dir, 'workspace.blood'), 'Workspace { members: ["std", "probe"] }')
  writeFileSync(join(dir, 'probe/package.blood'), 'Package { name: "probe", src: ".", entry: "probe.root", caps: [], ffi: Ffi { symbols: ["exercise"] } }')
  // A dirty block that grows and is freed, then a zeroed one. calloc clears only the part that the heap used before, so the
  // zeroed blocks stay: the heap must grow for the whole run.
  writeFileSync(join(dir, 'probe/main.blood'), `namespace probe
pub fn root() {}
@export("exercise") pub fn exercise(at: u64, id: u32) -> u32 {
    let sum = 0u32
    let kept: Vec<Vec<u32>> = []
    for i: u64 in 0..20000 {
        let size = 65 + i % 500
        let a: Vec<u32> = []
        for j: u64 in 0..size { a.push(id) }
        let zero: Vec<u32> = std.buf.filled(size, 0u32)
        for j: u64 in 0..size { sum += zero[j] * 1000003 }
        kept.push(move zero)
        std.probe.increment(at)
        sum += a[i % 65]
    }
    assert id != 0
    sum
}`)
  const compile = (driver, options = []) => {
    execFileSync(driver, [...options, 'build', '--db', join(dir, 'db' + options.length), 'probe.root', '--release', '--emit', 'cdylib',
      '--target', 'wasm32-unknown-unknown', '-o', 'probe.wasm'], { cwd: dir, stdio: 'inherit' })
    return readFileSync(join(dir, 'probe.wasm'))
  }
  const original = compile(resolve('.tools/blood'))
  assert.deepEqual(compile(build), original)
  assert(WebAssembly.Module.imports(new WebAssembly.Module(compile(build, ['--threads']))).some(i => i.kind === 'memory'))
  await browser(dir, async page => {
    const result = await page.evaluate(async () => {
      const module = await WebAssembly.compileStreaming(fetch('probe.wasm'))
      const memory = new WebAssembly.Memory({ initial: 1024, maximum: 32768, shared: true })
      const main = new WebAssembly.Instance(module, { env: { memory } }).exports
      const at = main.malloc(8)
      new Int32Array(memory.buffer, at, 2).fill(0)
      const url = URL.createObjectURL(new Blob([`
        onmessage = ({ data: { module, memory, stack, tls, id, at } }) => {
          const e = new WebAssembly.Instance(module, { env: { memory } }).exports
          e.__stack_pointer.value = stack
          e.__wasm_init_tls(tls)
          const words = new Int32Array(memory.buffer, at, 2)
          Atomics.add(words, 1, 1)
          Atomics.notify(words, 1)
          while (Atomics.load(words, 1) < 4) Atomics.wait(words, 1, Atomics.load(words, 1), 100)
          const sum = e.exercise(BigInt(at), id)
          try { e.exercise(BigInt(at), 0) } catch (error) {
            postMessage([sum, error instanceof WebAssembly.RuntimeError, new Uint8Array(memory.buffer)[e.__blood_last_trap_ptr()]])
            return
          }
          postMessage([sum, false])
        }`], { type: 'text/javascript' }))
      const workers = await Promise.all([1, 2, 3, 4].map(id => new Promise((done, fail) => {
        const w = new Worker(url)
        w.onerror = e => fail(Error(e.message))
        w.onmessage = e => { w.terminate(); done(e.data) }
        w.postMessage({ module, memory, id, at, stack: main.malloc(1 << 20) + (1 << 20), tls: main.malloc(main.__tls_size.value) })
        setTimeout(() => fail(Error('worker timeout')), 60000)
      })))
      return [workers, new Int32Array(memory.buffer, at, 1)[0], new Uint8Array(memory.buffer)[main.__blood_last_trap_ptr()]]
    })
    assert.deepEqual(result, [[1, 2, 3, 4].map(id => [id * 20000, true, 9]), 160000, 0])
  })
  console.log('The plain driver gives equal bytes. Four workers share the heap, read zeroed memory as zero and keep their own traps')
} finally { rmSync(dir, { recursive: true, force: true }) }
