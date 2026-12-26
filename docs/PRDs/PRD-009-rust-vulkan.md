# PRD-009 — Can a Rust and Vulkan renderer double Three.js throughput?

**Status:** NOT STARTED
**Priority:** P2 — Measure the public API cost before funding a second renderer.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** None

## Decision

Fund a larger prototype only if the **same JavaScript scene code** runs correctly and delivers at least **2× sustained frame throughput** on both CPU-heavy workloads below. Report 10× as a stretch result for a named workload. A faster Rust loop alone cannot pass.

This is an independent Linux x64 research project. Keep its code, dependencies and builds under `experiments/rust-vulkan/`. The [charter](../../CHARTER.md) still governs ThreeBlood. Its browser v1 stays Blood and WebGPU. [PRD-007](PRD-007-native.md) still concerns running unchanged Blood applications on native hosts. This experiment grants no change to either product.

## Context

In the prior eight-round Chromium comparison, a fixed parent-index array reached 2.28× and 2.21× r188 transform speed at depths 2 and 64. Copying inputs from live objects and writing matrices back reduced those ratios to 1.10× and 0.93×. The [instancing tests](PRD-003-renderer.md#instanced-boxes) also showed that CPU savings can disappear by frame completion. Those trials measured Blood and Wasm. Rust and Vulkan remain untested.

## Solution

Run one seeded JavaScript fixture against two imports. Pin vanilla `three@0.188.0` and the candidate's TypeScript declarations to the tested subset. The harness selects the backend and supplies a surface. Scene code sees the same constructors, properties, callbacks and render calls.

```js
const scene = new THREE.Scene()
const cube = new THREE.Mesh(geometry, material)
const position = cube.position
scene.add(cube)
position.x = 10
scene.updateMatrixWorld(true)
assert.equal(scene.children[0], cube)
assert.equal(cube.matrixWorld.elements[12], 10)
renderer.render(scene, camera)
```

1. **One CPU scene.** Rust owns stable slots with generation counters. JS wrappers retain object identity across reparenting and storage growth. Use fixed-size pages of double-precision transforms accessible from JS through a native binding. Compare direct typed-array access against native getters before choosing. Count crossings and bytes copied. Avoid a second JS graph that must be reconciled each frame.
2. **Ordered updates.** Keep parent indices and traversal order separate from stable slots. Rebuild affected ranges on topology changes. Preserve direct matrix edits, update flags, local versus world update timing and callback order. CPU-visible values must be available synchronously. Never require a GPU readback for a property read.
3. **Persistent GPU data.** Pack changes into reusable upload buffers at submission. Vulkan compute tests bounds, compacts visible instance IDs and writes indirect draw arguments. Synchronize compute writes with indirect and vertex reads. Reuse immutable geometry and materials. Retire buffers only after their last in-flight frame completes. Count all copies, including JS access, packing and staging.

Start with opaque indexed boxes, one perspective camera, depth testing and a flat material. Defer occlusion, meshlets, GPU transform propagation, streaming, physics and other platforms. Unreal-level performance is outside the claim.

## Workloads

| Fixture | Identical work in both arms | Decision use |
|---|---|---|
| API boundary | 10,000 nodes, depths 2 and 64, translation and mixed rotation/scale runs, read back each world translation every frame, reparent 1% of leaves every 60 frames | Stop before GPU work if the public path loses its advantage |
| Moving instances | 100,000 visible boxes in one InstancedMesh, same per-frame setMatrixAt calls and needsUpdate | Required throughput test |
| Sparse updates | 1,000,000 boxes in spatially partitioned InstancedMesh batches, 1% changed each frame, fixed camera path through the grid | Required throughput test |
| Controls | 16 objects, a fill-bound view and the sparse scene with culling disabled | Detect overhead and isolate visibility savings |

Use 1,000 batches of 1,000 for the sparse scene. Use the same batch partition, update ranges, geometry, material, camera and inputs. Use public r188 optimizations on both sides. For the matched culling test, compare identical batch bounds and visibility decisions. Report finer per-instance culling separately. Do not credit a draw-count mismatch to the language. Record out-of-memory cases without silently lowering counts.

## Measurement and stop rules

Apply the [roadmap protocol](README.md#measurement-contract-for-all-prds) with one explicit exception for this independent study. The end-to-end comparison is stock r188 WebGPU in Chromium versus native Vulkan on the same physical GPU. It measures the combined stack. Record the JS runtimes and versions, browser backend, adapter, driver, Rust flags, validation state and scene seed. Reject software fallback. Run the API-only test in the same JS runtime for both imports.

- **Validate first.** Match object references, traces, matrix snapshots and visible IDs. Apply the roadmap math tolerances. Require at least 99.9% of RGBA8 pixels within two levels per channel and inspect mismatches for missing geometry or incorrect depth. Match resolution, DPR, output encoding, sample count and pass count.
- **Time equal work.** Alternate seven pairs with 120 warmup and 600 measured frames per arm at 1920×1080, DPR 1. Use equivalent offscreen targets and the same bounded queue depth. Time from the first application mutation through completion of the last GPU frame, including the final drain. Divide completed frames by elapsed time. Report display presentation separately.
- **Explain the result.** Record raw pairs here, median paired throughput ratios, p50/p95 CPU and completion latency, GPU pass times, startup, peak RAM/VRAM, allocations, crossings, uploads, visible counts and draws. Repeat a noisy series if the winner changes. Compare direct versus indirect submission on the candidate to isolate the benefit of compute.
- **Go** only with correct output, ≥2× median paired throughput on each required scene and ≤5% p95 completion regression on each control. Verify CPU limitation by halving resolution and checking GPU timing and CPU submission cost. A GPU-bound result cannot support a CPU-bound claim.
- **Stop** on a failed gate after one measured redesign of the dominant cost. Record the failure and stop spending on later phases. Leave unrun criteria unchecked. Missing hardware or an invalid comparison is inconclusive. Do not promote the prototype into ThreeBlood.

## Acceptance Criteria

The commands below are proposed experiment entry points, relative to `experiments/rust-vulkan/`.

- [ ] AC-1 [local] The shared fixture matches r188 object identity, mutations, reparenting, removal, event order, matrix flags and readback traces. — proof: `node test/api.mjs` — Evidence: pending.
- [ ] AC-2 [local] Each depth and transform mix reaches ≥2× median paired CPU throughput including JS access, dirty tracking, topology edits, synchronous reads. Report the native-only control separately. — proof: `node test/boundary.mjs` — Evidence: pending.
- [ ] AC-3 [local] Both required scenes match visibility and images through the verified compute-to-indirect draw path. — proof: `node test/parity.mjs` — Evidence: pending.
- [ ] AC-4 [local] Each required release workload reaches ≥2× median paired throughput. Record raw pairs here. — proof: `node test/throughput.mjs` — Evidence: pending.
- [ ] AC-5 [local] Each control stays within the 5% p95 completion limit. — proof: `node test/throughput.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Mutable scene | Shared JS fixture → JS bindings → Rust transform pages → synchronous JS reads | Isolated experiment | AC-1, AC-2 |
| Visibility and rendering | renderer.render → uploads → compute → indirect draw → color target | Isolated Vulkan backend | AC-3 |
| Investment decision | Same replay → completed frames on each backend → paired ratios | No production cutover | AC-4, AC-5 |

## Execution Phases

#### Phase 1: Prove the public data path

**Status:** NOT STARTED
**Files:** bindings/, src/scene/, fixtures/, test/api.mjs, test/boundary.mjs
**Implementation:** Build the smallest JS binding and Rust store. Force page growth, slot reuse and reparenting across depths. Verify retained Vector3 and matrix references survive growth. Check that a stale handle cannot mutate a reused slot. Measure JS property access and full updates separately before implementing graphics.

- [ ] Public data access and update costs pass the first gate — proof: `node test/api.mjs && node test/boundary.mjs` — covers AC-1, AC-2.

#### Phase 2: Render equivalent frames

**Status:** NOT STARTED
**Files:** src/vulkan/, shaders/, fixtures/, test/parity.mjs
**Implementation:** Establish matching direct draws first. Add compute culling and indirect draws. Move objects across every frustum plane and force an incorrect visible ID in a test build to prove the comparison detects it. With Vulkan validation enabled, test resize, resource reuse and repeated teardown with work in flight.

- [ ] The JS fixture reaches verified Vulkan output — proof: `node test/parity.mjs` — covers AC-3.

#### Phase 3: Decide whether to invest

**Status:** NOT STARTED
**Files:** test/throughput.mjs, this PRD
**Implementation:** Freeze release builds and inputs. Run the paired workloads and controls. Record negative results alongside wins. Identify which measured cost changed and whether the benefit survives the public interface.

- [ ] Record a supported investment decision — proof: `node test/throughput.mjs` — covers AC-4, AC-5.
