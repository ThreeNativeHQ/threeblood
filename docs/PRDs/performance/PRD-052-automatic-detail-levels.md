# PRD-052 — A far model draws fewer triangles, and nobody sees it

**Status:** NOT STARTED
**Release:** [v1.11.0](../../releases/v1.11.0.md)
**Priority:** P2 — each model draws all its triangles at each distance, also when it covers a few pixels (AC-1).
**Complexity:** 7 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-050 (simplifier, branch `mesh-simplifier`), PRD-051 (asset compiler), and the merge of BloodVolt #12

## Context

| Fact | Source |
|---|---|
| ThreeBlood makes simpler index lists for shadow maps only, and picks one when its error is below half a texel | `src/render/shadowlods.blood` |
| It makes them while the game runs, one mesh in a frame. PRD-050 measured 9 to 128 ms for the four levels of one mesh with our old code | PRD-050, on the branch `mesh-simplifier` |
| `LOD` of r188 is ported. The artist must make each level | `src/objects/lod.blood` |
| BloodVolt has automatic levels on the branch `mesh-levels`, made when a model loads. A scene of 2,000 imported trees and rocks fell from 2.902 to 0.410 ms of GPU time. Main thread: 0.440 → 0.411 ms | PRD-042 of BloodVolt, AC-5, 2027-01-01, RTX 2080 |
| Half of the triangles of a near terrain saved only 17% of its GPU time | [PRD-044](PRD-044-cluster-culling.md) |

So levels help scenes with **many far models**, and do little for one large near mesh.

The levels belong in ThreeBlood, below both engines: the build can make them without a cost in the game, and the renderer already has the selection for shadows.

## Solution

1. **Make the levels in the build.** The asset compiler adds up to four index lists for each static mesh of 600 triangles or more. They use the vertices of the full mesh, so a level adds indices only. Each list stores its measured error. They go into the GLB as an optional extension, as the packed clips do.
2. **Keep normals and texture coordinates in the error.** The port of PRD-050 uses positions only, which is enough for shadows and not for color. Use `meshopt_simplifyWithAttributes` in the build tool.
3. **Select by error in pixels**, for each draw and camera: the simplest level whose error, at the scale and distance of the object, is below the limit. Start with half a pixel and lower it until AC-2 passes.
4. **Use the same lists for shadows.** A mesh with built levels then needs no simplification in the game.
5. **Escape hatches:** `"levels": false` in the `assets` section and in its overrides. A mesh whose geometry the app changes goes back to its full list at once.

Risks:

- **More draws.** Copies of one mesh at different levels no longer join. AC-3 limits this.
- **`renderer.info.render.triangles`** shows fewer triangles than r188. Write this in the [differences](../../api/differences.md).
- **BloodVolt has the same feature in review.** Its skinned levels use poses of the clips, which this PRD does not do. Its pull request merges first (see `## Decisions`). A model with levels from the build must then get no second set in BloodVolt.

## Non-Goals

- Skinned and morphed meshes, and meshes that the app makes in code.
- Levels for clusters ([PRD-044](PRD-044-cluster-culling.md)), pictures in place of far objects, and a fade between levels.
- A change of `LOD`.

## Acceptance Criteria

- [ ] AC-1 [local]: A scene with 2,000 static models at mixed distances needs at least 25% less GPU time than `main`, and its CPU time is not higher, in the browser and native. — proof: `BENCH=1 node test/levels.mjs`, seven alternating pairs — Evidence: pending.
- [ ] AC-2 [local]: Just after each change of level, at least 99.9% of the pixels are within 2 levels of r188 with the full mesh. — proof: `node test/levels.mjs` — Evidence: pending.
- [ ] AC-3 [local]: 500 copies of one model at mixed distances need at most one draw for each level in use, in each pass. — proof: `node test/levels.mjs` — Evidence: pending.
- [ ] AC-4 [local]: After a change of a position, an index or a draw range, the next frame draws the full mesh. `"levels": false` ships a file without levels. — proof: `node test/levels.mjs` — Evidence: pending.
- [ ] AC-5 [local]: The stress scene and the matched benchmarks are not slower than `main`, in the browser and native. — proof: alternating runs — Evidence: pending.

## Decisions

- 2027-01-01 (João): [BloodVolt #12](https://github.com/ThreeNativeHQ/bloodvolt/pull/12) merges first, and this PRD starts after it. BloodVolt can use the levels of the build later.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Levels in the file | app build → `tools/assets` → GLB → `GLTFLoader` | New optional extension | AC-4 |
| Selection | `render` → `Frame.pass` → index list of the draw | Added for the color pass. The shadow pass uses the same lists | AC-1, AC-2, AC-3 |
| Lists made in the game | `GpuCache.shadowLods` | Stays for meshes without built levels | AC-5 |

## Execution Phases

#### Phase 1: Prove the gain

**Status:** NOT STARTED
**Files:** test/levels.mjs (new), test/levels/ (new)
**Implementation:** Make the scene of AC-1. Draw it with the full files and with files of a quarter of the triangles. This is the most that levels can give. Stop and write the numbers here when the gain is below 25%.

- [ ] The largest possible gain is in this PRD. — proof: `BENCH=1 node test/levels.mjs`.

#### Phase 2: Build the levels and draw them

**Status:** NOT STARTED
**Files:** tools/assets/, src/loaders/gltf.blood, src/render/draw.blood, src/render/shadowlods.blood
**Implementation:** Add the extension, then the selection, then the shared lists for shadows. Record how much larger the files of PRD-051 become.

- [ ] Far models cost less and look the same. — proof: `node test/levels.mjs && node test/shadow.mjs` — covers AC-1 to AC-5.

## References

- [meshoptimizer, simplification with attributes](https://github.com/zeux/meshoptimizer#simplification) (MIT)
- [ThreeNative level generator](https://github.com/ThreeNativeHQ/threenative-engine/blob/main/packages/assets/src/lod/generate.ts), and `eligibility.ts` beside it, for the meshes that must keep their full list
