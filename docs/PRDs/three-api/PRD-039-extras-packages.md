# PRD-039 — Five optional packages work with ThreeBlood apps

**Status:** IN REVIEW
**Release:** [v1.9.0](../../releases/done/v1.9.0.md)
**Priority:** P1 — picking on a large mesh tests every triangle, and the popular Three.js companion packages have no Blood version.
**Complexity:** 8 (HIGH)
**Owner:** lane `extras`, worktree `.claude/worktrees/extras-packages`, branch `extras-packages`
**Depends on:** PRD-017. The package `instanced_mesh` also needs PRD-036.

## Context

João asked for a separate source collection, `threeblood-extras`, with five packages: `mesh_bvh`, `camera_controls`, `text`, `instanced_mesh` and `bvh_csg`. All five are in the distribution. All five are available to a ThreeBlood app by default, and only as an import (decision of João, see "Which packages are a default"). No package builds a tree, a control or a text on its own.

The collection is a local repository at `/home/joao/projects/threeblood-extras`. It has no remote, and a remote needs the approval of João.

## Ownership

| Part | Place | Writer |
|---|---|---|
| Hooks, the `BatchedMesh` raycast, the workspace generator, this PRD | this worktree | this lane |
| The five packages, their tests and their PRDs | `/home/joao/projects/threeblood-extras` | this lane |
| Culling of instances (PRD-036), official examples (PRD-034) | their worktrees | other lanes, read only here |
| The Unity-style engine and its `engine new` | its repository | other lanes. This lane prepares a patch for handoff |

Third-party algorithms stay out of `src/`. Core has only the hook that a package fills.

## Progress map

The pixel gate is a hard gate of the owner (2027-01-01). Its rules are in "Upstream parity gate" below.

| Part | Upstream pin (npm, commit) | License | Code | Tests | Upstream pixel parity | Review | Open |
|---|---|---|---|---|---|---|---|
| Core: `BatchedMesh` raycast | three 0.188.0 | MIT | ✅ | ✅ `test/batched-raycast.mjs` | not a picture | ✅ | |
| Core: hook for an accelerated raycast | — | — | ✅ | ✅ with `mesh_bvh`, and 9 older tests pass | not a picture | ✅ | |
| Core: `tools/workspace` provides the packages | — | — | ✅ | ✅ `test/extras.mjs` | not a picture | ✅ | |
| `mesh_bvh` | three-mesh-bvh 0.10.1, `3db180e5` | MIT | ✅ `main` | ✅ 9,806,317 numbers equal | ✅ 4 scenes, browser and native, largest difference 0 | ✅ | |
| `camera_controls` | camera-controls 3.1.2, `e5417373` | MIT | ✅ `main` | ✅ 1,529 states equal | ✅ 33 pictures, browser and native | ✅ | SDL mouse and touch input: not run |
| `text` | troika-three-text 0.54.0, `58e58282` and webgl-sdf-generator 1.1.1, `ae9834a5` | MIT | ✅ `main` | ✅ typesetting and atlas equal | ✅ 8 scenes and 4 shadow scenes, 99.992% or more, browser and native. The 8 scenes also pass on WebGL2 | ✅ | 2 of 256,000 pixels of one shadow scene differ by 57 and 85, cause not known |
| `instanced_mesh` | @three.ez/instanced-mesh 0.3.16, `78f5a94e` and bvh.js 0.0.13, `92bff80e` | MIT | ✅ `main` | ✅ 2,302,871 numbers equal | ✅ 13 scenes against the r188 `WebGPURenderer`, browser and native. ⚠️ Against the original in `WebGLRenderer`, 5 scenes differ (AC-4 of PRD-004) | ✅ | CPU above core (AC-11, AC-12), core keeps disposed materials (AC-7) |
| `bvh_csg` | three-bvh-csg 0.0.19, `7d33b188` | MIT | ✅ `main` | ✅ 2,393,182 numbers equal | ✅ 12 scenes, browser and native | ✅ | The limit of a shared result geometry (PRD-005) |
| Engine: `AGENTS.md` of a new game, and the package in its download | — | — | ✅ patch ready, not applied | ✅ api and scaffold tests in a clone. Full download, Windows, Android and macOS not run | not a picture | | its owner takes the patch |

### Upstream parity gate

1. Each package draws the same pinned scene as its upstream package: assets, transforms, input replay, camera, lights, size, pixel ratio, color pipeline and backend.
2. 99.9% of the pixels are within 2 levels per channel. A missing object, a wrong glyph, wrong occlusion, topology or framing fails even when the number passes.
3. The same scene with one wrong value fails.
4. The upstream picture, the Blood picture, the difference and the numbers are kept. An independent reviewer looks at them on the final source.
5. `mesh_bvh` is not a renderer. Its hits, queries, refit and lifecycle are the first gate, and then pictures of the selected hits and of the tree.
6. A gate that did not run, or another backend, stays open here. It is not a pass and it is not waived.

The SHA-512 and SHA-256 of each archive are in `sources.json` of the collection.

## Solution

1. **Extension without prototypes.** Blood has no `BufferGeometry.prototype.x = f`, and it refuses a method on a type of another package. A package declares a trait and implements it for the ThreeBlood type. `geometry.computeBoundsTree()` then works as in JavaScript.
2. **The hook.** A geometry and a batch can carry one accelerator: a tree handle, a raycast function and a dispose function. `Object3D.raycast` calls the function when it is there. `dispose()` of the geometry releases the tree, because Blood has no garbage collector. These functions are in `three.packages` (`src/core/packages.blood`), not on the Three.js types, because r188 does not have them.
3. **Stale trees.** Upstream gives wrong hits without a message when the vertices change after the build. Here a tree stores the identity and the write counter of its position and index arrays. A query on a changed geometry tests every triangle, so the result is right, and `isStale()` of the tree is true until the app calls `refit()` or `computeBoundsTree()`. It does not build or refit a tree on its own.
4. **Availability.** `tools/workspace` copies a package only when the app lists it or when it is a default. It adds a missing default to the `package.blood` of the temporary copy, as the engine does with `threeblood`. An app that has the name of a package does not get that package. A default that the collection does not have is not a fault.

## The size gate

Set on 2027-01-01, before the first measurement. The unused default dependency is **material** when the release Wasm of `examples/cube` grows by more than 1,024 bytes uncompressed or by more than 512 bytes with `gzip -9`. In that case that package is opt-in.

The cost of the hook in core is measured apart, because each app pays it, with or without the package.

## Which packages are a default

João decided on 2027-01-01: "ok, turn all on then". All five packages are a default in ThreeBlood (commit `3cf1c42`). He reopened the question the same day with "See which package to leave active as default. Maybe all?", and the comparison below was the base of the answer. Three words are separate:

- **Bundled:** the source is in the download. All five are.
- **Available:** an app can import it without a line in `package.blood`. All five are.
- **Active:** something runs. No package is active before the app calls it: no tree, listener, font, atlas, copy or boolean operation.

The Unity-style engine has its own default: none. It keeps none.

## Default set: the comparison

Run on 2027-01-01: `THREEBLOOD_EXTRAS=<tree> node bench/extras-size/run.mjs 3`, exit 0. Core `b7c37b6`. Packages: `mesh_bvh` `1d98995`, `camera_controls` `f7be509`, `text` `2eb9cbd`, `instanced_mesh` `fc67387`, `bvh_csg` `ebcca3e`. AMD Ryzen 9 5900X, node 20.19.6, Blood 0.0.23, clang 23.1.7, `--release`. The 1-minute load was 5.4 at the start and 13.5 at the end.

The app is `examples/cube`. A row lists its packages and calls nothing. The limit is 1,024 bytes raw or 512 bytes after gzip, for each row and for all five.

| Row | Wasm bytes: raw / gzip / brotli | More than `none` | Cold build (CPU) | Warm build (CPU) |
| --- | --- | --- | --- | --- |
| `none` | 2,973,673 / 904,805 / 651,841 | — | 6.5 s (53.5) | 3.6 s (28.5) |
| `mesh_bvh` | the same | 0 / 0 / 0 | 6.6 s (53.2) | 3.9 s (30.1) |
| `camera_controls` | the same | 0 / 0 / 0 | 6.7 s (54.1) | 3.7 s (29.1) |
| `text` | the same | 0 / 0 / 0 | 6.9 s (57.2) | 3.6 s (28.4) |
| `instanced_mesh` | the same | 0 / 0 / 0 | 6.7 s (54.6) | 3.7 s (29.0) |
| `bvh_csg` | the same | 0 / 0 / 0 | 6.7 s (56.0) | 3.8 s (29.0) |
| all five | the same | 0 / 0 / 0 | 6.6 s (54.8) | 4.0 s (30.1) |

- All seven rows have the same Wasm file (SHA-256 `6de053158e402ac0`). No row is material.
- Build time: medians of 3 rounds, in sequence, rows in alternating order. The differences are 0.4 s or less on a loaded machine. This run cannot tell them from noise.
- Memory after load, after `start` and after 120 frames: 1,179,648 / 1,900,544 / 6,160,384 bytes in each row.
- GPU command words of 120 frames: the same hash in each row (`475da027617735f9`). So an unused package does no work at `start` or in a frame of the cube.
- Each package keeps its state at its first call, in its own word of `std.web.packageWord`: `mesh_bvh` 0, `camera_controls` 1, `text` 2, `instanced_mesh` 3, `bvh_csg` 4.
- The build of the cube with all five in `deps`, and with a call of all five, compiles.

The control with a call of the package, more than `none`:

| Row | raw / gzip / brotli |
| --- | --- |
| `mesh_bvh` | 49,419 / 22,261 / 12,901 |
| `camera_controls` | 34,998 / 15,076 / 9,844 |
| `text` | 178,256 / 60,270 / 39,926 |
| `instanced_mesh` | 86,922 / 35,200 / 21,016 |
| `bvh_csg`, with `mesh_bvh` | 350,672 / 116,664 / 68,322 |
| all five | 653,445 / 217,902 / 137,686 |

Run again on 2027-01-01 on the final heads, 1 round: core `c930dd1`, `mesh_bvh` `7e52b97`, `camera_controls` `952758c`, `text` `17ed1c4`, `instanced_mesh` `d698566`, `bvh_csg` `2958bfd`. `bench/extras-size/run.mjs 1` exit 0, "no row is material". Each unused row has the SHA-256 `6de053158e402ac0` again. A call without the package is refused for each of the five, and an app with all five uses their names for its own values. A call adds, raw / gzip / brotli bytes: `mesh_bvh` 48,800 / 22,106 / 13,087, `camera_controls` 34,998 / 15,076 / 9,844, `text` 178,615 / 60,408 / 39,930, `instanced_mesh` 119,504 / 46,514 / 28,120, `bvh_csg` 339,044 / 115,263 / 66,851, all five 671,832 / 227,348 / 144,347.

### Decision

**All five are available by default.** João decided this on 2027-01-01: "ok, turn all on then". No row is material, and no conflict was seen.

What the default costs and does not do:

- A default puts the license files of all five (11 files, 25 KB of text) in the folder of each built app, also when the app calls no package. It also copies 648 KB of source to each build workspace.
- A default makes a package importable. It does not close a quality gate. The backend decision for `text` and the criteria AC-4 and AC-6 of `instanced_mesh` stay open.
- An app that has the name of a package, for example `text`, does not get that package.

Three words stay apart. **Bundled:** all five. **Available by default:** all five. **Active:** none, until the app calls a package. The Unity-style engine has no default package.

## Non-Goals

- Physics, navigation, particles, a React API, a WebGL fallback.
- Native r188 features, for example GTAO, DoF, outline, SSGI, god rays and GaussianSplat. They belong in core. The table of dispositions is `docs/extras.md` on the local branch `extras-public-text`. It and the README section come to `main` when the collection is public.
- A default in the Unity-style engine. It has its own physics raycasts and its own text.

## Performance

João on 2027-01-01: "make sure performance tests hold or even improve if we use this new functionality". AC-9 has three parts. All runs are of 2027-01-01 on an AMD Ryzen 9 5900X with an RTX 2080. `pictures/logs/perf-*.log` in the task folder has each output.

### An unused package

The Wasm of 82 web apps is equal with and without the five packages, and no app differs (`bench/extras-perf/apps.mjs`, core `f1a1796`). The other 6 apps are harness apps that the web build does not build in either case. The cube of the size gate has the same bytes on the final heads.

### Core against the base `d9a7a84`

`bench/extras-perf/core.mjs`: the two builds alternate, and the base runs a second time in each round. A row holds when the median difference is not above the largest difference of base against base. No row is slower.

| Test | Base | Head | Result |
| --- | --- | --- | --- |
| Browser frame, 10,000 meshes, 4 modes, CPU | 1.94 to 3.28 ms | 1.69 to 2.94 ms | holds or faster |
| Browser stress scene, CPU and GPU | 0.860 and 0.814 ms | 0.770 and 0.815 ms | holds |
| Scene update, 10,000 nodes, 6 rows | 0.070 to 0.205 ms | the same | holds |
| Raycast without a tree, 20 rays, 80,000 triangles, indexed | 336.8 ms | 53.7 ms | faster |
| The same without an index | 248.6 ms | 52.0 ms | faster |
| Raycast, 2,000 rays, box of 12 triangles | 5.97 ms | 2.24 ms | faster |
| Raycast, 20 rays, `InstancedMesh` of 1,000 boxes | 1.79 ms | 1.62 ms | faster |
| Native stress scene, CPU, GPU and FPS | 0.548 ms, 0.725 ms, 1,291 | 0.544 ms, 0.723 ms, 1,297 | holds |

The 1-minute load fell from 26 to 1 during the run, so the spread of the first browser rows is large. The scene rows with 16 nodes are below the timer resolution and show nothing. The hits of base and head are the same in four ray tests: 2,255 hits, bit-equal (`probes/core-hits`).

**The merge version against `main`:** `da2ec28` against `7ec45c4` in the evening of 2027-01-01, the same PC. Browser: median of 3 rounds, `bench/extras-perf/core.mjs`. Native: 7 alternating pairs of the stress scene, `bench/instances/run`, by the session that merges.

| Test | `main` | This branch | Result |
| --- | --- | --- | --- |
| Browser, 10,000 meshes, still, CPU | 1.620 ms | 1.620 ms | holds |
| Browser, 10,000 meshes, camera moves, CPU | 1.640 ms | 1.625 ms | holds |
| Browser, 10,000 meshes, 1% move, CPU | 1.690 ms | 1.705 ms | holds |
| Browser, 10,000 meshes, all move, CPU | 2.480 ms | 2.485 ms | holds |
| Browser, stress scene, CPU and GPU | 0.710 and 0.720 ms | 0.700 and 0.719 ms | holds |
| Native, stress scene, frame | 0.698 ms | 0.698 ms | holds: ratio 1.0003, CPU 0.973, GPU 1.000. `main` against itself: 1.003, 0.994, 1.006 |

The scene update with 10,000 nodes holds too. One row with 16 nodes differs by 0.08 microseconds, one step of the timer, so it shows nothing. An earlier native run of this lane is not valid: another program used the processor.

### Each package in use

A number above 1 means that ThreeBlood is faster than the upstream package.

| Package | Against upstream | Against core without the package |
| --- | --- | --- |
| `mesh_bvh` | Build 1.39 to 1.48, `refit` 1.41, rays 1.20 to 1.28 (node) | A first hit takes 2.1 µs, the plain raycast 2,805 µs |
| `camera_controls` | `update()` 0.258 µs against 0.419 µs a frame: 1.62 (node) | A plain orbit takes 0.195 µs, so 0.063 µs more |
| `text`, changed string | `sync()` 0.055 against 0.080 ms: 1.5 | — |
| `text`, ten texts that do not change | ❌ 0.125 / 0.115 against 0.065 / 0.065 ms of CPU, two runs | Ten planes of core take 0.085 ms (an older run) |
| `text`, 93 new glyphs | 3.64 / 3.10 against 6.37 / 6.18 ms: 1.8 to 2.0 | — |
| `text`, atlas grows to 1,024 px | ❌ 16.62 / 16.25 against 14.18 / 14.23 ms | — |
| `instanced_mesh`, culling and update | 1.2 to 3.2 times as fast (node, AC-5 of PRD-004, an older source) | ⚠️ see below |
| `bvh_csg`, 3 operations | 1.85 to 3.17 (node, source of `117476f`) | Core has no boolean operation |

The slower rows:

- `text`, atlas growth: one step of 2.0 to 2.4 ms more, when the atlas grows. The GPU pass for new glyphs is ported now, so new glyphs are faster than upstream.
- `text`, still frame: the reference draws with `WebGLRenderer`, another backend. The cause was not measured.
- `instanced_mesh` against a core `InstancedMesh`, which draws all (PRD-004, `039139f`, browser, 2027-01-02, load of about 20 beside other jobs, quiet controls):

  | Boxes | CPU core | CPU package | Frame core | Frame package |
  | --- | --- | --- | --- | --- |
  | 10,000 that move | 0.18 ms | 0.28 ms | 1.16 ms | 0.73 ms |
  | 100,000 that move | 0.71 ms | 1.59 ms | 4.02 ms | 2.36 ms |
  | 100,000 that move, camera turned | 1.24 ms | 2.33 ms | 6.14 ms | 3.29 ms |
  | 100,000 that move, all in view | 1.16 ms | 1.91 ms | 5.44 ms | 5.31 ms |
  | 100,000 `setMatrixAt` calls, all in view | 1.17 ms | 1.40 ms | 6.12 ms | 5.71 ms |

  The CPU time is higher in each row. The frame is faster in three rows, and equal within the noise with all boxes in view.

**Render hooks in core.** João: "fix it?", for the CPU that `instanced_mesh` needs above core when nothing moves. Core copied the whole material of each mesh with a render callback in each frame. `GpuCache.follow` now copies it only when its stamp or the material changed, and else copies the plain numbers, which move no stamp. Measured in node without the GPU, on main `84378b6` with this branch: an empty callback costs 0.4 µs a frame, before 2.4 µs. `instanced_mesh` `d2c0609` with 10,000 still boxes takes 14.0 µs, before 16.7 µs, and the core mesh about 11.5 µs. Test: cases 85 to 91 of `test/renderer.mjs`, 91 cases equal r188 on main plus this branch. A copy of the code without the plain numbers fails the cases 85, 86 and 90. `test/scene.mjs` fails on this branch with and without the change (an upload of 24 in place of 32 numbers), and passes on main plus this branch.

## Acceptance Criteria

- [x] AC-1 [local]: `Raycaster` on a `BatchedMesh` equals r188: instance transforms, draw ranges, hidden and deleted instances, `batchId`. The test fails on `d9a7a84`. — proof: `node test/batched-raycast.mjs` — Evidence: 2027-01-01, red on `d9a7a84`: the first ray has 0 hits and r188 has 1, in each of 3 scenes, and `Intersection` had no `batchId`. Green after the repair: 3 scenes of 430 rays, 5,490 numbers equal r188 within 1e-9.
- [x] AC-2 [local]: A geometry without a tree gives the same hits as before, and a tree is released one time. — proof: the raycast tests and the tests of `mesh_bvh` — Evidence: 2027-01-01, exit 0: batched-raycast, cameras, geometry, material-list, helpers, playback (4,994 rays equal r188), skinned, crowd, instances. In the collection, 600 builds and frees do not grow the memory, and a tree handle after `dispose()` traps.
- [x] AC-3 [local]: An app can import each of the five packages without a line in `package.blood`. A package that the collection does not have gives a compiler error, and an app with the name of a package builds. — proof: `node test/extras.mjs` — Evidence: 2027-01-01, core `c930dd1` and the final heads, exit 0: "all five packages are there by default, nothing builds a tree alone, and a missing collection gives a clear message".
- [x] AC-4 [local]: The size gate, with the same cube, compiler and flags. — proof: `bench/extras-size/run` — Evidence: 2027-01-01, Blood 0.0.23, clang 23.1.7, `--release`. Final core `30224f2`: cube without the package 2,973,673 bytes and 902,323 after `gzip -9`. With the unused package: the same SHA-256, so 0 bytes more. A cube that calls it: 3,025,664 and 924,947. `mesh_bvh` passes the gate. All core changes of this PRD together (hook, fast plain raycast, `BatchedMesh` repairs) cost each app 9,281 bytes, 4,091 after gzip, against `d9a7a84`: 0.3% and 0.5%.
- [x] AC-5 [local]: Each package passes the tests of its own PRD in the collection. — proof: the test of each package — Evidence: 2027-01-02, collection `58212de` on `v1.9.0` (`f8d067fb`): `mesh-bvh`, `camera-controls`, `text`, `instanced-mesh` and `bvh-csg` each exit 0. The picture tests of the other four packages ran on the same package sources before the merge, and not again on this tree. The open boxes of PRD-004 are in AC-7 and AC-9 here.
- [ ] AC-7 [local]: Each package passes the upstream parity gate. — proof: the picture test of each package — Evidence: 2027-01-02. `mesh_bvh`, `camera_controls`, `text` and `bvh_csg` pass. `text` passes against troika on WebGL2 too, so on the same backend. `instanced_mesh` equals the r188 `WebGPURenderer` in 13 scenes. Open: against the original in `WebGLRenderer`, 5 scenes differ (53.353% to 99.384%). The r188 `WebGPURenderer` differs from `WebGLRenderer` by the same numbers, in transparent colors and shadow edges. Decision of 2027-01-02, coordinator on the delegation of João: accepted, `WebGPURenderer` is the reference of a port of it. The box stays open, because the gate as written is not met.
- [x] AC-8 [local]: The default set is measured, not assumed: each of the five packages and all five together, unused, against the same cube. Size with the limits of the size gate, cold and warm build time in sequence, memory, GPU commands and the text of each example and test app after the build step. Each package has a row with a real call, and a build without it is refused. — proof: `node bench/extras-size/run.mjs`, `node test/extras-apps.mjs`, `node test/extras.mjs` — Evidence: 2027-01-01. `run.mjs 3` exit 0 on core `b7c37b6`, and `run.mjs 1` exit 0 on the final heads. `test/extras-apps.mjs` exit 0 on the final heads: 61 apps with 97 files get the same text with and without the five. See "Default set: the comparison".
- [x] AC-6 [local]: An independent review of the final source has no open finding. — Evidence: 2027-01-02, the final sources of `text` and `instanced_mesh` have no open High or Medium (`review-final-instanced-text.md`). Earlier: The reports are in `reviews/` of the task folder. No High finding is open. A second agent read the last small diffs (`camera_controls` `f7be509`, `text` `17ed1c4` and `0b44932`, `mesh_bvh` `bcc0ae3`, report `reviews/check-last-diffs.md`): no High. Its Medium (an interleaved stride below 3 lost vertices) is repaired in `4c28e60` with a red and green test. The reviewer checked that commit: one Low left, repaired in `95fbdce` with the one word that the reviewer had tried. Accepted Low: a damaged font can ask for up to 65,536 shaping steps for each glyph, and the damaged font test stays under 2 s. Open: the core keeps the shader build of a disposed node material (see below).
- [ ] AC-9 [local, owner]: Performance holds or improves: core against the base, an unused package, and each package in use. — proof: "Performance" above — Evidence: core and unused packages hold. `BENCH=1 node test/render-speed.mjs` and `test/scene-speed.mjs` each exit 0. In `render-speed`, the CPU time of Blood is 13.8 to 18.4 times below r188 in the four modes, and the stress scene takes 0.775 ms of CPU and 0.815 ms of GPU. Open: two `text` rows are slower than troika, and `instanced_mesh` takes more CPU time than core in each of the five rows with moving boxes, with no slower frame. Decision of 2027-01-02, coordinator on the delegation of João: accepted. The README of the collection names the rows.

## Findings outside this PRD

- **Core defect, repaired in `9fc26c5`: a texture that was disposed and made again could use the kept bind group of the old one.** A GPU id comes back after its object is gone, and kept bind groups and light maps compared only the ids. The browser rejected the frame ("Destroyed texture used in a submit"). The native host showed the old image in frames 4 and 5 of the test. `text` found it: after two growths of its atlas in different frames, each later frame failed. Each id now has a count of its earlier objects.
  - Evidence on 2027-01-01, on `64106f5`, before the PC crash of 17:42: the browser run of `test/recreate.mjs` is red without the repair and green with it. 23 of 23 native frames are right with it. `scene`, `material-list`, `lights` (116 cases, browser and native) and `post` pass. An independent review by reading has no finding. The logs were in `/tmp` and are lost.
  - On `da2ec28`, 2027-01-01, exit 0: `recreate` (browser and native), `targets`, `compute`, `tsl-compute`, `effects`, `batched-raycast`, `geometry`, `renderer` (91 cases), `extras`. `recreate` on `64106f5` without the repair: exit 1. The speed holds, see "Performance".
  - The first version of the repair ended the native host with a segfault. It read a count for the two fixed ids of the DFG table, far behind the list. In wasm the address wraps, so the browser tests stayed green. The crash was seen in one scene only: picture 2 of `text`, a lit material with a texture, in 13 of 13 native runs on 2027-01-01. `test/recreate.mjs` passed with that faulty version two times, because its lit mesh had no texture and took another path. It has one now: the faulty version ends with the same segfault on the native host (exit 1), and the repaired one passes in the browser and on the native host (exit 0).
  - A read behind the list does not crash each time, so `test/gpu/constants.mjs` checks the bound too: the count is 0 for ids that were never made, for the canvas and for the DFG table. The faulty version gives 97,964 wrong counts, the repaired one 0. In wasm the two DFG ids read 0 in both versions, so the ids that were never made are the proof.

- **Two native crashes came on 2027-01-01 from addresses that are right only in wasm:** the one above, and `setMatrixAt` of `instanced_mesh`, which kept a native address in 32 bits (`b5c945b`, its native run passes on `v1.9.0`, and it crashes without the repair). So a package is ready only when its native run also uses the setters that apps call most. A search by the lead and by the review found no third place in core or in the packages.

- The raycast of a mesh without a tree was 2.7 times slower than r188 (80,000 triangles: 24.9 ms against 9.2 ms), on `d9a7a84` too. Each number went through its attribute. The loop now reads plain positions and indices from memory: 8.5 ms against 48.9 ms of the base in the same run, and the same hits. Repaired here, because it is the fallback of a stale tree.
- `Vector3.fromBufferAttribute` takes each `BufferAttributeLike`, but `three.BufferAttribute` does not implement that trait, so `v.fromBufferAttribute(geometry.getAttribute("position"), i)` does not compile. Not repaired here.

- `KIND=18 WEB=1 node test/meshlets.mjs` fails on the base commit `d9a7a84` too: "shadow indices 60096,954, expected 60096,960". The other 18 cases pass on this branch. Not repaired here.

- **Follow-up in core: a disposed geometry and material keep about 1 KB without a renderer.** Reported by the `instanced_mesh` helper, not checked by this lane: 6,000 cycles of `BoxGeometry.new` and `MeshBasicMaterial.new` with `dispose()` keep about 1.1 KB a cycle. `material.duplicate()` and a node opacity add 1.5 KB and 2.5 KB. Also, `onBeforeRender` does not pass its object, and `onBeforeShadow` does not give the main camera.

- Reported by the `text` helper, not checked by this lane: a material list on an `InstancedBufferGeometry` draws one instance for each group, because `chooseListed` in `src/render/draw.blood` does not use the instance count.
- A package could not learn that the app disposed a `BufferGeometry`, and a use of a disposed handle traps. This made a defect of `bvh_csg`. `three.packages.isDisposed` is the addition for it (not in r188, listed in `api/r188/checked/014d.txt`, test in `test/geometry.mjs`).

- **Follow-up in core: a disposed material with a node keeps its shader build, about 250 KB with an opacity node.** An app that renders keeps 190 to 325 KB for each new node material (a duplicate with a new `opacityNode`) after `material.dispose()`. A core `InstancedMesh` shows it, so no package causes it. Measured by the review of the `instanced_mesh` repairs. A duplicate without a node keeps about 1.6 KB, and a live mesh with no change keeps nothing. r188 frees the programs and the node build on dispose. The base `d9a7a84` has the same code in `src/render`, `src/nodes`, `src/tsl` and `src/materials`, so it has the same fault. By reading, these stay for each new node material:
  - The rows of the node arena that the shader build adds (`src/nodes/core/graph.blood`, "nodes live as long as the app"). No row is ever freed.
  - One entry in `GpuCache.looks` (`src/render/look.blood`), because a look holds the node ids.
  - One `Pipe` with its shader module, pipeline and bind group layouts (`GpuCache.pipe` in `src/render/shaders.blood`). Only `renderer.dispose()` destroys them. `closeMaterial` drops the bind groups of the material, not its pipeline.
  - The WGSL text stays once for each shape of graph (`g.cache.programs` in `src/nodes/builder/key.blood`), so a repeated shape adds none.

  Measured without a browser on core alone (`InstancedMesh` replaced in each frame, cycles 50 to 450):

  | Each frame | Bytes for each cycle | Node rows | Looks | Pipelines | Programs |
  | --- | --- | --- | --- | --- | --- |
  | The same material | 0 | 0 | 0 | 0 | 0 |
  | A new duplicate | 1,966 | 0 | 0 | 0 | 0 |
  | A new duplicate with a new opacity node | 272,630 | 2,564 | 1 | 1 | 1 |

  The run does not split the 272,630 bytes by cause.

  The repair is not small. Pipelines and looks can go when no live material uses them. The node rows cannot: app handles and lazy caches hold row numbers, and a build and an app node share one arena. This needs a way to free rows. It is not started here.

- In wasm32 a checked `u64` multiplication is a function call (`__multi3`). It took about 12% of a tree build in `mesh_bvh`, and `wrapping_mul` removed it. The hot loops of core were not examined for this.
- A second `dispose()` of a `BufferGeometry` through the handle of the app stops with `use_after_free`. r188 permits it. This is the written rule of core on `d9a7a84` too, so it is not changed here.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Accelerated picking | `geometry.computeBoundsTree()` → `raycaster.intersectObject(mesh)` | Added | AC-2 |
| Batched picking | `raycaster.intersectObject(batch)` | Repaired | AC-1 |
| Packages | `tools/web/build` and `tools/native/build` → `tools/workspace` | Added | AC-3, AC-4 |

## Execution Phases

#### Phase 1: Core seams

**Status:** DONE
**Files:** src/core/raycaster.blood, src/core/geometry.blood, src/core/attribute.blood, src/objects/batched.blood, test/batched-raycast.mjs

- [x] The `BatchedMesh` test is red, then green. — covers AC-1.
- [x] The hook is in, and the old raycast tests pass. — covers AC-2.

#### Phase 2: `mesh_bvh` and the generator

**Status:** DONE

- [x] The package passes its PRD, and the cube is measured. — covers AC-3, AC-4.

#### Phase 3: The other packages

**Status:** DONE

- [x] `camera_controls`, `text`, `instanced_mesh`, `bvh_csg` pass their PRDs. — covers AC-5. PRD-004 stays in review with its accepted open boxes.

#### Phase 4: Handoff and review

**Status:** DONE

- [x] The patch for the engine is ready. It is not applied.
- [x] The review is closed. — covers AC-6.
