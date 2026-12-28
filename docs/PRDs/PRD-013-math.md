# PRD-013 — Complete the math and curve classes

**Status:** NOT STARTED
**Priority:** P1 — Every other lane calls vectors, matrices and colors.
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-013.md)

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

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 013` — Evidence: pending.
- [ ] AC-2 [local] Seeded results match r188 within 1e-10, with exact results for zero signs, infinities and NaN. — proof: `node test/math.mjs` — Evidence: pending.
- [ ] AC-3 [local] Curves, paths and interpolants match r188 at 200 sample points each. — proof: `node test/curves.mjs` — Evidence: pending.
- [ ] AC-4 [local] 10,000 calls each of `Matrix4.multiplyMatrices`, `Vector3.applyMatrix4` and `Quaternion.slerp` allocate no memory and are not slower than r188. — proof: `node test/math.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Math | App and engine code → `src/math/` | Extends the present classes | AC-2 |

## Execution Phases

#### Phase 1: Vectors, quaternions, matrices, colors

**Status:** NOT STARTED
**Implementation:** `Vector2`, `Vector3`, `Vector4`, `Quaternion`, `Euler`, `Matrix2`, `Matrix3`, `Matrix4`, `Color`, `ColorManagement`, `MathUtils`.

- [ ] The core classes match r188 — proof: `node test/math.mjs` — covers AC-2, AC-4.

#### Phase 2: Volumes and rays

**Status:** NOT STARTED
**Implementation:** `Box2`, `Box3`, `Sphere`, `Plane`, `Frustum`, `Ray`, `Triangle`, `Line3`, `Spherical`, `Cylindrical`, spherical harmonics.

- [ ] The volume classes match r188 — proof: `node test/math.mjs` — covers AC-1.

#### Phase 3: Curves and interpolants

**Status:** NOT STARTED
**Implementation:** `Curve` and its subclasses, `CurvePath`, `Path`, interpolants.

- [ ] The curve classes match r188 — proof: `node test/curves.mjs` — covers AC-1, AC-3.
