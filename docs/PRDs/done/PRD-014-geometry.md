# PRD-014 — BufferGeometry, attributes and all built-in shapes

**Closed:** 2026-12-29 at `04f2bfb`, PR #13, archived to `done/`.

**Status:** DONE — 2026-12-29. Every phase and acceptance box verified.
**Priority:** P1 — `PlaneGeometry` and `SphereGeometry` are among the most used names of the examples.
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-014.md)

## Context

`BufferGeometry` holds either box sizes or loaded triangles. It has no attributes, no groups, no draw range and only `BoxGeometry` without segments.

## Solution

`BufferGeometry` and `BufferAttribute` become `Copy` handles (`std.web.Ref` or a store on `std.web.root(1)`), so two meshes that use one geometry see the same change.

- An attribute owns one typed array in Wasm memory in the r188 item layout. `needsUpdate = true` raises a version, and an update range limits the upload. The renderer uploads from that address without a copy.
- `geometry.attributes.position` and `geometry.setAttribute("position", attribute)` both work. `BufferAttribute`, `Float32BufferAttribute`, `InstancedBufferAttribute` and the interleaved classes share one implementation.
- Port each shape from the r188 source with the same vertex order, normals, UVs, groups and default arguments. Port `Shape`, `ShapePath`, `Earcut` and `ExtrudeGeometry` last.
- Keep the present `width`, `vertices` and `indices` fields of `src/geometries/box.blood` and `loaded.blood` until PRD-003 and PRD-004 replace their users.

## Decisions

- Public getters return borrowed handles; they do not retain and there is no app-facing release call. `TypedArray`, `BufferAttribute`, `InterleavedBuffer` and `BufferGeometry` handles carry a generation. Using a handle whose storage was freed or reused stops with the named `use_after_free` trap, the same `ThreeBlood: the app used a disposed object...` error as a disposed scene object in PRD-002.
- A geometry owns its active attributes. `setAttribute` (including replacing an existing name), `setIndex`, `setIndirect`, `setAttributes`, `setMorphAttributes` and `copyFrom` retain the new attribute and release the replaced one immediately, freeing its CPU storage when no other geometry or retired reference holds it. `deleteAttribute` moves the attribute to the geometry's retired list and keeps it alive until `geometry.dispose()`, so re-adding it to the same or another geometry works as in r188; `copyFrom()` leaves the destination's retired list intact. `geometry.dispose()` frees the geometry cell and releases active and retired attributes; `BufferAttribute.dispose()` frees an unattached attribute's CPU storage and leaves an attached one to its geometry. Typed-array storage is reference-counted across attributes and interleaved buffers; replacing an array in `copyFrom` releases the old array, so a saved array handle to it traps when freed. Interleaved buffers live while an attribute references them; `geometryStoreTeardown()` remains the app-shutdown safety net.
- Geometry contents and lifetime changes call PRD-003's `GpuCache` invalidation (`release(GEOMETRY_GONE, id)`) from `geometryChanged()`: `setAttribute`, `deleteAttribute`, `setIndex`, `setIndirect`, `setAttributes`, `setMorphAttributes`, `copyFrom` and `dispose`. The cache frees the vertex and index buffers after the last frame that draws them and drops cached rows, so a disposed or replaced geometry does not keep GPU buffers. `Mesh.new()` without a geometry has an empty geometry and draws nothing, as in r188. The geometry handle still carries a reusable dense slot; only the old per-renderer upload table and frame command kind 5 were removed with the PRD-003 merge.- `geometry.attributes` is a live `Copy` view (`GeometryAttributes`), as `scene.children` and `path.curves` are views. Named accessors for the standard attribute names (`position`, `normal`, `tangent`, `uv`, `uv1` to `uv3`, `color`, `skinIndex`, `skinWeight`) read through `getAttribute` and write through `setAttribute`; `get`/`set`/`remove`, `length` and `keys` cover the rest. Two handles to one geometry see the same view and property writes keep the ownership and retired-list rules above. `copyFrom` leaves the destination's retired list intact so it is freed only by `dispose()`.
- 2026-12-28 (coordinator): **A render callback can change a geometry.** The first draw of a geometry in a render call uploads the versions that the callbacks before it left, once for each call as in r188. A replaced attribute starts a new GPU copy, and the draws before it keep the old copy until the render call ends. A mesh that still has a disposed geometry stops with `use_after_free` at its next draw, also when another geometry has the slot. r188 uploads such a geometry again, but Blood freed its CPU data.
- 2026-12-28 (coordinator): **Bounds.** The bounding sphere follows r188: the first draw or raycast computes it, and it stays as it is until the app calls `computeBoundingSphere()` or sets `boundingSphere`.
- `BufferAttribute.applyMatrix3` and `applyNormalMatrix` (plain and interleaved) take `Matrix3`; `BufferGeometry.applyMatrix4` builds the normal matrix with `Matrix3.getNormalMatrix()`.

**Files this lane owns:** `src/geometries/`, `src/core/attribute.blood`, `src/core/geometry.blood`, `src/extras/shapes/`, `test/geometry.mjs`, `test/geometry/`

## Non-Goals

- Drawing. PRD-003 consumes the attributes.

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 014` — Evidence: `PRD-014 is complete`, 292 of 292 members.
- [x] AC-2 [local] Each shape gives the same positions, normals, UVs, indices and groups as r188 for default and for non-default arguments. — proof: `node test/shapes.mjs` — Evidence: 227 shape checks pass: attributes, indices and groups against r188 for default and other arguments, JSON round trips and a picture.
- [x] AC-3 [local] `computeVertexNormals`, `computeTangents`, `computeBoundingBox`, `computeBoundingSphere`, `toNonIndexed`, `applyMatrix4` and `center` match r188. — proof: `node test/geometry.mjs` — Evidence: all seven methods match r188, exit 0.
- [x] AC-4 [local] Two handles to one geometry see one change, and 100 create and dispose cycles return memory to the start value. — proof: `node test/geometry.mjs` — Evidence: two handles share each change, and 100 create and dispose cycles keep the live bytes and the Wasm memory at the first value.
- [x] AC-5 [local] Building a 256 × 256 sphere is not slower than r188. — proof: `node test/shapes.mjs` — Evidence: 15.79 ms against 73.14 ms in r188 in the same run (4.6 times faster).

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Geometry | `Mesh.new(geometry, material)` → renderer | Replaces the box fields in two steps | AC-2 |

## Execution Phases

#### Phase 1: Attributes

**Status:** DONE
**Implementation:** Typed arrays, versions, update ranges, interleaved and instanced forms, `BufferGeometry` methods.

- [x] Attribute and geometry methods match r188 — proof: `node test/geometry.mjs` — covers AC-3, AC-4.

#### Phase 2: Solid shapes

**Status:** DONE
**Implementation:** Box, plane, sphere, circle, ring, cylinder, cone, capsule, torus, torus knot, lathe, tube, polyhedra, edges, wireframe.

- [x] Every solid shape matches r188 — proof: `node test/shapes.mjs` — covers AC-2, AC-5.

#### Phase 3: Flat shapes

**Status:** DONE
**Implementation:** `Shape`, `ShapePath`, `ShapeUtils`, `ShapeGeometry`, `ExtrudeGeometry`.

- [x] Every flat shape matches r188 — proof: `node test/shapes.mjs` — covers AC-1, AC-2.
