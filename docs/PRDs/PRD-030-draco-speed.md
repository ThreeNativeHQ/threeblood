# PRD-030 — Draco models decode faster

**Status:** NOT STARTED
**Priority:** P3 — it shortens the loading of Draco models only, and their values are already correct (AC-2).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-029

## Context

`src/loaders/draco.blood` (3,256 lines) is our own port of the Draco decoder. It is slower than the Google decoder that r188 ships. [blood-3d-formats](https://github.com/needle-tools/blood-3d-formats) has a faster one in Blood, `blood_draco` (2,076 lines, Apache 2.0). PRD-029 describes the safety scan of that repository and adds the pinned copy. The built `draco.wasm` also has zero imports.

On 2026-12-31 the four Draco meshes of `IridescentDishWithOlives.glb` were timed in Node with Wasm. Ryzen 9 5900X, one thread, best of 8 (ours, Google) or 12 (Needle) runs:

| Mesh | Triangles | Ours | Google | Needle |
|---|---:|---:|---:|---:|
| olives | 17,280 | 10.1 ms | 4.8 ms | 1.5 ms |
| glassCover | 3,584 | 1.3 ms | 0.7 ms | 0.2 ms |
| glassDish | 2,048 | 2.2 ms | 0.7 ms | 0.3 ms |
| goldLeaf | 1,536 | 0.9 ms | 0.5 ms | 0.2 ms |

- All float attributes of these meshes were byte for byte equal to Google.
- Of our 53 Draco fixtures, 51 decoded with all attributes byte for byte equal to Google. Two were refused: `points_sequential.drc` (a point cloud) and `edge/seam_meta.drc` (a mesh with metadata).
- Limits: the load of the machine was 11 to 17. Our time includes the `BufferGeometry`, and the other two write into plain memory. The real gain is therefore smaller than the table shows. The order of the triangle indices was not compared.

## Solution

1. Add `draco` of commit `743b8de` to `vendor/blood-3d-formats/`, with its Apache license and `caps: []`.
2. `decodeDracoFile` calls `blood_draco.decode` for meshes and builds the `BufferGeometry` from the result.
3. Skip the metadata block of a mesh before the call. Our code already reads that block.
4. Keep our code for sequential point clouds. Delete the rest of `draco.blood`.

Stop after phase 1 if AC-2 fails. Two mesh decoders without a clear gain are worse than one.

## Non-Goals

- KD-tree point clouds. They stay open, as in the list of differences.
- Draco compression, and decoding on several threads.

## Acceptance Criteria

- [ ] AC-1 [local]: All 53 Draco fixtures and the four meshes of the dish give the indices and attributes of r188. — proof: `node test/decoders.mjs && node test/gltf.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The four meshes of the dish become a `BufferGeometry` in at most half of the current time, on Linux and in Chromium, seven alternating pairs. — proof: `bench/draco/run` — Evidence: pending.
- [ ] AC-3 [local]: Each Draco fixture, cut at each length, gives an error or a geometry, and no trap. — proof: `node test/decoders.mjs` — Evidence: pending.
- [ ] AC-4 [local]: The Wasm of the cube example does not grow. — proof: `tools/web/build examples/cube` before and after — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Draco meshes | `DRACOLoader.parse` or `GLTFLoader` → `decodeDracoFile` | Replaces our mesh decoder. Point clouds stay on our code | AC-1, AC-2 |

## Execution Phases

#### Phase 1: Prove the gain

**Status:** NOT STARTED
**Files:** vendor/blood-3d-formats/draco/, src/loaders/draco.blood, bench/draco/
**Implementation:** Connect the library behind `decodeDracoFile`. Time the whole call with the `BufferGeometry`.

- [ ] The numbers and the decision to continue or stop are in this PRD. — proof: `bench/draco/run` — covers AC-2.

#### Phase 2: One mesh decoder

**Status:** NOT STARTED
**Files:** src/loaders/draco.blood, test/decoders.mjs
**Implementation:** Skip metadata, delete the old mesh code, and cut each fixture at each length.

- [ ] Every fixture is equal to r188 with one mesh decoder. — proof: `node test/decoders.mjs && node test/gltf.mjs` — covers AC-1, AC-3, AC-4.
