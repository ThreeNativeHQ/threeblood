# PRD-018 — All built-in materials

**Closed:** 2026-12-29 at `c888c08`, PR #17, archived to `done/`.

**Status:** DONE — 2026-12-29. Every phase and acceptance box verified.
**Priority:** P1 — `MeshStandardMaterial` and `MeshBasicMaterial` need their maps for most examples.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-015
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-018.md)

## Context

After PRD-003 the renderer draws basic and standard materials from node graphs, without maps. The other built-in materials do not exist.

## Solution

Every material is a node graph that PRD-005 turns into WGSL. No host change and no hand-written WGSL file for each material.

- Material fields are handle properties with setters. A changed number or color writes a uniform. A changed map, side or blending setting selects another cached pipeline.
- Port the lighting models from `node_modules/three/src/nodes/functions/` and the `setup*` functions of `NodeMaterial`.
- Order: basic, standard, node variants of both, phong, lambert, physical, toon, normal, matcap, shadow, SSS, volume.
- Compare one sphere and one textured plane for each material with r188 on the same adapter.

**Files this lane owns:** `src/materials/material.blood`, `src/materials/mesh/`, `src/nodes/lighting/`, `test/materials.mjs`, `test/materials/`

## Non-Goals

- `ShaderMaterial` and `RawShaderMaterial` with GLSL text. They need WebGL in r188.

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 018` — Evidence: `PRD-018 is complete`, 915 of 915 members. `node test/materials.mjs` compares 3,397 values of 23 classes.
- [x] AC-2 [local] Each material, with each of its maps, matches the r188 picture on 99.9% of pixels within 2 levels. — proof: `node test/surfaces.mjs` — Evidence: 99 material cases with each map: 98 at 100.00% and one at 99.99% within 2 levels.
- [x] AC-3 [local] Blending, side, alpha test, alpha hash, clipping planes, depth and stencil settings match r188. — proof: `node test/surfaces.mjs` and `node test/renderer.mjs` — Evidence: cases 9 to 21 and 44 to 45 (blending, side, alpha test and hash, depth, stencil, mask) at 100.00%, and the clipping planes in the renderer cases.
- [x] AC-4 [local] Changing a color or a number on a live material compiles no pipeline and uploads only its uniform bytes. — proof: `node test/surfaces.mjs` — Evidence: on a live material a new color uploads 12 bytes and a new roughness 4, with 0 new pipelines or shaders.
- [x] AC-5 [local] The native host gives the same pictures. — proof: `node test/surfaces.mjs` — Evidence: the same 99 cases on the native host: 100.00% within 2 levels of the browser.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Materials | `Mesh.material` → node graph → cached pipeline | Extends PRD-003 | AC-2 |

## Execution Phases

#### Phase 1: Common state and maps

**Status:** DONE
**Implementation:** `Material`, `NodeMaterial`, basic and standard with every map.

- [x] Basic and standard match r188 — proof: `node test/surfaces.mjs` — covers AC-2, AC-3, AC-4.

#### Phase 2: Other lit materials

**Status:** DONE
**Implementation:** Phong, lambert, physical, toon, SSS.

- [x] Lit materials match r188 — proof: `node test/surfaces.mjs` — covers AC-2.

#### Phase 3: Remaining materials

**Status:** DONE
**Implementation:** Normal, matcap, depth, shadow, volume.

- [x] All materials match r188 in both hosts — proof: `node test/surfaces.mjs` — covers AC-1, AC-5.
