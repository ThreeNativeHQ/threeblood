# PRD-030 — Draco models decode faster

**Status:** DONE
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

1. Add `draco` of commit `743b8de` to `vendor/blood-3d-formats/`, with its Apache license and `caps: []`. The copied `draco.blood` carries two upstream patches and one of ours, recorded in `vendor/blood-3d-formats/README.md`: pull 4 skips the metadata block of a mesh, pull 3 refuses damaged files (plus its `deflate.blood` part, since `vendor/` already has deflate), and ours (review round 1) keeps the attribute's normalized flag in `DecodedAttribute`.
2. `decodeDracoFile` calls `blood_draco.decode` for meshes and builds the `BufferGeometry` from the result.
3. Step 3 of the plan (skip the metadata block in our glue) is replaced by pull 4 above: `blood_draco.decode` skips it itself, so the file goes to the call unchanged.
4. Keep our code for sequential point clouds. Delete the rest of `draco.blood`.

Stop after phase 1 if AC-2 fails. Two mesh decoders without a clear gain are worse than one.

## Non-Goals

- KD-tree point clouds. They stay open, as in the list of differences.
- Draco compression, and decoding on several threads.

## Acceptance Criteria

- [x] AC-1 [local]: All 54 Draco fixtures and the four meshes of the dish give the indices and attributes of r188. — proof: `node test/decoders.mjs && node test/gltf.mjs` — Evidence: 2026-12-31 on the Debian laptop, both EXIT 0. `node test/decoders.mjs`: 53 mesh fixtures compared with the r188 Draco decoder library in `referenceDraco` (indices exact, attribute item sizes, counts, array kinds, normalized flags and values within 1e-6 relative), including `edge/seam_meta.drc` with metadata and `color_normalized.drc` (94-byte sequential mesh from Google draco3d 1.5.7, one triangle, UINT8 color with the normalized flag; added in review round 1): `DRACOLoader.parse` scales it to `1, 0, 0.502, ...` as r188 does, the glTF hook gives the same scaled Float32Array color and the raw Uint8Array bytes as r188's `GetAttributeDataArrayForAllPoints`; a UINT16 attribute without the flag converted to Uint8Array also matches r188 (values in range convert the same; for 300 r188's `GetAttributeDataArrayForAllPoints` returns false and Blood fails the decode with `an attribute is out of range for its integer array`); `points_sequential.drc` compared with the encoder input as before (the r188 gltf Draco library has no point-cloud decoding). `node test/gltf.mjs`: `ok IridescentDishWithOlives.glb: 245688 values, 2 poses` compared with r188's GLTFLoader + DRACOLoader (the four Draco meshes decode through `decodeDracoFile`), and all 9 local glTF models match r188 at 100.00% of the picture.
- [x] AC-2 [local]: The four meshes of the dish become a `BufferGeometry` in at most half of the current time, on Linux and in Chromium, seven alternating pairs. — proof: `bench/draco/run` — Evidence: 2026-12-31 on the Debian laptop (shared, load printed), two runs: Linux 7.9 → 1.8 ms (22%, load 7.0) and 7.9 → 1.8 ms (23%, load 4.8); Chromium 10.2 → 2.6 ms (25%, load 7.0) and 9.8 → 2.7 ms (27%, load 4.8); median Linux 8.2 / 1.9 and 8.6 / 1.9 ms, Chromium 10.5 / 2.8 and 10.7 / 2.8 ms; both EXIT 0.
- [x] AC-3 [local]: Each Draco fixture, cut at each length, gives an error or a geometry, and no trap. — proof: `node test/decoders.mjs` — Evidence: 2026-12-31 on the Debian laptop, EXIT 0: all 54 Draco fixtures cut at every length 0..len-1 (135,447 calls), each returned a geometry or a non-empty message and never trapped; the pull 3 inputs pass (FAR_FAN decodes; growing_fan(10) decodes and growing_fan(20000) is refused; 12,500 attributes refused with < 8 MB memory growth; open_holes(1000) refused); pull 4 metadata inputs pass (metadata skipped with identical geometry, cuts 11..33 of metadata refused, oversized metadata and a zero-length value refused); the deflate fixed/dynamic mixed stream inflates to the expected bytes.
- [x] AC-4 [local]: The Wasm of the cube example does not grow. — proof: `tools/web/build examples/cube` before and after — Evidence: 2026-12-31 on the Debian laptop: base `origin/main` 75f18f1 gave 2,943,175 bytes raw and 891,963 bytes with `gzip -9`; the branch gives 2,943,175 and 891,963 (0 growth), EXIT 0 both. `dist/LICENSE-draco` ships beside `dist/LICENSE-blood-3d-formats`. `tools/native/build examples/cube <out>` EXIT 0 (18,674,144-byte host) and ships `LICENSE-draco` beside `LICENSE-blood-3d-formats`.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Draco meshes | `DRACOLoader.parse` or `GLTFLoader` → `decodeDracoFile` | Replaces our mesh decoder. Point clouds stay on our code | AC-1, AC-2 |

## Decisions

- 2026-12-31, coordinator check before the merge: integer attributes of Edgebreaker meshes went to the wrong vertices, because `dracoRawValues` did not use the `rows` of the library. Fixed, with the fixture `color_edgebreaker.drc` (55 fixtures now, all cut at each length). `node test/decoders.mjs`, `test/gltf.mjs`, `test/boundary.mjs` and `test/game.mjs` exit 0 on the Debian laptop. `ONLY=loader_gltf_transmission node test/official.mjs` exits 0 on the NVIDIA card, 100.00% in the browser and on Linux. The bench of the final version, load 0.7: Linux 6.3 → 1.4 ms (22%), Chromium 9.1 → 2.3 ms (26%).

- 2026-12-31, Phase 1: `bench/draco/run` ran twice on the Debian laptop with the old decoder still present. Each run timed the four Draco meshes of `IridescentDishWithOlives.glb` through `decodeDracoFile` with the `BufferGeometry`, seven alternating pairs: run 1 Linux 7.9 → 1.8 ms (22%, load 7.0), Chromium 10.2 → 2.6 ms (25%, load 7.0); run 2 Linux 7.9 → 1.8 ms (23%, load 4.8), Chromium 9.8 → 2.7 ms (27%, load 4.8). Since the new time is at most half of the old time on both, the work continued to Phase 2. The old side of `bench/draco/build` takes `src` from `75f18f1`, the last commit with our own mesh decoder.
- 2026-12-31, Phase 2: the old Edgebreaker and sequential-mesh decoder is deleted from `src/loaders/draco.blood` (3,358 → 1,103 lines); the bitstream reader, RANS symbol decoding, attribute portable/transform code and metadata skip stay only for sequential point clouds. `DAttr` lost its four fields that only the mesh decoder read (`portable`, `pointMap`, `hasPortable`, `hasEdgeValues`); `OctBox.bits` was already unused before this PRD and is left. Meshes dispatch on header byte 7 == 1 to `blood_draco.decode(buffer, buffer.len * 64 + 64)` (the old Edgebreaker face bound) and build the `BufferGeometry` straight from `DecodedMesh.write` into typed buffers (Uint32 index as r188 `decodeIndex`, sRGB color conversion as r188 `_assignVertexColorSpace` for `DRACOLoader.parse`; glTF overrides normalized from its accessors as before). Error texts of kept point-cloud code and the `THREE.DRACOLoader:` prefix stay; a damaged mesh now gets `THREE.DRACOLoader: Decoding failed: the bitstream is damaged.` (existing tests only require a non-empty message). `api/r188/checked/004b.txt` needs no change: `DRACOLoader.parse` still decodes meshes and leaves KD-tree point clouds open.
- 2026-12-31, vendor: `vendor/blood-3d-formats/draco/` holds `draco.blood`, `package.blood` (unchanged, `caps: []`) and `LICENSE` (Apache 2.0) of commit `743b8de`; encoder, `cabi/` and tests left out. Two patches on `draco.blood` (recorded in `vendor/blood-3d-formats/README.md` with links): pull 4 (metadata skip) and pull 3 (damaged files); the deflate part of pull 3 is applied to the existing `vendor/blood-3d-formats/deflate/deflate.blood`. `src/package.blood` depends on `blood_draco`; `tools/web/build` and `tools/native/build` copy `vendor/blood-3d-formats/draco/LICENSE` as `LICENSE-draco` beside `LICENSE-blood-3d-formats`. The engine project's `tools/package` (read only, see PRD-029 Decisions) will need to copy `vendor/blood-3d-formats/draco/LICENSE` into `$stage/licenses/` too; not changed here.
- 2026-12-31, review round 1: `blood_draco` dropped the normalized byte of an attribute (read and discarded between `size` and `id`), so `buildMeshAttribute` wrote raw values instead of scaled ones. Fix: a third patch of `vendor/blood-3d-formats/draco/draco.blood` (recorded in `vendor/blood-3d-formats/README.md`) adds `normalized: bool` to `DecodedAttribute` and keeps the byte. New fixture `test/decoders/fixtures/color_normalized.drc` (Google draco3d 1.5.7, 94 bytes) is covered by every r188 comparison: `DRACOLoader.parse`, the glTF hook with Float32Array and Uint8Array colors (a `dracoGltfColor` test export finds the color by unique id), and the cuts. `buildMeshAttribute` keeps the old `DecodedMesh.write` → float32 path for float attributes without the flag (AC-2 numbers unchanged); normalized attributes and integer output arrays convert through `dracoRawValues` and the same `toFloatValue`/`toIntValue` used before (scaling and range checks). Integer attribute without the flag converted to a smaller integer type: r188's `GetAttributeDataArrayForAllPoints` returns false for UINT16 300 in a Uint8Array, so Blood fails with `Decoding failed: an attribute is out of range for its integer array.`; values in range match r188.
- 2026-12-31, tests: `test/decoders.mjs` ports the pull 3/4 inputs and the deflate fixed-table test (through a `deflateMixed` export and a `blood_deflate` test dependency), and cuts every one of the 53 fixtures at every length (135,353 calls); review round 1 adds `color_normalized.drc` (54 fixtures, 135,447 calls). Existing assertions kept.
- 2026-12-31, bench: `bench/draco/` mirrors `bench/ktx2/`: `extract.mjs` writes the four Draco buffer views of the dish and their glTF attribute specs, `main.blood` calls `decodeDracoFile(..., true, LinearSRGBColorSpace)` (the glTF hook) and returns index + position counts, `linux.py` and `browser.mjs` run seven alternating pairs and print load.

## Execution Phases

#### Phase 1: Prove the gain

**Status:** DONE
**Files:** vendor/blood-3d-formats/draco/, src/loaders/draco.blood, bench/draco/
**Implementation:** Connect the library behind `decodeDracoFile`. Time the whole call with the `BufferGeometry`.

- [x] The numbers and the decision to continue or stop are in this PRD. — proof: `bench/draco/run` — 2026-12-31: the new time is 22–27% of the old time on Linux and in Chromium (seven alternating pairs, load printed), under half both times; continue to Phase 2. — covers AC-2.

#### Phase 2: One mesh decoder

**Status:** DONE
**Files:** src/loaders/draco.blood, test/decoders.mjs, test/decoders/main.blood, test/decoders/package.blood, bench/draco
**Implementation:** Skip metadata, delete the old mesh code, and cut each fixture at each length.

- [x] Every fixture is equal to r188 with one mesh decoder. — proof: `node test/decoders.mjs && node test/gltf.mjs` — 2026-12-31: all 54 fixtures (including the review round 1 normalized color fixture) and the dish match r188, all fixtures cut at every length without a trap, pull 3/4 damaged-file tests and the deflate fixed-table test pass; EXIT 0 both. — covers AC-1, AC-3, AC-4.
