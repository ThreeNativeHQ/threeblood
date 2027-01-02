# PRD-003 — WebGPURenderer on handles, nodes and the executor

**Status:** DONE
**Priority:** P1 — Materials, lights, effects and helpers all wait for this renderer.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-002, PRD-005, PRD-012
**Lane:** opus. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-003.md)

## Context

Use the r188 WebGPURenderer as the reference for matrix updates, scene callbacks and draw order. Moving callbacks across passes can change visible results.

Two hand-made paths draw today: `lists.blood` for basic boxes and `lit.blood` for the stress scene. Each has its own host code and shader file.

## Solution

Record ordered passes in Blood, capturing state at each draw. Cull by layer and frustum, preserve transparent order and batch compatible instances only when callbacks and render statistics stay correct. Cache pipelines and resources by stable identity and version. Keep browser handles in the host.

One path replaces both:

1. **Draw list.** Read visibility, layers, world matrices and bounds from the store columns. Cull and sort in linear passes with reused memory.
2. **Batches.** Put meshes with the same geometry and material in one instanced draw when no callback or per-object state forbids it. `renderer.info` still counts as r188 does.
3. **Shaders.** Build each material graph with PRD-005 and draw it with PRD-012. Keep `lit.wgsl` only until the generated standard shader has the same pictures and at most 5% more GPU time. Then delete `lit.*`, `replay.js` and `frame.rs`.
4. **Retained uploads.** Upload only changed object rows, attributes and uniforms. A frame in which nothing changed uploads the camera only.
5. **Pass function.** Give the lights, effects and environment lanes one internal call: draw this list with this camera, target and override material.

Apply the [r188 compatibility and measurement rules](../README.md).

## Non-Goals

- Material maps and other materials (PRD-018), light types and shadows (PRD-019), effects (PRD-020).

## Acceptance Criteria

- [x] AC-1 [local] A clean Blood app displays a rotating cube on the target WebGPU browser. — proof: `node test/cube.mjs` — Evidence: Clean build on Chromium 161 NVIDIA Turing hardware, 600 frames, 600 calls, zero imports and no memory growth.
- [x] AC-2 [local] Image and callback traces match on overlapping meshes across two passes. — proof: `node test/render.mjs` — Evidence: Canvas scene callbacks ran before, after, before, after. Changing visibility and camera projection in the second pass matched three r188 captures with zero differing pixels.
- [x] AC-3 [local] Verify the bridge budget during WebGPU submission. — proof: `node test/render-speed.mjs` — Evidence: Two passes over 600 warmed frames on NVIDIA Turing produced 600 host calls, zero imports, 1200 draws, 96000 bytes of matrix and color uploads, zero new buffers and no Wasm growth.
- [x] AC-4 [local] Two timed captures and a resized frame match r188. — proof: `node test/cube.mjs` — Evidence: Zero differing pixels for 1s and 2.6s at 800x600 then 500x700, including the overlapping boxes control.
- [x] AC-5 [local] After 100 load/dispose cycles live host resources return to the warmed baseline. — proof: `node test/render.mjs` — Evidence: All 100 two-pass app lifetimes released the depth texture, draw storage, vertex and index buffers. No WebGPU validation errors.
- [x] AC-6 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 003 && for t in renderer compute queries keep; do node test/$t.mjs; done` — Evidence: 2026-12-28: the list is empty. `renderer` compares 36 cases with r188: 146,240 pixels with at most 1 step of difference in a channel, and 1,923 values. `keep` checks the kept picture on the native host. `compute` compares 7 cases after 100 dispatches. `queries` compares the occlusion answers, the GPU time of one dispatch (0.014 ms, r188 0.015 ms) and the error callback. The reasons are in `api/r188/checked/003.txt`.
- [x] AC-7 [local] The cube, the overlap scene, the instanced grid and the stress scene draw through the one path with the pictures of today, in the browser and natively, and the old path is gone. — proof: `for t in cube render instances stress native; do node test/$t.mjs; done` — Evidence: 2026-12-28: `cube`, `render`, `instances`, `stress` and `native` exit 0. The cube, overlap, transparent and manual scenes and both grids have zero pixels that differ from r188. The stress scene has 100% of the pixels of its golden pictures, in the browser and natively with 1 and 2 threads. `lists`, `lit`, `replay.js`, `lit.js`, `lit.wgsl`, `frame.rs` and `basic.rs` are deleted.
- [x] AC-8 [local] A static frame uploads only the camera bytes. 1% moving objects upload at most 2% of the object bytes. — proof: `node test/render-speed.mjs` — Evidence: 2026-12-28, 10,000 meshes with 800,000 object bytes: a still frame uploads 0 bytes, a moved camera 4 bytes, 1% moving meshes 7,040 bytes (0.88%).
- [x] AC-9 [local] CPU time for 10,000 separate meshes is at least 2 times better than r188 at p50, and the stress scene is not slower than on `main` before this PRD. — proof: `BENCH=1 node test/render-speed.mjs` — Evidence: 2026-12-28, medians of 7 alternate pairs with a machine load of about 8: r188 CPU time divided by Blood CPU time is 32.71 (still), 31.00 (camera moves), 30.64 (1% moves) and 26.46 (all move, 54.915 ms and 2.055 ms). Stress scene before and now: CPU 1.650 and 1.355 ms, GPU 1.848 and 1.784 ms.
- [x] AC-10 [local] `dispose()` of a drawn mesh, instanced mesh or geometry frees its GPU buffers after the last frame that draws them. After 100 create, draw and dispose cycles in one app the count of live GPU objects is the same as after the first cycle, in the browser and natively. — proof: `node test/render.mjs` — Evidence: 2026-12-28: `render` exit 0, the count after 100 cycles is the count after the first cycle in both hosts. Moved here from the review of PRD-002, because `replay.js` and `basic.rs` keep each batch until the app stops and this PRD deletes them.
- [x] AC-11 [local] A skinned mesh is culled with the pose of its bones, not with its rest pose. — proof: `node test/skinned.mjs` — Evidence: 2026-12-28: the mesh draws in the shadow pass and the main pass when only its node is away, and in neither when its bones are away.

## Decisions

- 2026-12-28 (coordinator): **`geometry.dispose()` frees the geometry, and a mesh that still has it stops with `use_after_free` at its next draw.** This differs from r188, where the garbage collector keeps the CPU data and the next draw uploads it again. Blood has no garbage collector: a mesh in the scene, a variable of the app or a closure can hold the handle, and nothing tells the engine when the last one is gone. The usual r188 cleanup (`scene.remove(mesh)`, `geometry.dispose()`) must free the CPU data, or a game that streams geometry grows without a limit. The rule is the same as for scene objects (PRD-002) and curves (PRD-013). PRD-014 owns it. The draws of the frame that disposes the geometry finish with its buffers.
- 2026-12-28 (coordinator): **What a render callback can change.** All callbacks of a render call run before its passes, in the draw order of r188. A callback changes its own draw through the material of its mesh, and it changes each later draw through `scene.overrideMaterial`. Meshes without a callback that share a material draw with its last value of the call. r188 compares a shared material once in each render call, so a value that a callback changes there does not show in every mesh either. A frame without callbacks keeps the draw order by batch.
- 2026-12-28 (coordinator): PRD-003 lands in two parts, because five PRDs wait for the draw path and not for the last API members. Part a is the draw path: AC-1 to AC-5 and AC-7 to AC-11. Part b is AC-6, the remaining members of the work list, in PR #18.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| First frame | Blood renderer.render → WebGPU canvas | examples/cube/ | AC-1, AC-4 |
| Render correctness | Blood multipass scene → GPU resources | src/render/draw.blood | AC-2, AC-5 |
| Frame cost | browser tick → final submission | test/render-speed.mjs | AC-3, AC-8, AC-9 |
| One render path | Material graph → executor | Replaces `lists`, `lit` and both host replays | AC-7 |

## Execution Phases

#### Phase 1: First frame

**Status:** DONE
**Files:** examples/cube/, src/render/, host/web/gpu/, test/cube.mjs
**Implementation:** Build the README scene with WebGPURenderer, PerspectiveCamera, BoxGeometry and MeshBasicMaterial. Await initialization before rendering. Reject missing WebGPU, null adapters or failed device requests with a clear unsupported-device message. Test that failure submits no draws and requests no alternate context. Supply canvas, resize and setAnimationLoop internally. Implement clear, depth, indexed buffers and color output.

- [x] First frame passes through Blood renderer.render → WebGPU canvas — proof: `node test/cube.mjs` — covers AC-1, AC-4.

#### Phase 2: One render path

**Status:** DONE
**Files this lane owns:** `src/render/`, `src/materials/material.blood` (PRD-018 takes it over), `host/web/gpu/`, `host/native/src/exec.rs`, `host/native/src/frame.rs`, `host/native/src/main.rs`, `test/cube.mjs`, `test/render.mjs`, `test/instances.mjs`, `test/stress.mjs`, `test/native.mjs`
**Implementation:** Draw list, batches and generated shaders. Per-mesh callbacks, clipping groups, render bundles, `compile` and device loss follow r188.

- [x] All present scenes draw through the one path with the same pictures — proof: `node test/render.mjs && node test/stress.mjs && node test/native.mjs` — covers AC-2, AC-5, AC-6, AC-7.

#### Phase 3: Frame cost

**Status:** DONE
**Files:** `test/render-speed.mjs`
**Implementation:** Retained uploads. Compare identical `InstancedMesh` work, separate meshes, a small cube and a fill-bound scene. Count draws, upload bytes, cache misses and host calls.

- [x] Frame cost meets the limits — proof: `node test/render-speed.mjs` — covers AC-3, AC-8, AC-9.

`node test/cube.mjs` passed on Chromium 161 with hardware WebGPU. Missing GPU, null adapter and rejected device requests each produced a visible error and zero draws. Cube GPU uploads were 80 bytes per measured frame. The probe now retains an Object3D with a child across frames. It needs four startup allocations including the two original protocol buffers, with zero additional allocations during the 600-frame tests. Verified with `node test/boundary.mjs` and `node test/consumer.mjs`. The PRD-002 speed gate is still open.

General lights are PRD-019 and render targets are PRD-020.

### Instanced boxes

`node test/instances.mjs` checks a 32×32 grid and a 100×100 grid using `InstancedMesh.new`, `setMatrixAt` and `instanceMatrix.needsUpdate`. Both engines issued one indexed draw, one render pass and one submission per inspected frame. Two 1080p samples per size matched exactly. The largest instance matrix discrepancy was 5.56e-17 or less. Both uploaded 64 bytes per instance. Blood also uploaded 80 bytes per batch.

Default r188 performs a separate color conversion pass. Both engines use LinearSRGBColorSpace, the same two hex colors and opaque draws with blending disabled. Discard earlier timings from unequal passes. This fixture covers opaque boxes with one SDK renderer per scene. Multiple renderers sharing a mesh, matrix buffer replacement, instance colors and disposal of individual meshes remain unverified. `node test/render.mjs`, `node test/cube.mjs` and `node test/arena.mjs` passed after the command format change.

#### Matched timings on 2026-12-26

Run `BENCH=1 node test/instances.mjs` on hardware WebGPU. These runs used the SDK web build, Blood 0.0.23, Clang/LLD 23.1.7, Node 20.19.6, Chromium 161.0.8219.4, Ryzen 9 5900X and GeForce RTX 2080 driver 620.85.02. Each page rendered 1920×1080 at DPR 1 with the same perspective camera and deterministic grid. Both updated every matrix every frame with frustum culling disabled.

Each series alternated which engine went first across seven pairs. Each measurement used 120 warmup frames and 600 samples. CPU includes transforms through queue submission. Completion includes waiting for the queue after each frame. A second loop drained every 12 frames to measure throughput with overlap. Ratios below are medians of paired r188 time divided by Blood time. Values above 1 favor Blood.

| Series | Boxes | CPU p50 | CPU p95 | Completion p50 | Completion p95 | Pipelined mean |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 1024 | 1.182 | 1.094 | 0.487 | 0.915 | 1.007 |
| 1 | 10000 | 1.491 | 1.442 | 1.047 | 1.022 | 1.105 |
| 2 | 1024 | 1.105 | 1.067 | 0.958 | 0.997 | 1.010 |
| 2 | 10000 | 1.113 | 1.120 | 0.987 | 0.979 | 1.032 |

Another browser used the GPU during both series. Queue results changed across pairs, prompting the repeat. Treat these numbers as diagnostics. They do not measure GPU timestamps, presented FPS, startup or peak memory. A separate run lost its device and is excluded. The 1.5× CPU stretch target was not established consistently. Bulk copying matrices into the frame reduced the isolated 10,000-instance Wasm preparation median from 0.385 to 0.165 ms across eight trials. That microbenchmark excludes host replay.

<details>
<summary>Paired measurements in milliseconds</summary>

Each group lists CPU p50 and p95, completion p50, p95 and mean, then pipelined mean. Even pairs ran r188 first.

```text
run boxes pair  r188                                Blood
1  1024 0  0.165 0.390 1.355 4.295 1.760 0.508   0.100 0.240 1.235 4.125 1.764 0.598
1  1024 1  0.115 0.225 1.175 3.725 1.617 0.507   0.100 0.220 2.415 5.515 2.818 0.538
1  1024 2  0.130 0.285 1.595 4.595 2.342 0.575   0.110 0.280 3.320 5.020 3.144 0.571
1  1024 3  0.110 0.180 1.240 4.870 2.063 0.618   0.095 0.185 3.220 4.905 3.251 0.552
1  1024 4  0.125 0.245 1.515 4.810 2.266 0.688   0.085 0.135 3.150 7.010 3.167 0.623
1  1024 5  0.110 0.195 1.970 5.330 2.506 0.689   0.085 0.120 1.225 4.475 1.969 0.621
1  1024 6  0.105 0.175 1.865 4.490 2.491 0.723   0.090 0.160 1.425 5.115 2.288 0.871
1 10000 0  0.760 1.300 4.110 5.790 4.017 0.895   0.455 0.790 3.635 5.650 3.413 0.846
1 10000 1  0.695 0.945 3.960 5.295 3.957 0.871   0.445 0.650 3.605 5.815 3.418 0.916
1 10000 2  0.820 1.375 4.350 6.295 4.327 1.029   0.660 1.225 4.155 6.275 4.109 0.914
1 10000 3  0.855 1.500 3.930 6.460 3.918 1.008   0.555 1.040 3.875 5.740 3.688 0.793
1 10000 4  0.820 1.385 3.915 6.200 3.756 0.938   0.550 0.995 3.950 6.005 3.817 0.902
1 10000 5  0.765 1.395 3.980 6.260 3.769 0.984   0.520 0.920 4.110 6.125 4.203 0.891
1 10000 6  0.825 1.350 4.060 5.660 3.801 0.991   0.615 1.285 3.660 6.005 3.609 0.821
2  1024 0  0.155 0.290 1.885 5.010 2.552 0.613   0.100 0.180 1.555 4.445 2.240 0.697
2  1024 1  0.110 0.190 1.720 4.525 2.398 0.643   0.110 0.210 1.890 5.130 2.542 0.676
2  1024 2  0.125 0.270 2.005 4.810 2.534 0.711   0.120 0.235 2.500 5.210 2.726 0.656
2  1024 3  0.105 0.175 1.775 4.590 2.392 0.620   0.095 0.165 3.025 4.735 2.597 0.614
2  1024 4  0.105 0.180 1.720 4.700 2.421 0.625   0.095 0.165 1.495 4.715 2.245 0.584
2  1024 5  0.105 0.160 3.410 5.205 3.123 0.729   0.095 0.150 3.290 5.005 2.904 0.751
2  1024 6  0.110 0.195 3.400 5.385 3.111 0.752   0.105 0.195 3.550 5.355 3.523 0.602
2 10000 0  0.510 0.720 3.715 5.465 3.535 0.738   0.450 0.710 3.765 5.345 3.664 0.716
2 10000 1  0.615 1.055 4.025 5.935 3.910 0.945   0.440 0.610 3.675 5.320 3.543 0.749
2 10000 2  0.540 0.920 3.945 5.405 3.769 0.815   0.485 0.765 3.885 5.545 3.659 0.790
2 10000 3  0.490 0.765 3.605 5.225 3.255 0.848   0.440 0.675 3.630 5.180 3.292 0.689
2 10000 4  0.515 0.840 3.860 5.195 3.639 0.857   0.570 0.920 4.060 5.780 3.898 0.842
2 10000 5  0.490 0.885 3.555 5.410 3.159 0.734   0.455 0.790 3.875 5.525 3.716 0.748
2 10000 6  0.500 0.835 3.580 5.335 3.155 0.813   0.540 0.985 3.805 5.525 3.581 0.742
```
</details>

### Transparent surfaces and frustum checks

`node test/render.mjs` verified that half-alpha linear gray reads back within two levels of sRGB 137 and alpha 128. The renderer reuses a Blood draw list, checks non-instanced boxes against six clip planes, sorts transparent surfaces back to front and blends in linear space. The fixture submits a near box before a farther one and a fourth box outside the frustum. `node test/render.mjs` verified three draws per frame and no channel difference greater than one across three captures. This covers default depth writes and front faces. The fixture also places two instances outside opposite sides of the frustum. Blood tests individual instances until one is visible and skips the whole batch if none are visible. This differs from an aggregate bounding sphere. Intersecting transparent triangles remain outside this test. `node test/cube.mjs` also verified a visible error and no further drawing after a shader error and device destruction.

## Part b: the API members

Files: `src/render/renderer.blood`, `src/render/compute.blood`, `src/render/queries.blood`, `src/objects/groups.blood`, `test/renderer.mjs`, `test/compute.mjs`, `test/queries.mjs`, `api/r188/checked/003.txt`.

| Capability | Consumer path | Evidence |
|---|---|---|
| Canvas state, clear, sort, info, compile | Blood renderer members → frame of the host | `test/renderer.mjs`, cases 0 to 17, 26 and 28 to 35, and `test/keep.mjs` |
| Clipping groups and bundles | `three.ClippingGroup.new()` in a scene → planes in the generated shader | `test/renderer.mjs`, cases 18 to 25 and 27 |
| Compute, storage attributes, readback | `renderer.compute(node)` → compute pass → `ReadbackBuffer.buffer` | `test/compute.mjs` |
| Occlusion, GPU timer, error callbacks | query sets in `exec.js` and `exec.rs` → `isOccluded`, `GPUTimer.result` | `test/queries.mjs`, `cargo test` |

Decisions of 2026-12-28:

1. A member that needs a type or a pass of a later PRD moves to that PRD (`MOVED` and `OWNERS` in `tools/api-status.mjs`). BatchedMesh goes to 014. Storage textures, texture copies and `hasFeature` go to 015. `logarithmicDepthBuffer`, `highPrecision` and `contextNode` go to 018. `Lighting` goes to 019. Render targets, MRT, tone mapping, dithering, `BlendMode` and `CubeRenderTarget` go to 020. The PMREM and background blur generators go to 022.
2. Where r188 returns a promise, the Blood call returns nothing and the result is `.Some` in a later frame. This applies to `getArrayBufferAsync` and `GPUTimer.end`.
3. The clip planes stay in world space, and their counts are 4 bits each in the pipeline key. A mesh takes at most 15 planes of each kind.
4. A `BundleGroup` draws as a group with live children, because the renderer already batches all meshes.
5. A mesh with `occlusionTest` draws alone. A scene without such a mesh, or an app without a running timer, sends no query.
6. `compile()` runs the callbacks of the meshes in the order of the scene, as r188 does, and prepares the materials that they select. `samples` of 4 or more use 4 GPU samples, and all others use 1.
7. The query commands have the codes 66 to 68. Audio has 40 to 64, and the asset requests have 65.
8. The color of the canvas stays in a texture, and one copy for each frame puts it on the canvas. A canvas has a new texture in each frame, so without this a render with `autoClearColor = false` loses the picture. The copy takes 0.033 to 0.036 ms of GPU time at 1920×1080 on the RTX 2080 (p50 of three runs with 120 samples). With 4 samples the color texture resolves to the canvas, and there is no copy.
9. Each renderer owns its compute kernels, storage buffers and queries. The geometries, materials and pipelines stay shared, because the GPU does not write to them: after a `dispose()` the other renderers make them again at their next draw.
10. `isOccluded()` answers for one view: the renderer, its camera and the depth of nested render calls. So a mesh that one view covers stays visible in another view.
11. The error and sort callbacks are in a record of their own. Blood 0.0.23 refuses to put a moved field back in a struct that also holds an `Option<fn>`.

Open, for PRD-020: a transparent mesh on a canvas with a clear alpha below 1 differs from r188. The output pass of r188 removes the alpha premultiplication, encodes to sRGB and premultiplies again (`RenderOutputNode`). Blood draws to the sRGB view of the canvas, which encodes the premultiplied color. Part b has no output pass, so the output pass of PRD-020 has to do this step.
