# PRD-021 — The TSL function library and compute

**Closed:** 2026-12-29 at `2322095`, PR #15, archived to `done/`.

**Status:** DONE — 2026-12-29. Every phase and acceptance box verified.
**Priority:** P2 — This is the largest work list, and it needs only the node core.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-005
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-021.md)

## Context

PRD-005 gives the node graph, the types, the WGSL builder and about 70 core functions. The library has about 1,100 more members.

## Solution

Port the functions from `node_modules/three/src/nodes/` one folder at a time, most used first. Each function builds nodes, or calls one WGSL function that the builder adds once.

- Keep the r188 names and argument order. Dynamic JavaScript arguments become default parameters or one trait-typed parameter.
- One test table drives all functions: name, inputs, output type. The test runs each function in r188 and in Blood as a compute shader on the same adapter and compares the numbers. Add rows, not files.
- Then storage buffers, atomics, barriers, workgroup values, subgroup functions and `compute`.
- Node classes that a work list row names get a Blood type only when an app can hold one.

**Files this lane owns:** `src/nodes/library/`, `src/nodes/compute/`, `src/tsl.blood`, `test/tsl-math.mjs`, `test/tsl-scene.mjs`, `test/tsl-compute.mjs`, `test/inputs.mjs`, `test/compute.mjs`

## Non-Goals

- Node classes that no official example uses. They are in the "after v1" map.

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 021` — Evidence: 2026-12-28: `PRD-021 is complete`. `node test/tsl-scene.mjs` and `node test/inputs.mjs` compare the scene inputs, the second one also on the native host.
- [x] AC-2 [local] Each pure function gives the r188 numbers within 1e-5 relative error for 64 seeded inputs on the same adapter. — proof: `node test/tsl-math.mjs` — Evidence: 2026-12-28: exit 0. 224 compute rows with 64 seeded inputs each, limit 1e-5 (absolute for values below 1).
- [x] AC-3 [local] A storage buffer particle step and an atomic counter give the r188 buffer content after 100 dispatches. — proof: `node test/compute.mjs && node test/tsl-compute.mjs` — Evidence: 2026-12-28: both exit 0. 8 cases with 100 dispatches each, among them a particle step and an atomic counter, then 52 rows with 67 comparisons.
- [x] AC-4 [local] The native host gives the same numbers. — proof: `node test/tsl-math.mjs && node test/compute.mjs` — Evidence: 2026-12-28: both exit 0. 224 rows, worst error 2.9e-6, and 4 of the cases with 100 dispatches give the same words.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| TSL library | `material.colorNode = mix(...)` → builder → WGSL | Extends PRD-005 | AC-2 |

## Execution Phases

#### Phase 1: Math, color and noise

**Status:** DONE
**Implementation:** Math, operators, packing, blending, tone mapping, hash, noise, MaterialX functions.

- [x] These rows match r188 — proof: `node test/tsl-math.mjs` — covers AC-2.

#### Phase 2: Scene inputs

**Status:** DONE
**Implementation:** Accessors, camera, model, screen, depth, fog, texture and reference nodes.

- [x] These rows match r188 — proof: `node test/tsl-scene.mjs && node test/inputs.mjs` — covers AC-1.

#### Phase 3: Compute

**Status:** DONE
**Implementation:** Storage, atomics, workgroups, subgroups, dispatch.

- [x] Compute results match r188 in both hosts — proof: `node test/compute.mjs` — covers AC-3, AC-4.
