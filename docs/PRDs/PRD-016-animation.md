# PRD-016 — Animation on scene handles

**Status:** NOT STARTED
**Priority:** P2 — GLTF characters need the full mixer before PRD-004 can finish.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-002, PRD-013
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-016.md)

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

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 016` — Evidence: pending.
- [ ] AC-2 [local] Action weights, times and sampled values match r188 over a seeded script of plays, fades, warps, stops and resets. — proof: `node test/animation.mjs` — Evidence: pending.
- [ ] AC-3 [local] Bone matrices of the Warden and of walkers 0, 1 and 119 match r188 within 1e-4. — proof: `node test/playback.mjs && node test/crowd.mjs` — Evidence: pending.
- [ ] AC-4 [local] 120 mixers with one shared clip update at 2 times the r188 speed or better and allocate no memory for each frame. — proof: `node test/animation.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Animation | `mixer.update(delta)` → scene store → bone array | Replaces `BodyMixer` and the GLTF-owned mixer | AC-3 |

## Execution Phases

#### Phase 1: Clips and mixer

**Status:** NOT STARTED
**Implementation:** Tracks, clips, actions, mixer, object groups, utilities.

- [ ] The seeded script matches r188 — proof: `node test/animation.mjs` — covers AC-1, AC-2.

#### Phase 2: Skeletons

**Status:** NOT STARTED
**Implementation:** `Bone`, `Skeleton`, `SkinnedMesh`, `SkeletonUtils`. Remove `BodyMixer`.

- [ ] Bone matrices match r188 and the old mixer is gone — proof: `node test/crowd.mjs` — covers AC-3, AC-4.
