# PRD-051 — BloodVolt takes its mesh optimizer from ThreeBlood

**Status:** PLANNED
**Priority:** P3 — two projects keep the same library: BloodVolt links it in C++ for each target, and ThreeBlood has a part of it in Blood.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-050, and in BloodVolt the pull requests 12 (`mesh-levels`) and 24 (`skinned-levels`)

## Context

João, 2027-01-01: ThreeBlood owns this capability and BloodVolt uses it. The owner of `tools/meshopt` in BloodVolt agreed with the order on the same day.

BloodVolt calls three functions. The exact calls are in `tools/meshopt/shim.cpp` on its branch `skinned-levels`:

| BloodVolt | Library | What it needs |
|---|---|---|
| `std.meshopt.cache` | `meshopt_optimizeVertexCache` | In place, on a range of an index list, without a new vertex order |
| `std.meshopt.fetch` | `meshopt_optimizeVertexFetchRemap` | The remap table only |
| `std.meshopt.level` | `meshopt_simplifyWithAttributes`, `meshopt_simplifyScale` | The index list and the error in units of the positions |

There is no clash before this PRD: the simplifier of PRD-050 is private and does not use the name `std.meshopt`.

## Solution

1. Add attributes to `simplifyMesh` and port the two other functions. Use the names of the JavaScript library (`MeshoptSimplifier.simplifyWithAttributes`, `getScale`) where it has the function. It has no function for the cache order alone, so document that name as a difference.
2. Release ThreeBlood.
3. In BloodVolt, worktree `.claude/worktrees/meshopt-threeblood`, one pull request: call the functions of ThreeBlood and delete `tools/meshopt`. Its owner reviews and merges it.

**Stop rule:** if models load slower in BloodVolt with the Blood version, BloodVolt keeps the C++ library.

## Non-Goals

- Vertex locks, permissive mode and pruning. No caller needs them.
- A step that reorders the models of an app during its build. Measure a gain first.

## Acceptance Criteria

- [ ] AC-1 [local]: Index lists, remap tables and errors are equal to those of the library, with attributes. — proof: `node test/simplify.mjs` — Evidence: pending.
- [ ] AC-2 [shared]: BloodVolt loads its models not slower, in the browser and native. — proof: old and new in turns — Evidence: pending.
- [ ] AC-3 [shared]: The BloodVolt `app.wasm` is not larger, its pictures are equal, and its mesh, bridge and animation tests pass. — proof: its tests — Evidence: pending.
