# PRD-020 — Render targets, RenderPipeline and post effects

**Closed:** 2026-12-29 at `04f2bfb`, PR #30, archived to `done/`.

**Status:** DONE — 2026-12-29. Every phase and acceptance box verified.
**Priority:** P2 — 72 of the 254 WebGPU examples use `RenderPipeline`.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-021
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-020.md)

## Context

The renderer draws only to the canvas.

## Solution

- `renderer.setRenderTarget(target)` selects a target handle with color, depth, MSAA, layers and MRT textures.
- `RenderPipeline.new(renderer, outputNode)` and `pass(scene, camera)` build a node graph as in r188. Tone mapping and output color space run once, at the end.
- Reuse target memory between effects of the same size.
- Port the effects of the work list from `node_modules/three/examples/jsm/tsl/display/`: bloom, gaussian blur, TRAA, FXAA, SMAA, SSR, LUT and the others.
- Readback returns in the next frame input, because the host cannot call into a running frame.

**Files this lane owns:** `src/render/target.blood`, `src/post/`, `test/post.mjs`, `test/post/`

## Non-Goals

- Effects that fewer than three WebGPU examples use. They come after v1.

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 020` — Evidence: `PRD-020 is complete`, 232 of 232 members.
- [x] AC-2 [local] Color, depth, MSAA, layered and MRT targets hold the same values as r188. — proof: `node test/targets.mjs` and `node test/target-values.mjs` — Evidence: 23 target cases at 100.00%, and 2,198 values match r188.
- [x] AC-3 [local] Each effect matches the r188 picture on 99% of pixels within 4 levels, after eight frames for temporal effects. — proof: `node test/post.mjs` and `node test/effects.mjs` — Evidence: 65 cases in each of 4 frames, the lowest 99.87% (alpha of the toon outline). The 7 screen-space and temporal effects have at least 99.95%.
- [x] AC-4 [local] A chain of `pass`, bloom and FXAA creates no GPU object after warm-up and releases all targets on dispose. — proof: `node test/post.mjs` — Evidence: the test counts the GPU objects: the last frame of each case makes 0, and 0 are left after `dispose()`.
- [x] AC-5 [local] The native host gives the same pictures. — proof: `node test/post.mjs` and `node test/effects.mjs` — Evidence: each case also runs on the native host: 100.00% of the pixels within 4 levels.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Post effects | `RenderPipeline.render()` → passes → canvas | New | AC-3 |

## Execution Phases

#### Phase 1: Targets

**Status:** DONE
**Implementation:** `RenderTarget`, `RenderTarget3D`, `CanvasTarget`, readback.

- [x] Targets match r188 — proof: `node test/targets.mjs` — covers AC-2.

#### Phase 2: Pipeline

**Status:** DONE
**Implementation:** `RenderPipeline`, `pass`, MRT, `QuadMesh`.

- [x] A pass chain matches r188 — proof: `node test/post.mjs` — covers AC-4.

#### Phase 3: Effects

**Status:** DONE
**Implementation:** The effects of the work list.

- [x] Effects match r188 in both hosts — proof: `node test/post.mjs` — covers AC-1, AC-3, AC-5.
