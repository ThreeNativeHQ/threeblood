# PRD-050 — Shadow and meshlet levels build faster, with the algorithm of meshoptimizer

**Status:** IN PROGRESS
**Priority:** P2 — the first shadow of a mesh stops a frame, and a mesh above 20,000 triangles has no shadow levels because of that.
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering, branch `mesh-simplifier`
**Depends on:** PRD-006 (meshlets), PRD-019 (shadows)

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
3. Then measure a higher limit than 20,000 triangles for shadow levels. Change it only for a measured gain.

**Why a port and not a link to the C++ library:** a link needs a C++ build for each of the seven targets in each app, and a change in BloodVolt, which compiles our `src` in its own workspace.

## Non-Goals

- Attributes in the simplifier. The levels of today use positions only.
- Vertex cache order. PRD-044 measured that half of the triangles saved 17% of the GPU time of the terrain, so the order alone gives less.
- A new public API.

## Acceptance Criteria

- [ ] AC-1 [local]: The index lists and errors are equal to those of the library in r188, also with locked vertices, seams, borders and damaged meshes. — proof: `node test/simplify.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The four shadow levels of the six meshes above need at most half of the time of `main`. — proof: old and new in turns in Node — Evidence: pending.
- [ ] AC-3 [local]: The pictures of shadows and meshlets still match r188. — proof: `node test/shadow.mjs && node test/meshlets.mjs` — Evidence: pending.
- [ ] AC-4 [local]: The stress scene is not slower than `main`, in the browser and native, and the Wasm of the cube does not grow. — proof: alternating runs, and `tools/web/build examples/cube` — Evidence: pending.
