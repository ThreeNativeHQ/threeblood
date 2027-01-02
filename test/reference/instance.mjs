// Blood 0.0.30 retires a Wasm instance when a trap escapes an export.
// Give each expected trap its own instance so the next case runs its own code.
export function instance(module) {
  const { exports } = new WebAssembly.Instance(module)
  exports.__wasm_call_ctors()
  return exports
}
