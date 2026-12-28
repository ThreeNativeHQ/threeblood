# ThreeBlood · r188 plan

Continue with [002](PRD-002-scene.md). The first milestone is a browser scene written entirely in Blood using the Three.js API. The [charter](../../CHARTER.md) governs all PRDs. PRDs 001–004 define v1. The v1 batch includes 002, 003, 004 and the completed [GPU experiment](done/PRD-008-arena-gpu.md). The boundary probe passes. See [003](PRD-003-renderer.md#instanced-boxes) for matched instancing timings. Arena presentation remains unverified.

| Order | Deliverable | Depends on |
|---|---|---|
| [001](done/PRD-001-contract.md) | Freeze the API and prove the Blood boundary | — |
| [002](PRD-002-scene.md) | Mutable math, cameras and scene graph | 001 |
| [003](PRD-003-renderer.md) | WebGPU arena and frame performance | 002 |
| [004](PRD-004-content.md) | V1 release · playable third-person arena | 003 |
| [005](PRD-005-webgpu.md) | Post-v1 nodes and TSL | 004 |
| [006](PRD-006-parity.md) | Post-v1 WebGPU API and add-ons | 004, 005 |
| [007](PRD-007-native.md) | Post-v1 native hosts | 006 |
| [008](done/PRD-008-arena-gpu.md) | V1 experiment complete · retained vertex skinning | 001, working 004 fixture |
| [010](PRD-010-stress-gate.md) | The threerust stress scene on every engine · paused, see [findings](../performance/README.md) | 001 |

**Independent research** · [009 — Rust and Vulkan prototype](PRD-009-rust-vulkan.md) tests the cost of a Three.js-compatible JavaScript interface outside the Blood release sequence.

## V1 release decision

João selected a playable third-person arena. One hero, animated enemies, lights and dynamic shadows must work end to end. Ship once this game meets the required API, visual and performance checks. Keep all remaining applicable r188 features on the roadmap. WebGL-specific features are out of scope. Render exclusively through WebGPU and show a clear error on unsupported devices.

Target **120 FPS at 1920×1080** on a gaming desktop. Proposed test setup is the locally detected RTX 2080 with a hardware WebGPU browser and 120 Hz or faster display. Verify adapter and refresh rate before measuring. Record the exact browser, driver and display. Missing hardware leaves this gate unverified.

## What “same” means

**V1 ships browser Wasm. Developers write only [Anomaly Blood](https://github.com/anomalyco/blood).** No JS, TS, npm, bundler configuration, handwritten HTML or FFI in a game project. A Blood build produces a static site with a packaged browser host. The same app source and public API must work on future native hosts.

Proposed consumer sketch using [Blood constructors and methods](https://github.com/anomalyco/blood/blob/dev/docs/guide/language.md). This illustrates the desired spelling, not a compiled sample. PRD-001 must verify ownership, mutation, errors and initialization.

```blood
let mut scene = Scene.new()
let mut camera = PerspectiveCamera.new(75.0, aspect, 0.1, 1000.0)
camera.position.z = 5.0
let mut cube = Mesh.new(BoxGeometry.new(1.0, 1.0, 1.0), material)
scene.add(cube)
cube.rotation.y += 0.01
renderer.render(scene, camera)
```

Preserve r188 names, argument order, defaults, observable mutation, identity, callbacks, errors and disposal wherever Blood can express them. Translate JS syntax and dynamic features explicitly. A post-add mutation must reach the rendered object. No caller-managed IDs, buffer flushes or parallel scene model. No JS consumer API required. Document every unavoidable difference before claiming parity.

On 2026-12-25, npm latest resolved to [three@0.188.0](https://www.npmjs.com/package/three/v/0.188.0). Inspected the published [package map](https://unpkg.com/three@0.188.0/package.json) and loaded its builds in Node 20.19.6.

| Consumer | Observation | Implication |
|---|---|---|
| three | 443 ESM names, 443 CommonJS names, revision 188 | Reference only. Require emits THREE_CJS_DEPRECATED |
| three/webgpu | 637 names, shares Vector3 with ESM root | Seven root names absent, including WebGLRenderer and ShaderChunk |
| three/tsl | 702 names | Test graph behavior as well as exports |
| three/addons | 251 export statements, 488 JS files under examples/jsm | Neither count measures public symbols. Node failed on HTTPS, TTFLoader imports remote opentype.js |
| Wildcards | addons/*, examples/jsm/*, examples/fonts/* and src/* | Map aliases to one Blood definition and inventory assets |

The first three ESM namespaces contain 1,337 distinct spellings. That excludes methods, properties, subpaths and overloads. Count each (specifier, name, member, behavior) separately. Use the package as oracle, upstream tests and documentation for cases, and matching community types as a cross-check only. Retain applicable licenses for reused source and assets.

## Proposed architecture

Blood app + engine → one Wasm module → browser host → WebGPU. Blood owns state, math, animation, callbacks, culling, sorting and command generation. The bundled host handles browser APIs only. Reference JS and Node test tools stay in the engineering repository. No Three.js runtime fallback.

**Steady-state budget** per presented interactive frame, from 1 to 10,000 objects, including multiple passes

1. One host → Wasm frame call carrying time and a batch of queued events. Return a descriptor for the complete command stream. Zero Wasm → host calls on the ordinary path. The host reads the result after return. Zero crossings per object, draw, property or callback.
2. Reuse buffers and typed views. No JSON, per-frame heap growth, transient per-draw allocations or full scene copies after warmup. Direct GPU uploads from Wasm views still transfer bytes. Count those bytes and browser GPU calls separately. Skip unchanged uploads.
3. Track initialization, streaming, readbacks and device recovery separately. Batch completions into the next input queue. Where synchronous semantics force an exception, report the exact API and cost and test it. No hidden extra calls on ordinary frames.

## Measurement contract for all PRDs

1. Pin compiler flags, package integrity, browser, machine, driver, resolution (1920×1080, DPR 1), scene seed and camera path. Verify both renderers use WebGPU on the same adapter. Reject fallback results. Compare equivalent Blood and r188 programs with identical visible work. Compare production builds on the same machine. Use separate pages with identical harnesses.
2. Validate output first. Require exact discrete results and event traces. For finite math use absolute plus relative tolerance of 1e-10 each for doubles and 1e-5 for float buffers. Check NaN, infinities and signed zero explicitly. Compare same-backend RGBA8 captures with at least 99.9% of pixels within 2 levels per channel. Inspect differences and reject any missing object or incorrect occlusion.
3. Alternate baseline and candidate for seven paired runs, 120 warmup and 600 measured frames each. Report median paired ratios of per-run p50 and p95. Include packing, copies, GC and submission. Separate CPU time, GPU timestamps where supported, presentation intervals, cold import, first frame, peak memory and transferred bytes. Exclude diagnostic readbacks from timed frames.
4. Diagnostic stretch targets are ≥2× CPU throughput on 10,000 changing world transforms and ≥1.5× on CPU frame preparation for 10,000 visible instances, both at p50. For the v1 arena require p95 CPU and presented frame time ≤1.05× upstream on the same replay. Report small, heavy and GPU-bound controls separately. Rerun noisy comparisons when the winner changes across pairs. Do not claim a win from a kernel alone.
5. Record failing case, versions, raw paired summaries and verdict in the owning PRD or PR. If a gate fails, profile the dominant cost and revisit that design before widening scope. Keep completion unchecked. Commands below are proposed test entry points to build during execution.

## Planning environment

The workspace started empty without Git metadata. Neither blood nor bloodc was on PATH. Dashboard health on port 4319 refused the connection. These observations do not establish compiler or GPU feasibility.
