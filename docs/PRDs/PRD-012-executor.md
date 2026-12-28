# PRD-012 — One generic GPU executor for each host

**Status:** IN PROGRESS
**Priority:** P1 — New materials, textures and passes need host changes today, so every render lane waits for this.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011
**Lane:** opus. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-012.md)

## Context

`host/web/gpu/lit.js`, `replay.js` and `host/native/src/frame.rs` each hold hand-made pipelines, buffers and passes. Each new material would need the same work twice, in JavaScript and in Rust.

## Solution

Blood sends descriptors. The hosts only execute them, and hold no scene, material or light logic.

- One command stream for each frame: create and destroy buffer, texture, view, sampler, bind group layout, bind group, shader module, render pipeline and compute pipeline. Write a buffer or texture from an address. Begin a pass, set state, draw (indexed, instanced, indirect), dispatch, copy and read back. IDs come from Blood.
- Keep one host call for each frame and zero calls back ([charter](../../CHARTER.md) rule 4). Reuse the address format of PRD-010, so native and Wasm share it.
- `src/gpu/` is the Blood side: a small typed encoder on `std.web.root(5)`. Map every r188 constant of the work list to the WebGPU value.
- Pipelines compile asynchronously in the host. The first frame that needs one waits, as r188 does.
- Split the host pages into modules with one import each: `exec`, `input`, `assets`. Later lanes then edit only their own module. `input` and `assets` start empty, in `host/web/input.js`, `host/web/assets/`, `host/native/src/input.rs` and `host/native/src/assets.rs`.
- Shader errors, validation errors and device loss come back in the next frame input with the ID of the object that caused them.
- The native host opens a window for any app. Today it stops with `STRESS_MODE= is not handled yet` for the cube. Keep the stress options for `tools/stress-gate.py`.
- Keep the old `lit` path working. PRD-003 moves the renderer over and deletes it.

**Files this lane owns:** `src/gpu/`, `src/constants.blood`, `host/web/`, `host/native/`, `test/gpu.mjs`, `test/gpu/`

## Non-Goals

- Scene, material or light logic in a host.
- WebGL or a software fallback.

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 012` — Evidence: `PRD-012 is complete`, 208 of 208. `test/gpu/constants.mjs` compares 225 constant values and 3727 WebGPU values with the r188 sources.
- [ ] AC-2 [local] One Blood program that uses a texture, a sampler, an instanced draw, an MSAA target and a compute dispatch gives the same pixels and the same readback bytes in Chromium and in the native Linux host. — proof: `node test/gpu.mjs` — Evidence: pending.
- [ ] AC-3 [local] The matched hand-written WebGPU page of the test gives the same pixels. — proof: `node test/gpu.mjs` — Evidence: pending.
- [ ] AC-4 [local] 600 warmed frames make 600 host calls, zero Wasm imports, zero new GPU objects and zero Wasm memory growth. — proof: `node test/gpu.mjs` — Evidence: pending.
- [ ] AC-5 [local] 100 create and destroy cycles return the live object count to the start value, and a shader error, a validation error and a lost device each show an error with the object ID. — proof: `node test/gpu.mjs` — Evidence: pending.
- [ ] AC-6 [local] The existing pictures do not change. — proof: `for t in cube render stress native; do node test/$t.mjs; done` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| GPU commands | Blood `src/gpu/` → frame stream → `exec.js` or `exec.rs` | New, beside `lit`. PRD-003 removes the old path | AC-2 |

## Execution Phases

#### Phase 1: Browser executor

**Status:** NOT STARTED
**Implementation:** Define the command words in `src/gpu/`, then replay them in `host/web/gpu/exec.js`.

- [ ] The test program renders in Chromium — proof: `node test/gpu.mjs` — covers AC-1, AC-3, AC-4.

#### Phase 2: Native executor

**Status:** NOT STARTED
**Implementation:** Replay the same words with `wgpu` in `host/native/src/exec.rs`.

- [ ] The same program and `examples/cube` render natively with the browser pixels — proof: `node test/gpu.mjs` — covers AC-2.

#### Phase 3: Failure and lifetime

**Status:** NOT STARTED
**Implementation:** Return errors in the frame input. Count live objects.

- [ ] Errors and disposal behave as listed, and the old path still passes — proof: `node test/gpu.mjs` — covers AC-5, AC-6.
