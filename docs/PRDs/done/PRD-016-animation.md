# PRD-016 — Animation on scene handles

**Status:** DONE
**Priority:** P2 — GLTF characters need the full mixer before PRD-004 can finish.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-002, PRD-013
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-016.md)

## Context

`AnimationMixer` takes ownership of a loaded file, and the stress scene uses a separate `BodyMixer`. Neither works on any scene object.

## Solution

One `AnimationMixer.new(root)` for every scene handle, with the r188 action rules.

- Clips and tracks are handles. A bound track holds the store address of its property, so a sample writes a value without a name lookup.
- Port loop modes, fades, cross-fades, warps, weights, additive blending, `clampWhenFinished` and the `finished` and `loop` events.
- `Skeleton`, `Bone` and `SkinnedMesh` keep bone matrices in one packed array for the renderer. Replace `BodyMixer` and the stress scene use of it.
- Copy `SkeletonUtils.clone` behavior: shared geometry and material, own bones.

**Files this lane owns:** `src/animation/`, `src/objects/skinned.blood`, `test/animation.mjs`, `test/animation/`, `test/crowd.mjs`, `test/crowd/`, `test/playback/`. Leave `test/playback.mjs` as it is: João has uncommitted edits in it

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 016` — Evidence: 2026-12-28: exit 0, "PRD-016 is complete"; 3 `differs` lines for explicit-receiver `bind`/`apply`.
- [x] AC-2 [local] Action weights, times and sampled values match r188 over a seeded script of plays, fades, warps, stops and resets. — proof: `node test/animation.mjs` — Evidence: 2026-12-28: exit 0, "1049 seeded action steps matched r188"; `node test/animation/api.mjs` also matches tracks, clips, utils, bindings and skinned API.
- [x] AC-3 [local] Bone matrices of the Warden and of walkers 0, 1 and 119 match r188 within 1e-4. — proof: `node test/playback.mjs && node test/crowd.mjs` — Evidence: 2026-12-28: exit 0; playback "22 poses, 4994 rays ... worst relative error 4.7e-13" includes Warden joint matrices; crowd "3 walkers matched r188 (max 0.0e+0), update 60 steps max 0.0e+0, clone isolation, 9 meshes, 0 memory growth".
- [x] AC-4 [local] 120 mixers with one shared clip update at 2 times the r188 speed or better and allocate no memory for each frame. — proof: `node test/animation.mjs` — Evidence: 2026-12-28 under flock /tmp/threeblood-gpu.lock (loadavg 4.34 before, 8.76 after): "wasm 0.897 ms vs r188 3.911 ms (4.36x), 0 memory growth over 600 frames".

## Decisions

- 2026-12-28 (coordinator): **`AnimationMixer.dispose()` is an addition to r188.** Blood has no garbage collector, so the app ends a mixer. `dispose()` frees the mixer and all its actions, also the uncached ones, and lets its clips and tracks go.
- **Animation groups free their bindings.** `AnimationObjectGroup.uncache(object)` frees the bindings of that object. `AnimationObjectGroup.dispose()` frees a whole group, after its mixers end. r188 has no such method, because its garbage collector does this.
- **Clips, tracks and skeletons.** `AnimationClip.dispose()`, `KeyframeTrack.dispose()` and `Skeleton.dispose()` end the use by the app. The memory goes with the last user: a clip holds its tracks, an action holds its clip and tracks until its mixer is disposed, and a mesh holds its skeleton. Tracks that the engine made for a clip (`clone`, `parse`, `subclip`, morph targets) end with that clip. A loaded asset holds its own clips until `GLTF.dispose()`.
- **String tracks as JSON.** `KeyframeTrackJSON.strings` holds the values of a string track. r188 puts them in `values`, which holds only numbers here.
- **Public bone matrices.** Each `render()` updates `Skeleton.boneMatrices`, and before it copies them to `previousBoneMatrices` when the app or a node made that list. r188 does this once in a frame of its animation loop, so an app that renders the same skeleton two times in a frame gets the same pose in both lists. It also updates a skeleton that the camera does not see.
- **Material tracks.** `avatar.material.opacity` and the other numbers, colors and common switches of a material bind as in r188, also one part of a color (`color[g]`). A track cannot reach `reflectivity`, the vectors and textures of a material, or `.map`. r188 sets `needsUpdate` at each write. Here the version changes when a number crosses zero or a switch changes, so a fade does not rebuild its shader in each frame.
- **Bones that `Skeleton.fromJSON()` makes.** A UUID that the app does not have gets a new bone. It goes with the last skeleton that has it, unless the app put it in a tree. Bones of the app stay with the app.
- 2026-12-28 (coordinator): **A skeleton has 256 bones at most**, because a vertex holds its joints in four bytes. The glTF loader already had this limit. A larger joint number stops the app.
- 2026-12-28 (coordinator): **A clip, a track or a skeleton that the loader or `SkeletonUtils.duplicate` makes goes away with its last user.** The last users are the GLTF, an action and a mesh. A clip, a track or a skeleton that the app makes stays until the app disposes it.
- 2026-12-28 (coordinator): **A quaternion track whose width is not 4 mixes as plain numbers** and does not bind to a quaternion property.
- 2026-12-28 (coordinator): **Life of a clip.** `GLTF.dispose()` releases the clips and tracks that the loader made. An action holds its clip and its tracks, so they stay while a mixer still samples them. After that, an old handle stops with `use_after_free`. r188 has no `dispose()` there. Clips that an app makes stay until the app ends.
- 2026-12-28 (coordinator): **An action keeps the arrays, name and width of its tracks from its creation.** r188 also keeps the arrays, but it reads the width again after `uncacheAction()`, and a wider track then gives wrong values.
- 2026-12-28: `PropertyBinding.bind`, `PropertyMixer.apply` and `SkinnedMesh.bind` take their receiver as the first Blood argument (`differs` in `api/r188/checked/016.txt`); everything else follows the r188 names, order, defaults and property spelling.
- 2026-12-28: `BodyMixer` and the owned GLTF mixer are removed; one `AnimationMixer.new(root)` drives scene handles, and skinned meshes keep packed bone rows for the existing renderer pipeline (GPU skinning itself is PRD-003).
- 2026-12-28: the renderer reads 3×4 bone rows per joint while the public `Skeleton.boneMatrices` keeps 16 floats per joint as in r188.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Animation | `mixer.update(delta)` → scene store → bone array | Replaces `BodyMixer` and the GLTF-owned mixer | AC-3 |

## Execution Phases

#### Phase 1: Clips and mixer

**Status:** DONE
**Implementation:** Tracks, clips, actions, mixer, object groups, utilities.

- [x] The seeded script matches r188 — proof: `node test/animation.mjs` (exit 0, 2026-12-28) — covers AC-1, AC-2.

#### Phase 2: Skeletons

**Status:** DONE
**Implementation:** `Bone`, `Skeleton`, `SkinnedMesh`, `SkeletonUtils`. Remove `BodyMixer`.

- [x] Bone matrices match r188 and the old mixer is gone — proof: `node test/crowd.mjs` (exit 0, 2026-12-28) — covers AC-3, AC-4.
