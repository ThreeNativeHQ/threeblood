# PRD-044 — Big meshes draw only the triangle groups that the camera can see

**Status:** STOPPED, not merged. The code stays on the branch `cluster-culling`
**Release:** none, the work stopped
**Priority:** P1 — the terrain of [issue #37](https://github.com/ThreeNativeHQ/threeblood/issues/37) ties with r188 on the GPU after PRD-043.
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-043

## Verdict, 2027-01-01

The pictures are right, but the gain is too small for about 200 lines of engine code. Terrain, 1080p, 7 alternating rounds, load 15 to 23, medians in ms:

| | Indices | GPU | CPU | Frame |
|---|---:|---:|---:|---:|
| r188 | 3,675,963 | 0.276 | 0.375 | 0.754 |
| PRD-043 | 3,675,963 | 0.301 | 0.250 | 0.853 |
| PRD-043 and clusters | 1,875,693 | 0.250 | 0.335 | 1.145 |

Half of the triangles saved 17% of the GPU time against PRD-043, and the GPU time is 9% below r188 where AC-2 asks for 25%. The CPU time rises by 0.085 ms. The frame times moved with the load.

Open this again when a real scene spends most of its GPU time on vertices. Until then an app can use `MeshletDrawingPipeline`, which culls clusters on the GPU.

## Context

Both engines send all 612,660 quads of the benchmark terrain to the GPU in each frame. Computed over its camera path, 67% of the quads are in view, and 45% are in view and face the camera. Small changes per vertex gave a tie: 0.292 ms against 0.301 ms.

`MeshletDrawingPipeline` already culls clusters on the GPU, but an app must ask for it, as in r188.

## Solution

1. `src/render/clusters.blood` sorts the triangles of a big static mesh once into groups of at most 256 that lie together and face the same way. The vertices do not change.
2. Each picture tests the sphere and the normal cone of each group on the CPU, and draws the index ranges that stay.
3. Meshes whose vertices move in a shader, transparent meshes, two-pass materials, instances, draw ranges and dynamic attributes keep the full list. A mesh that changes after its build also goes back to the full list.

## Acceptance Criteria

- [x] AC-1 [local]: Pictures match r188 for each side, mirrored and stretched meshes, an orthographic camera, a camera inside a mesh, and a mesh that changes. — proof: `node test/clusters.mjs` — Evidence: 2027-01-01, 0 differing pixels in all 14 views. The terrain draws 48 to 51% of its triangles.
- [ ] AC-2 [local]: The median GPU time of the terrain is at least 25% below r188, and no round of ThreeBlood is slower than the r188 median. — proof: alternating rounds — Evidence: pending.
- [ ] AC-3 [local]: The median CPU time of the terrain stays below r188. — proof: the same rounds — Evidence: pending.
- [ ] AC-4 [local]: The stress scene is not slower than `main`, in the browser and native. — proof: alternating runs — Evidence: pending.
- [x] AC-5 [local]: The longest build of one mesh is measured and recorded. — proof: a timed build at `CLUSTER_MAX` — Evidence: 2027-01-01, 199,080 triangles add about 90 ms to one frame that needs 107 to 133 ms on `main`. Three runs each at load 55, so the value is rough.

## Limits

- Triangles of one mesh that lie exactly on each other can draw in another order than in r188.
- A mesh whose vertices or indices change on the CPU without `needsUpdate` before its clusters are ready can lose triangles. r188 keeps the old data on the GPU.
- A mesh that changes once keeps its full list after that.
- A scene that is limited by pixel cost, or that has only small meshes, gains little.

## Non-Goals

- Occlusion between clusters, levels of detail, and shadow maps.
