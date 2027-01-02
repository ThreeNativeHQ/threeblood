# PRD-043 — Benchmarks that compare equal work, and a terrain that is not slower than r188

**Status:** PARTIAL. AC-5 and AC-6 are open
**Priority:** P1 — a user measured two cases where ThreeBlood is slower ([issue #37](https://github.com/ThreeNativeHQ/threeblood/issues/37)).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-003

## Context

| Claim of the issue (Radeon RX 9070 XT, Chrome 145) | r188 | ThreeBlood |
|---|---:|---:|
| 10,000 moving boxes, separate meshes, CPU | 78.77 ms | 1.46 ms |
| The same boxes, r188 with four `InstancedMesh`, ThreeBlood still with separate meshes, CPU | 0.78 ms | 1.41 ms |
| 127 terrain chunks, 626,257 quads, 1080p, whole frame | 0.296 ms | 0.364 ms |

Read in the code: opaque meshes draw batch by batch in scene order (`Frame.pass`), where r188 sorts from front to back. Each vertex has a normal, also for an unlit material (`BufferGeometry.vertexStride`).

## Solution

1. One benchmark, `test/matched-speed.mjs`, runs the same scene in both engines: separate boxes, instanced boxes and terrain. It compares the pictures first, then CPU, GPU and whole-frame time, with draw counts.
2. Find the cause of the terrain result with one change at a time. Change the engine only for a measured gain.
3. Publish the results, good and bad, in the README and `docs/performance`.

## Acceptance Criteria

- [x] AC-1 [local]: The boxes and the terrain match r188: at least 99.9% of the pixels within 2 levels. — proof: `node test/matched-speed.mjs` — Evidence: 2027-01-01, 0 differing pixels in all 8 views, on the code merged with `main` 64106f5.
- [x] AC-2 [local]: The instanced comparison has the same draws and the same updates on both sides, and its row is published. — proof: `BENCH=1 node test/matched-speed.mjs` — Evidence: 2027-01-01, 5 draws and 2 passes in both engines, 7 pairs at load 2. CPU 0.565 ms against 0.560 for r188, GPU 0.100 against 0.111, whole frame 0.440 against 0.479. In bursts of 12 frames 0.834 against 0.541, a loss. The row is in [the performance page](../performance/README.md#when-to-expect-a-gain).
- [x] AC-3 [local]: The cause of the terrain difference is measured, and the median whole-frame time of ThreeBlood is at most that of r188. — proof: `BENCH=1 node test/matched-speed.mjs` — Evidence: 2027-01-01, `main`, 7 pairs at load 2: whole frame 0.424 ms against 0.538 for r188, CPU 0.160 against 0.305, GPU 0.280 against 0.279. Causes of the GPU part: the draw order and the 36-byte vertices. GPU time was 0.369 before both changes, at load 15 to 23. **The test changed:** the first run waited for an empty queue every 12 frames and gave 0.754 against 0.719. Each wait adds about 3.5 ms to ThreeBlood and about 1 ms to r188, because r188 submits twice per frame and ThreeBlood once. So the whole frame is now timed over 120 frames, as the 2,500 frames of issue 37, and the bursts stay in the table (0.720 against 0.643, a loss).
- [x] AC-4 [local]: The stress scene is not slower than `main`. — proof: alternating runs against `main` — Evidence: 2027-01-01, `main` 64106f5 against 4ed929f, 7 alternating pairs each, load 4 to 8. Browser: GPU 0.805 to 0.714 ms, CPU 0.690 and frame 0.835 unchanged. Native: frame 0.819 to 0.722 ms, GPU 0.778 to 0.682, CPU 0.409 to 0.399.
- [ ] AC-5 [local]: The README names the CPU limit of r188 in the stress scene, and has a row without shadows for both engines. — proof: `STRESS_SHADOWS=0` rows — Evidence: pending.
- [ ] AC-6 [shared]: A hosted page runs the stress scene with an FPS counter, and the README links it first. — proof: the public URL in Chromium — Evidence: pending.

## Places that differ from main

The batches now draw the nearest first. This changes 19 of 921,600 native pixels of the stress frame at 10 s: 13 are nearer to r188 than `main` 64106f5, 1 is equal and 5 are farther. In the whole picture, the pixels more than 2 levels from r188 go from 16 to 8 native, and from 30 to 21 in the browser.

With the sort off, 0 pixels differ from `main`, so the order is the only cause. The depth test keeps the nearest surface in any order. So the order can change a pixel only where two surfaces have the same depth. r188 sorts each mesh and ThreeBlood sorts each batch, which would explain the 5 places. This is a conclusion from the order test: the surfaces there were not inspected.

| Place | r188 | `main` | PRD-043 | Largest difference to r188, before and after |
|---|---|---|---|---|
| 527, 271 | [133, 127, 96] | [133, 127, 96] | [104, 110, 77] | 0 → 29 |
| 667, 318 | [99, 64, 82] | [100, 64, 82] | [91, 63, 74] | 1 → 8 |
| 679, 340 | [79, 74, 65] | [79, 75, 65] | [69, 66, 59] | 1 → 10 |
| 520, 374 | [69, 66, 60] | [79, 75, 65] | [69, 67, 60] | 10 → 1 |
| 762, 384 | [127, 119, 78] | [140, 126, 86] | [128, 119, 78] | 13 → 1 |
| 587, 394 | [77, 57, 75] | [87, 60, 88] | [76, 58, 75] | 13 → 1 |
| 771, 398 | [86, 80, 66] | [95, 88, 74] | [86, 81, 66] | 9 → 1 |
| 774, 404 | [75, 72, 57] | [86, 81, 66] | [75, 72, 57] | 11 → 0 |
| 589, 414 | [65, 68, 62] | [65, 68, 62] | [84, 86, 82] | 0 → 20 |
| 366, 454 | [94, 102, 59] | [102, 126, 89] | [94, 102, 59] | 30 → 0 |
| 708, 458 | [44, 50, 30] | [63, 65, 41] | [44, 50, 30] | 19 → 0 |
| 837, 523 | [99, 92, 79] | [95, 88, 73] | [99, 93, 80] | 6 → 1 |
| 446, 526 | [155, 149, 141] | [155, 149, 141] | [173, 166, 158] | 0 → 18 |
| 550, 541 | [128, 121, 88] | [148, 134, 104] | [128, 121, 88] | 20 → 0 |
| 669, 549 | [90, 100, 61] | [89, 100, 62] | [91, 100, 61] | 1 → 1 |
| 694, 558 | [55, 79, 69] | [60, 90, 81] | [55, 80, 69] | 12 → 1 |
| 273, 577 | [79, 74, 64] | [88, 81, 68] | [79, 74, 64] | 9 → 0 |
| 255, 603 | [44, 50, 29] | [61, 62, 44] | [44, 50, 29] | 17 → 0 |
| 670, 635 | [93, 101, 57] | [127, 117, 77] | [93, 101, 58] | 34 → 1 |

## The copy to the canvas

The output quad now draws to the canvas itself. Before, it drew into a texture, and each frame copied that texture to the canvas. Measured on 2027-01-01 at 1920x1080 in Chromium, 64106f5 against 234dcf0:

- Speed: no measurable gain. Whole frame, medians of 7 alternating rounds at load 5: moving instances 0.705 against 0.695 ms, terrain 0.730 against 0.711 ms. Both differences are inside the spread of the rounds. r188 in the same run: 0.613 and 0.738 ms.
- Memory: four full-size textures (41.5 MB) become three (33.2 MB), which is 8.3 MB less.
- Repair: a transparent quad over the picture of the same frame, with `autoClear` off, lost that picture. Now it equals r188, with `antialias` off and on. Proof: cases 85 to 88 of `test/renderer.mjs`, 0 channels differ.
- Limit: a scene that draws without the output quad keeps the texture and the copy, because `test/keep.mjs` needs the picture of the frame before.

The whole-frame values above wait for the queue after each 12 frames, and that wait has a fixed delay that is longer for ThreeBlood. With a wait after each 120 frames, 234dcf0 against r188, medians of 7 rounds at load 2 to 3: moving instances 0.384 against 0.470 ms, terrain 0.430 against 0.553 ms. A separate submit for the output quad, as in r188, shortens only the delay and makes the terrain slower (0.480 ms), so the engine keeps one submit.

## Blocked on

- A speed row from a real phone: no phone is connected to this machine (`adb devices` lists one emulator). João connects one.

## Non-Goals

- A WebGL2 backend. The charter excludes it.
