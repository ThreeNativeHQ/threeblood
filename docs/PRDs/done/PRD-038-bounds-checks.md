# PRD-038 — The hot loops run without bounds checks, and a test keeps them so

**Status:** DONE — rejected at phase 1 (2026-12-31). The upper limit is below 5% of the cycles, so no code changed.
**Priority:** P3 — the gain is unknown. Phase 1 measures its upper limit before any code changes (AC-1).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-025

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

## Upper limit (phase 1)

**Decision: stop.** With every check of the program removed, the cycles fall by 2.2% to 2.9% for cubes and by 2.0% to 2.7% for rigs. The limit to continue was 5%.

Measured on 2026-12-31 at 2c46e0c with Blood 0.0.23 (#304e45c1), release, on a Ryzen 9 5900X. The processes could use one die only (CPUs 6 to 11 and 18 to 23). Other jobs ran at the same time: load 10 to 84.

### The five functions of each case

Shares are `perf record -e cycles:u -c 100000` samples of the 500 measured frames. A check is a call to a trap function in the machine code of the function, after inlining (`objdump -d`). It counts index, overflow and assertion checks.

| Case | Function | Share of cycles | Checks (index) |
|---|---|---|---|
| cubes | `Frame.mesh` | 32.2% | 9 (8) |
| cubes | `Frame.pass` | 22.6% | 29 (26) |
| cubes | `updateBelow` | 11.2% | 0 |
| cubes | `Frame.syncRows` | 9.1% | 9 (2) |
| cubes | `Frame.collect` | 7.7% | 32 (9) |
| rigs | `drawRig` | 52.5% | 0 |
| rigs | `Frame.collect` | 7.7% | 32 (9) |
| rigs | `Frame.mesh` | 6.4% | 9 (8) |
| rigs | `GpuCache.choose` | 3.8% | 12 (12) |
| rigs | `Frame.pass` | 2.0% | 29 (26) |

`drawRig`, the largest cost of the rigs case, has no check today. `updateBelow` has none.

### How the checks were removed

1. A copy outside the repository emitted the LLVM IR of `bench/frame-cost` (`blood build --emit ir`). Its `main` calls the bodies of `setup` and `frame`, because the IR holds only what `main` reaches.
2. The copy compiled the IR with the flags of its manifest and `-flto=thin`. Without ThinLTO the library used 19% more instructions than the library of Blood for cubes, so that build was not a fair baseline.
3. Each call to a trap function before `unreachable` was deleted, so LLVM removes the test and the branch. **hot** did this in the IR files of the seven functions above (1,111 calls). **all** did it in every file (12,020 calls). ThinLTO still inlines a few checked callees into **hot**, so **all** is the true upper limit.
4. The baseline went through the same steps with no call deleted. Both cases wrote the same number of command words in every build (62,500 and 74,000). The streams were not compared byte for byte.

### Measurements

Alternating pairs of the baseline and one copy, with `bench/frame-cost/drive.py` and the counters of `bench/frame-cost/run`.

Instructions (stable, spread under 0.1%):

| Copy | Cubes | Rigs |
|---|---|---|
| hot | -6.3% | -3.4% |
| all | -7.2% | -4.2% |

Cycles:

| Copy | Estimate | Cubes | Rigs |
|---|---|---|---|
| all | median of the one quiet set, 7 pairs | -2.9% (pairs -4.1% to -0.0%) | -2.0% (pairs -6.5% to +11.5%) |
| all | lowest run of 14 against lowest of 50 | -2.2% | -2.7% |
| hot | lowest run of 29 against lowest of 50 | -2.3% | -1.4% |

The other cycle sets are too noisy to use. Their medians run from -18% to +10%. A control with two builds of the unchanged code gave +4.9% for cubes, with pairs from -14% to +63%. The lowest run is the one with the least interference, because other jobs only add cycles.

The unchanged `bench/frame-cost/run` on 2c46e0c gave 6,947,877,184 instructions for cubes and 1,343,469,041 for rigs. The library used here gave 6,852,879,007 and 1,345,258,157.

Instructions fall more than cycles. A likely reason, not verified: the checks are branches that the processor predicts well.

## Non-Goals

- All of `src/`. Only the functions of step 1.
- Changes to the compiler.

## Acceptance Criteria

- [x] AC-1 [local]: This PRD has the upper limit for cubes and rigs, with the five functions, their share of the cycles and their number of checks. — proof: `bench/frame-cost/run` on `main` and on the copy, seven alternating pairs — Evidence: [Upper limit](#upper-limit-phase-1). The copy was built from IR, and the pairs used the driver and counters of the script on two libraries.
- [ ] AC-2 [local]: The chosen functions have no check left in their loops, and the test fails when a contract is removed. — proof: `node test/bounds.mjs` — Evidence: not run. The PRD closed at AC-1.
- [ ] AC-3 [local]: The cycles of the case fall by at least 3% against `main`, and the other case does not rise by more than 1%. — proof: `bench/frame-cost/run`, seven alternating pairs — Evidence: not run. The PRD closed at AC-1.
- [ ] AC-4 [local]: The command stream of both cases is byte for byte the same as on `main`. — proof: a compare of the output of 600 frames — Evidence: not run. The PRD closed at AC-1.

## Integration Ledger

Integration: unchanged — the same functions run with the same results.

## Execution Phases

#### Phase 1: The upper limit

**Status:** DONE
**Files:** this PRD
**Implementation:** Change no file of the engine.

- [x] The numbers are here, with the decision to continue or to stop. — covers AC-1. Decision: stop.

#### Phase 2: The contracts and their test

**Status:** SKIPPED — stop rule of phase 1
**Files:** the files of the chosen functions, test/bounds.mjs
**Implementation:** Start after PRD-036 is on `main` when a function is in `src/render/draw.blood`.

- [ ] `node test/bounds.mjs` and the related tests pass. Not run. — covers AC-2, AC-3, AC-4.
