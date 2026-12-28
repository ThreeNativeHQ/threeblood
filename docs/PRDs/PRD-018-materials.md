# PRD-018 — All built-in materials

**Status:** NOT STARTED
**Priority:** P1 — `MeshStandardMaterial` and `MeshBasicMaterial` need their maps for most examples.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-015
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-018.md)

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

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 018` — Evidence: pending.
- [ ] AC-2 [local] Each material, with each of its maps, matches the r188 picture on 99.9% of pixels within 2 levels. — proof: `node test/materials.mjs` — Evidence: pending.
- [ ] AC-3 [local] Blending, side, alpha test, alpha hash, clipping planes, depth and stencil settings match r188. — proof: `node test/materials.mjs` — Evidence: pending.
- [ ] AC-4 [local] Changing a color or a number on a live material compiles no pipeline and uploads only its uniform bytes. — proof: `node test/materials.mjs` — Evidence: pending.
- [ ] AC-5 [local] The native host gives the same pictures. — proof: `node test/materials.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Materials | `Mesh.material` → node graph → cached pipeline | Extends PRD-003 | AC-2 |

## Execution Phases

#### Phase 1: Common state and maps

**Status:** NOT STARTED
**Implementation:** `Material`, `NodeMaterial`, basic and standard with every map.

- [ ] Basic and standard match r188 — proof: `node test/materials.mjs` — covers AC-2, AC-3, AC-4.

#### Phase 2: Other lit materials

**Status:** NOT STARTED
**Implementation:** Phong, lambert, physical, toon, SSS.

- [ ] Lit materials match r188 — proof: `node test/materials.mjs` — covers AC-2.

#### Phase 3: Remaining materials

**Status:** NOT STARTED
**Implementation:** Normal, matcap, depth, shadow, volume.

- [ ] All materials match r188 in both hosts — proof: `node test/materials.mjs` — covers AC-1, AC-5.
