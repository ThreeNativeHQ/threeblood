# ThreeBlood charter

These principles are non-negotiable. They govern design, implementation, review and release. If a proposal conflicts with this charter, revise the proposal. Changes to these principles require João’s explicit approval.

## 1. Keep the Three.js public API in Blood

A developer who knows Three.js should be able to write the same program in Blood. Preserve public names, argument order, defaults, return values, chaining, object identity, observable mutations, callback order, errors and resource lifetimes. Use the Three.js revision pinned in the [roadmap](docs/PRDs/README.md) as the reference.

For example, after `scene.add(cube)`, changing `cube.position.x` must move that same cube on the next render. Keep internal IDs, synchronization and buffer management out of application code.

Use Blood syntax for language differences such as construction and ownership. Prove a language constraint with a minimal compiler example and document the closest equivalent. If observable behavior must change, flag the incompatibility for João’s decision. Performance alone cannot justify breaking the API.

Scope can grow incrementally. Mark missing features and renderer-specific exclusions explicitly. Only claim compatibility for behavior verified against the reference.

## 2. Choose the fastest efficient implementation that preserves compatibility

Reuse, port or replace any Three.js implementation. Algorithms, data layout, scheduling and GPU work are internal decisions. Both matching and different implementations are valid.

Check equivalent output first. Compare end-to-end frame time, tail latency, memory, allocations and data movement on the same workload and hardware. Include host overhead. Prefer the simpler implementation when measurements cannot distinguish them. Keep performance claims tied to reproducible results.

## 3. Developers write pure Blood

Application code, scene logic and callbacks live in Blood. Keep browser integration inside the distributed host. Users must be able to build and run without writing JavaScript, TypeScript, HTML, shaders for built-in materials or FFI glue.

## 4. Keep the browser boundary small

Compile the app and engine into one Wasm module. Batch inputs and rendering commands. Ordinary frames use one host call into Wasm and zero calls back. Keep per-object, per-property and per-draw crossings out of the frame loop. Reuse storage and measure copies, uploads and exceptional calls separately.

## 5. Keep the API portable

V1 targets browser Wasm with WebGPU. A browser without WebGPU draws the same app with WebGL2, without a cost for WebGPU users. Report it clearly when neither works. Keep browser handles and platform services private so future native hosts can run the same Blood application.
