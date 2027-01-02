# PRD-063 — Ambient occlusion, depth of field, outlines, god rays and contact shadows

**Status:** NOT STARTED
**Release:** [v1.11.0](../../releases/v1.11.0.md)
**Priority:** P2 — the effects that games use most after bloom are missing (AC-1 to AC-5).
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-020 (post effects)

## Context

These effects read the depth and the normals of the scene. They are larger than those of [PRD-060](PRD-060-small-post-effects.md), and each one has an official example. The numbers come from `tools/api-status.mjs`, `api/r188/usage.json` and the r188 pages, read on 2027-01-01.

| r188 file | Names | Lines | Example |
|---|---|---:|---|
| `GTAONode`, `SSAONode`, `depthAwareBlur` | `ao`, `ssao` | 1,240 | `postprocessing_ao` |
| `DepthOfFieldNode` | `dof` | 572 | `postprocessing_dof` |
| `OutlineNode` | `outline` | 906 | `postprocessing_outline`, and `test_memory` with `ao` |
| `GodraysNode`, `BilateralBlurNode`, `depthAwareBlend` | `godrays`, `bilateralBlur`, `depthAwareBlend` | 1,061 | `postprocessing_godrays` |
| `SSSNode` and `traceLinear` | `sss` | 533 | `postprocessing_sss` |

`src/post/ssr.blood` already has the hard parts: depth and normals from an MRT pass, the way from depth to a position, and its own targets. `traa` and `gaussianBlur` exist too.

BloodVolt can use the same nodes for its own effects, because it draws with ThreeBlood.

## Solution

1. Port in the order of use in games: `ao`, `outline`, `dof`, then `godrays` and `sss`.
2. Keep the r188 names, argument order, defaults and the properties that an app changes, such as `radius` and `samples`.
3. Measure the GPU time of each effect against r188 on the same scene, and write it in the [results](../../performance/README.md).
4. Add each finished name to `api/r188/checked/`, so that the [API list](../../api/) counts it.

## Non-Goals

- `denoise` (1,644 lines), SSGI, `recurrentDenoise` and `temporalReproject`. They need each other and have a plan of their own later.
- VXGI and baked light.
- The Unity names of these effects, which belong in BloodVolt.

## Acceptance Criteria

- [ ] AC-1 [local]: `postprocessing_ao` matches r188 with `ao` and with `ssao`, in at least 99.9% of the pixels within 2 levels, in the browser and natively. — proof: `ONLY=postprocessing_ao node test/official.mjs` and `node test/effects.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The same for `postprocessing_outline` and `test_memory`. — proof: `ONLY=postprocessing_outline,test_memory node test/official.mjs` — Evidence: pending.
- [ ] AC-3 [local]: The same for `postprocessing_dof`. — proof: `ONLY=postprocessing_dof node test/official.mjs` — Evidence: pending.
- [ ] AC-4 [local]: The same for `postprocessing_godrays` and `postprocessing_sss`. — proof: `ONLY=postprocessing_godrays,postprocessing_sss node test/official.mjs` — Evidence: pending.
- [ ] AC-5 [local]: No effect needs more than 1.05 times the GPU time of r188 on its example. — proof: `BENCH=1 node test/effects.mjs`, seven alternating pairs — Evidence: pending.
- [ ] AC-6 [local]: After 100 cycles of make, resize and `dispose()`, the number of live textures is the same as before. — proof: `node test/effects.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Effects | app → `tsl.ao(depth, normal, camera)` and the others → `RenderPipeline.outputNode` | New nodes beside `ssr` | AC-1 to AC-6 |

## Execution Phases

#### Phase 1: Ambient occlusion

**Status:** NOT STARTED
**Files:** src/post/gtao.blood (new), src/post/ssao.blood (new), examples/official/postprocessing_ao/ (new), test/effects.mjs
**Implementation:** Share the position from depth with `ssr`. Write the comparison first.

- [ ] Both kinds match r188. — proof: the commands of AC-1 — covers AC-1, and AC-5 and AC-6 for these effects.

#### Phase 2: Outline and depth of field

**Status:** NOT STARTED
**Files:** src/post/outline.blood (new), src/post/dof.blood (new), examples/official/, test/effects.mjs
**Implementation:** `outline` draws the selected objects again with its own materials, so check it with skinned and instanced objects.

- [ ] Both match r188. — proof: the commands of AC-2 and AC-3 — covers AC-2, AC-3, AC-5, AC-6.

#### Phase 3: God rays and contact shadows

**Status:** NOT STARTED
**Files:** src/post/godrays.blood (new), src/post/sss.blood (new), examples/official/, test/effects.mjs
**Implementation:** `godrays` reads the shadow map of a light. Use the accessors of PRD-019.

- [ ] Both match r188. — proof: the command of AC-4 — covers AC-4, AC-5, AC-6.

## References

- [r188 `tsl/display`](https://github.com/mrdoob/three.js/tree/r188/examples/jsm/tsl/display) (MIT)
