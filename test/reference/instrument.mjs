import wabt from 'wabt'
import assert from 'node:assert/strict'

// Locate the allocator behind blood_alloc in the pinned Blood runtime.
export async function instrument(bytes) {
  const tools = await wabt()
  const wat = tools.readWasm(new Uint8Array(bytes), {}).toText({})
  const index = wat.match(/\(export "blood_alloc" \(func (\d+)\)/)[1]
  const functions = wat.split('  (func (;')
  const target = functions[Number(index)+1].match(/call (\d+)/)[1]
  const body = functions[Number(target)+1]
  assert.match(body, /memory.grow/)
  const counted = body.replace(/\n    (?!\(local)/, '\n    global.get $n i32.const 1 i32.add global.set $n\n    ')
  // Keep numeric global indices in the original module unchanged.
  const appended = wat.replace(body, counted).replace(/\)\s*$/, '\n(global $n (export "allocations") (mut i32) (i32.const 0)))')
  return new WebAssembly.Module(tools.parseWat('probe.wat', appended).toBinary({}).buffer)
}
