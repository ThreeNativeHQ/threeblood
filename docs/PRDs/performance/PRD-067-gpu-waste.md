# PRD-067 — GPU work that Three.js does not do

**Status:** IN PROGRESS
**Priority:** P1 — open boxes: an override material draws objects at the wrong place, and noise shaders need up to 53% more GPU time than in r188.
**Complexity:** 5 (MEDIUM)
**Owner:** João
**Depends on:** None

## Context

A profile of all 143 official examples counted the GPU calls and the GPU time of each pass in both engines. The sum is equal (62.96 ms here, 63.27 ms in r188), but 24 examples are slower here. This plan repairs the causes that have a proof.

## Non-Goals

- Shader functions in place of inline code. Measure the gain first.
- New features. PRD-058 to PRD-065 hold the gaps of the API.

## Acceptance Criteria

- [x] AC-1 [local]: The MaterialX noise functions select without a branch, as r188 does with `uniformFlow()`. proof: `test/gpu-profile.mjs`, nine examples, three alternating pairs — GPU time: sea 1285 to 1104 µs, portal 1747 to 1652, terrain 1132 to 1086, particles 3121 to 3020, clustered city 1691 to 1658. The other four are equal.
- [ ] AC-2 [local]: A Gaussian blur with the direction 1 merges two samples into one. proof: `test/gpu-profile.mjs` with `ONLY=mrt_mask`, three pairs — Evidence: pending.
- [ ] AC-3 [local]: An override material takes the position node, the alpha test, and the alpha and displacement maps of the material below it. proof: `node test/renderer.mjs`, cases 92 to 95. They must fail on `main` — Evidence: pending.
- [ ] AC-4 [local]: A change of the pipeline does not send the same bind groups again. proof: `test/gpu-profile.mjs` with `ONLY=bloom_selective` counts the calls — Evidence: pending.
- [ ] AC-5 [local]: No stress row is slower, in the browser and in the native host. proof: the three-arm stress comparison with a second copy of `main` — Evidence: pending.

## Execution Phases

#### Phase 1: Shaders and commands
**Status:** IN PROGRESS
**Files:** `src/nodes/library/math/noise.blood`, `src/post/blur.blood`, `src/render/cache.blood`, `src/render/draw.blood`, `src/render/renderer.blood`, `src/materials/material.blood`, `test/renderer.mjs`, `test/renderer/main.blood`
- [ ] The renderer, post and noise pages equal r188. proof: `node test/renderer.mjs`, `node test/post.mjs`, `node test/render.mjs`, `node test/tsl-math.mjs`, and `node test/official.mjs` with the examples that use noise, blur or an override.

## Decisions

- 2027-01-02 (agent, on João's order to profile and repair): the findings below stay open, because each one is rare or has no measured gain yet.
  - An `ArrayCamera` draws its shadow maps and a pass again for each camera (36 shadow passes, r188 has 1).
  - `compute_texture_pingpong` makes nine bind groups in each frame, because one kernel keeps one group. This is CPU work.
  - `instancing_morph` uploads 66 KB in each frame, r188 0.6 KB.
