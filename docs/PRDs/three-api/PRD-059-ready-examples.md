# PRD-059 — Fourteen more official examples run, without new classes

**Status:** NOT STARTED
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

- [ ] AC-1 [local]: The six meshlet pages and `performance` match r188 in at least 99.9% of the pixels within 2 levels, in the browser and natively, or are in the table with a measured reason. — proof: `ONLY=meshlets,meshlets_dag,meshlets_ibl,meshlets_instanced,meshlets_materials,meshlets_meshes,performance node test/official.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The same for the other seven pages. — proof: `ONLY=compute_particles_fluid,compute_particles_rain,materials_matcap,cubemap_adjustments,animation_retargeting,lines_fat_raycasting,tsl_interoperability node test/official.mjs` — Evidence: pending.
- [ ] AC-3 [local]: All older ports still match. — proof: `node test/official.mjs` — Evidence: pending.
- [ ] AC-4 [local]: When a repair changed `src/`, the stress scene is not slower than `main`, in the browser and native. — proof: alternating runs — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Official examples | `tools/web/build examples/official/<name>` and `tools/native/build` | Added beside the 143 ports | AC-1 to AC-3 |

## Execution Phases

#### Phase 1: The seven small pages

**Status:** NOT STARTED
**Files:** examples/official/, test/official/
**Implementation:** Start with `materials_matcap` and `lines_fat_raycasting`, which are the shortest.

- [ ] Seven pages match, or have a reason. — proof: the command of AC-2 — covers AC-2.

#### Phase 2: Meshlets and performance

**Status:** NOT STARTED
**Files:** examples/official/, test/official/, src/pipelines/ for a proved fault
**Implementation:** Count the held frames from the moment that the files are loaded.

- [ ] Seven pages match, or have a reason. — proof: the command of AC-1, then `node test/official.mjs` — covers AC-1, AC-3, AC-4.

## References

- [r188 examples](https://github.com/mrdoob/three.js/tree/r188/examples), and the method of [PRD-034](../done/PRD-034-official-examples.md)
