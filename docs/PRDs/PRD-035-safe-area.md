# PRD-035 — An app knows the safe area of a phone, and draws at its full resolution

**Status:** NOT STARTED
**Priority:** P2 — on a phone with a notch, an app cannot keep its buttons away from it (AC-1, AC-2).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-024 (the screen record)

## Context

The engine on top of ThreeBlood asked for this on 2026-12-31. Read in the code on that day, not yet run:

- No host reports the safe area.
- The resolution needs no new host code. The screen record (kind 29) has the ratio of the display, times 1000, in word 6. `renderer.setPixelRatio()` gives a bigger canvas, and `host/web/gpu/exec.js` keeps its CSS size. As in r188, the app makes that call, and pointer events stay in CSS pixels. No test covers a ratio other than 1.

## Solution

1. Both hosts send a new record with four whole numbers in canvas pixels: the left, top, right and bottom inset. The screen record does not change, so its readers still work. The hosts send it when the app asks for the screen, and again after a change, such as a rotation.
2. Browser: `env(safe-area-inset-*)`, with `viewport-fit=cover` in the page. Native: `SDL_GetWindowSafeArea`.
3. A browser test at ratio 3 proves the resolution.

## Non-Goals

- A change of the default ratio. Three.js programs set it themselves.
- Pointer positions in canvas pixels.

## Acceptance Criteria

- [ ] AC-1 [local]: In Chromium with set insets, the app gets the four values, and new values after a rotation. Without insets it gets four zeros. — proof: `node test/screen.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The Linux host gives the values of `SDL_GetWindowSafeArea`, and sends them again after `SDL_EVENT_WINDOW_SAFE_AREA_CHANGED`. — proof: `node test/screen.mjs` — Evidence: pending.
- [ ] AC-3 [local]: At a device ratio of 3, an app that passes the reported ratio to `setPixelRatio` has a canvas of 3 times the CSS size in each direction, the CSS size does not change, and a pointer event still has CSS pixels. — proof: `node test/screen.mjs` — Evidence: pending.
- [ ] AC-4 [local]: The GPU time of the stress scene at ratio 1 and ratio 3 is recorded here. — proof: one short paired run with the card lock — Evidence: pending.

## Blocked on

- The insets of a real phone. — unblocked by João, with a phone.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Safe area | `host/web/gpu/screen.js` and `host/blood/window.blood` → a new record → the app | Added beside the screen record | AC-1, AC-2 |

## Execution Phases

#### Phase 1: The record and its test

**Status:** NOT STARTED
**Files:** host/web/gpu/screen.js, host/web/gpu/index.html, host/blood/sdl.blood, host/blood/window.blood, test/screen.mjs, test/screen/
**Implementation:** Write the failing checks in `test/screen.mjs` first.

- [ ] `node test/screen.mjs` passes with the new checks. — covers AC-1 to AC-4.
