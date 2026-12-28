# Handle store experiments, 2026-12-28

Blood 0.0.23, Node 20.19.6, busy machine (load 11). Direction only, rerun on a quiet machine.

Run `node bench/handles/run.mjs` from the repository root. The store helpers are in `tools/runtime/state.blood`, and `node test/handles.mjs` checks them.

**Speed** : 10,000 nodes, public-style handles over packed columns, against r188 `Object3D`. World matrices equal r188 exactly.

| Depth | Nodes that move | r188 | Blood | Ratio |
|---:|---|---:|---:|---:|
| 2 | all | 605 us | 200 us | 3.03 |
| 2 | 1% | 495 us | 17 us | 27.7 |
| 2 | none | 503 us | 14 us | 37.1 |
| 64 | all | 646 us | 240 us | 2.72 |
| 64 | 1% | 569 us | 66 us | 8.63 |
| 64 | none | 525 us | 15 us | 34.6 |

**API shape:** constructors need no context argument. The table of store addresses sits in the runtime thread-local block at byte 480, which no `TLS_*` constant uses in this compiler version. A handle copy and the original change the same node. Works on Wasm (zero imports) and native.

**Property syntax:** `cube.position.x = n` on a handle fails `blood check` with `unknown_field`, the exact line and column and the type `probe.Position`. The same text on an app struct with real fields passes. A build step can therefore rewrite only the rejected places to `setX(n)`. The compiler reports one error per function per pass. One pass took 0.46 s.

**Limits:** a mutable slice made from an address cannot leave its function (`view_escapes`), so accessors use typed load and store. `.clone()` on a `Copy` handle returns the same node, not a new one.

**Call syntax** (`blood check`, 2026-12-28):

| Three.js spelling | Blood 0.0.23 |
|---|---|
| `new BoxGeometry()` with defaults | Default parameters work: `BoxGeometry.new()` |
| `v.add(a).multiplyScalar(2)` | Works on `Copy` handles. Fails on value structs with `invalid_inout_argument` |
| `new BoxGeometry(1, 1, 1)` | `type_mismatch`, "expected `f64`, found `u64`", with the exact place |
| `new MeshBasicMaterial({ color: 0xff0000 })` | Write `MeshBasicMaterial.new(color: 0xff0000)`. The compiler fills the `MeshBasicMaterialParameters` struct, with field defaults |
| Two overloads of one name | `duplicate_definition`. Use a trait-typed parameter or default parameters |
| `new Mesh()` | `syntax_error`: "Blood has no `new`". Write `Mesh.new()` |
