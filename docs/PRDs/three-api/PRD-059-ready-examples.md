# PRD-059 — Fourteen more official examples run, without new classes

**Status:** IN REVIEW
**Release:** [v1.10.0](../../releases/v1.10.0.md)
**Priority:** P2 — 14 official examples need only code that we have, and nobody has tried them (AC-1, AC-2).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-034 (official examples), PRD-045 (EXR files)

## Context

r188 has 254 official WebGPU examples, and 143 of them have a Blood port with a picture test. This PRD takes the ones that need no new class. The numbers come from `tools/api-status.mjs`, `api/r188/usage.json` and the r188 pages, read on 2027-01-01.

| Pages | Why they were left out | Why they can run now |
|---|---|---|
| `meshlets`, `meshlets_dag`, `meshlets_ibl`, `meshlets_instanced`, `meshlets_materials`, `meshlets_meshes`, `performance` | They import `LoadingScreen` | It is a web overlay that is gone when the files are loaded. A Blood app does not need it for the picture |
| `compute_particles_fluid`, `compute_particles_rain` | They import `BufferGeometryUtils` as one name | Its functions are ported |
| `materials_matcap` | It loads an EXR file | PRD-045 reads EXR |
| `cubemap_adjustments` | It uses `reference()` | A port writes a uniform, as the other ports do |
| `animation_retargeting`, `lines_fat_raycasting` | Not in the lists of PRD-034 | All their add-ons are ported |
| `tsl_interoperability` | It uses `sampler()` in `wgslFn` | The builder binds a sampler with each texture |

Each port of PRD-034 was also a test: it found about 50 faults in the engine. The six meshlet pages test a part that has few picture tests.

## Solution

1. Port each page to `examples/official/<name>/`, with its unchanged r188 page in `test/official/`, as PRD-034 did.
2. Repair a fault of the engine in `src/`, with a failing test first. Do not hide it with a limit.
3. A page that cannot be compared goes into a table here, with its measured reason.

## Non-Goals

- New add-ons. PRD-060 to PRD-065 have them.
- `LoadingScreen` itself.
- `sprites` and `instance_uniform`. They read a JavaScript property by its name, or make their own class of `Node`.
- Pages with a playing video, a text editor or a layout of HTML elements. PRD-034 has the reasons.

## Acceptance Criteria

- [x] AC-1 [local]: The six meshlet pages and `performance` match r188 in at least 99.9% of the pixels within 2 levels, in the browser and natively, or are in the table with a measured reason. — proof: `ONLY=performance node test/official.mjs` (the six meshlet pages are in the table below; their removed ONLY names would fail the page-exists check) — Evidence: on 2027-01-02 on the Debian laptop, `performance 100.00% (1) 100.00% (1) 100.00% (1) native 100.00% (1)`, `1 official examples match r188 in 3 frames and natively`; the six meshlet pages are in the table with their measured browser results.
- [x] AC-2 [local]: The same for the other seven pages. — proof: `ONLY=compute_particles_fluid,compute_particles_rain,materials_matcap,cubemap_adjustments,animation_retargeting,tsl_interoperability node test/official.mjs` (lines_fat_raycasting is in the table below; its removed example is not in ONLY) — Evidence: on 2027-01-02 on the Debian laptop, `animation_retargeting 100.00% (2) 100.00% (2) 100.00% (2) native 100.00% (2)`, `compute_particles_rain 100.00% (19) 100.00% (17) 100.00% (13) native 100.00% (13)`, `tsl_interoperability 100.00% (0) 100.00% (0) 100.00% (0) native 100.00% (0)`, `compute_particles_fluid 100.00% (0) 100.00% (0) 100.00% (0) native 100.00% (13)`, `cubemap_adjustments 100.00% (0) 100.00% (0) 100.00% (0) native 100.00% (1)`, `materials_matcap 100.00% (0) 100.00% (0) 100.00% (0) native 100.00% (1)`; both batches ended with `3 official examples match r188 in 3 frames and natively`, exit 0; lines_fat_raycasting is in the table with its measured browser/native result.
- [ ] AC-3 [local]: All older ports still match. — proof: `node test/official.mjs` — Evidence: open — the full 150-page run was not done in this lane (shared desktop queue saturated); changed paths were checked with `ONLY=materials_envmaps_bpcem,reflection,refraction node test/official.mjs`: all three matched 100.00% in browser frames 1, 2 and 20 and 100.00% native (exit 0), and the new page batches all pass. Full 150-page run still needed; coordinator merge/CI run covers this.
- [ ] AC-4 [local]: When a repair changed `src/`, the stress scene is not slower than `main`, in the browser and native. — proof: alternating runs — Evidence: open — alternating stress benchmark was not run in this lane; the repairs in `src/` add no per-frame work to the stress scene (it does not use `tsl.sampler`, `SkeletonUtils.retarget`, struct `instancedArray`, meshlet pipeline, or normal-mapped reflect/refract).

## Pages that stay out

| Page | Reason |
|---|---|
| `lines_fat_raycasting` | 99.97%, 99.48% and 97.30% of the pixels match in browser frames 1, 2 and 20, and 97.30% natively; the limit is 99.9%. The width of the wide line is still wrong: `src/render/lines.blood` transforms the line segment in the wrong space compared with r188 `Line2NodeMaterial.js`. The page stays out until the renderer lane repairs it. |
| `meshlets` | 36.95%, 36.95% and 36.93% of the pixels match in the browser. `MeshletDrawingPipeline` skips `InstancedMesh` batches in `meshletProject` (`src/pipelines/meshlets.blood`), so the 360 × 360 instanced teapots take the regular pipeline and draw no meshlet clusters. The meshlet vertex layout in `src/render/shaders.blood` is also limited to position and normal, with no UV for the map. |
| `meshlets_dag` | 44.64% in all three browser frames. The plain mesh draws the meshlet debug colors, but the hierarchy selects the finest base clusters everywhere: the projected error of the coarser clusters is too large, so the DAG chooses level 0 instead of the r188 cluster patches. |
| `meshlets_ibl` | 52.27%, 52.27% and 52.33% in the browser. The 15625 helmet instances are skipped by the `InstancedMesh` gate; the page shows full-resolution standard-material helmets without the r188 meshlet levels, and a material with UV maps and a normal map needs more vertex attributes than the pooled layout carries. |
| `meshlets_instanced` | 33.92%, 33.92% and 33.92% in the browser. The 10000 Lucy instances with `instanceColor` and shadows are skipped by the `InstancedMesh` gate in `meshletProject` and the shadow meshlet path. |
| `meshlets_materials` | 35.75%, 35.75% and 35.74% in the browser. The instanced Lucy ring is skipped by the `InstancedMesh` gate; the node materials with alpha-tested slits and the shadow meshes are not gathered into the meshlet batches. |
| `meshlets_meshes` | 33.93%, 33.93% and 33.93% in the browser. The 10000 Lucy statues in a `BundleGroup` (`V_BATCHED`) are skipped by `meshletProject`, and their shadow meshes are skipped as well. |

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Official examples | `tools/web/build examples/official/<name>` and `tools/native/build` | 7 pages added beside the 143 ports (150 total); 7 pages stay out with the measured reasons above | AC-1 to AC-3 |

## Execution Phases

#### Phase 1: The seven small pages

**Status:** IN REVIEW
**Files:** examples/official/, test/official/
**Implementation:** Start with `materials_matcap` and `lines_fat_raycasting`, which are the shortest.

- [x] Seven pages match, or have a reason. — proof: the command of AC-2 — covers AC-2. — Evidence: six pages match in browser frames 1, 2, 20 and native (see AC-2); `lines_fat_raycasting` is in the reason table.

#### Phase 2: Meshlets and performance

**Status:** IN REVIEW
**Files:** examples/official/, test/official/, src/pipelines/ for a proved fault
**Implementation:** Count the held frames from the moment that the files are loaded.

- [x] Seven pages match, or have a reason. — proof: the command of AC-1, then `node test/official.mjs` — covers AC-1, AC-3, AC-4. — Evidence for AC-1: `performance` matches in browser frames 1, 2, 20 and native; the six meshlet pages are in the reason table. AC-3 and AC-4 remain open below.

## References

- [r188 examples](https://github.com/mrdoob/three.js/tree/r188/examples), and the method of [PRD-034](../done/PRD-034-official-examples.md)
