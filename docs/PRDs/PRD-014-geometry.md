# PRD-014 — BufferGeometry, attributes and all built-in shapes

**Status:** NOT STARTED
**Priority:** P1 — `PlaneGeometry` and `SphereGeometry` are among the most used names of the examples.
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-014.md)

## Context

`BufferGeometry` holds either box sizes or loaded triangles. It has no attributes, no groups, no draw range and only `BoxGeometry` without segments.

## Solution

`BufferGeometry` and `BufferAttribute` become `Copy` handles (`std.web.Ref` or a store on `std.web.root(1)`), so two meshes that use one geometry see the same change.

- An attribute owns one typed array in Wasm memory in the r188 item layout. `needsUpdate = true` raises a version, and an update range limits the upload. The renderer uploads from that address without a copy.
- `geometry.attributes.position` and `geometry.setAttribute("position", attribute)` both work. `BufferAttribute`, `Float32BufferAttribute`, `InstancedBufferAttribute` and the interleaved classes share one implementation.
- Port each shape from the r188 source with the same vertex order, normals, UVs, groups and default arguments. Port `Shape`, `ShapePath`, `Earcut` and `ExtrudeGeometry` last.
- Keep the present `width`, `vertices` and `indices` fields of `src/geometries/box.blood` and `loaded.blood` until PRD-003 and PRD-004 replace their users.

**Files this lane owns:** `src/geometries/`, `src/core/attribute.blood`, `src/core/geometry.blood`, `src/extras/shapes/`, `test/geometry.mjs`, `test/geometry/`

## Non-Goals

- Drawing. PRD-003 consumes the attributes.

## Acceptance Criteria

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 014` — Evidence: pending.
- [ ] AC-2 [local] Each shape gives the same positions, normals, UVs, indices and groups as r188 for default and for non-default arguments. — proof: `node test/geometry.mjs` — Evidence: pending.
- [ ] AC-3 [local] `computeVertexNormals`, `computeTangents`, `computeBoundingBox`, `computeBoundingSphere`, `toNonIndexed`, `applyMatrix4` and `center` match r188. — proof: `node test/geometry.mjs` — Evidence: pending.
- [ ] AC-4 [local] Two handles to one geometry see one change, and 100 create and dispose cycles return memory to the start value. — proof: `node test/geometry.mjs` — Evidence: pending.
- [ ] AC-5 [local] Building a 256 × 256 sphere is not slower than r188. — proof: `node test/geometry.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Geometry | `Mesh.new(geometry, material)` → renderer | Replaces the box fields in two steps | AC-2 |

## Execution Phases

#### Phase 1: Attributes

**Status:** NOT STARTED
**Implementation:** Typed arrays, versions, update ranges, interleaved and instanced forms, `BufferGeometry` methods.

- [ ] Attribute and geometry methods match r188 — proof: `node test/geometry.mjs` — covers AC-3, AC-4.

#### Phase 2: Solid shapes

**Status:** NOT STARTED
**Implementation:** Box, plane, sphere, circle, ring, cylinder, cone, capsule, torus, torus knot, lathe, tube, polyhedra, edges, wireframe.

- [ ] Every solid shape matches r188 — proof: `node test/geometry.mjs` — covers AC-2, AC-5.

#### Phase 3: Flat shapes

**Status:** NOT STARTED
**Implementation:** `Shape`, `ShapePath`, `ShapeUtils`, `ShapeGeometry`, `ExtrudeGeometry`.

- [ ] Every flat shape matches r188 — proof: `node test/geometry.mjs` — covers AC-1, AC-2.
