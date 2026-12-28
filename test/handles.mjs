import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'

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
