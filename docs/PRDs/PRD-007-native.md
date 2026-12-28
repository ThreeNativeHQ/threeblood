# PRD-007 — After v1: Windows, macOS, Android and iOS hosts

**Status:** NOT STARTED  
**Priority:** P3 — v1 covers the browser and Linux. This starts after v1.  
**Complexity:** 9 (HIGH)  
**Owner:** ThreeBlood engineering  
**Depends on:** PRD-006

## Context

Linux works since PRD-010: a Rust `wgpu` host runs the same app and draws the same pictures. v1 keeps it equal to the browser. The other systems are after v1. The [Blood target table](https://github.com/anomalyco/blood/blob/dev/docs/targets.md) distinguishes tested platforms, experimental Windows and cross-compiled systems. Compiler output alone does not establish rendering support.

## Solution

Keep the Blood scene, simulation, graph and public API. Replace the browser host with a native surface, input, clock, filesystem and graphics adapter. Evaluate direct native submission against command replay. No WebView, Wasm runtime or JS engine. Retain the same Blood-facing renderer names and error semantics.

Apply the [r188 compatibility and measurement rules](README.md).

## Non-Goals

- Claiming blanket platform support from cross-compilation.

## Acceptance Criteria

- [ ] AC-1 [local] The cube, arena and stress apps run on Linux, accept input and release resources without app edits. — proof: `node test/native-linux.mjs` — Evidence: the stress app draws the r188 pictures (PRD-010, AC-8). PRD-004 and PRD-017 add the arena and input.
- [ ] AC-2 [shared · platform CI native-devices] Both unchanged examples pass lifecycle, state and image checks on each supported OS/architecture pair. — proof: `node test/native-devices.mjs` — Evidence: pending.
- [ ] AC-3 [shared · platform CI native-matrix] Every target has a run verdict or named blocker. — proof: `node test/native-matrix.mjs` — Evidence: pending.
- [ ] AC-4 [local] Record p50, p95 and peak memory versus same-machine web. — proof: `node test/native-linux.mjs` — Evidence: pending.
- [ ] AC-5 [shared · platform CI native-matrix] Each claimed port has a real device frame, input test and timing result. — proof: `node test/native-matrix.mjs` — Evidence: pending.

## Blocked on

- Platform engineering must provide SDKs, signing and physical runners for AC-2 and AC-3. Record unsupported toolchains explicitly and keep those ports open.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Linux reference | Blood app → Linux surface | host/native/ | AC-1, AC-4 |
| Desktop and mobile | native package → physical device | host/native/platforms/ | AC-2 |
| Remaining targets | platform build → capability matrix | host/native/targets/ | AC-3, AC-5 |

## Execution Phases

#### Phase 1: Linux reference

**Status:** NOT STARTED  
**Files:** host/native/, examples/cube/, test/native-linux.mjs  
**Implementation:** The Linux x64 host uses `wgpu` with Vulkan. Build the identical Blood cube and GLB app with a different target only. Compare state traces and visually review image differences against web.

- [ ] Linux reference passes through Blood app → Linux surface — proof: `node test/native-linux.mjs` — covers AC-1, AC-4.

#### Phase 2: Desktop and mobile

**Status:** NOT STARTED  
**Files:** host/native/platforms/, test/native-devices.mjs  
**Implementation:** Build-only targets remain unverified. Prioritize macOS Metal, Windows D3D12, Android Vulkan and iOS Metal. Track x64 and ARM64 where supported. Test resize, suspend, surface loss, touch and packaging on devices.

- [ ] Desktop and mobile passes through native package → physical device — proof: `node test/native-devices.mjs` — covers AC-2.

#### Phase 3: Remaining targets

**Status:** NOT STARTED  
**Files:** host/native/targets/, test/native-matrix.mjs  
**Implementation:** Reconcile the pinned compiler list including Linux musl, Catalyst, tvOS, visionOS and watchOS. Track any extra OS by SDK, toolchain, graphics support and access. Separate simulator from device results.

- [ ] Remaining targets passes through platform build → capability matrix — proof: `node test/native-matrix.mjs` — covers AC-3, AC-5.
