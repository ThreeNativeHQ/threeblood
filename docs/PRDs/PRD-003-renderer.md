# PRD-003 — Render the arena with WebGPU

**Status:** IN PROGRESS
**Priority:** P1 — A visible frame must prove the performance model.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-002

## Context

Use the r188 WebGPURenderer as the reference for matrix updates, scene callbacks and draw order. Moving callbacks across passes can change visible results.

## Solution

Record ordered passes in Blood, capturing state at each draw. Cull by layer and frustum, preserve transparent order and batch compatible instances only when callbacks and render statistics stay correct. Cache pipelines and resources by stable identity and version. Keep browser handles in the host.

Apply the [r188 compatibility and measurement rules](README.md).

## Non-Goals

- Custom node graphs and TSL belong to PRD-005.

## Acceptance Criteria

- [x] AC-1 [local] A clean Blood app displays a rotating cube on the target WebGPU browser. — proof: `node test/cube.mjs` — Evidence: Clean build on Chromium 161 NVIDIA Turing hardware, 600 frames, 600 calls, zero imports and no memory growth.
- [x] AC-2 [local] Image and callback traces match on overlapping meshes across two passes. — proof: `node test/render.mjs` — Evidence: Canvas scene callbacks ran before, after, before, after. Changing visibility and camera projection in the second pass matched three r188 captures with zero differing pixels.
- [x] AC-3 [local] Verify the bridge budget during WebGPU submission. — proof: `node test/render-speed.mjs` — Evidence: Two passes over 600 warmed frames on NVIDIA Turing produced 600 host calls, zero imports, 1200 draws, 96000 bytes of matrix and color uploads, zero new buffers and no Wasm growth.
- [x] AC-4 [local] Two timed captures and a resized frame match r188. — proof: `node test/cube.mjs` — Evidence: Zero differing pixels for 1s and 2.6s at 800x600 then 500x700, including the overlapping boxes control.
- [x] AC-5 [local] After 100 load/dispose cycles live host resources return to the warmed baseline. — proof: `node test/render.mjs` — Evidence: All 100 two-pass app lifetimes released the depth texture, draw storage, vertex and index buffers. No WebGPU validation errors.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| First frame | Blood renderer.render → WebGPU canvas | examples/cube/ | AC-1, AC-4 |
| Render correctness | Blood multipass scene → GPU resources | src/render/lists.blood | AC-2, AC-5 |
| Frame cost | browser tick → final submission | bench/render.blood | AC-3 |

## Execution Phases

#### Phase 1: First frame

**Status:** DONE
**Files:** examples/cube/, src/render/, host/web/gpu/, test/cube.mjs
**Implementation:** Build the README scene with WebGPURenderer, PerspectiveCamera, BoxGeometry and MeshBasicMaterial. Await initialization before rendering. Reject missing WebGPU, null adapters or failed device requests with a clear unsupported-device message. Test that failure submits no draws and requests no alternate context. Supply canvas, resize and setAnimationLoop internally. Implement clear, depth, indexed buffers and color output.

- [x] First frame passes through Blood renderer.render → WebGPU canvas — proof: `node test/cube.mjs` — covers AC-1, AC-4.

#### Phase 2: Render correctness

**Status:** IN PROGRESS
**Files:** src/render/lists.blood, src/materials/, src/textures/, test/render.mjs
**Implementation:** Exercise opaque, transparent, clipped and instanced geometry, lighting, shadows, render targets, shader errors, callback mutations and device loss. Validate resource lifetimes across repeated disposal.

- [ ] Render correctness passes through Blood multipass scene → GPU resources — proof: `node test/render.mjs` — covers AC-2, AC-5.

#### Phase 3: Frame cost

**Status:** IN PROGRESS
**Files:** bench/render.blood, test/render-speed.mjs
**Implementation:** A second pass adds no bridge calls. Static geometry incurs zero repeat uploads. Report comparative speed targets as diagnostics. Time the complete CPU route through host replay. Compare identical InstancedMesh workloads, separate meshes, a small cube and a fill-bound scene. Track actual draws, upload bytes, cache misses and crossing counts.

- [ ] Frame cost passes through browser tick → final submission — proof: `node test/render-speed.mjs` — covers AC-3.

`node test/cube.mjs` passed on Chromium 161 with hardware WebGPU. Missing GPU, null adapter and rejected device requests each produced a visible error and zero draws. Cube GPU uploads were 80 bytes per measured frame. The probe now retains an Object3D with a child across frames. It needs four startup allocations including the two original protocol buffers, with zero additional allocations during the 600-frame tests. Verified with `node test/boundary.mjs` and `node test/consumer.mjs`. The PRD-002 speed gate is still open.

Scene hooks currently receive renderer, scene and camera. The canvas-only path omits the null render target. Per-mesh callbacks, general lights, clipping, render targets, and the comparative CPU and GPU controls remain open. Keep the phase checks open until these cases and the PRD-002 dependency are verified.

### Instanced boxes

`node test/instances.mjs` checks a 32×32 grid and a 100×100 grid using `InstancedMesh.new`, `setMatrixAt` and `instanceMatrix.needsUpdate`. Both engines issued one indexed draw, one render pass and one submission per inspected frame. Two 1080p samples per size matched exactly. The largest instance matrix discrepancy was 5.56e-17 or less. Both uploaded 64 bytes per instance. Blood also uploaded 80 bytes per batch.

Default r188 performs a separate color conversion pass. The matched test writes fixed display colors directly through the linear canvas path on r188 and uses Blood's sRGB texture view. Discard earlier timings from unequal passes. This fixture covers opaque boxes with one SDK renderer per scene. Multiple renderers sharing a mesh, matrix buffer replacement, instance colors and disposal of individual meshes remain unverified. `node test/render.mjs`, `node test/cube.mjs` and `node test/arena.mjs` passed after the command format change.

### Transparent surfaces and frustum checks

The renderer reuses a Blood draw list, checks non-instanced boxes against six clip planes, sorts transparent surfaces back to front and blends in linear space. The fixture submits a near box before a farther one and a fourth box outside the frustum. `node test/render.mjs` verified three draws per frame and no channel difference greater than one across three captures. This covers default depth writes and front faces. Culling aggregate instance bounds and intersecting transparent triangles are outside this test. `node test/cube.mjs` also verified a visible error and no further drawing after a shader error and device destruction.
