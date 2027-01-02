# PRD-056 — A change that makes frames slower fails a test

**Status:** NOT STARTED
**Release:** [v1.10.0](../../releases/v1.10.0.md) (phase 1), [v1.12.0](../../releases/v1.12.0.md) (phase 2)
**Priority:** P2 — no test sees new allocations in the frame of the renderer, and a speed check needs a quiet machine and minutes of time (AC-1, AC-2).
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-025 (frame cost), PRD-031 (Android release build)

## Context

The [charter](../../../CHARTER.md) says "Reuse storage and measure copies". The measurement contract of the [PRD index](../README.md) says that a warm frame has no heap growth and no allocation for each draw.

| Fact | Source |
|---|---|
| Some tests compare the size of the memory before and after. This finds a leak, and not an allocation that is freed again | `test/animation.mjs`, `test/animation/api.mjs` |
| Blood counts allocations, their bytes and buffer copies for each thread: `std.perf.heap_allocs()`, `heap_bytes()`, `buffer_copies()` | `std/perf.blood` of our pinned Blood |
| Allocation counts do not depend on the load of the machine. Frame times do: one build changed by up to 1.8 times | [performance page](../../performance/README.md) |
| No speed of a real phone is known | [PRD-043](PRD-043-matched-benchmarks.md#blocked-on) |
| `threenative-engine` reads temperature, battery and heat limits of an Android phone with `adb` | `deviceMetrics.ts` |

**Not measured yet:** how many allocations a warm frame makes today, and if the counters work in Wasm.

## Solution

1. **A frame budget.** `test/frame-budget.mjs` runs the stress scene, 10,000 moving meshes, instanced boxes and 120 walking characters for 120 warm frames. It reads the three counters before and after each of the next 60 frames. `test/frame-budget.json` holds the largest allowed value for each scene.
2. **The budget only goes down.** A higher value fails and prints the scene, the old and the new number. A lower value asks for the new number in the file.
3. **Remove the allocations that the first run finds**, where a profile shows a gain.
4. **A phone script.** `tools/phone` installs the stress app, runs it for ten minutes, and writes one row each ten seconds: frame time, temperature, heat status, battery level and charge. The report says when the phone became slower because of heat.

## Non-Goals

- A limit for frame times in a test. The alternating runs stay the proof for speed.
- [Tracy](https://github.com/wolfpld/tracy). `perf` and the V8 profiler found each slow function until now. Open this again when a cost between threads stays hidden from them.
- iPhone, and game tests, which BloodVolt PRD-052 has.

## Acceptance Criteria

- [ ] AC-1 [local]: The allocations, bytes and copies of a warm frame are in `test/frame-budget.json` for the four scenes, and three runs give the same numbers. — proof: `node test/frame-budget.mjs` — Evidence: pending.
- [ ] AC-2 [local]: One added allocation for each draw fails the test and names the scene. — proof: `node test/frame-budget.mjs`, with the added line on a temporary copy — Evidence: pending.
- [ ] AC-3 [local]: The test takes at most 60 s after the build, also at a load of 20. — proof: `time node test/frame-budget.mjs` — Evidence: pending.
- [ ] AC-4 [local]: `tools/phone` writes a complete report from the Android emulator, and stops with a clear message when a value is missing. — proof: `node test/phone.mjs` — Evidence: pending.

## Blocked on

- The ten-minute report of a real phone. No phone is connected to this machine. — unblocked by João with a phone.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Frame budget | `node test/frame-budget.mjs`, and the release gates of each version | New | AC-1 to AC-3 |
| Phone report | `tools/phone` → `tools/native/build … android-arm64` → `adb` | New | AC-4 |

## Execution Phases

#### Phase 1: The budget

**Status:** NOT STARTED
**Files:** test/frame-budget.mjs (new), test/frame-budget/ (new), test/frame-budget.json (new)
**Implementation:** Check first that the counters work in Wasm. When they do not, run the test on the native library, as `bench/frame-cost` does.

- [ ] A new allocation in the frame fails a test. — proof: `node test/frame-budget.mjs` — covers AC-1, AC-2, AC-3.

#### Phase 2: The phone script

**Status:** NOT STARTED
**Files:** tools/phone (new), test/phone.mjs (new)
**Implementation:** Parse `dumpsys battery` and `dumpsys thermalservice`. Check the parser with saved output too.

- [ ] One command makes the report. — proof: `node test/phone.mjs` — covers AC-4.

## References

- [Allocation check in Blood](https://github.com/virajshoor/bloodengine/blob/main/engine/math/src/mem_audit.blood#L19-L64)
- [ThreeNative device measurements](https://github.com/ThreeNativeHQ/threenative-engine/blob/main/packages/playtest/src/runner/deviceMetrics.ts#L133-L242)
