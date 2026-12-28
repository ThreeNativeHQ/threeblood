# PRD-023 — Lines, points, sprites, fog and helpers

**Status:** NOT STARTED
**Priority:** P2 — Helpers make scenes easy to debug, and fog is in many examples.
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-014
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-023.md)

## Context

Only triangle meshes draw.

## Solution

- Add `Line`, `LineSegments`, `LineLoop`, `Points` and `Sprite` as scene handles with their materials as node graphs.
- Port `Line2`, `LineSegments2` and their geometry for wide lines.
- Port `Fog` and `FogExp2` as nodes.
- Port each helper from the r188 source on `LineSegments`. Update them only when their target changed.

**Files this lane owns:** `src/objects/line.blood`, `src/objects/points.blood`, `src/objects/sprite.blood`, `src/objects/wideline.blood`, `src/helpers/`, `src/materials/line.blood`, `src/materials/points.blood`, `src/materials/sprite.blood`, `src/scenes/fog.blood`, `test/helpers.mjs`, `test/helpers/`

## Acceptance Criteria

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 023` — Evidence: pending.
- [ ] AC-2 [local] Lines, dashed lines, wide lines, points and sprites match r188 on 99.9% of pixels within 2 levels. — proof: `node test/helpers.mjs` — Evidence: pending.
- [ ] AC-3 [local] Each helper has the same vertices as r188 after its target moved. — proof: `node test/helpers.mjs` — Evidence: pending.
- [ ] AC-4 [local] Rays against lines, points and sprites give the r188 hits, and the native host gives the same pictures. — proof: `node test/helpers.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Lines and helpers | `scene.add(AxesHelper.new(5.0))` → line draw | New | AC-2 |

## Execution Phases

#### Phase 1: Objects

**Status:** NOT STARTED
**Implementation:** Lines, points, sprites, fog.

- [ ] Object pictures match r188 — proof: `node test/helpers.mjs` — covers AC-2, AC-4.

#### Phase 2: Helpers

**Status:** NOT STARTED
**Implementation:** All helper classes.

- [ ] Helper vertices match r188 — proof: `node test/helpers.mjs` — covers AC-1, AC-3.
