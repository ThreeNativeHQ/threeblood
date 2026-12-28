# PRD-021 — The TSL function library and compute

**Status:** NOT STARTED
**Priority:** P2 — This is the largest work list, and it needs only the node core.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-005
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-021.md)

## Context

PRD-005 gives the node graph, the types, the WGSL builder and about 70 core functions. The library has about 1,100 more members.

## Solution

Port the functions from `node_modules/three/src/nodes/` one folder at a time, most used first. Each function builds nodes, or calls one WGSL function that the builder adds once.

- Keep the r188 names and argument order. Dynamic JavaScript arguments become default parameters or one trait-typed parameter.
- One test table drives all functions: name, inputs, output type. The test runs each function in r188 and in Blood as a compute shader on the same adapter and compares the numbers. Add rows, not files.
- Then storage buffers, atomics, barriers, workgroup values, subgroup functions and `compute`.
- Node classes that a work list row names get a Blood type only when an app can hold one.

**Files this lane owns:** `src/nodes/library/`, `src/nodes/compute/`, `src/tsl.blood`, `test/tsl.mjs`, `test/tsl/`

## Non-Goals

- Node classes that no official example uses. They are in the "after v1" map.

## Acceptance Criteria

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 021` — Evidence: pending.
- [ ] AC-2 [local] Each pure function gives the r188 numbers within 1e-5 relative error for 64 seeded inputs on the same adapter. — proof: `node test/tsl.mjs` — Evidence: pending.
- [ ] AC-3 [local] A storage buffer particle step and an atomic counter give the r188 buffer content after 100 dispatches. — proof: `node test/tsl.mjs` — Evidence: pending.
- [ ] AC-4 [local] The native host gives the same numbers. — proof: `node test/tsl.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| TSL library | `material.colorNode = mix(...)` → builder → WGSL | Extends PRD-005 | AC-2 |

## Execution Phases

#### Phase 1: Math, color and noise

**Status:** NOT STARTED
**Implementation:** Math, operators, packing, blending, tone mapping, hash, noise, MaterialX functions.

- [ ] These rows match r188 — proof: `node test/tsl.mjs` — covers AC-2.

#### Phase 2: Scene inputs

**Status:** NOT STARTED
**Implementation:** Accessors, camera, model, screen, depth, fog, texture and reference nodes.

- [ ] These rows match r188 — proof: `node test/tsl.mjs` — covers AC-1.

#### Phase 3: Compute

**Status:** NOT STARTED
**Implementation:** Storage, atomics, workgroups, subgroups, dispatch.

- [ ] Compute results match r188 in both hosts — proof: `node test/tsl.mjs` — covers AC-3, AC-4.
