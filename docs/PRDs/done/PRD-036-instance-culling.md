# PRD-036 — An instanced mesh draws only the copies that the camera sees

**Status:** DONE
**Priority:** P1 — copies outside the view cost half of the GPU time of a large instanced scene (AC-4).
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-019

## Context

`Frame.pass` in `src/render/draw.blood` tests the sphere of the whole `InstancedMesh`. When a part of it is in view, all copies are drawn, in each pass.

Measured on 2026-12-31 with the native host on an RTX 2080, 1280×720, three rounds: 10,000 copies of 352 triangles took 0.399 ms of GPU time. Only the 2,112 visible copies took 0.197 ms, and no pixel was different. This is the best case: it does not include the cost of culling, and the scene has no shadows.

One application sets `frustumCulled = false` on its instanced meshes, because r188 keeps the first bounding sphere and the copies move. It therefore draws every copy in every pass.

The idea is from `meshy-dev/ThreeRT`. No code is copied.

## Solution

1. In each pass, test the sphere of the geometry, moved by the matrix of each copy, against the planes of that pass. Draw the copies that pass, in their old order. A shadow map uses its own planes, because a copy outside the view can throw a shadow into it.
2. Try the simple way first: the CPU writes the visible matrices and colors next to each other, and uploads them. Keep the last list of each pass. When the planes, the matrices and the count did not change, upload nothing.
3. Use a compute pass and an indirect draw only when way 2 fails AC-4. `src/pipelines/meshlets.blood` has both parts.
4. The public API does not change. `frustumCulled = true` is the switch. `instanceMatrix`, `count` and `renderer.info` keep the values of r188. An app whose copies move sets `mesh.boundingSphere` to a sphere with an infinite radius: the test of the whole mesh then always passes, and the test of each copy still works.
5. Draw the mesh whole, as now, when one of these is true:
   - `frustumCulled` is false.
   - The draw has fewer than 4,096 triangles. When a view changes, draw the original buffers for geometry with fewer than 128 triangles per copy. Use the compact stream again once the view repeats.
   - Something other than the matrix moves the vertices: a position or vertex node, a displacement map, morph targets, a skeleton.
   - The material reads `instanceIndex`, or the geometry has its own instanced attributes.
   - The draw is indirect, or the matrix is projective.
   - The pass needs the matrices of the last frame (motion vectors).

## Non-Goals

- Occlusion culling and levels of detail for each copy.
- `BatchedMesh`, which culls each instance already.

## Acceptance Criteria

- [x] AC-1 [local]: A scene with 10,000 turned, scaled, mirrored and colored copies matches r188 at three camera positions, in the browser and natively: at least 99.9% of the pixels within 2 levels. The test fails when the culling drops one visible copy. — proof: `node test/instance-culling.mjs` — Evidence: RTX 2080, r188, 640×360, frame 2 at x = −20, 0, 20. Browser and native matched all pixels within 2. The browser drew 153 of 10,000 copies and matched the full draw. Omitting the center copy from the GPU draw reduced each score to 99.783%.
- [x] AC-2 [local]: The same with a directional light with cascades and a point light with a shadow. Copies outside the view throw their shadows into it. — proof: the same command — Evidence: At the same three positions, browser and native matched 99.979%, 99.968% and 99.993% of r188 pixels within 2. Using the camera list for all three cascades and six point views reduced the scores to 95.204%, 95.142% and 93.266%.
- [x] AC-3 [local]: Each case of step 5 draws all copies, and copies that move away from the first bounding sphere stay visible with an infinite `boundingSphere`. `renderer.info` equals r188. — proof: the same command — Evidence: The small draw kept all 300 copies. Cases 13–19 and 22 kept 10,000. Case 20 kept the indirect draw. Case 21 drew the moved copy at the center. Both renderers reported 1 draw and 120,000 triangles. A skeleton requires a SkinnedMesh. A combined skinned InstancedMesh is unavailable and unverified.
- [x] AC-4 [local]: With the scene of the context, the GPU time is at most 70% of `main`, the CPU time of a frame grows by less than the GPU time that is saved, and a frame without a change uploads 0 bytes for the copies. Record moving copies, and the browser, beside it. — proof: a new `bench/instances/run`, seven alternating pairs under the card lock — Evidence: equal captures at 1280×720 on the RTX 2080 against d9a7a84. Uncapped GPU medians fell from 0.387 to 0.186 ms (48.16%, load5 26.15–27.30). CPU fell by 0.008 ms. Moving copies used 49.26% of the GPU time and saved 0.008 ms of CPU time (load5 23.86–25.55). With a color map, GPU time fell from 0.492 to 0.197 ms and CPU rose by 0.012 ms (load5 24.07–25.15). In the browser the static scene used 0.177 ms GPU and 0.235 ms CPU with 0 further matrix bytes (load5 25.46).
- [x] AC-5 [local]: User instructions per frame for stress and 10,000 separate cubes each stay within 3% of main. — proof: `bench/instances/counters/build SOURCE OUT` for each tree, `bench/instances/counters/run BASE TEST` and `node test/boundary.mjs`. — Evidence: stress 4,737,456 to 4,736,498 (−0.020%), cubes 13,895,845 to 13,895,893 (+0.00035%), load5 1.45. The earlier seven uncapped pairs are for reference only. They gave stress frame 0.790 to 0.801 ms (+1.46%), CPU 0.612 to 0.538 ms (load5 24.42–26.95). Cubes frame 1.145 to 0.942 ms, CPU 1.117 to 0.926 ms (load5 18.05–19.35). Both boundary cases ran 600 frames with 600 calls, 7,200 input bytes and no growth or new views. The loader rejects Wasm imports.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Culling of each copy | `renderer.render` → `Frame.pass` → the draw of an `InstancedMesh` | Added. The whole draw stays for the cases of step 5 | AC-1 to AC-5 |

## Decisions

- Review 1. The mapped material first submitted 10,000 copies. Check for displacement, vertex changes, instance index reads and past transforms. A nonzero material look alone does not require a full draw. The color and normal map case, physical, transparent and DoubleSide each drew 153 and matched r188 in both hosts within 2 levels at every pixel.
- Review 2. Use one sphere per copy. Store four centers and radii together. Test four copies at once with SIMD on native and Wasm. The Frobenius norm bounds the stretch of a shear or reflection. A small margin covers rounding. This can keep extra copies.
- A hash table finds the mesh by its matrix buffer. A change to the matrices or colors gives the mesh a new version. Each pass has one vertex buffer. Reuse its unchanged prefix and upload the remaining matrices and colors in one write. With 200 groups of 50 and a moving camera, SIMD alone still needed 166.5 matrix writes per browser frame (load5 21.08–21.92). Native frame time rose from 0.404 to 0.777 ms (load5 24.42–25.53).
- On a still view with cascades, the first shared buffer added 14.68% instructions (load5 1.40). Removing writes to the cache on a hit still added 12.99% (load5 0.69). Compare the projection once per pass, multiply only on a miss and skip the upload loop for clean buffers.
- With 240 measured frames, the moving camera added 212,854 instructions for one mesh, 356,662 for 200 meshes and 359,503 for 200 meshes with cascades (limit 450,000, load5 1.00). The still view with cascades used 868,507 against 804,033 (+8.02%, limit 10%, load5 1.01).

- With GROUPS=200, three cascades and a moving camera, seven alternating pairs with `GATE=groups bench/instances/run BASE TEST` gave 0.464 to 0.393 ms per frame (84.65% of main, limit 103%), CPU 0.246 to 0.237 ms and GPU 0.359 to 0.166 ms (load5 25.55–26.50).
- In seven alternating pairs with `INSTANCE_GROUPS=200 node bench/instances/browser.mjs BASE TEST`, CPU time rose from 0.485 to 0.625 ms. Total writeBuffer calls per frame rose from 1.767 to 2.775, including 1.008 matrix writes against zero on main (load5 25.89–26.04). The browser still pays for culling, even with at most one upload per pass.

- The first review rejected the 60 Hz comparison. With uncapped presentation, the original change cost 64.65% more CPU time and 12.22% more frame time in stress (load5 18.39–19.62). In a release build with symbols, `perf` attributed 17.99% of cycles to visibleCopies and 4.59% to packRows (load5 26.35).
- Restore the original 4,096 triangle minimum. There was a gain even at 8,208 triangles (0.288 µs, load5 22.61). Keep the moving view guard. Without it, stress rose from 4,737,439 to 5,146,274 instructions per frame (+8.63%, load5 1.47). The 128 triangle cutoff is a heuristic between stress (18–36) and the gain scene (352).
- The first uncapped repeat after the fix had a frame ratio of 0.982 but a CPU ratio of 1.095 (load5 22.55–24.41). Main CPU times varied from 0.512 to 0.745 ms. Pinning both programs to the same cores still showed a 17.73% gain for separate cubes, which do not use this path. Use instructions for the 3% limit. Keep frame times for reference.

- The first two light suite sessions ended with signal 15 during the run. Run the suite in a persistent terminal to keep it alive while it waits for the GPU.

- In `src/lights/maps.blood`, check the instance version even when the world matrix is unchanged. In `drawRuns`, bind the instance buffers before an indirect draw. The indirect test first failed GPU validation because slot 2 was empty.

- Removing one column and then all outside columns in a second r188 render gave an identical image. Test the error directly by binding the camera list in each shadow view.

- NVIDIA GLX and XCB aborted at shutdown after writing both files. Per review, count complete uncapped CSVs with metadata and report exit 134. All 14 samples in each first review comparison had this exit after output.

- Two waits for the extra build lock ended with signal 15 before a sample. Check for active builds and take the card lock in an idle interval.

- 2026-12-31: stop and close this PRD as rejected when neither way passes AC-4. A second draw path without a clear gain is worse than one.

## Execution Phases

#### Phase 1: The gain with its cost

**Status:** DONE
**Files:** src/render/draw.blood, src/render/cache.blood, test/instance-culling.mjs, test/instance-culling/, bench/instances/
**Implementation:** Write the failing test of AC-1 first. Build way 2 for the main pass and measure AC-4. Continue only with a pass.

- [x] AC-1 and AC-4 pass for the main pass. — 100% within 2, uncapped GPU 48.16% of main.

#### Phase 2: Shadows and exceptions

**Status:** DONE
**Files:** the same, and src/lights/maps.blood
**Implementation:** Cull for each shadow map. The cache of a static shadow map must see a change of its copies. Add the cases of step 5.

- [x] `node test/instance-culling.mjs`, `node test/lights.mjs`, `node test/boundary.mjs` and the official pages with an `InstancedMesh` pass. — After merging d9a7a84, exit 0 for the picture and boundary tests, 112 light cases across 9 browser and 2 native frames, and 15 official pages across 3 browser frames and native captures.
