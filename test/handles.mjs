import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, mkdirSync } from 'node:fs'

// The engine keeps addresses in the thread block of the Blood runtime. A new Blood version can take more words of it.
const std = readFileSync('tools/runtime/build','utf8').match(/\.tools\/blood-\w+\/std/)[0]
const offsets = readdirSync(std,{recursive:true}).filter(f=>f.endsWith('.blood')).flatMap(f=>
  [...readFileSync(std+'/'+f,'utf8').matchAll(/^(?:pub |priv )?const (TLS_\w+): u64 = (\d+)(?:u64)?;?$/gm)]).filter(m=>m[1]!=='TLS_BYTES').map(m=>+m[2])
assert(offsets.length>30,'The TLS_* constants of std were not found')
const limits = [...readFileSync('tools/runtime/state.blood','utf8').matchAll(/assert word >= (\d+)/g)].map(m=>+m[1])
assert.equal(limits.length,2)
for (const first of limits) assert(Math.max(...offsets)<first*8,`Blood uses byte ${Math.max(...offsets)} of the thread block, and spare words start at ${first*8}`)

mkdirSync('dist',{recursive:true})
execFileSync('tools/runtime/build',['test/handles','handles_test.root','dist/handles.wasm'],{stdio:'inherit'})
const module = new WebAssembly.Module(readFileSync('dist/handles.wasm'))
assert.equal(WebAssembly.Module.imports(module).length,0)
const {exports:e} = new WebAssembly.Instance(module)
e.__wasm_call_ctors()
assert.equal(e.shared(7),8)
assert.equal(e.roots(2),22)
const bytes = e.memory.buffer.byteLength
for (let i=0;i<10000;i++) assert.equal(e.roots(i)+e.shared(i),12*i+1)
assert.equal(e.memory.buffer.byteLength,bytes,'Handles leaked memory')
console.log('Copied handles share one value and store roots stay separate')
