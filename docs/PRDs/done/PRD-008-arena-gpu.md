# PRD-008 — Measure shared GPU skinning in the Blood arena

**Status:** DONE
**Priority:** P2 — The arena repeats vertex work, but its cost has not been isolated.
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-001

## Context

Should the arena animate each vertex once per frame and reuse its position for shadows and color? In [court.wgsl](https://github.com/ThreeNativeHQ/threeblood/blob/b8b8770/host/web/arena/court.wgsl), both `castRig` and `knight` call `skin`. The [host](https://github.com/ThreeNativeHQ/threeblood/blob/b8b8770/host/web/arena/main.js) already draws all nine actors in one indexed draw per pass. A compute pass could save arithmetic but add more memory traffic than it saves. The [box benchmark](../PRD-003-renderer.md#instanced-boxes) exercises neither bones nor shadows.

This experiment uses the working [004](../PRD-004-content.md) arena fixture. It can run before 004 closes and adds no release requirement. Retain the current renderer if the benefit is unclear.

## Solution

Blood keeps animation, gameplay, joint matrices and picking. The SDK dispatches a built-in WGSL compute shader after the existing frame upload. Store world positions and normals in one reusable GPU buffer. Both vertex entry points consume the same frame's result. Keep one Wasm call, zero callbacks into the host and one queue submission. Application authors write only Blood.

## Non-Goals

- Language migration, CUDA, native hosts, a public shader API or a new renderer.
- GPU scene traversal, culling and indirect draws. These would change more than one variable.
- Closing the CPU transform target in [002](../PRD-002-scene.md) or claiming 120 FPS from GPU timings.

## Acceptance Criteria

The retained profiler runs with `PROFILE=1`. For the comparison, an isolated copy of the built arena selected each arm in place of the proposed SKINNING switch. The rejected shader and comparison harness were temporary.

- [x] AC-1 [local] The seeded 1080p fight reports CPU through submission, GPU shadow, color and total times, draw counts, upload bytes and peak buffer bytes on hardware WebGPU. Record device, driver, browser and build. — proof: `PROFILE=1 node test/arena.mjs` — Evidence: Hardware GPU timestamps and frame counters below.
- [x] AC-2 [local] Both paths match gameplay, poses, picks, silhouettes and moving shadows. At least 99.9% of pixels differ by at most two levels per channel at spawn, attack, death and restart. No stale actors, validation errors or leaked buffers. — proof: `node test/arena.mjs && node test/playback.mjs` — Evidence: Exact frame and image matches, stale pose control and teardown checks below.
- [x] AC-3 [local] Record paired results and apply the decision rule below. The selected production build passes the ordinary arena replay without benchmark switches. — proof: `PROFILE=1 node test/arena.mjs && node test/arena.mjs` — Evidence: Kept vertex skinning. Final ordinary 1,854-frame replay passed.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Frame timing | Blood frame → host encoder → GPU timestamps | Test instrumentation | AC-1 |
| Shared poses | Blood bones → compute → shadow and color passes | Candidate only | AC-2 |
| Default build | SDK web build → scripted fight | Keep one implementation | AC-3 |

## Execution Phases

#### Phase 1: Profile the current arena

**Status:** DONE
**Files:** test/arena.mjs, host/web/arena/main.js
**Implementation:** Reuse the scripted inputs and fixed steps. Collect timestamp queries asynchronously outside the measured loop. Time the complete GPU frame as well as each pass. If timestamps are unavailable, record the missing capability and defer the comparison to a supporting adapter. Queue waits cannot isolate shader time.

- [x] Capture the baseline with repeatable frame IDs and verify profiling leaves outcomes unchanged — proof: `PROFILE=1 node test/arena.mjs` — covers AC-1.

#### Phase 2: Share animated vertices across passes

**Status:** DONE
**Files:** host/web/arena/court.wgsl, host/web/arena/main.js, test/arena.mjs
**Implementation:** Reuse the rig inputs and skin math. Index output by actor and source vertex, guard excess invocations and preserve dead actor clipping. Bind the buffer for writing only during compute. Validate size against device limits, reuse across frames and release on teardown. Keep the same UVs, indices, shadow map, lighting and camera. Verify one dispatch feeds both draws. Force stale output in a test build to confirm the moving pose comparison detects it. Inspect captures outside timed frames.

- [x] Compare both paths during combat, defeat and both restarts — proof: `node test/arena.mjs && node test/playback.mjs` — covers AC-2.

#### Phase 3: Decide whether to keep compute

**Status:** DONE
**Files:** test/arena.mjs, host/web/arena/main.js, host/web/arena/court.wgsl, this PRD
**Implementation:** Apply the [measurement rules](../README.md) to current versus candidate on the same adapter. Alternate seven pairs, warm 120 frames and measure 600 per arm. Include compute and buffer costs. Report raw pairs, median paired ratios and p95 tails. Repeat if winners change. Keep captures and diagnostic readbacks out of timing.

Proposed adoption rule for this experiment only: require AC-2, at least 10% lower median paired total GPU p50 time, and no more than 5% regression in CPU or GPU p95. Require unchanged bridge calls and upload bytes, no per-frame buffer allocation and no measurable regression in frame completion. If a repeat disagrees, retain the original. Remove the losing path and test switches after recording both results. A separate matched r188 arena replay on a 120 Hz or faster display remains required for 004.

- [x] Record the decision and verify the selected build — proof: `node test/arena.mjs` — covers AC-3.

## Decision on 2026-12-26

**Retain vertex skinning.** The compute dispatch took about 0.011 ms and neither render pass saved enough time to pay for it. Total GPU p50 rose 4.03% and 3.50% in two series. The target was a 10% reduction. This finding applies to nine Wardens and two passes on this adapter.

The experiment used build 75db88a, Blood 0.0.23, Chromium 161.0.8219.4, Ryzen 9 5900X and GeForce RTX 2080 driver 620.85.02 at 1920×1080. Both arms used identical Wasm, inputs, camera, lighting and assets. Compute ran 64 threads per workgroup over 3,056 vertices per actor. It stored a position and a normal as two vec4 values per vertex. Live application buffer bytes rose from 5,577,540 to 6,457,668. These counts exclude textures and test readbacks. Each frame had five draws, one submission, one Wasm call, zero imports and 6,016 uploaded bytes. A 30-frame validation replay found four versus five allocated buffers, zero validation errors, explicit candidate buffer destruction and device destruction on both paths.

At spawn, combat, victory, restart and defeat the full frame data hashes matched and all five image pairs matched exactly. Freezing the output after spawn changed 8.94% of combat pixels beyond tolerance. Each arm won 8/8 at 100 HP, lost and restarted twice. The independent playback suite matched 22 poses and 4,994 rays against r188. The ordinary game does not depend on ray hits.

Seven alternating pairs per series used 120 warmup and 600 measured ticks, one queue drain per tick. The winner varied in series one, so both series are retained. GPU time spans the first pass start through the last pass end. The test resolves queries after timing. CPU includes the entire tick. Completion includes the queue wait. Other desktop GPU activity makes completion noisy. These are not display presentation intervals.

| Series | Compute / original CPU p50, p95 | GPU p50, p95 | Completion p50, p95 |
|---|---|---|---|
| 1 | 0.905, 0.750 | 1.040, 1.030 | 0.960, 0.903 |
| 2 | 1.050, 1.028 | 1.035, 1.033 | 1.012, 0.975 |

<details>
<summary>Paired measurements in ms, p50 and p95 per column group</summary>

Even pairs ran the original first. Draw is the original, skin is the compute candidate. Zero compute time means no dispatch.

```text
series pair arm CPU          completion    total GPU     compute       shadow        color
1 1 draw 0.1250 0.2800 4.0450 5.5500 0.3992 0.4332 0.0000 0.0000 0.1656 0.1675 0.2290 0.2629
1 1 skin 0.1000 0.2100 3.7450 4.9700 0.4119 0.4460 0.0114 0.0143 0.1652 0.1673 0.2277 0.2602
1 2 draw 0.1550 0.3400 4.1900 5.7800 0.4015 0.4352 0.0000 0.0000 0.1676 0.1701 0.2303 0.2631
1 2 skin 0.1000 0.1800 3.8050 5.2350 0.4236 0.4547 0.0106 0.0123 0.1695 0.1715 0.2350 0.2657
1 3 draw 0.1450 0.3200 4.0000 5.5500 0.3969 0.4327 0.0000 0.0000 0.1648 0.1676 0.2283 0.2624
1 3 skin 0.1000 0.1700 3.6500 5.0100 0.4159 0.4526 0.0107 0.0123 0.1672 0.1695 0.2304 0.2636
1 4 draw 0.0950 0.2000 3.5850 4.8800 0.4132 0.5015 0.0000 0.0000 0.1654 0.2076 0.2445 0.2895
1 4 skin 0.1450 0.2950 3.9550 5.3150 0.4147 0.4526 0.0110 0.0143 0.1674 0.1708 0.2284 0.2634
1 5 draw 0.0950 0.2050 3.8850 9.0000 0.4879 0.5073 0.0000 0.0000 0.2050 0.2082 0.2772 0.2961
1 5 skin 0.1650 0.4300 4.1900 6.7350 0.5076 0.5239 0.0123 0.0138 0.2049 0.2071 0.2855 0.2954
1 6 draw 0.1050 0.2250 3.6650 5.0550 0.4308 0.5015 0.0000 0.0000 0.1656 0.2071 0.2624 0.2901
1 6 skin 0.1050 0.2400 3.6800 4.9650 0.4960 0.5151 0.0120 0.0136 0.2040 0.2066 0.2708 0.2879
1 7 draw 0.1050 0.2350 3.8300 5.3600 0.4088 0.4970 0.0000 0.0000 0.1636 0.2054 0.2410 0.2876
1 7 skin 0.0950 0.1650 3.6750 4.7750 0.4056 0.4424 0.0103 0.0120 0.1623 0.1650 0.2246 0.2596
2 1 draw 0.0900 0.1650 3.6750 5.0200 0.3948 0.4289 0.0000 0.0000 0.1632 0.1654 0.2272 0.2607
2 1 skin 0.1150 0.2250 3.8150 5.2100 0.4076 0.4424 0.0103 0.0120 0.1641 0.1670 0.2252 0.2587
2 2 draw 0.1000 0.1800 3.7050 4.7950 0.3931 0.4283 0.0000 0.0000 0.1633 0.1653 0.2254 0.2603
2 2 skin 0.1050 0.2050 3.7600 4.9450 0.4077 0.4424 0.0104 0.0121 0.1646 0.1672 0.2255 0.2589
2 3 draw 0.0950 0.1800 3.6750 5.0200 0.3943 0.4290 0.0000 0.0000 0.1636 0.1657 0.2259 0.2609
2 3 skin 0.0950 0.1850 3.6750 4.8250 0.4081 0.4441 0.0104 0.0121 0.1652 0.1677 0.2252 0.2590
2 4 draw 0.0950 0.1700 3.7150 5.4150 0.3940 0.4293 0.0000 0.0000 0.1639 0.1667 0.2260 0.2601
2 4 skin 0.0950 0.1550 3.6200 4.6600 0.4076 0.4425 0.0104 0.0121 0.1648 0.1682 0.2254 0.2586
2 5 draw 0.0900 0.1750 3.6700 5.0200 0.3925 0.4261 0.0000 0.0000 0.1621 0.1643 0.2266 0.2594
2 5 skin 0.1000 0.2100 3.7350 4.8950 0.4076 0.4429 0.0104 0.0121 0.1647 0.1679 0.2250 0.2589
2 6 draw 0.0900 0.1550 3.6200 4.7150 0.3943 0.4281 0.0000 0.0000 0.1634 0.1666 0.2268 0.2602
2 6 skin 0.0950 0.1500 3.6650 4.7950 0.4063 0.4424 0.0104 0.0121 0.1636 0.1669 0.2244 0.2596
2 7 draw 0.1400 0.2850 3.9900 5.5250 0.3928 0.4264 0.0000 0.0000 0.1623 0.1655 0.2262 0.2597
2 7 skin 0.0950 0.1700 3.6600 4.7150 0.4108 0.4458 0.0103 0.0122 0.1674 0.1707 0.2256 0.2592
```
</details>
