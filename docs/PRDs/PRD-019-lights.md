# PRD-019 — Lights and shadows

**Status:** IN PROGRESS
**Priority:** P1 — Shadows are the largest measured GPU cost, and four light types are missing.
**Complexity:** 8 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003
**Lane:** opus. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-019.md)

## Context

The renderer has ambient and directional light and one cascade path for the stress scene. The present code redraws all four shadow maps in each frame: 3.16 ms of a 3.27 ms frame ([findings](../performance/README.md)).

## Solution

Lights are scene handles with packed columns on `std.web.root(7)`. One light buffer serves every material.

- Port point, spot, hemisphere, rect area, probe, IES and projector lights as nodes.
- Port the shadow types (basic, PCF, PCF soft, VSM), point light cube shadows and `CSMShadowNode` on the common pass function of PRD-003.
- **Static shadow cache.** Keep one depth map with the static casters of each shadow camera. In each frame, copy it and draw only casters that moved. Redraw the static map when its camera, a static caster or its material changes. The store dirty flags already know this. The pictures stay the same.
- Snap cascade cameras to texels as r188 does, so a small camera move keeps the static map.
- Select lights for each cluster only when a measured scene with 16 or more lights needs it.

**Files this lane owns:** `src/lights/`, `test/lights.mjs`, `test/lights/`, `test/shadow.mjs`, `test/lit.mjs`

## Acceptance Criteria

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 019` — Evidence: 2026-12-28: open. 28 members are left, and all of them wait for another PRD or for a decision of the coordinator. See [Members that wait](#members-that-wait).
- [x] AC-2 [local] Each light type matches the r188 picture on 99.9% of pixels within 2 levels. — proof: `node test/lights.mjs` — Evidence: 2026-12-28: exit 0. 16 light cases, 9 frames each: all 100.000% within 2 levels.
- [x] AC-3 [local] Each shadow type matches r188 on 99% of pixels within 8 levels, with moving and with static casters. — proof: `node test/lights.mjs` — Evidence: 2026-12-28: exit 0. 70 shadow cases (PCF, basic, VSM and PCF soft, each with directional, spot, point, cascades, sun, projector, several lights and all settings, and 30 cases for one change at a time: nested and many render calls, blur, sides, geometry, instances, frozen maps, camera layers, map sizes, dispose, callbacks, compile and a new shadow type), 9 frames each with moving and static casters: 69 are 100.000% within 8 levels, and case 89 is 99.994%. Cases 87 to 90 also compare the order and the arguments of all calls of `onBeforeShadow`, `onAfterShadow`, `onBeforeRender` and `onAfterRender` with r188.
- [x] AC-4 [local] The stress pictures stay at 99% or better, and frames in which nothing moves draw zero static casters into shadow maps. — proof: `node test/stress.mjs && node test/lights.mjs` — Evidence: 2026-12-28: both exit 0. The six stress pictures are 100.00%. In the two frames in which nothing changes, 58 of the 70 shadow cases draw 0 instances into shadow maps. The test leaves out the 12 cases that change something in those frames or have callbacks.
- [x] AC-5 [local] The native host gives the same pictures. — proof: `node test/lights.mjs && node test/native.mjs` — Evidence: 2026-12-28: both exit 0. `test/lights.mjs` also draws all 86 cases on the native host: 99.995% or better in frames 4 and 9. `test/native.mjs` has the stress pictures at 100.00% with one and two threads.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Shadows | `light.castShadow = true` → pass function → depth map | Replaces the cascade path of `lit.blood`, which is gone | AC-4 |

## Execution Phases

#### Phase 1: Light types

**Status:** DONE
**Implementation:** All light nodes with one packed light buffer.

- [x] Light pictures match r188 — proof: `node test/lights.mjs` — covers AC-1, AC-2.

#### Phase 2: Shadow types

**Status:** DONE
**Implementation:** Basic, PCF, VSM, cube shadows, cascades.

- [x] Shadow pictures match r188 — proof: `node test/lights.mjs` — covers AC-3, AC-5.

#### Phase 3: Static shadow cache

**Status:** DONE
**Implementation:** Copy the static map, then draw moving casters.

- [x] Static casters cost nothing when nothing moves, with the same pictures — proof: `node test/stress.mjs` — covers AC-4.

## Speed

Native host, stress scene, RTX 2080, 1280 x 720, 8 seconds for each run, three alternated runs for the orbit and one for the close view, desktop load average 8 to 14. "Before" is `origin/main` at 5834b5c, which this branch contains.

| View | Value (p50) | Before | Now |
|---|---|---|---|
| Orbit | GPU | 1.68 to 1.72 ms | 1.14 to 1.15 ms |
| Orbit | CPU | 1.70 to 2.04 ms | 1.66 to 1.99 ms |
| Orbit | Frame | 1.85 to 2.18 ms | 1.75 to 2.09 ms |
| Close | GPU | 0.75 ms | 0.55 ms |
| Close | CPU | 1.42 ms | 1.54 ms |

The CPU time came with the merge of `origin/main`: this branch had 1.15 ms at bb10e68, before the merge, and 1.71 to 1.78 ms at the merge commit f6cc77a. The cause is in #20 or #28, and this PRD does not change it.

The GPU goal of the ROADMAP (at most 1.5 ms p50) passes here. PRD-010 owns the official row.

## Decisions

1. **One packed list.** All lights and shadow records of a render call are in one storage buffer in bind group 3. A new light changes no pipeline. The three key bits of the cascade count now hold how a shader reads shadows (none, PCF, basic, VSM). No new state bit and no new key bit.
2. **One depth array.** Each shadow camera has a layer. The six faces of a point light share one when three of them fit side by side in 2048 texels or in the largest map. Larger faces have a layer each, so a large point light does not make all layers three times as wide. The array grows and keeps its largest size and layer count. Each render call of a frame has its own layers up to 32, and then the calls share them.
3. **What the camera sees.** The box of a cascade is a square around the diagonal of its slice. Casters outside the outline of the slice, seen from the light, have no shadow in the picture, so the frame does not draw them.
4. **The static map of a cascade is a quarter larger than its shadow map on each axis.** A small camera move then draws a part of it into the map, and only the moving casters draw again. WebGPU copies only whole depth textures, so the copy is a draw that writes depth. Cost: the stress scene keeps 105 MB for the static maps.
5. **A cascade can take its depth from the place of its static map.** The depth of all casters moves by the same value, so the comparison is the same as in r188. A caster within that distance of the near plane can differ.
6. **Moving casters.** A caster that changes belongs to the moving ones until it was quiet for 60 render calls.
7. **As in r188:** PCFSoftShadowMap reads as PCF, sun and point lights have no VSM, and lit materials are black when `renderer.lighting.enabled` is false.
8. **Rectangle light tables load with the first `RectAreaLight`.** r188 needs `RectAreaLightNode.setLTC`, which belongs to PRD-022.
9. **`light.dispose()` ends its shadow and the shadow camera.** `light.target` is an object of the app.
10. **No light selection for each cluster.** No measured scene needs it yet.
11. **Moments have their own array.** Only the maps that r188 blurs have a layer in it, and it has the size of the largest one of them. A large point shadow does not make it larger. New blur settings blur the kept depth again and draw no caster.
12. **The sides of a caster.** A shadow map draws `material.shadowSide`, or the other side of `material.side`. A variance map draws `material.side`. The batch key has the side, and a depth pass uses two key bits that only a color pass needs. The picture itself still draws the front side only: PRD-018 part b owns that.
13. **A shadow with `autoUpdate = false` holds its layer.** The light can move and the map stays, as in r188. It renews with `needsUpdate`, `shadow.dispose()`, `castShadow` off and on, or a new shadow type. A cascade that stops first draws one map with all casters, because the camera can turn later.
14. **A shadow camera has layers.** As in r188, one without a layer of its own takes those of the camera. The cascades of a sun keep their own. A shadow can show a caster that the camera does not see, so the frame also collects those.
15. **`light.shadow.dispose()` frees the maps, and the shadow stays usable.** The next frame draws it again. r188 reads the destroyed texture in that frame and reports a validation error, so the r188 side of that test leaves the call out.
16. **Shadow callbacks.** A caster with a callback leaves the batches of the shadow maps and the static map. For each shadow camera, outside the cache edit, the renderer calls `onBeforeShadow`, `onBeforeRender`, `onAfterRender` and `onAfterShadow` in the order of r188, when the first mesh of the picture reads the shadow maps. The map keeps the geometry, the vertices, the world matrix and the shadow side that the caster has between the calls. Casters without a callback stay in their batches. They pay the test of the `HOOKED` bit, which `onBeforeRender` already used.
    - **Render callbacks run in shadow maps too.** r188 does this, so a caster with only `onBeforeRender` also draws in each frame.
    - **A `render()` in one of these calls does nothing.** r188 draws it into the shadow map. The call itself does not show, but it can damage the map: it clears the first cascade of a sun, and by its source it adds to the faces of a point light. With the scene that is in progress, r188 calls itself without an end.
    - **Edited vertices.** r188 keeps the vertices of the last shadow map in the picture, because it uploads an attribute one time for each number of `info.render.calls`. Here the picture has the vertices that `onAfterShadow` leaves.
    - **Not covered:** a new instance matrix or a new pose of a skeleton in a callback shows in all maps of the frame.

## Members that wait

| Members | Wait for |
|---|---|
| `LightProbeGrid.bake`, `LightProbeGrid.texture`, all 19 of `LightProbeGridVoxelBaker` | 3D render targets (PRD-020) and `Data3DTexture` (PRD-015) |
| `LightShadow.map`, `LightShadow.mapPass` | `RenderTarget` (PRD-020) |
| `SpotLight.map`, `IESSpotLight.new`, `IESSpotLight.iesMap` | Textures (PRD-015, #19) |
| `LightShadow.biasNode`, `LightShadow.filterNode` | A decision: shader code for one light needs a pipeline for each set of lights, and the pipeline key has no free bits |
