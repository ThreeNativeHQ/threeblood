# PRD-054 — A game draws fewer pixels and still looks sharp

**Status:** NOT STARTED
**Release:** [v1.11.0](../../releases/v1.11.0.md)
**Priority:** P2 — a game on a weak graphics card can lower its resolution only with a blurred picture, and BloodVolt PRD-046 needs a better filter (AC-2).
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-020 (post effects)

## Context

r188 has three effects for this, and ThreeBlood has none of them:

| r188 add-on | Function | What it does |
|---|---|---|
| `tsl/display/FSR1Node.js`, 480 lines | `fsr1(node, sharpness, denoise)` | Scales one picture up along its edges, then sharpens it (AMD FSR 1) |
| `tsl/display/SharpenNode.js`, 283 lines | `sharpen(node, sharpness, denoise)` | Only the sharpening |
| `tsl/display/TAAUNode.js`, 646 lines | `taau(beautyNode, depthNode, velocityNode, camera)` | Builds a full picture from the small pictures of earlier frames |

| Fact | Source |
|---|---|
| A pass already draws at a smaller size with `setResolutionScale` | `src/post/pass.blood:213` |
| `traa` is ported and has the jitter, the velocity and the history that `taau` needs | `src/post/traa.blood`, `src/post/reproject.blood` |
| r188 warns that FSR 1 costs time itself, and helps only a scene that is limited by its pixels | the comment in `FSR1Node.js` |
| BloodVolt PRD-046 plans a linear filter for its automatic resolution | its `## Solution` |

So the source is the pinned r188 package, and not a separate FSR repository. The names and defaults then match what a developer knows.

## Solution

1. Port the three nodes with their names, argument order, defaults and properties. Use the passes and targets of `src/post/`.
2. Port the two official examples `webgpu_upscaling_fsr1` and `webgpu_upscaling_taau` and add them to `test/official.mjs`.
3. Measure when it helps, and write this in the performance page: the scale and the shading cost at which the frame becomes faster.

ThreeBlood gives the effect only. The choice of the scale while a game runs stays in BloodVolt PRD-046.

## Non-Goals

- FSR 2 and later, DLSS, XeSS, and frame generation.
- An automatic change of the resolution.
- The other post effects of r188 that are not ported.

## Acceptance Criteria

- [ ] AC-1 [local]: `fsr1`, `sharpen` and `taau` match r188 with default and with changed arguments: at least 99.9% of the pixels within 2 levels, in the browser and natively. `taau` is compared after a fixed number of frames with a moving camera. — proof: `node test/upscaling.mjs` — Evidence: pending.
- [ ] AC-2 [local]: At a scale of 0.5, the picture of `fsr1` is nearer to the full picture than a linear filter, by mean error over the official scene. — proof: `node test/upscaling.mjs` — Evidence: pending.
- [ ] AC-3 [local]: Both official examples match r188 in `test/official.mjs`. — proof: `ONLY=upscaling_fsr1,upscaling_taau node test/official.mjs` — Evidence: pending.
- [ ] AC-4 [local]: A scene that is limited by its pixels needs less GPU time with `fsr1` at 0.5 than at full size, and the cost of the effect alone is on the performance page. — proof: `BENCH=1 node test/upscaling.mjs`, seven alternating pairs — Evidence: pending.
- [ ] AC-5 [local]: After a resize of the window, each effect draws at the new size and keeps no old target. — proof: `node test/upscaling.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Upscaling | app → `three.fsr1(scenePass)` → `RenderPipeline.outputNode` | New nodes beside `traa` | AC-1 to AC-5 |
| API list | `api/r188/`, `docs/api/`, `tools/api-status.mjs` | The three names become ported | AC-1 |

## Execution Phases

#### Phase 1: One picture

**Status:** NOT STARTED
**Files:** src/post/fsr1.blood (new), src/post/sharpen.blood (new), examples/official/upscaling_fsr1/ (new), test/upscaling.mjs (new)
**Implementation:** Write the comparison with r188 first. `fsr1` uses the sharpening of `sharpen` where the two are equal.

- [ ] FSR 1 and the sharpening match r188. — proof: `node test/upscaling.mjs` — covers AC-1, AC-2, AC-4, AC-5.

#### Phase 2: Earlier frames

**Status:** NOT STARTED
**Files:** src/post/taau.blood (new), src/post/reproject.blood, examples/official/upscaling_taau/ (new)
**Implementation:** Reuse the jitter and history of `traa`.

- [ ] TAAU matches r188, also while the camera moves. — proof: `node test/upscaling.mjs && ONLY=upscaling_taau node test/official.mjs` — covers AC-1, AC-3, AC-5.

## References

- r188: [FSR1Node.js](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/tsl/display/FSR1Node.js), [SharpenNode.js](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/tsl/display/SharpenNode.js), [TAAUNode.js](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/tsl/display/TAAUNode.js) (MIT)
- [AMD FSR 1](https://gpuopen.com/fidelityfx-superresolution/) · [a WGSL port](https://github.com/firdawolf/AMD-FSR1-wgpu-shader) (MIT, last change 2022), only as a second reference
- [BloodVolt PRD-046](https://github.com/ThreeNativeHQ/bloodvolt/blob/main/docs/PRDs/PRD-046-automatic-resolution.md)
