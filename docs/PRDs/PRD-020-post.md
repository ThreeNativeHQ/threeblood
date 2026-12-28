# PRD-020 — Render targets, RenderPipeline and post effects

**Status:** NOT STARTED
**Priority:** P2 — 72 of the 254 WebGPU examples use `RenderPipeline`.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-021
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-020.md)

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

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 020` — Evidence: pending.
- [ ] AC-2 [local] Color, depth, MSAA, layered and MRT targets hold the same values as r188. — proof: `node test/post.mjs` — Evidence: pending.
- [ ] AC-3 [local] Each effect matches the r188 picture on 99% of pixels within 4 levels, after eight frames for temporal effects. — proof: `node test/post.mjs` — Evidence: pending.
- [ ] AC-4 [local] A chain of `pass`, bloom and FXAA creates no GPU object after warm-up and releases all targets on dispose. — proof: `node test/post.mjs` — Evidence: pending.
- [ ] AC-5 [local] The native host gives the same pictures. — proof: `node test/post.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Post effects | `RenderPipeline.render()` → passes → canvas | New | AC-3 |

## Execution Phases

#### Phase 1: Targets

**Status:** NOT STARTED
**Implementation:** `RenderTarget`, `RenderTarget3D`, `CanvasTarget`, readback.

- [ ] Targets match r188 — proof: `node test/post.mjs` — covers AC-2.

#### Phase 2: Pipeline

**Status:** NOT STARTED
**Implementation:** `RenderPipeline`, `pass`, MRT, `QuadMesh`.

- [ ] A pass chain matches r188 — proof: `node test/post.mjs` — covers AC-4.

#### Phase 3: Effects

**Status:** NOT STARTED
**Implementation:** The effects of the work list.

- [ ] Effects match r188 in both hosts — proof: `node test/post.mjs` — covers AC-1, AC-3, AC-5.
