# PRD-035 — An app knows the safe area of a phone, and draws at its full resolution

**Status:** DONE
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

## Frame input

Command 97 (`windowReport()`) requests records 29 and 31. Record 29 keeps its layout.
Record 31 has six `u32` words, including the header.

| Kind | Word count | Payload 0 | Payload 1 | Payload 2 | Payload 3 |
|---|---|---|---|---|---|
| 31 | 6 | left | top | right | bottom |

Each value is the distance from the canvas edge in drawing buffer pixels. Read it with
`record.word(0)` through `record.word(3)`. Four zeros mean the whole canvas is safe.
After the first request, use the latest record 31 even if record 29 did not change.
The browser scales CSS insets by the ratio of the drawing buffer size to the CSS size.
SDL gives a rectangle in window units. The host multiplies the margins by the window pixel density.

## Non-Goals

- A change of the default ratio. Three.js programs set it themselves.
- Pointer positions in canvas pixels.

## Acceptance Criteria

- [x] AC-1 [local]: In Chromium with set insets, the app gets the four values, and new values after a rotation. Without insets it gets four zeros. — proof: `node test/screen.mjs` — Evidence: Chromium gave zeros, then 3, 6, 9, 12 and 12, 3, 6, 9 canvas pixels after the viewport turned. The old host timed out at the first zero report.
- [x] AC-2 [local]: The Linux host gives the values of `SDL_GetWindowSafeArea`, and sends them again after `SDL_EVENT_WINDOW_SAFE_AREA_CHANGED`. — proof: `node test/screen.mjs` — Evidence: The old host timed out at the request. On Xvfb, record 31 gave four zeros at 1280 × 720 and again when SDL changed the safe rectangle to 640 × 400.
- [x] AC-3 [local]: At a device ratio of 3, an app that passes the reported ratio to `setPixelRatio` has a canvas of 3 times the CSS size in each direction, the CSS size does not change, and a pointer event still has CSS pixels. — proof: `node test/screen.mjs` — Evidence: The app read 3000 from record 29. The canvas grew from 320 × 480 to 960 × 1440. Its CSS size stayed 320 × 480. The pointer gave 23, 41 at CSS position 23, 41.
- [x] AC-4 [local]: The GPU time of the stress scene at ratio 1 and ratio 3 is recorded here. — proof: one short paired run with the card lock — Evidence: See the GPU times below.

## GPU times

One pair with the exclusive GPU lock on an NVIDIA GeForce RTX 2080. Chromium 159,
1280 × 720 CSS pixels, orbit view, one app thread. Two temporary builds of
`examples/stress` differed only in `setPixelRatio`. The browser timer in
`test/reference/arm.mjs` ran for 3 seconds after 2 seconds of warmup.
Both runs had the same scene counts and random state. All frames had GPU times.

| Ratio | Canvas | Frames | Median GPU time | 95th percentile |
|---|---|---|---|---|
| 1 | 1280 × 720 | 179 | 0.811 ms | 0.834 ms |
| 3 | 3840 × 2160 | 178 | 2.482 ms | 3.632 ms |

## Limits

A real phone and nonzero SDL insets remain untested.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Safe area | `host/web/gpu/screen.js` and `host/blood/window.blood` → a new record → the app | Added beside the screen record | AC-1, AC-2 |

## Execution Phases

#### Phase 1: The record and its test

**Status:** DONE
**Files:** host/web/gpu/screen.js, host/web/gpu/index.html, host/blood/sdl.blood, host/blood/window.blood, test/screen.mjs, test/screen/
**Implementation:** Write the failing checks in `test/screen.mjs` first.

- [x] `node test/screen.mjs` passed for AC-1 to AC-3. The paired stress run measured AC-4.
