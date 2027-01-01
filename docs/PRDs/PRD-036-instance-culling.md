# PRD-036 — An instanced mesh draws only the copies that the camera sees

**Status:** NOT STARTED
**Priority:** P1 — copies outside the view cost half of the GPU time of a large instanced scene (AC-4).
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-019

## Context

`Frame.pass` in `src/render/draw.blood` tests the sphere of the whole `InstancedMesh`. When a part of it is in view, all copies are drawn, in each pass.

Measured on 2026-12-31 with the native host on an RTX 2080, 1280×720, three rounds: 10,000 copies of 352 triangles took 0.399 ms of GPU time. Only the 2,112 visible copies took 0.197 ms, and no pixel was different. This is the best case: it does not include the cost of culling, and the scene has no shadows.

The engine on top of ThreeBlood sets `frustumCulled = false` on its instanced meshes, because r188 keeps the first bounding sphere and the copies move. It therefore draws every copy in every pass.

The idea is from `meshy-dev/ThreeRT`. No code is copied.

## Solution

1. In each pass, test the sphere of the geometry, moved by the matrix of each copy, against the planes of that pass. Draw the copies that pass, in their old order. A shadow map uses its own planes, because a copy outside the view can throw a shadow into it.
2. Try the simple way first: the CPU writes the visible matrices and colors next to each other, and uploads them. Keep the last list of each pass. When the planes, the matrices and the count did not change, upload nothing.
3. Use a compute pass and an indirect draw only when way 2 fails AC-4. `src/pipelines/meshlets.blood` has both parts.
4. The public API does not change. `frustumCulled = true` is the switch. `instanceMatrix`, `count` and `renderer.info` keep the values of r188. An app whose copies move sets `mesh.boundingSphere` to a sphere with an infinite radius: the test of the whole mesh then always passes, and the test of each copy still works.
5. Draw the mesh whole, as now, when one of these is true:
   - `frustumCulled` is false.
   - All copies together have fewer than 4,096 triangles. Measure this number and correct it.
   - Something other than the matrix moves the vertices: a position or vertex node, a displacement map, morph targets, a skeleton.
   - The material reads `instanceIndex`, or the geometry has its own instanced attributes.
   - The draw is indirect, or the matrix is projective.
   - The pass needs the matrices of the last frame (motion vectors).

## Non-Goals

- Occlusion culling and levels of detail for each copy.
- `BatchedMesh`, which culls each instance already.

## Acceptance Criteria

- [ ] AC-1 [local]: A scene with 10,000 turned, scaled, mirrored and colored copies matches r188 at three camera positions, in the browser and natively: at least 99.9% of the pixels within 2 levels. The test fails when the culling drops one visible copy. — proof: `node test/instance-culling.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The same with a directional light with cascades and a point light with a shadow. Copies outside the view throw their shadows into it. — proof: the same command — Evidence: pending.
- [ ] AC-3 [local]: Each case of step 5 draws all copies, and copies that move away from the first bounding sphere stay visible with an infinite `boundingSphere`. `renderer.info` equals r188. — proof: the same command — Evidence: pending.
- [ ] AC-4 [local]: With the scene of the context, the GPU time is at most 70% of `main`, the CPU time of a frame grows by less than the GPU time that is saved, and a frame without a change uploads 0 bytes for the copies. Record moving copies, and the browser, beside it. — proof: a new `bench/instances/run`, seven alternating pairs under the card lock — Evidence: pending.
- [ ] AC-5 [local]: The stress scene and the 10,000 separate cubes stay within 3% of `main`. A frame still has one host call, no Wasm import and no memory growth. — proof: a short paired run and `node test/boundary.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Culling of each copy | `renderer.render` → `Frame.pass` → the draw of an `InstancedMesh` | Added. The whole draw stays for the cases of step 5 | AC-1 to AC-5 |

## Decisions

- 2026-12-31: stop and close this PRD as rejected when neither way passes AC-4. A second draw path without a clear gain is worse than one.

## Execution Phases

#### Phase 1: The gain with its cost

**Status:** NOT STARTED
**Files:** src/render/draw.blood, src/render/cache.blood, test/instance-culling.mjs, test/instance-culling/, bench/instances/
**Implementation:** Write the failing test of AC-1 first. Build way 2 for the main pass and measure AC-4. Continue only with a pass.

- [ ] AC-1 and AC-4 pass for the main pass. — covers AC-1, AC-4.

#### Phase 2: Shadows and exceptions

**Status:** NOT STARTED
**Files:** the same, and src/lights/maps.blood
**Implementation:** Cull for each shadow map. The cache of a static shadow map must see a change of its copies. Add the cases of step 5.

- [ ] `node test/instance-culling.mjs`, `node test/lights.mjs`, `node test/boundary.mjs` and the official pages with an `InstancedMesh` pass. — covers AC-2, AC-3, AC-5.
