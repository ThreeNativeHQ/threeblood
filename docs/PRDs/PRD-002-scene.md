# PRD-002 — Scene handles and property syntax

**Status:** IN PROGRESS
**Priority:** P1 — Apps cannot use a cube after `scene.add(cube)`, and five other PRDs wait for scene handles.
**Complexity:** 9 (HIGH)  
**Owner:** ThreeBlood engineering
**Depends on:** PRD-001, PRD-011
**Lane:** opus. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-002.md)

## Context

The r188 Object3D implementation exposes mutable objects, matrix flags and recursive calls. A cached transform can be wrong after a direct field write or overridden update.

The present tree owns its nodes. `scene.add(move cube)` consumes the cube, so an app must write `app.scene.children[0].rotation.x`. This breaks [charter](../../CHARTER.md) rule 1. The same tree is only 0.94 to 1.15 times as fast as r188.

## Solution

Phases 1 and 2 are done on the owned tree. Phase 3 replaces the tree with handles. The [experiments](../../bench/handles/README.md) measured 2.2 to 3.0 times r188 with all nodes moving.

1. **Store.** `Object3D` is a `Copy` handle over packed columns (position, quaternion, scale, local, world, parent, flags) in fixed pages that do not move, on `std.web.root(0)`. A generation number rejects a freed slot. Keep `f64` until GPU packing.
2. **Order.** Update parents before children in one linear pass. Skip clean ranges. Nodes added in a different order need a cheap re-sort, not a recursive walk.
3. **Setters.** Every write marks the node dirty. A rotation write updates the quaternion, and the reverse. A direct matrix edit follows `matrixAutoUpdate` as in r188.
4. **Typed lowering in the build.** Replace `tools/rotation` with `tools/lower`. Run `blood check`, take each rejected place on an engine handle, rewrite it, and repeat:
   - `cube.position.x = 2.0` → `cube.position().setX(2.0)`, and reads in the same way. Compound assignments evaluate the place once.
   - The setter of property `name` is `setName`. The tool finds getters and setters in the source, so new types need no table.
   - `BoxGeometry.new(1, 1, 1)` → float literals where the compiler asks for `f64`.
   - `v.add(a).multiplyScalar(2)` on value structs → two statements in a block.
   - `cube.clone()` on a handle → the r188 copy. If the tool cannot know the type, the build fails. It must not return the same handle silently.
   - App structs with real fields keep their code. Errors keep the line and column of the source file.
5. **Migration.** Move `src/scene.blood`, animation, cameras, lights, loaders, the renderer and the examples to handles. Keep their pictures the same.

Apply the [r188 compatibility and measurement rules](README.md).

## Non-Goals

- Browser objects inside scene code and GPU submission.
- New renderer, animation or camera features. This lane only moves present code to handles.

## Acceptance Criteria

- [x] AC-1 [local] Seeded operations match the oracle including return identity and numerical tolerances. — proof: `node test/math.mjs` — Evidence: 256 seeded cases × 102 values, including all six Euler orders, receiver views and clone isolation. Direct SDK pair updates passed node test/rotation.mjs. Blood syntax limits are below.
- [x] AC-2 [local] The scene trace matches r188 for every mutation case in phase 2, including direct matrix edits. — proof: `node test/scene.mjs` — Evidence: 175 values matched r188 for direct edits, forced updates, callback removal, reparenting, layers and nested camera projection and view inverses.
- [ ] AC-3 [local] The fully changing 10,000-node fixture reaches 2× throughput. — proof: `node test/scene-speed.mjs` — Evidence: the owned tree reached 1.15×, see [scene retest](#scene-update-retest-on-2026-12-26). Repeat on handles.
- [x] AC-4 [local] Removed references cannot mutate a replacement. — proof: `node test/scene.mjs` — Evidence: node test/scene.mjs matched r188 when a removed child was mutated after a new insertion at index zero.
- [ ] AC-5 [local] A 16-node control updates in less than 1 microsecond at p95. — proof: `node test/scene-speed.mjs` — Evidence: pending on handles.
- [ ] AC-6 [local] After `scene.add(cube)`, the app moves, rotates, reparents, removes and disposes that same cube through its own variable, and the scene trace matches r188. A stale handle gives a clear error. — proof: `node test/scene.mjs` — Evidence: pending.
- [ ] AC-7 [local] The r188 property syntax compiles in an app for reads, writes, compound writes, struct fields, `Vec` elements and closures, and an app struct with a real `position` field keeps its meaning. — proof: `node test/lower.mjs` — Evidence: pending.
- [ ] AC-8 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 002` — Evidence: pending.
- [ ] AC-9 [local] The cube, render, stress and native pictures do not change. — proof: `for t in cube render instances stress playback crowd native; do node test/$t.mjs; done` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Math compatibility | Blood Vector3 and Matrix4 calls | src/math/ | AC-1 |
| Scene traversal | Scene.updateMatrixWorld → camera projection | src/core/ | AC-2, AC-4 |
| Transform speed | Blood scene update loop | bench/live/ | AC-3, AC-5 |
| Scene handles | App variable → store → renderer | Replaces the owned tree | AC-6, AC-9 |
| Property syntax | App source → `tools/lower` → `blood build` | Replaces `tools/rotation` | AC-7 |

## Execution Phases

#### Phase 1: Math compatibility

**Status:** DONE
**Files:** src/math/, test/math.mjs  
**Implementation:** Exercise quaternion and Euler coupling, matrices, vectors, bounds, color, chaining, aliased destinations, zero scales and clones.

- [x] Math compatibility passes through Blood Vector3 and Matrix4 calls — proof: `node test/math.mjs` — covers AC-1.

#### Phase 2: Scene traversal

**Status:** DONE
**Files:** src/core/, src/cameras/, test/scene.mjs  
**Implementation:** Implement scenes, groups, layers, cameras and events. Cover attach, removal during callbacks, forced updates, slot reuse, nested cameras and projection inverses.

- [x] Scene traversal passes through Scene.updateMatrixWorld → camera projection — proof: `node test/scene.mjs` — covers AC-2, AC-4.

#### Phase 3: Scene handles

**Status:** IN PROGRESS
**Files this lane owns:** `src/core/object.blood`, `src/core/store.blood`, `src/core/events.blood`, `src/core/layers.blood`, `src/scene.blood`, `src/objects/lod.blood`, `tools/lower/`, `tools/rotation/` (delete), `tools/web/`, `tools/native/build`, `tools/runtime/`, `bench/live/`, `test/scene.mjs`, `test/scene/`, `test/scene-speed.mjs`, `test/lower.mjs`, `test/lower/`, `test/rotation.mjs`. The migration also edits `src/animation/`, `src/cameras/`, `src/core/raycaster.blood`, `src/lights/`, `src/loaders/gltf.blood`, `src/loaders/sample.blood`, `src/materials/`, `src/render/`, `examples/`, `test/crowd/`, `test/playback/` and `test/assets/main.blood`. The lanes that own those start after this PRD merges.
**Implementation:** Store first, with its speed gate. Then lowering. Then migration. If the store misses 2× at 10,000 moving nodes, redesign once. If it misses again, stop and report `BLOCKED`.

- [ ] The store is at least 2× r188 with 10,000 moving nodes and passes the scene trace — proof: `node test/scene-speed.mjs && node test/scene.mjs` — covers AC-3, AC-5, AC-6.
- [ ] Apps compile with the r188 property syntax — proof: `node test/lower.mjs` — covers AC-7.
- [ ] The engine and the examples use handles with the same pictures — proof: `node test/stress.mjs && node test/native.mjs` — covers AC-8, AC-9.

## Compiler constraints and progress

Blood 0.0.23 rejects `v.multiplyScalar(2.0).multiplyScalar(3.0)` with `invalid_inout_argument`. A mutating receiver must be a local, field or indexed element. Use `v.multiplyScalar(2.0)` and `v.multiplyScalar(3.0)` as consecutive statements on the same local. Mutators lend a read view of the receiver. Full JS chaining and alias compatibility remain open.

`node test/math.mjs` passed 256 seeded Vector3 cases on Wasm against r188. This covers a subset of AC-1.

`m.multiply(m)` is rejected as `aliased_call_arguments`. The fixture uses `let right = m.clone()` before `m.multiply(right)`, matching the numerical result of r188 self-multiplication. Keeping the result of a mutator live across another mutation is a separate ownership constraint. A minimal reproduction with the same return convention fails with `live_view`.

```blood
pub struct V { x: f64 }
pub fn V.scale(mut v: V, n: f64) -> view V from { v } {
    v.x *= n
    v
}
pub fn check() -> f64 {
    let v = V { x: 2.0 }
    let ref = v.scale(2.0)
    v.scale(3.0)
    ref.x
}
```

The seeded test now compares 56 values per case including XYZ Euler to quaternion conversion, matrix composition and multiplication, Box3 expansion and RGB writes. Case 3 initially lost NaN in the minimum Z bound. Using IEEE minimum and maximum fixed the discrepancy. Signed zero, infinities and NaN are compared explicitly.

João chose immediate rotation consistency on 2026-12-26. With ordinary fields, assigning rotation.y = 1 left quaternion.y at zero in a Blood test. r188 returned 0.479425538604203 immediately. The SDK now uses the parser from 037eb2aa20363c98c916fedfe5dfd4d4d20b1e56 to insert a paired write after direct XYZ rotation or quaternion component assignments in the probe. `node test/rotation.mjs` failed before this change and passed afterward. This is syntactic and currently limited to direct component assignments. Direct order changes and setFromQuaternion are now covered. Arbitrary alias writes are unverified.

`node test/scene.mjs` passed hierarchy, forced world update, direct matrix edits, child removal and replacement, event snapshots, layers, nested camera projection and attach cases. Listener identity uses a name because Blood function pointers lack equality. The graph transfers ownership on removal. This leaves general JS alias behavior unverified.

### Transform prototype

The files of this prototype are gone. `bench/handles/` replaces them.

`node test/scene-speed.mjs` compared a dense Wasm transform array to r188 Object3D chains on the i5-7300U, Node 20.19.6, Blood 0.0.23, Clang/LLD 23.1.3. Seven alternating pairs of 120 warmup and 600 timed steps checked initial local and world matrices and per-run translation sums. Fully changing 10,000-node median paired p50 ratios (JS time divided by prototype time) were 9.61 at depth 2 and 7.90 at depth 64. Raw samples are on PR #2.

This measures a flat array of chains, with no managed scene nodes, browser frame harness or renderer. The compiler rejected exposing managed Object3D slices through the C ABI. AC-3 and AC-5 remain open pending integration and measurement on the target. The roadmap does not specify a numeric p95 limit for the 16-node control.

### Review regressions

A nested attach lost its ancestor offset (3 instead of 11). A stored parent world matrix now preserves that transform following a root update. The expanded 127-value scene trace passed. An ancestor changed since the last traversal is still a limitation. The SDK also pairs standalone quaternion setFromEuler and setFromRotationMatrix calls with an immediate Euler update. The setFromEuler regression returned 3 before the fix and 17 afterward. Computed indices that might evaluate twice are rejected.

The SDK accepts named listener functions directly and generates namespace-qualified registration keys. `node test/rotation.mjs` now verifies independent callbacks named changed in two namespaces, duplicate suppression and removal. Function-valued aliases, captured closures and complete event payloads remain open.

### Managed graph in Chromium

The prototype command above is now `node test/packed-speed.mjs`. The required `node test/scene-speed.mjs` now runs the managed hierarchy with real Object3D nodes on separate Chromium 161.0.8219.4 pages on the Ryzen 9 5900X, Blood 0.0.23, Clang/LLD 23.1.7. The private single-owner Wasm state uses an SDK extension built against a scratch copy of the pinned standard library. The host must discard the instance after a trap. Snapshots of every local and world matrix matched before timing, and translation sums matched across seven paired runs.

**Failed AC-3.** At 10,000 nodes with all positions changing, median paired p50 JS/Wasm was 1.11× at depth 2 and 1.02× at depth 64. The 16-node control batches 64 steps per timer sample. Do not infer presented-frame speed. Removing the checksum traversal in a diagnostic Node run reduced shallow median Blood time from about 608 to 460 microseconds. Update alone was about 410 microseconds. A translation-only composition fast path did not improve the full-node result and was discarded. Next investigate traversal locality and retained camera-only fields.


### Seeded compatibility scope

`node test/math.mjs` now compares 102 values across each of 256 inputs, including both signs of the gimbal lock, all six Euler orders, rotations reconstructed from quaternions and results read from the returned receiver and its binding. The seed uses consecutive mutations and a cloned right operand as described above. Identity is limited to the lifetime of a Blood view. `node test/rotation.mjs` caught stale quaternion values after assigning rotation.order. Rebuild the SDK transform with `tools/web/setup` after pulling this change. `node test/scene.mjs` also exercises zoom, FOV and portrait aspect after changing an ancestor.

### Scene update retest on 2026-12-26

`node test/scene-speed.mjs` passed snapshot and checksum comparisons but failed the 2× throughput assertion. Each row below uses seven alternating pairs in Chromium 161 on the Ryzen 9 5900X. Ratios are median paired r188 time divided by Blood time. These are world transforms without rendering. The roadmap gives no numeric p95 limit for the 16-node control, so AC-5 remains open.

| Nodes | Depth | Changing | p50 ratio | p95 ratio |
|---:|---:|---:|---:|---:|
| 16 | 2 | all | 1.000 | 0.889 |
| 16 | 2 | every 100th | 0.857 | 1.222 |
| 16 | 2 | none | 1.000 | 1.000 |
| 16 | 64 | all | 0.875 | 0.800 |
| 16 | 64 | every 100th | 0.875 | 1.000 |
| 16 | 64 | none | 1.000 | 1.111 |
| 10000 | 2 | all | 1.147 | 1.067 |
| 10000 | 2 | every 100th | 1.027 | 1.010 |
| 10000 | 2 | none | 1.101 | 1.083 |
| 10000 | 64 | all | 1.091 | 1.107 |
| 10000 | 64 | every 100th | 0.935 | 0.822 |
| 10000 | 64 | none | 1.101 | 1.133 |

<details>
<summary>Fully changing pairs in microseconds per step</summary>

```text
nodes depth pair  r188 p50/p95  Blood p50/p95
   16  2 0    0.469    0.625    0.547    0.703
   16  2 1    0.469    0.547    0.547    0.781
   16  2 2    0.469    0.625    0.469    0.625
   16  2 3    0.469    0.703    0.469    0.625
   16  2 4    0.469    0.625    0.469    0.625
   16  2 5    0.469    0.547    0.547    0.781
   16  2 6    0.469    0.547    0.469    0.625
   16 64 0    0.547    0.703    0.625    0.781
   16 64 1    0.547    0.625    0.625    0.859
   16 64 2    0.547    0.625    0.625    0.859
   16 64 3    0.547    0.703    0.625    0.859
   16 64 4    0.547    0.625    0.625    0.781
   16 64 5    0.547    0.703    0.625    0.781
   16 64 6    0.547    0.625    0.625    0.859
10000  2 0  435.000  555.000  375.000  520.000
10000  2 1  440.000  650.000  375.000  490.000
10000  2 2  430.000  550.000  375.000  460.000
10000  2 3  435.000  605.000  400.000  600.000
10000  2 4  430.000  530.000  380.000  530.000
10000  2 5  435.000  595.000  375.000  470.000
10000  2 6  420.000  515.000  385.000  505.000
10000 64 0  495.000  595.000  470.000  615.000
10000 64 1  560.000 1225.000  500.000  700.000
10000 64 2  600.000 1405.000  520.000 1075.000
10000 64 3  505.000  815.000  515.000  945.000
10000 64 4  540.000  955.000  495.000  660.000
10000 64 5  555.000  985.000  500.000  890.000
10000 64 6  525.000  740.000  520.000 1030.000
```
</details>
