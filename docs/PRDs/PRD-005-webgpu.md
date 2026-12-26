# PRD-005 — WebGPU and typed shader graphs

**Status:** NOT STARTED  
**Priority:** P2 — The WebGPU and TSL interfaces need independent parity checks.  
**Complexity:** 9 (HIGH)  
**Owner:** ThreeBlood engineering  
**Depends on:** PRD-004

## Context

The r188 common Renderer rejects render before initialization. TSL builds graphs using dynamic JS conventions. Matching names alone cannot prove shader semantics.

## Solution

Use the same Blood graph, scene and command stream. Reuse the PRD-003 WebGPU decoder. Lower Blood shader graphs to WGSL. Preserve shared types across namespaces. Map dynamic swizzles and operators to compilable Blood expressions and document discrepancies. Require a WebGPU device.

Apply the [r188 compatibility and measurement rules](README.md).

## Non-Goals

- Native graphics backends.

## Acceptance Criteria

- [ ] AC-1 [local] Blood examples produce matching reference outputs. — proof: `node test/graphs.mjs` — Evidence: pending.
- [ ] AC-2 [local] Early render fails as in r188. — proof: `node test/gpu-life.mjs` — Evidence: pending.
- [ ] AC-3 [shared · engineering CI gpu-render] Hardware captures and compute output match r188. — proof: `node test/gpu-render.mjs` — Evidence: pending.
- [ ] AC-4 [local] Simulated loss discards stale handles. — proof: `node test/gpu-life.mjs` — Evidence: pending.
- [ ] AC-5 [shared · engineering CI gpu-render] The hardware run meets the README performance budgets. — proof: `node test/gpu-render.mjs` — Evidence: pending.

## Blocked on

- AC-3 and AC-5 require a verified WebGPU browser runner. Engineering provisions gpu-render and records adapter, driver and run link in this PRD.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Graph semantics | Blood TSL → shader generation | src/tsl/ | AC-1 |
| Initialization and recovery | Blood WebGPURenderer.init → render | src/render/webgpu.blood | AC-2, AC-4 |
| Hardware rendering | WebGPU browser → adapter | examples/gpu/ | AC-3, AC-5 |

## Execution Phases

#### Phase 1: Graph semantics

**Status:** NOT STARTED  
**Files:** src/tsl/, src/nodes/, test/graphs.mjs  
**Implementation:** A changed uniform reuses its pipeline and a type error points to the offending graph operation. Compile constants, uniforms, texture sampling, swizzles, control flow and compute graphs. Compare deterministic outputs and diagnostics. Cache shader variants independently of uniform values.

- [ ] Graph semantics passes through Blood TSL → shader generation — proof: `node test/graphs.mjs` — covers AC-1.

#### Phase 2: Initialization and recovery

**Status:** NOT STARTED  
**Files:** src/render/webgpu.blood, host/web/gpu/, test/gpu-life.mjs  
**Implementation:** Reject unsupported devices explicitly. Return async completion via input batches. Exercise early render, adapter rejection and device loss. Keep invalid resources out of replay.

- [ ] Initialization and recovery passes through Blood WebGPURenderer.init → render — proof: `node test/gpu-life.mjs` — covers AC-2, AC-4.

#### Phase 3: Hardware rendering

**Status:** NOT STARTED  
**Files:** examples/gpu/, test/gpu-render.mjs  
**Implementation:** Software fallback cannot pass. Run a textured node material, storage compute and multipass scene on a hardware-backed browser. Require adapter identity and backend selection. Compare against r188 WebGPU on the same adapter.

- [ ] Hardware rendering passes through WebGPU browser → adapter — proof: `node test/gpu-render.mjs` — covers AC-3, AC-5.
