# PRD-037 — ClusteredLighting: many lights without a loop over all of them

**Status:** NOT STARTED
**Priority:** P1 — each pixel computes every light of the scene, so 256 lights cost 2.85 ms of GPU time (AC-4).
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-019, PRD-021

## Context

`lightLoop` in `src/lights/shade.blood` goes through all lights of the scene for each pixel. PRD-019 left the selection of lights out "until a measured scene with 16 or more lights needs it". Measured on 2026-12-31 with the native host on an RTX 2080, 1280×720, three rounds, point lights with a range of 6:

| Point lights | 1 | 16 | 64 | 256 |
|---|---:|---:|---:|---:|
| GPU ms, p50 | 0.07 | 0.23 | 0.75 | 2.85 |

r188 has the answer as an add-on: `examples/jsm/lighting/ClusteredLighting.js` and `examples/jsm/tsl/lighting/ClusteredLightsNode.js` (1,147 lines, MIT). It divides the view into tiles of 32 pixels and 24 depth slices. A compute pass lists up to 64 lights for each part, and a pixel reads only the list of its part. Two official pages use it. ThreeBlood does not have it.

## Solution

1. Port both files. `renderer.lighting = new ClusteredLighting(maxLights, tileSize, zSlices, maxLightsPerCluster)` becomes the same call in Blood, with the r188 names, order and defaults (1024, 32, 24, 64). It sits beside `DynamicLighting` in `src/render/renderer.blood`.
2. Only point and spot lights without a shadow, a map, a color node or their own light node go into the lists, as in r188. The others stay in `lightLoop`.
3. Keep the limits of r188: lights after `maxLights` and after `maxLightsPerCluster` are not drawn, and a light with distance 0 is in every part.
4. Use the compute path of `src/render/compute.blood` and the existing light math. An app that does not set `ClusteredLighting` must get the same shaders as now.

## Non-Goals

- Turning it on by itself. r188 does not, and the limits of step 3 can change a picture.
- Shadows or area lights in the lists, and the WebGL path of r188.

## Acceptance Criteria

- [ ] AC-1 [local]: The constructor, its defaults and the public members of both classes are checked against r188. — proof: the new test, listed in `api/r188/checked/`, and `node tools/api-status.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The official pages `webgpu_lights_clustered` and `webgpu_lights_clustered_city` match r188 on frames 1, 2 and 20, in the browser and natively: at least 99.9% of the pixels within 2 levels. — proof: `ONLY=lights_clustered,lights_clustered_city node test/official.mjs` — Evidence: pending.
- [ ] AC-3 [local]: A scene with point and spot lights in the lists, and with one shadow light, one light with a map and one light with distance 0, matches r188 in both hosts. It also matches after a resize, in a render target, and with more than 64 lights in one part. The test fails when one part loses a light. — proof: the new test — Evidence: pending.
- [ ] AC-4 [local]: With the 256 lights of the context the GPU time, with the compute pass, is at most one third of `lightLoop`. Record 1, 16 and 64 lights too, and the number of lights where the lists start to win. — proof: a bench script, seven alternating pairs under the card lock — Evidence: pending.
- [ ] AC-5 [local]: Without `ClusteredLighting`, the WGSL of the test scenes is byte for byte the same as on `main`, and the Wasm of the cube grows by less than 1%. — proof: a compare of both builds — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Clustered lights | `renderer.lighting` → the light plan and a compute pass → the surface shader | Added beside `lightLoop` and `DynamicLighting` | AC-1 to AC-5 |

## Execution Phases

#### Phase 1: The lists and the shader

**Status:** NOT STARTED
**Files:** src/lights/clustered.blood, src/lights/list.blood, src/lights/shade.blood, src/render/renderer.blood, src/render/surface.blood, test/clustered.mjs, test/clustered/
**Implementation:** Write the failing picture test first. Port the sort by depth, the range of each slice, the compute pass and the loop of a pixel.

- [ ] `node test/clustered.mjs` and `node test/lights.mjs` pass. — covers AC-1, AC-3, AC-5.

#### Phase 2: The official pages and the speed

**Status:** NOT STARTED
**Files:** examples/official/lights_clustered/, examples/official/lights_clustered_city/, test/official/, bench/lights/
**Implementation:** Port both pages line by line. Measure AC-4.

- [ ] Both pages pass and the table of AC-4 is in this PRD. — covers AC-2, AC-4.
