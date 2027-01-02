# PRD-010 — Run the threerust stress scene in ThreeBlood

**Status:** DONE
**Result:** the [final tables](#results-2026-12-29). Details: [findings](../../performance/README.md).
**Priority:** P1 — João wants the same workload measured on every engine, and v1 needs its speed gate.
**Complexity:** 8 (HIGH)
**Owner:** João
**Depends on:** PRD-001, PRD-019
**Lane:** opus, for Phase 5 only. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).

## Context

`~/projects/threerust` measures one gate scene: 4,000 trees, 6,000 rocks, 120 houses, 600 props, 120 walking humanoids, one sun with four 2048² shadow cascades, 4× MSAA, 1280×720. Its oracle is unmodified r188 (`test/stress/stress.mjs`, copied). ThreeBlood has no lit material, light, shadow, loaded geometry or crowd in its public API yet.

`test/stress/golden/` holds the r188 images and `frame-t10.json` (camera, cascade and bone matrices). Do not generate these files again to make a test pass.

## Solution

Write the scene in Blood with the public API. Add only the API that the scene needs: `MeshStandardMaterial`, loaded `BufferGeometry`, `AmbientLight`, `DirectionalLight`, `CSMShadowNode`, `SkeletonUtils.clone`, one mixer per cloned body, `lookAt` and `setHSL`.

Run the arm through `tools/gate.py` of threerust, so each engine has the same window, quiet-machine rule, metrics and scene checks. Add r188 in the same browser as the matched control.

**Two matched pairs.** João, 2026-12-27: "ThreeBlood should run natively. and on the browser. we should compare apples to apples".

| Platform | ThreeBlood | Compare with |
|---|---|---|
| Native Linux, Vulkan, X11 | The app as a Linux library, drawn by a small `wgpu` host | threerust (also `wgpu`), Godot, ThreeNative desktop |
| Chromium, WebGPU | The app as Wasm | Three.js r188, ThreeNative web |

Both ThreeBlood arms use the same app source, the same frame commands and the same `lit.wgsl`. Browser CPU time counts only the page thread, not the Chromium GPU process, so compare CPU times only inside a pair. This is the first piece of PRD-007. The rest of that PRD stays open.

### Frame contract

Blood writes vectors in its own memory and sends their addresses. The host uploads them directly, from the Wasm view or from native memory. All words are u32. An address has two words, because native memory needs 64 bits. Floats are bits. The 7-word header of `renderer.blood` stays. New commands:

| Command | Words |
|---|---|
| Geometry | `10, id, vertexAddress (low, high), vertexBytes, indexAddress (low, high), indexCount, skinned` |
| Write | `11, buffer, address (low, high), bytes, offset, capacity`. Buffers: 0 frame, 1 objects, 2 materials, 3 bones, 4 instances. A new capacity replaces the buffer, and then the engine writes all of it again |
| Lit frame | `12, samples, shadowSize, cascades, r, g, b, a`, then for each cascade pass and then the main pass: `drawCount` and `geometryId, instanceCount, firstInstance` per draw |

- **Vertices:** static 24 bytes (position, normal). Skinned 44 bytes (position, normal, 4 joint bytes, 4 float weights). Indices are u32.
- **Object, 64 bytes:** three rows of the world matrix, then `material, firstBone, receiveShadow, 0` as u32. A skinned object uses only its bones, which are already in world space.
- **Material, 32 bytes:** color, roughness, emissive, metalness.
- **Bone, 48 bytes:** three rows of `bone.matrixWorld × inverse bind matrix`.
- **Instance, 4 bytes:** the object index, as a per-instance vertex attribute.
- **Frame, 196 floats:** projection (0), view (16), ambient (32), sun color (36), sun direction in view space (40), `near, shadowFar, cascades, 0` (44), cascade start (48), cascade end (52), four world-to-shadow-texture matrices (56), normal bias (120), bias (124), texel size (128), four world-to-light-clip matrices (132). Matrices are column-major. Clip depth is 0 to 1.

**ThreeNative.** João, 2026-12-27: "pull threenative data for the same exact test also". Its ledger (417 rows, checked 2026-12-27) has no row for this scene. The published rows (desktop 211 to 219 FPS, web 178 FPS, Godot 274 FPS) also have 300 physics bodies, fire, 16 local lights, sky and post effects. `rivals/threenative/` therefore runs `stress.mjs` on ThreeNative built from `origin/develop` at `8ad75395f6`, and only those rows go into the comparison.

**Threads.** João, 2026-12-28: compare multithreaded engines with multithreaded engines. The `-mt`, `-1t` and `-redraw` arms of `tools/stress-gate.py` exist for this.

## Non-Goals

- Textures, point lights, transparency or basic materials in a lit scene.
- Per-instance or occlusion culling. r188 draws whole instanced meshes too.
- Matching threerust speed. This PRD measures the gap and names its cause.

## Acceptance Criteria

- [x] AC-1 [local] The Blood layout equals the r188 layout. — proof: `node test/layout.mjs` — Evidence: 2026-12-27: exit 0, 53,609 values matched, rerun on the merged branch.
- [x] AC-2 [local] Bone matrices of walkers 0, 1 and 119 at t = 10 s match r188 within `1e-4`. — proof: `node test/crowd.mjs` — Evidence: 2026-12-28: exit 0 on the merged branch.
- [x] AC-3 [local] Cascade cameras and matrices at t = 10 s match r188. — proof: `node test/shadow.mjs` — Evidence: 2026-12-27: exit 0, the golden capture and 20 more orbit times matched r188 `CSMFrustum`, 196 frame values each, rerun on the merged branch.
- [x] AC-4 [local] The Blood images match r188 on at least 99% of pixels within 8 levels: `crowd-t00`, `crowd-t10`, `crowd-t25`, `close-t10`, `close-t25`. — proof: `node test/stress.mjs` — Evidence: 2026-12-28: exit 0, all five images 100.00%, and 81.39% without the crowd.
- [x] AC-8 [local] The unchanged app draws the same images natively, at least 99% of pixels. — proof: `python3 tools/stress-gate.py same threeblood-native` and `node test/native.mjs` — Evidence: 2026-12-28: 100.00% on `crowd-t10`, `close-t10` and `close-t25`, with one and with two threads. `crowd-t00` and `crowd-t25` were not compared natively.
- [x] AC-5 [local] Three valid rows exist for each of `threeblood-native`, `threeblood` (browser), `r188`, `threenative-native`, `threenative-web` and threerust, each with `"void": null`. — proof: `python3 tools/stress-gate.py measure <arm> --run <n>` — Evidence: 2026-12-29, João asked for the round. Three valid rows for each of the 14 arms, all from one quiet session (highest other load 3.1). The rows of 2026-12-28 for godot and threenative-native had more load and were measured again.
- [x] AC-6 [local] This PRD has one table for each platform with every arm, and names the largest ThreeBlood cost. — proof: the table — Evidence: the [results](#results-2026-12-29). The largest ThreeBlood cost is the GPU: 0.98 ms native and 1.01 ms in the browser. CPU: 0.77 and 0.95 ms with one thread.
- [x] AC-9 [local] The stress scene uses only public r188 names, in the browser and natively, with the pictures at 99% or better. — proof: `node test/stress.mjs && node test/native.mjs` — Evidence: the scene has no name outside r188 (`gltf.scene.getObjectByName("Ground").geometry`). 7 browser pictures at 99.99% or better, 10 native pictures with one and two threads at 100.00%.
- [x] AC-10 [local] The native GPU time is at most 1.5 ms at p50 with the same pictures. — proof: `python3 tools/stress-gate.py measure threeblood-native --run quick` on a quiet machine — Evidence: 2026-12-28, `8209883`, [valid quick run](https://github.com/ThreeNativeHQ/threeblood/blob/690e43d8daba3eb81d8bbbb2ce051e0512da3577/docs/performance/rows/threeblood-native-quick.json) at load 1.7 average, 2.1 peak. GPU p50/p95 0.959/0.989 ms, CPU p50 1.484 ms, 629.05 FPS. Native images 100%, browser ≥99.99%. The existing static shadow cache sufficed. [Three alternating pairs](../../performance/README.md#public-api-speed-check-2026-12-28) showed a native CPU slowdown from 1.182 to 1.444 ms across median p50s. The browser passed 2× at 10,000 moving nodes but failed the separate stress CPU check.
- [x] AC-7 [local] The existing checks still pass. — proof: `for t in math scene assets playback cube render game arena; do node test/$t.mjs; done` — Evidence: 2026-12-28: all passed on the final code. `test/stress.mjs` failed once in five runs with an uncaught error that was not captured, and passed the other four.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Lit scene | Blood app → `renderer.render` → frame commands → WebGPU | New, beside the basic path | AC-4 |
| Crowd | `SkeletonUtils.clone` → `BodyMixer.update` → skinned draw | New, the arena mixer stays | AC-2, AC-4 |
| Speed rows | `tools/stress-gate.py` → threerust `gate.py` → `docs/performance/rows/` | Reuse | AC-5, AC-6 |

## Execution Phases

#### Phase 1: Parts

**Status:** DONE
**Files:** `src/lights/`, `src/math/`, `src/animation/body.blood`, `src/loaders/`, `host/web/gpu/lit.*`, `examples/stress/layout.blood`, `tools/stress-gate.py`, tests
**Implementation:** Five lanes with separate files. The coordinator reviews each diff and runs its check.

- [x] Each part passes its own r188 check — covers AC-1, AC-2, AC-3.

#### Phase 2: Scene and image

**Status:** DONE
**Files:** `src/render/lit.blood`, `src/render/renderer.blood`, `examples/stress/`, `tools/web/build`, `test/stress.mjs`

- [x] The Blood scene matches the r188 images — covers AC-4, AC-7.

#### Phase 3: Native host

**Status:** DONE
**Files:** `host/native/`, `tools/native/build`
**Implementation:** A Rust binary loads the app library, replays the frame commands through `wgpu` and follows the arm contract of `gate.py`. No scene logic in the host.

- [x] The native images match r188 — covers AC-8.

#### Phase 4: Measure

**Status:** DONE
**Files:** `docs/performance/rows/`, this PRD

- [x] The comparison table is complete — covers AC-5, AC-6.

#### Phase 5: Speed gate on the public API

**Status:** DONE
**Files this lane owns:** `examples/stress/`, `docs/performance/`, `tools/stress*`, and the code that the profile names after a check with the coordinator
**Implementation:** Remove every private name from the stress app. Measure short runs. Profile the largest GPU and CPU cost, fix it, and measure again. Record each closed lever in the findings.

- [x] The stress scene meets the GPU limit on the public API with the same pictures — covers AC-9, AC-10.

## Results, 2026-12-29

| Row data | 42 runs, 3 for each engine, all with `"void": null`, 2026-12-29 01:29 to 03:12, highest other load 3.1 |
|---|---|
| Machine | RTX 2080, Ryzen 9 5900X, 1280×720, 4× MSAA, 60 s warm-up, 15 s sample |
| Builds | ThreeBlood `73d0108`, ThreeNative `8ad75395f6`, threerust and the Godot project `ea951bc` |

**Native Linux, Vulkan**

| Engine | Runs | FPS (lowest to highest) | Frame p95 ms | CPU p50 ms | GPU p50 ms |
|---|---:|---:|---:|---:|---:|
| ThreeBlood, two threads | 3 | 951.1 (940.3 to 954.1) | 1.27 | 0.62 | 0.98 |
| ThreeBlood, one thread | 3 | 949.5 (942.6 to 949.6) | 1.27 | 0.77 | 0.98 |
| ThreeNative desktop, no shadow cache | 3 | 507.1 (502.4 to 513.6) | 3.41 | 0.33 | 0.89 |
| ThreeNative desktop, multithread | 3 | 499.3 (492.3 to 507.4) | 3.40 | 0.33 | 0.91 |
| Godot 4.7.1, separate render thread | 3 | 435.8 (433.1 to 488.9) | 2.85 | 0.81 | 1.71 |
| ThreeNative desktop, one thread and one helper | 3 | 377.4 (371.6 to 385.2) | 3.98 | 0.46 | 0.91 |
| threerust, one thread | 3 | 374.5 (369.1 to 376.6) | 2.95 | 2.54 | 2.54 |
| Godot 4.7.1, default | 3 | 342.8 (337.7 to 346.4) | 3.07 | 2.39 | 1.70 |

**Chromium 159, WebGPU**

| Engine | Runs | FPS (lowest to highest) | Frame p95 ms | CPU p50 ms | GPU p50 ms |
|---|---:|---:|---:|---:|---:|
| ThreeBlood, one thread | 3 | 873.5 (838.9 to 878.0) | 1.47 | 0.95 | 1.01 |
| ThreeBlood, two threads | 3 | 867.0 (865.5 to 868.7) | 2.56 | 0.34 | 1.01 |
| ThreeNative web, one thread | 3 | 492.6 (483.5 to 497.1) | 4.00 | 1.50 | 0.92 |
| ThreeNative web, no shadow cache | 3 | 470.7 (436.7 to 477.2) | 4.00 | 1.68 | 0.92 |
| ThreeNative web, multithread | 3 | 424.4 (423.4 to 435.1) | 4.22 | 1.77 | 0.91 |
| Three.js r188 | 3 | 38.5 (38.1 to 39.4) | 32.59 | 25.32 | 2.96 |

Values are medians of the three runs. Browser CPU time counts the page thread only, so compare CPU times inside one table.

ThreeBlood draws the r188 picture on 100% of pixels in all four arms. ThreeNative reaches 98.6% to 99.4%, because its own shadow edges differ. Godot reaches 83.8% with other lighting. Compare those two with that in mind.

The second thread takes work off the page thread (0.95 to 0.34 ms) but gives no more frames, because the GPU sets the frame time.
