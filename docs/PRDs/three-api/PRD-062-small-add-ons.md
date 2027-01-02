# PRD-062 — Nine small add-ons, and the nine official examples that wait for them

**Status:** NOT STARTED
**Release:** [v1.11.0](../../releases/v1.11.0.md)
**Priority:** P2 — nine official examples each wait for one small add-on (AC-1 to AC-3).
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-006 (add-ons), PRD-034 (official examples)

## Context

Each example in this table misses only the add-on beside it. Together the add-ons have 1,670 lines in r188. The numbers come from `tools/api-status.mjs`, `api/r188/usage.json` and the r188 pages, read on 2027-01-01.

| r188 file | Names | Lines | Example |
|---|---|---:|---|
| `math/Halton` | `haltonSequence` | 41 | `volume_lighting_traa` |
| `tsl/utils/SoftParticles` | `softParticles` | 53 | `particles_soft` |
| `tsl/utils/GroundedSkybox` | `getGroundProjectedNormal` | 62 | `materials_envmaps_groundprojected` |
| `tsl/math/voronoiNoise` | `voronoi2d`, `voronoi3d`, `hash2d`, `hash3d` | 112 | `backdrop_water` |
| `lines/webgpu/Wireframe`, `lines/WireframeGeometry2` | `Wireframe`, `WireframeGeometry2` | 146 | `lines_fat_wireframe` |
| `utils/SortUtils` | `radixSort` | 175 | `mesh_batch` |
| `modifiers/CurveModifierGPU` | `Flow` | 256 | `modifier_curve` |
| `geometries/LoftGeometry` | `LoftGeometry` | 355 | `geometry_loft` |
| `math/SimplexNoise` | `SimplexNoise` | 470 | `compute_water` |

They are useful outside of the examples too: soft particles for smoke, `radixSort` for a large transparent batch, `Flow` for a train on a track.

## Solution

1. Port each file with its r188 names and defaults, in `src/addons/` or `src/tsl/`, beside the add-ons that exist.
2. Port its example. Use one commit for each pair, so that one hard page does not stop the others.
3. Compare the functions without a picture as numbers in Node: `haltonSequence`, `radixSort`, `SimplexNoise` with a fixed random source, and the vertices of `LoftGeometry`.
4. Add each finished name to `api/r188/checked/`, so that the [API list](../../api/) counts it.

## Non-Goals

- `FlakesTexture` (`clearcoat`). It draws with a 2D canvas, which a Blood app does not have.
- The generators of cities, trees and terrain, and `CurveModifier` for WebGL.
- `BitonicSort` helpers for `compute_sort_bitonic`. That page runs on a timer of one second.

## Acceptance Criteria

- [ ] AC-1 [local]: `volume_lighting_traa`, `particles_soft`, `materials_envmaps_groundprojected`, `backdrop_water` and `lines_fat_wireframe` match r188 in at least 99.9% of the pixels within 2 levels, in the browser and natively. — proof: `ONLY=volume_lighting_traa,particles_soft,materials_envmaps_groundprojected,backdrop_water,lines_fat_wireframe node test/official.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The same for `mesh_batch`, `modifier_curve`, `geometry_loft` and `compute_water`. — proof: `ONLY=mesh_batch,modifier_curve,geometry_loft,compute_water node test/official.mjs` — Evidence: pending.
- [ ] AC-3 [local]: The numbers of `haltonSequence`, `radixSort`, `SimplexNoise` and `LoftGeometry` equal those of r188. — proof: `node test/addons.mjs` — Evidence: pending.
- [ ] AC-4 [local]: `radixSort` of 100,000 items is not slower than r188 in Node on the same machine. — proof: `BENCH=1 node test/addons.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Add-ons | app → `three.<name>` or `tsl.<name>` | New names | AC-1 to AC-3 |
| Sort of a batch | `BatchedMesh.setCustomSort` → `radixSort` | The app gives the function, as in r188 | AC-2, AC-4 |

## Execution Phases

#### Phase 1: The five smallest

**Status:** NOT STARTED
**Files:** src/tsl/, src/addons/math/, src/objects/wideline.blood, examples/official/, test/addons.mjs
**Implementation:** Halton, soft particles, ground projection, voronoi noise, wide wireframe.

- [ ] Five more examples match. — proof: the command of AC-1 and `node test/addons.mjs` — covers AC-1, AC-3.

#### Phase 2: Sort, curve, loft and noise

**Status:** NOT STARTED
**Files:** src/addons/, examples/official/, test/addons.mjs
**Implementation:** `radixSort`, `Flow`, `LoftGeometry`, `SimplexNoise`.

- [ ] Four more examples match. — proof: the command of AC-2 and `node test/addons.mjs` — covers AC-2, AC-3, AC-4.

## References

- [r188 `examples/jsm`](https://github.com/mrdoob/three.js/tree/r188/examples/jsm) (MIT)
