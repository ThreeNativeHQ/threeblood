# PRD-001 — Blood-only authoring and the Wasm frame contract

**Status:** IN PROGRESS  
**Priority:** P1 — Every scene depends on a usable Blood API and bounded browser calls.  
**Complexity:** 9 (HIGH)  
**Owner:** ThreeBlood engineering  
**Depends on:** None

## Context

João selected Anomaly Blood and browser Wasm for v1. Start with revision 037eb2aa20363c98c916fedfe5dfd4d4d20b1e56. Check its [Wasm build](https://github.com/anomalyco/blood/blob/dev/bench/wasm/README.md) and [export rules](https://github.com/anomalyco/blood/blob/dev/docs/guide/ffi.md). Blood ownership makes mutable references after scene.add the first design risk.

## Solution

Compile a small real consumer before generating bindings. Compare stable engine-owned objects accessed through typed Blood values against scoped access if required by the compiler. A copied transform that silently stops updating its mesh fails. Require direct cube.position.x edits after scene.add(cube). Apply the charter if the compiler prevents this. Keep browser-specific imports private.

Apply the [r188 compatibility and measurement rules](README.md).

## Non-Goals

- Native distribution, JS library compatibility and production rendering.

## Acceptance Criteria

- [x] AC-1 [local] The README counts reproduce in Node and Chromium as applicable. — proof: `node test/contract.mjs` — Evidence: Node 20.19.6 and Chromium 161 matched 443, 637 and 702 ESM names, 1337 distinct. CommonJS and add-on counts passed.
- [ ] AC-2 [local] A clean consumer with only Blood sources and package metadata builds without Node. — proof: `node test/consumer.mjs` — Evidence: pending.
- [ ] AC-3 [local] Across 600 warmed frames at 1 and 10,000 simulated draws, meet the README budget. — proof: `node test/boundary.mjs` — Evidence: pending.
- [ ] AC-4 [local] Chromium shows a changed marker after post-add mutation, with one engine instance. — proof: `node test/consumer.mjs` — Evidence: pending.
- [ ] AC-5 [local] Invalid lengths cause zero draws. — proof: `node test/boundary.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| API inventory | r188 reference → Blood inventory | test/reference/ | AC-1 |
| Blood authoring | Blood example → generated site | workspace.blood | AC-2, AC-4 |
| Frame protocol | browser animation tick → Blood frame → host decoder | src/frame.blood | AC-3, AC-5 |

## Execution Phases

#### Phase 1: API inventory

**Status:** IN PROGRESS  
**Files:** test/reference/, api/r188/, test/contract.mjs  
**Implementation:** A removed method fails with its exact path. Lock the npm reference to 0.188.0. Walk exports, prototypes, inherited members, representative instance fields, docs and overloads. Classify each as exact, syntax translation, host constraint or missing with owning PRD and fixture. Include deprecations and alias paths. Tag each entry as arena, later or WebGL-only. Require complete behavior fixtures for the arena subset in v1.

- [ ] API inventory passes through r188 reference → Blood inventory — proof: `node test/contract.mjs` — covers AC-1.

#### Phase 2: Blood authoring

**Status:** NOT STARTED  
**Files:** workspace.blood, examples/probe/, tools/web/, test/consumer.mjs  
**Implementation:** Pin compiler, Clang and wasm-ld. Build app and library together for wasm32-unknown-unknown with exported memory. Package the host and HTML automatically. Compile the README mutation with a minimal scene and render a moving marker.

- [ ] Blood authoring passes through Blood example → generated site — proof: `node test/consumer.mjs` — covers AC-2, AC-4.

#### Phase 3: Frame protocol

**Status:** NOT STARTED  
**Files:** src/frame.blood, host/web/, test/boundary.mjs  
**Implementation:** A synthetic extra import trips the counter. Use a bounded input region and versioned output header with offsets, lengths and generation. Validate ranges before browser calls. Refresh views after growth. Reject malformed commands before submission. Count imports, exports, copied bytes and allocations in instrumented builds.

- [ ] Frame protocol passes through browser animation tick → Blood frame → host decoder — proof: `node test/boundary.mjs` — covers AC-3, AC-5.
