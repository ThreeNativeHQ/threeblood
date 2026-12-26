# PRD-006 — Expand WebGPU compatibility after v1

**Status:** NOT STARTED  
**Priority:** P2 — A partial implementation must be distinguishable from applicable r188 WebGPU parity.  
**Complexity:** 9 (HIGH)  
**Owner:** ThreeBlood engineering  
**Depends on:** PRD-004, PRD-005

## Context

The add-ons barrel does not cover every subpath. TTFLoader imports remote opentype.js in r188. JS prototype patches, DOM nodes and browser permissions have no automatic Blood equivalent.

## Solution

Finish remaining core and add-on coverage by behavior. Exclude WebGL-only APIs and alternate renderers. Provide Blood types for browser resources and event targets. Supply required browser interactions through the packaged host. Map callbacks and customization points to Blood functions or typed hooks. Treat syntax translations separately from missing functionality. No silent stubs, CDN runtime dependencies or requirement for application JS.

Apply the [r188 compatibility and measurement rules](README.md).

## Non-Goals

- Native release and automatic tracking of later Three.js revisions.

## Acceptance Criteria

- [ ] AC-1 [local] Each applicable path maps to a tested Blood consumer. — proof: `node test/addons.mjs` — Evidence: pending.
- [ ] AC-2 [local] All non-device cases pass with zero missing behavior. — proof: `node test/release.mjs` — Evidence: pending.
- [ ] AC-3 [shared · engineering CI web-devices] Every required case within the WebGPU scope matches the same-device reference. — proof: `node test/web-devices.mjs` — Evidence: pending.
- [ ] AC-4 [local] OrbitControls receives queued input and a postprocessing chain matches the reference. — proof: `node test/addons.mjs` — Evidence: pending.
- [ ] AC-5 [local] List every syntax translation. — proof: `node test/release.mjs` — Evidence: pending.

## Blocked on

- AC-3 requires Safari, Android and XR device access. Engineering supplies web-devices results in this PRD. Keep device qualification open while required cases lack proof.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Add-on parity | Blood add-on imports → browser output | src/addons/ | AC-1, AC-4 |
| Release candidate | clean Blood project → static browser app | tools/web/ | AC-2, AC-5 |
| Device coverage | installed browsers → Blood examples | test/platforms/ | AC-3 |

## Execution Phases

#### Phase 1: Add-on parity

**Status:** NOT STARTED  
**Files:** src/addons/, assets/, api/r188/, test/addons.mjs  
**Implementation:** Missing aliases fail. Resolve the barrel and wildcards in a browser reference harness. Cover controls, loaders, exporters, WebGPU postprocessing and utilities. Reuse fixtures across aliases. Verify font assets, optional dependencies and licenses.

- [ ] Add-on parity passes through Blood add-on imports → browser output — proof: `node test/addons.mjs` — covers AC-1, AC-4.

#### Phase 2: Release candidate

**Status:** NOT STARTED  
**Files:** tools/web/, examples/, api/r188/, test/release.mjs  
**Implementation:** A removed export or extra hot-loop crossing fails the release check. Compile examples in a fresh environment without Node. Audit distribution for runtime dependencies. Run the pinned suite from a static origin in Chrome and Firefox. Include synchronous readbacks, cold start and streaming exceptions in the cost report.

- [ ] Release candidate passes through clean Blood project → static browser app — proof: `node test/release.mjs` — covers AC-2, AC-5.

#### Phase 3: Device coverage

**Status:** NOT STARTED  
**Files:** test/platforms/, test/web-devices.mjs  
**Implementation:** Record versioned visual and performance verdicts. Run Safari on macOS and iOS, Chrome on Android and an XR session on supported hardware. Include audio permission, touch, background resume and WebGPU availability. Record platform-specific limits against r188.

- [ ] Device coverage passes through installed browsers → Blood examples — proof: `node test/web-devices.mjs` — covers AC-3.
