# PRD-012 — One generic GPU executor for each host

**Status:** DONE
**Priority:** P1 — New materials, textures and passes need host changes today, so every render lane waits for this.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011
**Lane:** opus. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-012.md)

## Context

`host/web/gpu/lit.js`, `replay.js` and `host/native/src/frame.rs` each hold hand-made pipelines, buffers and passes. Each new material would need the same work twice, in JavaScript and in Rust.

## Solution

Blood sends descriptors. The hosts only execute them, and hold no scene, material or light logic.

- One command stream for each frame: create and destroy buffer, texture, view, sampler, bind group layout, bind group, shader module, render pipeline and compute pipeline. Write a buffer or texture from an address. Begin a pass, set state, draw (indexed, instanced, indirect), dispatch, copy and read back. IDs come from Blood.
- Keep one host call for each frame and zero calls back ([charter](../../../CHARTER.md) rule 4). Reuse the address format of PRD-010, so native and Wasm share it.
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
- [x] AC-2 [local] One Blood program that uses a texture, a sampler, an instanced draw, an MSAA target and a compute dispatch gives the same pixels and the same readback bytes in Chromium and in the native Linux host. — proof: `node test/gpu.mjs` — Evidence: 2026-12-28: `Native against Chromium`: 0 of 921,600 pixels differ. The 64 readback values are correct in both hosts.
- [x] AC-3 [local] The matched hand-written WebGPU page of the test gives the same pixels. — proof: `node test/gpu.mjs` — Evidence: 2026-12-28: `Blood against WebGPU by hand`: 0 of 921,600 pixels differ, against `test/gpu/page.js`.
- [x] AC-4 [local] 600 warmed frames make 600 host calls, zero Wasm imports, zero new GPU objects and zero Wasm memory growth. — proof: `node test/gpu.mjs` — Evidence: 2026-12-28: `600 frames {"calls":600,"objects":0,"views":0,"imports":0,"grew":false}` in Chromium.
- [x] AC-5 [local] 100 create and destroy cycles return the live object count to the start value, and a shader error, a validation error and a lost device each show an error with the object ID. — proof: `node test/gpu.mjs` — Evidence: 2026-12-28: 42 live objects before and after 100 cycles in both hosts. The shader and the validation error name object 46 in the page, in the native log and in the app. An unknown sampler filter and two texture writes with too little data do the same, and the app continues to draw. Device loss names object 0, which is the device: the page test and a Rust test prove it.
- [x] AC-6 [local] The existing pictures do not change. — proof: `for t in cube render stress native; do node test/$t.mjs; done` — Evidence: 2026-12-28: exit 0 for all four. `cube` and `render`: 0 differing pixels. `stress` and `native`: 100.00% within the limit of each r188 view. `instances`, `crowd`, `shadow`, `threads` and `lit` also pass.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| GPU commands | Blood `src/gpu/` → frame stream → `exec.js` or `exec.rs` | New, beside `lit`. PRD-003 removes the old path | AC-2 |

## Execution Phases

#### Phase 1: Browser executor

**Status:** DONE
**Implementation:** Define the command words in `src/gpu/`, then replay them in `host/web/gpu/exec.js`.

- [x] The test program renders in Chromium — proof: `node test/gpu.mjs` — covers AC-1, AC-3, AC-4. — Evidence: exit 0 on 2026-12-28.

#### Phase 2: Native executor

**Status:** DONE
**Implementation:** Replay the same words with `wgpu` in `host/native/src/exec.rs`.

- [x] The same program and `examples/cube` render natively with the browser pixels — proof: `node test/gpu.mjs` — covers AC-2. — Evidence: 0 differing pixels for both on 2026-12-28. The window of each app runs without an error.

#### Phase 3: Failure and lifetime

**Status:** DONE
**Implementation:** Return errors in the frame input. Count live objects.

- [x] Errors and disposal behave as listed, and the old path still passes — proof: `node test/gpu.mjs` — covers AC-5, AC-6. — Evidence: exit 0 on 2026-12-28.

## Decisions

- **Frame version 4.** The first word of the frame selects the path. Version 3 is an older renderer frame. A version 4 frame has a header of 16 words with the size and the address of three streams: creates, commands, destroys. The streams stay in Blood memory, so there is no copy and no size limit.
- **IDs.** 0 is the device or no object, 1 is the canvas texture, 2 its view, 3 its sRGB view. Blood gives IDs from 4 and uses an ID again only after the frame that destroyed it.
- **WebGPU names travel as text.** Only the rare create commands contain them, so no host needs a table of formats or states. `wgpu` reads the same names with its `serde` feature.
- **Frame input in the output buffer.** The host writes errors, finished reads and events into the output buffer before the frame call. A frame stays one host call. Kinds 16 to 31 belong to `input` and 32 to 47 to `assets`.
- **A destroyed buffer cancels its read.** The app can then free the target of the read at once.
- **A failed object does not stop the app.** The host reports the error once, with the object ID, and marks the object as failed. Commands that need it do nothing. Only an invalid stream stops the host. In a frame that creates objects, the browser host waits for the answer of the GPU before it runs the commands. Other frames do not wait.
- **The native window gets its canvas texture before it calls the app.** A frame that the app made contains new objects and writes, so the host must not drop it.
- **Native pipelines compile in the frame that creates them.** `wgpu` 31 has no asynchronous compile call. Both hosts wait for the pipeline before the first draw with it. The browser does not block its main thread.
- **`host/native/src/basic.rs` is temporary.** It draws the version 3 cube frames through the executor. PRD-003 deletes it with `replay.js`.
- **Not included, because no criterion needs them:** query sets, render bundles, the `normalized` tier 1 formats, and version 4 frames on the second thread (`?threads=2`, `STRESS_THREADS=2`). PRD-003 connects the threads when it moves the renderer.
- **`SRGBColorSpace` and `LinearSRGBColorSpace` stay in `src/render/renderer.blood`,** which this lane does not own.
