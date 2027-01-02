# PRD-004 — GLTFLoader and the arena on the public API

**Status:** DONE
**Priority:** P1 — Real assets exercise more of the public interface than procedural geometry.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-014, PRD-015, PRD-016, PRD-017, PRD-018, PRD-019
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-004.md)

## Context

Loading, animation and picking share identities. A loader can produce a correct first frame yet break subsequent updates or retain GPU memory.

## Solution

**What changes for v1.** `GLTFLoader.load` returns scene handles, attributes, textures, materials and clips of the public API. The loader accepts the full glTF 2.0 core and the extensions of the work list, not one fixed file shape.

The first arena drew through its own WebGPU host. João removed it on 2026-12-28. Build the game again with public names only: `WebGPURenderer`, `GLTFLoader`, `AnimationMixer`, `DirectionalLight` with shadows, `Raycaster` and `Timer`. The old game rules are in git at `b8b8770:examples/arena/game.blood`, with their test at `b8b8770:test/game.mjs`. Reuse them.

DRACO and KTX2 decode in Blood or in a Rust and Wasm library that both hosts package. Record the choice and its size.

Use a small licensed local GLB with textured skin, multiple clips and shared geometry. Queue browser fetch and decode work in the command stream. Deliver bounded completions with request generations. Keep parsing, interpolation, hit testing and application callbacks in Blood.

Apply the [r188 compatibility and measurement rules](../README.md).

## Non-Goals

- Remaining add-ons are tracked by PRD-006.

## Acceptance Criteria

- [x] AC-1 [local] A Blood app loads the fixture with matching hierarchy and resource sharing. — proof: `node test/assets.mjs` — Evidence: Chromium r188 GLTFLoader and Wasm matched Warden hierarchy, geometry and shared materials. On 2026-12-29 skin matrices and seven clip and crossfade samples also matched.
- [x] AC-2 [local] Animated poses and sorted hit results match the r188 WebGPU replay. — proof: `node test/playback.mjs` — Evidence: 22 poses rendered on r188 WebGPU. Bone matrices and 4994 rays matched, including 1398 hits and 465 rays with multiple sorted hits. Worst relative error 4.7e-13. On 2026-12-29 the same counts passed again with worst relative error 4.2e-13.
- [x] AC-3 [local] A Blood-only build passes a scripted arena run from spawn through combat to restart. — proof: `node test/arena.mjs` — Evidence: Clean external build of Sunspire in Chromium at 1920×1080. Scripted keyboard input won 8/8 at 100 HP, restarted, lost and restarted over 1852 controlled frames. Two additional frames verified that releasing ArrowUp preserves held W. An injected frame failure followed by pagehide released the app once. This was the removed host. AC-6 repeats it on the public API.
- [x] AC-4 [local] Stale completions cannot resurrect disposed assets. — proof: `node test/assets.mjs` — Evidence: Generation tests rejected superseded fetch and decode responses after disposal.
- [x] AC-5 [local] Eight animated enemies, shadows and the court render at 1920×1080 with a p95 frame time of at most 8.33 ms on the RTX 2080, without a display limit, and not slower than the same r188 scene. — proof: `BENCH=1 node test/arena.mjs` — 2026-12-29 at `73d0108`, load 6.4 to 7.7, three runs of 600 frames with the fight and the animation going on. Blood p95 0.96, 0.93 and 0.92 ms (p50 0.38, 0.36, 0.37). r188 p95 1.36, 1.21 and 1.30 ms (p50 0.92, 0.85, 0.87). An earlier run with a stopped clock does not count, because the shadow cache could skip the enemies.
- [x] AC-6 [local] The arena on the public API passes the scripted fight from spawn to restart in the browser and natively, and imports no arena code from a host. — proof: `node test/arena.mjs` — 2026-12-29 · Both hosts won, restarted, lost and restarted. The browser won in 1080 frames and lost in 930. Both hosts matched r188 at 99.65%, 99.11% and 99.82%. No arena code in host/ or src/.
- [x] AC-7 [local] Eight Khronos sample models (static, animated, skinned, morph, sparse, KTX2, DRACO, extensions) give the r188 hierarchy, attributes and pictures. — proof: `node test/gltf.mjs` — 2026-12-29 · Nine Khronos files plus facecap, coffeemat and the DRACO dish passed data and pose comparisons. All nine Khronos scenes matched 100% within four RGB levels using a shared normal material at 192×192 (eb20e59). The official gallery checked textured and compressed scenes separately.
- [x] AC-8 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 004` — 2026-12-29 · 68/68 members accounted for.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Asset lifecycle | Blood GLTFLoader → scene.add | src/loaders/ | AC-1, AC-4 |
| Interaction | Blood AnimationMixer → Raycaster → render | src/animation/ | AC-2 |
| Arena release | Blood arena → WebGPU presentation | examples/arena/ | AC-3, AC-5 |

## Execution Phases

#### Phase 1: Asset lifecycle

**Status:** DONE
**Files:** src/loaders/, host/web/assets/, test/assets.mjs
**Implementation:** Truncated data reports an error. Port LoadingManager and GLTFLoader dependencies first. Validate offsets, buffer lengths, URI policy and decoded size before allocation. Handle failures and late responses.

- [x] Asset lifecycle passes through Blood GLTFLoader → scene.add — proof: `node test/assets.mjs` — covers AC-1, AC-4.

#### Phase 2: Full loader

**Status:** DONE
**Files this lane owns:** `src/loaders/gltf.blood`, `src/loaders/schema.blood`, `src/loaders/sample.blood`, `src/loaders/validate.blood`, `src/loaders/draco.blood`, `src/loaders/ktx2.blood`, `test/gltf.mjs`, `test/gltf/`, `test/assets.mjs`, `test/assets/`
**Implementation:** Return public handles. Then the extensions, DRACO and KTX2.

- [x] Loaded models match r188 — proof: `node test/gltf.mjs && node test/assets.mjs` — covers AC-2, AC-7, AC-8.

#### Phase 3: Arena

**Status:** DONE
**Files:** `examples/arena/`, `test/arena.mjs`, `test/game.mjs`
**Implementation:** Third-person camera, movement, attack, enemy pursuit and restart. Replay the same seeded fight in r188. Save a picture and a short video for João in `~/Downloads/threeblood-arena/`.

- [x] The arena runs on the public API in the browser and natively — proof: `node test/arena.mjs` — covers AC-3, AC-5, AC-6.

## Notes on the removed first version

The arena uses the SDK's specialized WebGPU host for an instanced skinned mesh and a shadow pass. The game, poses, court geometry and camera live in Blood. The renderer does not yet expose this path via the general Three.js material and lighting API. The arena uses the same AnimationMixer and bone palette as the playback test. The Blood test checks the bone palette immediately after picking. The r188 test submits a WebGPU render before reading the joint transforms. The arena itself does not yet consume pick results.

The Warden supports looping playback and two unwarped actions. The mixer takes ownership of a GLTF. A scoped clipAction callback mutates the cached action by name. Raycaster.intersectObject borrows the actual hit nodes and takes the owning GLTF as its third argument for accessor data. Missing features include arbitrary action blending, warp and picking procedural geometry. The replay includes reverse fades, a stopped source, camera and root transforms, layer masks and near/far filtering.

The GeForce RTX 2080 uses driver 620.85.02. Both active outputs reported 1920×1080 at 60 Hz via kscreen-doctor. The controlled replay verifies gameplay only. AC-5 has the paired r188 timing. A 120 Hz display was not measured.
