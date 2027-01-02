# ThreeBlood · r188 plan

**v1.0.0 is the port of the Three.js r188 public API to Blood** (João, 2026-12-28). The [roadmap](../releases/done/v1.0.0.md) has the order, the lanes, the gates and the API rules. The next version is [v1.9.0](../releases/done/v1.9.0.md), then [v1.10.0](../releases/v1.10.0.md), [v1.11.0](../releases/v1.11.0.md) and [v1.12.0](../releases/v1.12.0.md). The [charter](../../CHARTER.md) governs all PRDs. The [status chart](../../README.md#port-status) shows the progress.

## Open plans

An open plan is in the folder of its subject. A finished one moves to `done/`. The `Release` line of a plan names its version, and the file of that version has the order of the work.

| PRD | Folder | Deliverable | Release | Depends on |
|---|---|---|---|---|
| [043](performance/PRD-043-matched-benchmarks.md) | `performance/` | Benchmarks that compare equal work, and a terrain that is not slower than r188 | [v1.10.0](../releases/v1.10.0.md) | 003 |
| [044](performance/PRD-044-cluster-culling.md) | `performance/` | Stopped · Big meshes draw only the triangle groups that the camera can see | — | 043 |
| [052](performance/PRD-052-automatic-detail-levels.md) | `performance/` | A far model draws fewer triangles, and nobody sees it | [v1.11.0](../releases/v1.11.0.md) | 050, 051 |
| [053](performance/PRD-053-texture-streaming.md) | `performance/` | Near textures load sharp, and far textures stay small | [v1.11.0](../releases/v1.11.0.md) | 051 |
| [054](performance/PRD-054-upscaling.md) | `performance/` | `fsr1`, `sharpen` and `taau`: a game draws fewer pixels and still looks sharp | [v1.11.0](../releases/v1.11.0.md) | 020 |
| [056](performance/PRD-056-frame-checks.md) | `performance/` | A change that makes frames slower fails a test, and a phone report | [v1.10.0](../releases/v1.10.0.md), [v1.12.0](../releases/v1.12.0.md) | 025, 031 |
| [067](performance/PRD-067-gpu-waste.md) | `performance/` | Shaders with noise and blur need less GPU time, and an override material keeps the shape of each object | [v1.10.0](../releases/v1.10.0.md) | |
| [041](assets/PRD-041-audio-stream.md) | `assets/` | Long music plays from its file, without decoding it all into memory | [v1.9.0](../releases/done/v1.9.0.md) | 024 |
| [051](assets/PRD-051-asset-compiler.md) | `assets/` | The build makes the models of a game small by itself, with settings for each file | [v1.10.0](../releases/v1.10.0.md) | 027, 029 |
| [055](assets/PRD-055-fbx-files.md) | `assets/` | A game loads FBX files | [v1.12.0](../releases/v1.12.0.md) | 051 |
| [049](platform/PRD-049-small-download.md) | `platform/` | A game creator starts with a download of 25 MB, not 206 MB | [v1.10.0](../releases/v1.10.0.md) | 007, 027 |
| [039](three-api/PRD-039-extras-packages.md) | `three-api/` | Five optional packages: mesh BVH, camera controls, SDF text, instanced mesh, CSG | [v1.9.0](../releases/done/v1.9.0.md) | 017, 036 |
| [057](three-api/PRD-057-api-pages.md) | `three-api/` | Each public name has a page with its Blood form | [v1.12.0](../releases/v1.12.0.md) | 011 |
| [058](three-api/PRD-058-light-and-hdr-examples.md) | `three-api/` | HDR screens, glass in any order, and three more kinds of light and shadow | [v1.12.0](../releases/v1.12.0.md) | 019, 020, 034, 060 |
| [059](three-api/PRD-059-ready-examples.md) | `three-api/` | Fourteen more official examples run, without new classes | [v1.10.0](../releases/v1.10.0.md) | 034, 045 |
| [060](three-api/PRD-060-small-post-effects.md) | `three-api/` | Twelve small picture effects, from motion blur to a retro look | [v1.10.0](../releases/v1.10.0.md) | 020 |
| [061](three-api/PRD-061-more-controls.md) | `three-api/` | Map, pointer lock, fly, drag and trackball controls | [v1.10.0](../releases/v1.10.0.md) | 017, 024 |
| [062](three-api/PRD-062-small-add-ons.md) | `three-api/` | Nine small add-ons, and the nine official examples that wait for them | [v1.11.0](../releases/v1.11.0.md) | 006, 034 |
| [063](three-api/PRD-063-depth-effects.md) | `three-api/` | Ambient occlusion, depth of field, outlines, god rays and contact shadows | [v1.11.0](../releases/v1.11.0.md) | 020 |
| [064](three-api/PRD-064-water-and-flares.md) | `three-api/` | Water surfaces and lens flares | [v1.12.0](../releases/v1.12.0.md) | 020, 061 |
| [065](three-api/PRD-065-stl-mtl-tga-files.md) | `three-api/` | STL models, TGA pictures and the materials of OBJ files load | [v1.12.0](../releases/v1.12.0.md) | 006, 015 |

The folders: `performance/` has speed, memory and its tests, `assets/` has models, textures and sound files, `platform/` has network, hosts and the download, `three-api/` has Three.js names, packages and their documentation.

## Finished and rejected plans

| PRD | Deliverable | Depends on |
|---|---|---|
| [001](done/PRD-001-contract.md) | Done · Blood and Wasm frame boundary | — |
| [002](done/PRD-002-scene.md) | Done · Scene handles and property syntax | — |
| [003](done/PRD-003-renderer.md) | Done · WebGPURenderer on handles, nodes and the executor | 002, 005, 012 |
| [004](done/PRD-004-content.md) | Done · GLTFLoader and the arena on the public API | 003, 014–019 |
| [005](done/PRD-005-webgpu.md) | Done · Node graph and WGSL builder | — |
| [006](done/PRD-006-parity.md) | Done · Add-ons, audio and the v1 release check | all of v1 |
| [007](done/PRD-007-native.md) | Done · One native host in Blood for Linux, Windows, macOS, Android and iOS, with a CI job for each | 006 |
| [028](done/PRD-028-host-thread.md) | Done · The app and the drawing on two threads in the native host | 007 |
| [008](done/PRD-008-arena-gpu.md) | Done · vertex skinning experiment | — |
| [010](done/PRD-010-stress-gate.md) | Done · Stress scene speed gate, see the [results](../performance/README.md) | 019 |
| [011](done/PRD-011-inventory.md) | Done · API inventory and status chart | — |
| [012](done/PRD-012-executor.md) | Done · one GPU executor for each host | 011 |
| [013](done/PRD-013-math.md) | Done · Math and curves | 011 |
| [014](done/PRD-014-geometry.md) | Done · Geometry and attributes | 011 |
| [015](done/PRD-015-textures.md) | Done · Textures and image loading | 012 |
| [016](done/PRD-016-animation.md) | Done · Animation | 002, 013 |
| [017](done/PRD-017-input.md) | Done · Cameras, picking and controls | 002, 012, 013 |
| [018](done/PRD-018-materials.md) | Done · Materials | 003, 015 |
| [019](done/PRD-019-lights.md) | Done · Lights, shadows, static shadow cache | 003 |
| [020](done/PRD-020-post.md) | Done · Render targets and post effects | 003, 021 |
| [021](done/PRD-021-tsl.md) | Done · TSL library and compute | 005 |
| [022](done/PRD-022-environment.md) | Done · Environment maps and sky | 015, 018 |
| [023](done/PRD-023-helpers.md) | Done · Lines, points, sprites, fog, helpers | 003, 014 |
| [024](done/PRD-024-host-input-audio.md) | Done · Host input, window and audio output | 006, 017 |
| [025](done/PRD-025-frame-cost.md) | Done · Frame preparation for moving meshes and animated characters | 003, 016 |
| [026](done/PRD-026-host-capture.md) | Done · Host microphone capture and display sync | 024 |
| [027](done/PRD-027-crowd-animation.md) | Done · Automatic packed animation for crowds (ACL) | 016, 025 |
| [029](done/PRD-029-compressed-textures.md) | Done · KTX2 textures stay compressed on the graphics card | 004, 015 |
| [030](done/PRD-030-draco-speed.md) | Done · Draco models decode faster | 029 |
| [031](done/PRD-031-android-release.md) | Done · A signed Android release package works | 007 |
| [032](done/PRD-032-iphone-build.md) | Done · CI builds for a real iPhone, and Apple builds need only the compiler of Xcode | 007, 031 |
| [033](done/PRD-033-app-settings.md) | Done · A game sets its name, id, version and icon for Android and iPhone | 027, 031, 032 |
| [034](done/PRD-034-official-examples.md) | Done · Every official example with ported names runs in Blood | 006 |
| [035](done/PRD-035-safe-area.md) | Done · An app knows the safe area of a phone, and draws at its full resolution | 024 |
| [036](done/PRD-036-instance-culling.md) | Done · An instanced mesh draws only the copies that the camera sees | 003, 019 |
| [037](done/PRD-037-clustered-lighting.md) | Done · ClusteredLighting: many lights without a loop over all of them | 019, 021 |
| [038](done/PRD-038-bounds-checks.md) | Rejected · Removing bounds checks from the hot loops gains under 5% | 025 |
| [040](done/PRD-040-background-decode.md) | Done · A native app reads and decodes files without stopping its frames | 028 |
| [042](done/PRD-042-network-connection.md) | Done · An app talks to a server over WebTransport (UDP) or WebSocket | 024, 028 |
| [045](done/PRD-045-avif-exr.md) | Done · AVIF pictures load in native apps, and EXR files load everywhere | 040 |
| [046](done/PRD-046-blood-gpu-library.md) | Rejected · bgpu missed the 5% CPU reduction on the two-thread stress scene | — |
| [047](done/PRD-047-blood-network-backend.md) | Rejected · The network code in Blood saves at most 2.5 MB, and its cryptography has no audit | 042 |
| [048](done/PRD-048-webgl2-fallback.md) | Done · A browser without WebGPU draws the same app with WebGL2 | — |
| [066](done/PRD-066-gltf-loader-gaps.md) | Done · Model files that open in Three.js also open here, with the right pose | — |

PRD-009 (a Rust and Vulkan prototype) was deleted on 2026-12-28. João decided to work on Blood only.

## What “same” means

**v1 ships browser Wasm and native Linux, and the native host also runs on Windows, macOS, Android and the iOS simulator. Developers write only [Anomaly Blood](https://github.com/anomalyco/blood).** No JS, TS, npm, bundler configuration, handwritten HTML or FFI in a game project. A Blood build produces a static site with a packaged browser host. The same app source and public API work on each of them.

Target spelling after PRD-002:

```blood
let scene = three.Scene.new()
let camera = three.PerspectiveCamera.new(75, aspect, 0.1, 1000)
camera.position.z = 5
let cube = three.Mesh.new(three.BoxGeometry.new(1, 1, 1), three.MeshStandardMaterial.new(color: 0x44aa88))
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
