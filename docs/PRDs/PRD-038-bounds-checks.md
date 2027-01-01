# PRD-038 — The hot loops run without bounds checks, and a test keeps them so

**Status:** NOT STARTED
**Priority:** P3 — the gain is unknown. Phase 1 measures its upper limit before any code changes (AC-1).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-025, and PRD-036 for `src/render/draw.blood`

## Context

Blood checks each index unless the compiler proves it safe. `0xHayd3n/threert` proves its kernels with `requires` contracts and rejects a build that has a check left. Its claimed gains of 8 to 17% are not verified, and its kernels are plain loops over arrays.

Found on 2026-12-31 with Blood 0.0.23:

- `src/` has no `requires` contract. Many files use `@overflow(wrap)`.
- The `frame` function of `bench/frame-cost` has 1,602 calls to trap functions after inlining. This number says nothing about time.
- `blood profile --prove <function>` reports one function. `--fn` and `--limit` are refused. For `three.Frame.pass`, which has indexes in loops, it reported "0 proved, 0 checked". The tool may not see all checks, so read the machine code too.

## Solution

1. Find the upper limit. In a copy outside the repository, remove the checks of the five functions that use the most time in `bench/frame-cost` (cubes and rigs), by any unsafe means. Measure the cycles of the frame.
2. Continue only when this limit is at least 5% of the cycles in one of the two cases. If not, write the numbers here and close the PRD as rejected.
3. Add `requires` contracts, slices with a known length, or a loop over the values, where step 1 showed a gain. Use no unsafe read in the repository.
4. A test lists the proved functions and fails when one has a check again.

## Non-Goals

- All of `src/`. Only the functions of step 1.
- Changes to the compiler.

## Acceptance Criteria

- [ ] AC-1 [local]: This PRD has the upper limit for cubes and rigs, with the five functions, their share of the cycles and their number of checks. — proof: `bench/frame-cost/run` on `main` and on the copy, seven alternating pairs — Evidence: pending.
- [ ] AC-2 [local]: The chosen functions have no check left in their loops, and the test fails when a contract is removed. — proof: `node test/bounds.mjs` — Evidence: pending.
- [ ] AC-3 [local]: The cycles of the case fall by at least 3% against `main`, and the other case does not rise by more than 1%. — proof: `bench/frame-cost/run`, seven alternating pairs — Evidence: pending.
- [ ] AC-4 [local]: The command stream of both cases is byte for byte the same as on `main`. — proof: a compare of the output of 600 frames — Evidence: pending.

## Integration Ledger

Integration: unchanged — the same functions run with the same results.

## Execution Phases

#### Phase 1: The upper limit

**Status:** NOT STARTED
**Files:** this PRD
**Implementation:** Change no file of the engine.

- [ ] The numbers are here, with the decision to continue or to stop. — covers AC-1.

#### Phase 2: The contracts and their test

**Status:** NOT STARTED
**Files:** the files of the chosen functions, test/bounds.mjs
**Implementation:** Start after PRD-036 is on `main` when a function is in `src/render/draw.blood`.

- [ ] `node test/bounds.mjs` and the related tests pass. — covers AC-2, AC-3, AC-4.
