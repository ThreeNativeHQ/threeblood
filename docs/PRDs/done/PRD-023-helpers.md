# PRD-023 — Lines, points, sprites, fog and helpers

**Status:** DONE
**Priority:** P2 — Helpers make scenes easy to debug, and fog is in many examples.
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-014
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-023.md)

## Context

Only triangle meshes draw.

## Solution

- Add `Line`, `LineSegments`, `LineLoop`, `Points` and `Sprite` as scene handles with their materials as node graphs.
- Port `Line2`, `LineSegments2` and their geometry for wide lines.
- Port `Fog` and `FogExp2` as nodes.
- Port each helper from the r188 source on `LineSegments`. Update them only when their target changed.

**Files this lane owns:** `src/objects/line.blood`, `src/objects/points.blood`, `src/objects/sprite.blood`, `src/objects/wideline.blood`, `src/helpers/`, `src/materials/line.blood`, `src/materials/points.blood`, `src/materials/sprite.blood`, `src/scenes/fog.blood`, `test/helpers.mjs`, `test/helpers/`

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 023` — Evidence: `PRD-023 is complete`, 161 of 161 members, exit 0.
- [x] AC-2 [local] Lines, dashed lines, wide lines, points and sprites match r188 on 99.9% of pixels within 2 levels. — proof: `node test/helpers.mjs` — Evidence: 15 pictures, 2 frames each, 99.950% to 100% in the browser, exit 0. The triangles, lines and points of each frame are the r188 numbers.
- [x] AC-3 [local] Each helper has the same vertices as r188 after its target moved. — proof: `node test/helpers.mjs` — Evidence: 13 helpers, part of 16,901 equal values. `dispose()` gives the memory of each helper back.
- [x] AC-4 [local] Rays against lines, points and sprites give the r188 hits, and the native host gives the same pictures. — proof: `node test/helpers.mjs` — Evidence: 81 rays against 14 objects give the r188 hits. The native host has the same 15 results as the browser.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Lines and helpers | `scene.add(AxesHelper.new(5.0))` → line draw | New | AC-2 |

## Decisions

- 2026-12-28 (coordinator): The node inputs of the line, points and sprite materials (`colorNode`, `sizeNode`, `Scene.fogNode` and others) move to PRD-018, which builds the draw path of the material nodes. They stay open there.
- 2026-12-28 (coordinator): `material.wireframe` draws the edges of the triangles, because four helpers use it. A shadow map draws the triangles, as in r188.
- 2026-12-28 (coordinator): A wide line in world units goes to camera space and back in its vertex shader, as in r188. The rounding decides which of two neighbors is in front: without it 99.87% of the pixels match, with it 99.99%.

## Execution Phases

#### Phase 1: Objects

**Status:** DONE
**Implementation:** Lines, points, sprites, fog.

- [x] Object pictures match r188 — proof: `node test/helpers.mjs` — covers AC-2, AC-4.

#### Phase 2: Helpers

**Status:** DONE
**Implementation:** All helper classes.

- [x] Helper vertices match r188 — proof: `node test/helpers.mjs` — covers AC-1, AC-3.
