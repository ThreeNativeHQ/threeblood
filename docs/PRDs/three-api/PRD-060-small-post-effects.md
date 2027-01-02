# PRD-060 — Twelve small picture effects, from motion blur to a retro look

**Status:** NOT STARTED
**Release:** [v1.10.0](../../releases/v1.10.0.md)
**Priority:** P2 — eight official examples wait for effects that have 24 to 282 lines each in r188 (AC-1 to AC-4).
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-020 (post effects)

## Context

These effects work on a finished picture, or change one pass. They have a high value for their size. The numbers come from `tools/api-status.mjs`, `api/r188/usage.json` and the r188 pages, read on 2027-01-01.

| r188 file | Names | Lines | Example |
|---|---|---:|---|
| `MotionBlur` | `motionBlur` | 37 | `postprocessing_motion_blur` |
| `boxBlur` | `boxBlur` | 65 | `postprocessing_dof_basic` |
| `TransitionNode` | `transition` | 141 | `postprocessing_transition` |
| `PixelationPassNode` | `pixelationPass` | 227 | `postprocessing_pixel` |
| `RetroPassNode`, `CRT`, `Shape` | `retroPass`, `scanlines`, `vignette`, `colorBleeding`, `barrelUV`, `barrelMask`, `circle` | 442 | `postprocessing_retro` |
| `AfterImageNode` | `afterImage` | 256 | `postprocessing_afterimage` |
| `LensflareNode`, `lensDirt` | `lensflare`, `lensDirt` | 312 | `postprocessing_lensflare` |
| `LUT3dlLoader`, `LUTImageLoader` | The two loader classes | 391 | `postprocessing_3dlut` |
| `FilmNode`, `Sepia`, `BleachBypass` | `film`, `sepia`, `bleach` | 158 | None for WebGPU |

`dotScreen`, `rgbShift`, `radialBlur`, `sobel` and `chromaticAberration` are in `src/tsl/effects.blood` already. Passes, render targets and `lut3D` exist, so most of this work is TSL that reads like its source.

## Solution

1. Port the functions to `src/tsl/` and the nodes with their own targets to `src/post/`, with the r188 names, argument order and defaults.
2. Port the eight examples. Some use the `tween` library for a movement. The port writes this movement itself.
3. Compare `film`, `sepia` and `bleach` with r188 on a small scene, because no example shows them.
4. Add each finished name to `api/r188/checked/`, so that the [API list](../../api/) counts it.

## Non-Goals

- Effects that read the depth of the scene: ambient occlusion, depth of field, outline, god rays ([PRD-063](PRD-063-depth-effects.md)).
- Upscaling and `sharpen` ([PRD-054](../performance/PRD-054-upscaling.md)).
- Stereo passes, SSGI and the denoisers.

## Acceptance Criteria

- [ ] AC-1 [local]: `postprocessing_motion_blur`, `postprocessing_dof_basic` and `postprocessing_transition` match r188 in at least 99.9% of the pixels within 2 levels, in the browser and natively. — proof: `ONLY=postprocessing_motion_blur,postprocessing_dof_basic,postprocessing_transition node test/official.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The same for `postprocessing_pixel`, `postprocessing_retro` and `postprocessing_afterimage`. — proof: `ONLY=postprocessing_pixel,postprocessing_retro,postprocessing_afterimage node test/official.mjs` — Evidence: pending.
- [ ] AC-3 [local]: The same for `postprocessing_lensflare` and `postprocessing_3dlut`. — proof: `ONLY=postprocessing_lensflare,postprocessing_3dlut node test/official.mjs` — Evidence: pending.
- [ ] AC-4 [local]: `film`, `sepia` and `bleach` match r188 with default and with changed arguments. — proof: `node test/effects.mjs` — Evidence: pending.
- [ ] AC-5 [local]: After a resize, each effect with its own target draws at the new size, and `dispose()` frees the target. — proof: `node test/effects.mjs` — Evidence: pending.
- [ ] AC-6 [local]: An app without these effects has the same Wasm bytes as before. — proof: size of `examples/cube` before and after — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Effects | app → `tsl.motionBlur(...)` and the others → `RenderPipeline.outputNode` | New names beside `bloom` and `lut3D` | AC-1 to AC-5 |
| Color tables | `LUT3dlLoader`, `LUTImageLoader` → `lut3D` | Beside `LUTCubeLoader` | AC-3 |

## Execution Phases

#### Phase 1: Functions without a target

**Status:** NOT STARTED
**Files:** src/tsl/effects.blood, src/addons/loaders/, examples/official/, test/effects.mjs
**Implementation:** `motionBlur`, `boxBlur`, `transition`, `film`, `sepia`, `bleach`, and the two loaders. Write each comparison first.

- [ ] The functions match r188. — proof: `node test/effects.mjs`, then the commands of AC-1 — covers AC-1, AC-4.

#### Phase 2: Passes and targets

**Status:** NOT STARTED
**Files:** src/post/, examples/official/, test/effects.mjs
**Implementation:** `pixelationPass`, `retroPass` with the CRT functions, `afterImage`, `lensflare` with `lensDirt`.

- [ ] The passes match r188 and free their targets. — proof: the commands of AC-2 and AC-3, then `node test/effects.mjs` — covers AC-2, AC-3, AC-5, AC-6.

## References

- [r188 `tsl/display`](https://github.com/mrdoob/three.js/tree/r188/examples/jsm/tsl/display) (MIT)
