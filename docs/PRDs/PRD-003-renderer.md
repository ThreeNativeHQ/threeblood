# PRD-003 — Render the arena with WebGPU

**Status:** NOT STARTED  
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

- [ ] AC-1 [local] A clean Blood app displays a rotating cube on the target WebGPU browser. — proof: `node test/cube.mjs` — Evidence: pending.
- [ ] AC-2 [local] Image and callback traces match on overlapping meshes across two passes. — proof: `node test/render.mjs` — Evidence: pending.
- [ ] AC-3 [local] Verify the bridge budget during WebGPU submission. — proof: `node test/render-speed.mjs` — Evidence: pending.
- [ ] AC-4 [local] Two timed captures and a resized frame match r188. — proof: `node test/cube.mjs` — Evidence: pending.
- [ ] AC-5 [local] After 100 load/dispose cycles live host resources return to the warmed baseline. — proof: `node test/render.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| First frame | Blood renderer.render → WebGPU canvas | examples/cube/ | AC-1, AC-4 |
| Render correctness | Blood multipass scene → GPU resources | src/render/lists.blood | AC-2, AC-5 |
| Frame cost | browser tick → final submission | bench/render.blood | AC-3 |

## Execution Phases

#### Phase 1: First frame

**Status:** NOT STARTED  
**Files:** examples/cube/, src/render/, host/web/gpu/, test/cube.mjs  
**Implementation:** Build the README scene with WebGPURenderer, PerspectiveCamera, BoxGeometry and MeshBasicMaterial. Await initialization before rendering. Reject missing WebGPU, null adapters or failed device requests with a clear unsupported-device message. Test that failure submits no draws and requests no alternate context. Supply canvas, resize and setAnimationLoop internally. Implement clear, depth, indexed buffers and color output.

- [ ] First frame passes through Blood renderer.render → WebGPU canvas — proof: `node test/cube.mjs` — covers AC-1, AC-4.

#### Phase 2: Render correctness

**Status:** NOT STARTED  
**Files:** src/render/lists.blood, src/materials/, src/textures/, test/render.mjs  
**Implementation:** Exercise opaque, transparent, clipped and instanced geometry, lighting, shadows, render targets, shader errors, callback mutations and device loss. Validate resource lifetimes across repeated disposal.

- [ ] Render correctness passes through Blood multipass scene → GPU resources — proof: `node test/render.mjs` — covers AC-2, AC-5.

#### Phase 3: Frame cost

**Status:** NOT STARTED  
**Files:** bench/render.blood, test/render-speed.mjs  
**Implementation:** A second pass adds no bridge calls. Static geometry incurs zero repeat uploads. Report comparative speed targets as diagnostics. Time the complete CPU route through host replay. Compare identical InstancedMesh workloads, separate meshes, a small cube and a fill-bound scene. Track actual draws, upload bytes, cache misses and crossing counts.

- [ ] Frame cost passes through browser tick → final submission — proof: `node test/render-speed.mjs` — covers AC-3.
