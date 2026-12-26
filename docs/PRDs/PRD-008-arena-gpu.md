# PRD-008 — Measure shared GPU skinning in the Blood arena

**Status:** NOT STARTED
**Priority:** P2 — The arena repeats vertex work, but its cost has not been isolated.
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-001

## Context

Should the arena animate each vertex once per frame and reuse its position for shadows and color? In [court.wgsl](../../host/web/arena/court.wgsl), both `castRig` and `knight` call `skin`. The [host](../../host/web/arena/main.js) already draws all nine actors in one indexed draw per pass. A compute pass could save arithmetic but add more memory traffic than it saves. The [box benchmark](PRD-003-renderer.md#instanced-boxes) exercises neither bones nor shadows.

This experiment uses the working [004](PRD-004-content.md) arena fixture. It can run before 004 closes and adds no release requirement. Retain the current renderer if the benefit is unclear.

## Solution

Blood keeps animation, gameplay, joint matrices and picking. The SDK dispatches a built-in WGSL compute shader after the existing frame upload. Store world positions and normals in one reusable GPU buffer. Both vertex entry points consume the same frame's result. Keep one Wasm call, zero callbacks into the host and one queue submission. Application authors write only Blood.

## Non-Goals

- Language migration, CUDA, native hosts, a public shader API or a new renderer.
- GPU scene traversal, culling and indirect draws. These would change more than one variable.
- Closing the CPU transform target in [002](PRD-002-scene.md) or claiming 120 FPS from GPU timings.

## Acceptance Criteria

Commands with `PROFILE` or `SKINNING` are proposed test modes. Record results here during execution.

- [ ] AC-1 [local] The seeded 1080p fight reports CPU through submission, GPU shadow, color and total times, draw counts, upload bytes and peak buffer bytes on hardware WebGPU. Record device, driver, browser and build. — proof: `PROFILE=1 node test/arena.mjs` — Evidence: pending.
- [ ] AC-2 [local] Both paths match gameplay, poses, picks, silhouettes and moving shadows. At least 99.9% of pixels differ by at most two levels per channel at spawn, attack, death and restart. No stale actors, validation errors or leaked buffers. — proof: `SKINNING=compare node test/arena.mjs && node test/playback.mjs` — Evidence: pending.
- [ ] AC-3 [local] Record paired results and apply the decision rule below. The selected production build passes the ordinary arena replay without benchmark switches. — proof: `PROFILE=1 SKINNING=compare node test/arena.mjs && node test/arena.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Frame timing | Blood frame → host encoder → GPU timestamps | Test instrumentation | AC-1 |
| Shared poses | Blood bones → compute → shadow and color passes | Candidate only | AC-2 |
| Default build | SDK web build → scripted fight | Keep one implementation | AC-3 |

## Execution Phases

#### Phase 1: Profile the current arena

**Status:** NOT STARTED
**Files:** test/arena.mjs, host/web/arena/main.js
**Implementation:** Reuse the scripted inputs and fixed steps. Collect timestamp queries asynchronously outside the measured loop. Time the complete GPU frame as well as each pass. If timestamps are unavailable, record the missing capability and defer the comparison to a supporting adapter. Queue waits cannot isolate shader time.

- [ ] Capture the baseline with repeatable frame IDs and verify profiling leaves outcomes unchanged — proof: `PROFILE=1 node test/arena.mjs` — covers AC-1.

#### Phase 2: Share animated vertices across passes

**Status:** NOT STARTED
**Files:** host/web/arena/court.wgsl, host/web/arena/main.js, test/arena.mjs
**Implementation:** Reuse the rig inputs and skin math. Index output by actor and source vertex, guard excess invocations and preserve dead actor clipping. Bind the buffer for writing only during compute. Validate size against device limits, reuse across frames and release on teardown. Keep the same UVs, indices, shadow map, lighting and camera. Verify one dispatch feeds both draws. Force stale output in a test build to confirm the moving pose comparison detects it. Inspect captures outside timed frames.

- [ ] Compare both paths during combat, defeat and both restarts — proof: `SKINNING=compare node test/arena.mjs && node test/playback.mjs` — covers AC-2.

#### Phase 3: Decide whether to keep compute

**Status:** NOT STARTED
**Files:** test/arena.mjs, host/web/arena/main.js, host/web/arena/court.wgsl, this PRD
**Implementation:** Apply the [measurement rules](README.md) to current versus candidate on the same adapter. Alternate seven pairs, warm 120 frames and measure 600 per arm. Include compute and buffer costs. Report raw pairs, median paired ratios and p95 tails. Repeat if winners change. Keep captures and diagnostic readbacks out of timing.

Proposed adoption rule for this experiment only: require AC-2, at least 10% lower median paired total GPU p50 time, and no more than 5% regression in CPU or GPU p95. Require unchanged bridge calls and upload bytes, no per-frame buffer allocation and no measurable regression in frame completion. If a repeat disagrees, retain the original. Remove the losing path and test switches after recording both results. A separate matched r188 arena replay on a 120 Hz or faster display remains required for 004.

- [ ] Record the decision and verify the selected build — proof: `node test/arena.mjs` — covers AC-3.
