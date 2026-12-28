# PRD-013 — Complete the math and curve classes

**Status:** DONE
**Priority:** P1 — Every other lane calls vectors, matrices and colors.
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011
**Lane:** leanpi. Follow the [lane rules](../../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-013.md)

## Context

`src/math/` has a small part of `Vector3`, `Quaternion`, `Euler`, `Matrix4`, `Box3` and `Color`. Some calls lack r188 arguments, for example `Color.setRGB` has no `colorSpace` and `Quaternion.setFromEuler` has no `update`.

## Solution

Port each class of the work list from the r188 source, most used first. Keep `f64`.

- Plain structs, `@derive(Copy)` where all fields allow it. Use the exact r188 parameter names. Write optional arguments as default parameters.
- A mutating method returns the r188 receiver. Blood rejects `a.add(b).add(c)` on value structs. PRD-002 lowers such chains, so keep the r188 return convention of `Vector3.add`.
- `three.MathUtils.clamp(...)` style names stay under `MathUtils`.
- Union arguments (`Color.set`, `Color.new`) take one trait-typed parameter with `impl` for `u32`, `str` and `Color`.
- Compare against r188 with seeded inputs, zero, negative zero, infinities and NaN, as `test/math.mjs` does now. Read the expected cases in the upstream test file of each class.
- Leave `fromRotation` and `fromQuaternion` in `transform.blood` as they are. PRD-017 removes them after PRD-002 lands.

**Files this lane owns:** `src/math/`, `src/extras/curves/`, `test/math.mjs`, `test/math/`, `test/curves.mjs`, `test/curves/`

## Non-Goals

- `toJSON` and `fromJSON` when Blood has no JSON value for them: skip with that reason.

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 013` — Evidence: 2026-12-28: exit 0, "PRD-013 is complete".
- [x] AC-2 [local] Seeded results match r188 within 1e-10, with exact results for zero signs, infinities and NaN. — proof: `node test/math.mjs` — Evidence: 2026-12-28: exit 0.
- [x] AC-3 [local] Curves, paths and interpolants match r188 at 200 sample points each. — proof: `node test/curves.mjs` — Evidence: 2026-12-28: exit 0, 200 sample points each, and 20,000 disposed paths need no new memory.
- [x] AC-4 [local] 10,000 calls each of `Matrix4.multiplyMatrices`, `Vector3.applyMatrix4` and `Quaternion.slerp` allocate no memory and are not slower than r188. — proof: `node test/math.mjs` — Evidence: 2026-12-28: exit 0, 0 allocations. 100,000 calls, median of 21 paired rounds, Blood against r188: multiplyMatrices 1.11 against 3.23 ms, applyMatrix4 on different points 0.43 against 0.48 ms, slerp 0.42 against 1.38 ms. The check allows 10% noise.

## Decisions

- 2026-12-28 (coordinator): a curve is a handle that lives until `curve.dispose()`, because Blood has no garbage collector. `Curve.clone` and `Curve.copy` make deep copies, as in r188. `path.dispose()` frees only the segments that the path made and that the app did not take out of `path.curves`, which is a view as `scene.children` is. `length()` takes nothing out. A segment that the app takes out stays until the app disposes it. Counted ownership was rejected: a `Shared` value of Blood needs an explicit release for each copy, and Blood has no destructor that could do it. A use of a disposed curve stops with the same named error as a disposed scene object. r188 has no `Curve.dispose()`, so Three.js code does not reach it.
- 2026-12-28 (coordinator): the `applyMatrix4` speed check transforms different points, as an app does. When one vector goes through the same matrix again and again, Blood is about 27% slower than r188 (0.86 against 0.68 ms for 100,000 calls). The Wasm loop has no memory access, and the same loop written by hand runs at r188 speed, so the cause is in how V8 compiles the module. It is not found.
- 2026-12-28 (coordinator): each host seeds `MathUtils.generateUUID` and `random` before the app starts: `crypto.getRandomValues()` in the browser and the OS in the native host.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Math | App and engine code → `src/math/` | Extends the present classes | AC-2 |

## Execution Phases

#### Phase 1: Vectors, quaternions, matrices, colors

**Status:** DONE
**Implementation:** `Vector2`, `Vector3`, `Vector4`, `Quaternion`, `Euler`, `Matrix2`, `Matrix3`, `Matrix4`, `Color`, `ColorManagement`, `MathUtils`.

- [x] The core classes match r188 — proof: `node test/math.mjs` (exit 0, 2026-12-28) — covers AC-2, AC-4.

#### Phase 2: Volumes and rays

**Status:** DONE
**Implementation:** `Box2`, `Box3`, `Sphere`, `Plane`, `Frustum`, `Ray`, `Triangle`, `Line3`, `Spherical`, `Cylindrical`, spherical harmonics.

- [x] The volume classes match r188 — proof: `node test/math.mjs` (exit 0, 2026-12-28) — covers AC-1.

#### Phase 3: Curves and interpolants

**Status:** DONE
**Implementation:** `Curve` and its subclasses, `CurvePath`, `Path`, interpolants.

- [x] The curve classes match r188 — proof: `node test/curves.mjs` (exit 0, 2026-12-28) — covers AC-1, AC-3.
