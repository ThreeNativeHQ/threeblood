# PRD-004 — Ship a playable third-person arena in Blood

**Status:** IN PROGRESS
**Priority:** P1 — Real assets exercise more of the public interface than procedural geometry.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003

## Context

Loading, animation and picking share identities. A loader can produce a correct first frame yet break subsequent updates or retain GPU memory.

## Solution

Use a small licensed local GLB with textured skin, multiple clips and shared geometry. Queue browser fetch and decode work in the command stream. Deliver bounded completions with request generations. Keep parsing, interpolation, hit testing and application callbacks in Blood.

Apply the [r188 compatibility and measurement rules](README.md).

## Non-Goals

- Remaining add-ons are tracked by PRD-006.

## Acceptance Criteria

- [x] AC-1 [local] A Blood app loads the fixture with matching hierarchy and resource sharing. — proof: `node test/assets.mjs` — Evidence: Chromium r188 GLTFLoader and Wasm matched Warden hierarchy, geometry and shared materials.
- [x] AC-2 [local] Animated poses and sorted hit results match the r188 WebGPU replay. — proof: `node test/playback.mjs` — Evidence: 22 poses rendered on r188 WebGPU. Bone matrices and 4994 rays matched, including 1398 hits and 465 rays with multiple sorted hits. Worst relative error 4.7e-13.
- [x] AC-3 [local] A Blood-only build passes a scripted arena run from spawn through combat to restart. — proof: `node test/arena.mjs` — Evidence: Clean external build of Sunspire in Chromium at 1920×1080. Scripted keyboard input won 8/8 at 100 HP, restarted, lost and restarted over 1852 controlled frames. Two additional frames verified that releasing ArrowUp preserves held W. An injected frame failure followed by pagehide released the app once.
- [x] AC-4 [local] Stale completions cannot resurrect disposed assets. — proof: `node test/assets.mjs` — Evidence: Generation tests rejected superseded fetch and decode responses after disposal.
- [ ] AC-5 [local] The arena sustains 120 FPS at 1080p under the README bridge and p95 limits. — proof: `node test/arena.mjs` — Evidence: pending.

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

#### Phase 2: Interaction

**Status:** IN PROGRESS
**Files:** src/animation/, src/objects/, src/core/raycaster.blood, test/playback.mjs
**Implementation:** Advance fixed times, crossfade animation clips and cast rays from the camera.

- [ ] Interaction passes through Blood AnimationMixer → Raycaster → render — proof: `node test/playback.mjs` — covers AC-2.

#### Phase 3: Arena release

**Status:** IN PROGRESS
**Files:** examples/arena/, api/r188/, test/arena.mjs
**Implementation:** Build a third-person follow camera, movement, attack, enemy pursuit and restart. Require visible dynamic shadows and working input. Replay the same seeded fight at full resolution in both engines. Proposed fixture uses eight enemies and a 60-second measured run per pair after warmup. Require median presented throughput of at least 120 FPS across seven runs. Count distinct presented frames, excluding duplicates. Review captures and trace callbacks. Verify every arena API against the inventory. Record any missing device capability as unverified.

- [ ] Arena release passes through Blood arena → WebGPU presentation — proof: `node test/arena.mjs` — covers AC-3, AC-5.

The arena uses the SDK's specialized WebGPU host for an instanced skinned mesh and a shadow pass. The game, poses, court geometry and camera live in Blood. The renderer does not yet expose this path via the general Three.js material and lighting API. The arena uses the same AnimationMixer and bone palette as the playback test. The Blood test checks the bone palette immediately after picking. The r188 test submits a WebGPU render before reading the joint transforms. The arena itself does not yet consume pick results.

The Warden supports looping playback and two unwarped actions. The mixer takes ownership of a GLTF. A scoped clipAction callback mutates the cached action by name. Raycaster.intersectObject borrows the actual hit nodes and takes the owning GLTF as its third argument for accessor data. Missing features include arbitrary action blending, warp and picking procedural geometry. The replay includes reverse fades, a stopped source, camera and root transforms, layer masks and near/far filtering.

The GeForce RTX 2080 uses driver 620.85.02. Both active outputs reported 1920×1080 at 60 Hz via kscreen-doctor. The controlled replay verifies gameplay only. The paired r188 replay and 120 Hz presentation measurement remain outstanding.
