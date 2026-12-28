# PRD-017 — Cameras, picking and controls

**Status:** NOT STARTED
**Priority:** P1 — `OrbitControls` is in 175 of the 254 WebGPU examples.
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-002, PRD-012, PRD-013
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-017.md)

## Context

`PerspectiveCamera` has a part of the API. `Raycaster` works only on a loaded file. No input reaches a Blood app through the public API.

## Solution

- Port the camera classes, `Timer` and `Clock` on scene handles.
- `Raycaster.intersectObject(object, recursive)` works on every object type that a lane adds: each type gives one `raycast` function. Sort and filter as r188.
- The `input` host module sends pointer, wheel, key and resize events in the frame input, with the DOM names and values. `renderer.domElement` is the event target, so `OrbitControls.new(camera, renderer.domElement)` reads as in Three.js.
- Port `OrbitControls`, `FirstPersonControls` and `TransformControls` with the r188 defaults.
- The native host sends the same events from `winit`.
- Remove `fromRotation` and `fromQuaternion` from `src/math/transform.blood`.

**Files this lane owns:** `src/cameras/`, `src/core/raycaster.blood`, `src/core/timer.blood`, `src/controls/`, `host/web/input.js`, `host/native/src/input.rs`, `test/cameras.mjs`, `test/cameras/`, `test/controls.mjs`, `test/controls/`

## Acceptance Criteria

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 017` — Evidence: pending.
- [ ] AC-2 [local] Projection matrices, view offsets and `setFromCamera` rays match r188. — proof: `node test/cameras.mjs` — Evidence: pending.
- [ ] AC-3 [local] Seeded rays give the same sorted hits as r188 on meshes, instanced meshes and skinned meshes. — proof: `node test/cameras.mjs` — Evidence: pending.
- [ ] AC-4 [local] The same scripted drag, wheel, key and touch events give the same camera path as r188 `OrbitControls`, with damping, limits and zoom. — proof: `node test/controls.mjs` — Evidence: pending.
- [ ] AC-5 [local] The native host gives the same camera path for the same events. — proof: `node test/controls.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Controls | Host events → frame input → `OrbitControls` → camera handle | New | AC-4 |

## Decisions

- 2026-12-28 (coordinator): the culling of skinned meshes by their posed skeleton moves to PRD-003 as AC-11. `src/render/lit.blood` culled by the mesh node before this PRD too, and PRD-003 replaces that file. Picking already uses the posed skeleton.
- 2026-12-28 (coordinator): the `TBLITD1` frame dump has no compatibility promise. `test/lit.mjs` writes it fresh for each native run and deletes it, no dump is stored in the repo, and PRD-003 removes the format. Writer and reader change together.
- 2026-12-28 (coordinator): the drawing of `DoubleSide` and `BackSide` materials is in PRD-003 and PRD-018 part b. Picking and the glTF loader already follow `material.side`.

## Execution Phases

#### Phase 1: Cameras and time

**Status:** NOT STARTED
**Implementation:** Camera classes, `Timer`, `Clock`.

- [ ] Camera values match r188 — proof: `node test/cameras.mjs` — covers AC-2.

#### Phase 2: Picking

**Status:** NOT STARTED
**Implementation:** `Raycaster` on every object type.

- [ ] Hits match r188 — proof: `node test/cameras.mjs` — covers AC-3.

#### Phase 3: Input and controls

**Status:** NOT STARTED
**Implementation:** Host events, then the three controls.

- [ ] Control paths match r188 in both hosts — proof: `node test/controls.mjs` — covers AC-1, AC-4, AC-5.
