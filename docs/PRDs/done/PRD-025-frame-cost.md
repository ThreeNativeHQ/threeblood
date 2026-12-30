# PRD-025 — Reduce CPU work per frame

**Status:** DONE
**Priority:** P1 — Frame preparation is a leading CPU cost for games with animated rigs and moving meshes.
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003, PRD-016
**Lane:** ub026

## Context

The Unity API repro attributes 34.95% of animated-character samples to `drawRig`. With 10,000 moving cubes, `Frame.mesh` and `GpuCache.choose` account for 9.47% and 7.91%. The game engine owns the cross-engine CPU target. This lane measures changes in ThreeBlood frame preparation.

## Solution

Build a headless native bench for 120 animated characters and 10,000 moving meshes. Count instructions and cycles for 500 frames after 100 warm-up frames. Probe the leading costs, starting with cubes, then collection and copies for rigs. After merging the coordinator’s Ref.edit change, reprofile both cases and test lending the finished palette to the host. Keep each change only if all three paired runs show an instruction or cycle reduction and preserve output. Record rejected probes alongside accepted changes in [Performance learnings](../../../PERFORMANCE-LEARNINGS.md).

#### Phase 1 — Bench and verify

- [x] Run both workloads after warm-up.
- [x] Check each change in three pairs against the previous build.
- [x] Reprofile after integrating Ref.edit and run the four related tests.

## Acceptance Criteria

- [x] AC-1 [local] Both workloads run 500 measured frames headlessly after warm-up. Proof: `bench/frame-cost/run`.
- [x] AC-2 [local] Both leading costs have a measured reduction or a profile and a reason to close the probe. Proof: three paired counter runs and profiles in Performance learnings.
- [x] AC-3 [local] Scene, render, animation and native checks pass on the branch integrated with origin/main. Proof: `node test/scene.mjs`, `node test/render.mjs`, `node test/animation.mjs`, `node test/native.mjs`.

## Decisions

- Keep the branch independent of the external repro. Use the checked-in mannequin and ThreeBlood public calls.
- Integrate origin/main into frame-cost during final verification. Push the lane branch after each commit.
- Rechecked every step with eaef6cc. Median instructions over 500 frames fell from 9,636,312,009 to 7,065,262,369 for cubes and from 1,781,323,414 to 1,477,969,461 for walkers. All command and upload digests matched.
- Kept the full scene walk in the bench by assigning renderOrder on every frame. This isolates the profile path. Results exclude the Unity layer and host submission.
- Left drawRig arithmetic unchanged. After the palette change it accounts for 52.44% of walker samples. The coordinator already tested caching the key pair and angle. The remaining first palette copy lets each skeleton keep its own publicly readable matrices.

## Verification

- CachyOS passed scene (38,813 random operations, 1,065 values and 32 errors) and animation (1,049 steps, no growth over 600 frames).
- Desktop render passed all 15 r188 comparisons with zero differing pixels, including adjacent mirrored planes. The browser logged four resource 404s during the run.
- Desktop native passed all ten captures at 100% and validated 74 measurement rows. The first attempts lacked DISPLAY and then XDG_RUNTIME_DIR. The passing run used Xvfb at 1280×720 and a private runtime directory.
