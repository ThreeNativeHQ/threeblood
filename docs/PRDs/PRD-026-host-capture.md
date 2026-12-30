# PRD-026 — Host microphone capture and display sync

**Status:** IN PROGRESS
**Priority:** P1 — Unity applications need microphone samples and live presentation control.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-024

## Context

Keep the v1.1.2 streams compatible. Blood owns clip storage and looping. Hosts own permission, device lifetime and presentation.

## Solution

#### Phase 1 — Capture
**Status:** IN PROGRESS
- [ ] Add Blood commands and frame records, a zero-output browser worklet and Linux capture. Test a synthetic 440 Hz source.

#### Phase 2 — Presentation
**Status:** NOT STARTED
- [ ] Switch Linux presentation at runtime and pace browser callbacks. Browser 0 behaves like 1 because the compositor controls sync.

## Acceptance Criteria

- [ ] AC-1 [local] Both hosts list devices with rates and start by ID only on request. Return mono f32 with absolute sample offsets and started, stopped and denied records. Release late grants. Keep samples off speakers. Proof via synthetic capture tests.
- [ ] AC-2 [local] Blood switches 0, 1 and 2 while drawing. Linux changes presentation and paces alternate refreshes. Browser 2 skips alternate animation callbacks. Proof via screen tests.
