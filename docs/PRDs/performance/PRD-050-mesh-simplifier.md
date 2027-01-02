# PRD-050 — Shadow and meshlet levels build faster, with the algorithm of meshoptimizer

**Status:** PARTIAL
**Next try:** Keep shadow quality and skinned index counts stable across scales without increasing cube Wasm size, then check library parity and the 50% time limit.
**Release:** [v1.10.0](../../releases/v1.10.0.md) candidate, not merged
**Priority:** P2 — the shadow levels of a mesh are made inside one frame, and that frame waits for them.
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering, branch `mesh-simplifier`
**Depends on:** PRD-006 (meshlets), PRD-019 (shadows)

## Decisions

2027-01-02, coordinator: not merged. Pass 1/8 keeps 49.7% to 68.3% of the time of main, but 106-0 falls from 98.05% to 97.56% and 108-8 from 98.15% to 97.20% within 2 levels, and the cube grows by 7,961 bytes.

The frame scores compare main `f8d067fb` and `mesh-simplifier` at `8c745143` against r188. They use a two-level tolerance. The lights test below uses eight levels for these cases. Timing and size came from the earlier CachyOS comparison against `c36396f4`. The port and its tests stay on the experiment branch.

Source review of `f8d067fb` found neither reported failure. `simplifyQem` has no probing table that can hang. Both it and `clusterLevel` use integer division by three, so four non-indexed positions yield one complete triangle. Shadow levels skip incomplete lists. Invalid indices can still cause an out-of-bounds read in the existing remap or position lookup. That separate risk was not tested at runtime.

## Context

João asked on 2027-01-01 to use [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT) where it gives a measured gain. What ThreeBlood has of it on `main`:

| Part of the library | In ThreeBlood |
|---|---|
| Decoder for compressed glTF files | ✅ `src/loaders/meshopt.blood`, equal to r188 |
| Mesh simplifier | ⚠️ our own code in `src/pipelines/meshlets.blood`, with another algorithm |
| Meshlet builder | ⚠️ our own code, `clusterLevel` |
| `gltfpack` | Not needed in the engine. It is a separate tool, and our loader has the decoder for its files |

Four shadow levels of one mesh, both as Wasm in Node on a Ryzen 9 5900X, median of 7 rounds, load 5:

| Mesh | Triangles | Our code | Library |
|---|---:|---:|---:|
| mannequin | 8,012 | 9.0 ms | 3.6 ms |
| knot | 12,000 | 22.2 ms | 6.8 ms |
| ship, part 3 | 16,967 | 37.9 ms | 13.7 ms |
| Xbot | 28,272 | 41.0 ms | 13.3 ms |
| terrain | 57,800 | 92.2 ms | 22.1 ms |
| ship, part 0 | 65,782 | 127.5 ms | 45.6 ms |

Our code also removes parts of a mesh with vertices at one place (seams). Part 0 of the ship loses a detail of 7.8% of its size in the first level and reports an error of 0.04%. The library keeps that level within 0.09%. In the later levels both lose details.

## Solution

1. Port `meshopt_simplify` to `src/pipelines/simplify.blood`: positions only, without the options that we do not use. Delete our simplifier.
2. Use it for the shadow levels and the meshlet levels.

**Why a port and not a link to the C++ library:** a link needs a C++ build for each of the seven targets in each app, and a change in BloodVolt, which compiles our `src` in its own workspace.

## Result

### Smaller passes

With `SM_SMALL_PASSES = true`, each pass aims to remove up to one eighth of the triangles left, rounded up by one triangle. The next pass recalculates costs. On the ball at 12%, mean distance to the simplified surface fell from 88.52 to 64.67 in ten-thousandths of the mesh extent (`main` 69.04). On the skinned strip, the 12% level still has 573 indices at scale 1 and 576 at scale 0.01. These measurements use undeformed geometry. The picture tests remain required.

Four levels in Wasm on CachyOS, median of five rounds against `c36396f4`, load 0.8.

| Mesh | Main (ms) | Smaller passes (ms) | Share |
|---|---:|---:|---:|
| mannequin | 14.5 | 9.9 | 68% |
| knot | 20.8 | 13.5 | 65% |
| ship, part 3 | 40.4 | 22.9 | 57% |
| Xbot | 63.3 | 40.3 | 64% |
| terrain | 135.3 | 67.2 | 50% |
| ship, part 0 | 179.4 | 98.2 | 55% |

### Original library order

Four shadow levels of one mesh, Wasm in Node, one core of the second laptop, median of 9 rounds, load 0.7:

| Mesh | Triangles | `main` | New | Share |
|---|---:|---:|---:|---:|
| mannequin | 8,012 | 14.5 ms | 6.8 ms | 47% |
| knot | 12,000 | 20.6 ms | 8.3 ms | 40% |
| ship, part 3 | 16,967 | 41.1 ms | 19.3 ms | 47% |
| Xbot | 28,272 | 63.9 ms | 26.1 ms | 41% |
| terrain | 57,800 | 134.9 ms | 39.3 ms | 29% |
| ship, part 0 | 65,782 | 179.7 ms | 85.4 ms | 48% |

The Blood code needs 1.3 to 1.5 times the time of the C++ library as Wasm.

**A trade-off:** a mesh of many loose parts keeps more triangles. `steampunk_camera` keeps 82% to 91%, where `main` goes down to 6% and loses pieces of 45% of the size of the mesh without a matching error. So its shadow is more exact and costs more.

## Non-Goals

- A higher limit than 20,000 triangles for shadow levels. Measure it when a real scene needs it.
- Attributes in the simplifier. The levels of today use positions only.
- Vertex cache order. PRD-044 measured that half of the triangles saved 17% of the GPU time of the terrain, so the order alone gives less.
- A new public API.

## Acceptance Criteria

- [ ] AC-1 [local]: The index lists and errors are equal to those of the library, also with locked vertices, seams, borders and damaged meshes. — proof: `node test/simplify.mjs` — Evidence: 2027-01-02, both pass orders passed the empty mesh, single triangle, coincident positions, NaN, incomplete triangle and out-of-range index checks. Smaller passes fail at sphere ratio 0.25, index 0 of 2,232. With `LIBRARY_ORDER=1 node test/simplify.mjs`, 102 lists of 17 meshes are equal to `meshopt_simplify` of commit `f2b5da2`, the version that BloodVolt uses. r188 ships version 1.1, which gives other lists.
- [ ] AC-2 [local]: The four shadow levels of the six meshes above need at most half of the time of `main`. — proof: old and new in turns in Node — Evidence: Smaller passes took 49.7% to 68.3% of main. Only terrain met the limit. Original library order on 2027-01-01, second laptop, load 0.7, 9 rounds: 29% to 48% of the time, see [Result](#result).
- [ ] AC-3 [local]: The pictures of shadows and meshlets still match r188. — proof: `node test/shadow.mjs && node test/lights.mjs && node test/meshlets.mjs` — Evidence: 2027-01-02, `KIND=101,105,106,108 LOG=1 node test/lights.mjs` through desk.sh (9 browser and 2 native frames per case). Main `f8d067fb` passed. Smaller passes at `8c745143` failed the skinned index count check, 573 at scale 1 vs 576 at 100. All four browser minima exceeded 98% but fell below main. In case order, branch/main percentages were 99.480/99.622, 99.796/99.840, 98.267/98.697 and 98.262/98.688. Native minima for 106 and 108 were 98.267% and 98.262%. Independent review found broader shadow differences in 106 and new differences under the spheres in 108. The failed picture check stopped the full suite and stress runs. Original library order on 2027-01-01 **fails**. `test/shadow.mjs` passes. `test/lights.mjs` passes on `main` and fails on this branch: case 106 has 97.55% equal pixels (`main` 98.70%), case 108 has 97.67% (`main` 98.69%), and the limit is 98%. Cases 105 and 106 must draw the same list, and they draw 573 and 576 indices. Meshlet pictures were not run.
- [ ] AC-4 [local]: The stress scene is not slower than `main`, in the browser and native, and the Wasm of the cube does not grow. — proof: alternating runs, and `tools/web/build examples/cube` — Evidence: **Size fails.** A diagnostic cube build on CachyOS with Clang and LLD 23.1.3 used the web workspace, ACL link and release Wasm build commands. Main measured 3,030,481 bytes and smaller passes 3,038,442 (+7,961). Preventing inlining of ringPut, quadricAddPlane and quadricErrorAt saved 994 bytes but still left +6,967 and raised gzip by 93 bytes. The experiment was discarded. The pinned desktop build for the original library order on 2027-01-01 also failed: the cube has 3,038,428 bytes, and `main` has 3,029,536 (+8,892, and +2,762 with gzip). The stress scene was not measured.
