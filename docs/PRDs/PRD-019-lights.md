# PRD-019 — Lights and shadows

**Status:** NOT STARTED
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

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 019` — Evidence: pending.
- [ ] AC-2 [local] Each light type matches the r188 picture on 99.9% of pixels within 2 levels. — proof: `node test/lights.mjs` — Evidence: pending.
- [ ] AC-3 [local] Each shadow type matches r188 on 99% of pixels within 8 levels, with moving and with static casters. — proof: `node test/lights.mjs` — Evidence: pending.
- [ ] AC-4 [local] The stress pictures stay at 99% or better, and frames in which nothing moves draw zero static casters into shadow maps. — proof: `node test/stress.mjs && node test/lights.mjs` — Evidence: pending.
- [ ] AC-5 [local] The native host gives the same pictures. — proof: `node test/lights.mjs && node test/native.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Shadows | `light.castShadow = true` → pass function → depth map | Replaces the cascade path of `lit.blood` | AC-4 |

## Execution Phases

#### Phase 1: Light types

**Status:** NOT STARTED
**Implementation:** All light nodes with one packed light buffer.

- [ ] Light pictures match r188 — proof: `node test/lights.mjs` — covers AC-1, AC-2.

#### Phase 2: Shadow types

**Status:** NOT STARTED
**Implementation:** Basic, PCF, VSM, cube shadows, cascades.

- [ ] Shadow pictures match r188 — proof: `node test/lights.mjs` — covers AC-3, AC-5.

#### Phase 3: Static shadow cache

**Status:** NOT STARTED
**Implementation:** Copy the static map, then draw moving casters.

- [ ] Static casters cost nothing when nothing moves, with the same pictures — proof: `node test/stress.mjs` — covers AC-4.
