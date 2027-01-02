# Stress test findings, 2027-01-01

Scene: 4,000 trees, 6,000 rocks, 120 houses, 600 props, 120 walking humanoids, and one sun with four 2048² shadow maps.

## v1.9.1 against v1.9.0

RTX 2080, Ryzen 9 5900X, Linux, 2027-01-02.

| What | v1.9.0 | v1.9.1 | Gain |
|---|---:|---:|---|
| Longest stop of the page, one PNG of 4096 x 4096 | 207 ms | 53 ms | 74% less |
| Longest stop of the page, one JPG of 4096 x 4096 | 106 ms | 58 ms | 45% less |
| Longest stop of the page, 20 files of 1024 x 1024 | 107 ms | 34 ms | 68% less |
| Stress scene, one native frame | 0.707 ms | 0.704 ms | equal |
| Stress scene, one browser frame | 0.982 ms | 0.943 ms | inside the noise |

[All runs of the stress scene](rows/release/v1.9.1.json), six rounds in turns, with v1.9.0 measured twice. [Method of the picture rows](#browser-picture-load-2027-01-02).

## v1.9.0 against v1.8.0

RTX 2080, Ryzen 9 5900X, Linux, 2027-01-01.

| What | v1.8.0 | v1.9.0 | Gain |
|---|---:|---:|---|
| Stress scene, one native frame | 0.811 ms | 0.712 ms | 12% less |
| Stress scene, one browser frame | 0.827 ms | 0.810 ms | 2% less |
| Stress scene, GPU, native | 0.770 ms | 0.670 ms | 13% less |
| Stress scene, GPU, browser | 0.755 ms | 0.671 ms | 11% less |
| 20 rays on a mesh of 80,000 triangles | 336.8 ms | 53.7 ms | 6.3 times faster |
| 2,000 rays on a box | 5.97 ms | 2.24 ms | 2.7 times faster |
| 10,000 moving instances, browser, CPU | 1.09 ms | 0.51 ms | 53% less |
| 20 pictures load in a native app | 183 ms | 94 ms | 49% less |
| New GPU objects in 200 frames with two color settings, after the first frames | 780 | 0 | none |

The stress rows are the medians of six alternating rounds, with v1.8.0 measured twice ([all runs](rows/release/v1.9.0.json)). The other rows compare the code directly before and after each change: [rays](../PRDs/three-api/PRD-039-extras-packages.md), [pictures](../PRDs/done/PRD-040-background-decode.md), [WebGL2](../PRDs/done/PRD-048-webgl2-fallback.md).

### Against Three.js r188

| What | Three.js r188 | ThreeBlood | Gain |
|---|---:|---:|---|
| Stress scene with WebGL2, one frame | 27.82 ms | 4.38 ms | 6.4 times faster |
| Stress scene with ThreeRT batching, the same triangles | 197 FPS | 787 FPS | 4.0 times as many |
| EXR files, 13 kinds | 13.5 to 183.7 ms | 11.2 to 79.3 ms | 1.2 to 5.7 times faster |
| 127 terrain meshes, 120 frames in a row, one frame | 0.538 ms | 0.424 ms | 21% less |
| 10,000 boxes in four `InstancedMesh`, 120 frames in a row, one frame | 0.479 ms | 0.440 ms | 8% less |

[When to expect a gain](#when-to-expect-a-gain) also has the scenes with short bursts of frames.

## Official round

This round has 24 valid samples. The native table below is from a newer round. The runner held the GPU lock from 03:10 to 05:13 local time (UTC−07:00). Frame rate tests ended at 05:01. Other load peaked at 5.0 during a run. Each line shows the median of three samples and the full FPS range.

RTX 2080, Ryzen 9 5900X, 1280×720, 4× MSAA, 60 s warm-up, 15 s sample. The runner waited for a minute with load below 4 before each sample. It checked for other builds once a second and discarded affected runs. Any new NVRM line in the kernel log also voided the run. The engines ran on an invisible screen on the NVIDIA GPU. The 2026-12-29 round used visible windows. The change column compares the measured medians. The display change can affect that comparison.

During preparation the Herdr service could use only logical CPUs `6-11,18-23` (six cores). The desktop restarted before the first sample. The runner then inherited logical CPUs `0-23`. It did not change CPU affinity. The 42 rows from 2026-12-29 do not record CPU affinity. The scripts for that round did not set it. The preparation limit dates from 2026-12-31. The earlier CPU set is unverified.

ThreeBlood `v1.6.0` (`e52970f6df`), threerust and the Godot project `ea951bc`. ThreeNative `958058b68b` was ready before 02:30. ThreeNative finished one run on each host. The round skipped the four variants and the remaining ThreeNative runs to leave time for ThreeBlood. No ThreeNative arm qualified.

The native ThreeBlood build is `v1.6.0` with one line from `44981d9`. It calls `host.surface.close()` before `Sdl.quit()`, after the last frame. With NVIDIA driver 620.85.02, unpatched `v1.6.0` and `v1.7.0` abort on exit. This round reproduced the failure on `v1.6.0`. The gate rejected those attempts. Both native arms passed the scene checks again after the fix.

### Native Linux, Vulkan

A separate round on 2027-01-02, with the engine of v1.9.0. **Equal work** means full shadow meshes, and all shadows drawn again in each frame. [Method](../../bench/native/README.md).

| Engine | FPS (lowest to highest) | Frame p95 ms | CPU p50 ms | GPU p50 ms | Rows |
|---|---:|---:|---:|---:|---|
| ThreeBlood, equal work, one thread | 699.81 (695.32 to 719.43) | 1.752 | 0.763 | 1.319 | [1](../../bench/native/rows/threeblood-native-equal-1.json) [2](../../bench/native/rows/threeblood-native-equal-2.json) [3](../../bench/native/rows/threeblood-native-equal-3.json) |
| Godot 4.7.1, separate render thread | 442.86 (383.71 to 451.62) | 4.414 | 0.845 | 1.694 | [1](../../bench/native/rows/godot-mt-1.json) [2](../../bench/native/rows/godot-mt-2.json) [3](../../bench/native/rows/godot-mt-3.json) |
| threerust, one thread | 340.10 (335.13 to 359.19) | 3.698 | 2.748 | 2.485 | [1](../../bench/native/rows/threerust-1.json) [2](../../bench/native/rows/threerust-2.json) [3](../../bench/native/rows/threerust-3.json) |
| ThreeBlood, as it ships, one thread | 1410.38 (1357.05 to 1413.26) | 0.855 | 0.559 | 0.648 | [1](../../bench/native/rows/threeblood-native-1.json) [2](../../bench/native/rows/threeblood-native-2.json) [3](../../bench/native/rows/threeblood-native-3.json) |

### Chromium 159, WebGPU

| Engine | FPS (lowest to highest) | Frame p95 ms | CPU p50 ms | GPU p50 ms | Since 2026-12-29 | Rows |
|---|---:|---:|---:|---:|---|---|
| ThreeBlood, one thread | 944.03 (890.93 to 964.86) | 1.660 | 0.730 | 0.744 | Faster | [1](rows/threeblood-1.json) [2](rows/threeblood-2.json) [3](rows/threeblood-3.json) |
| ThreeBlood, two threads | 933.16 (900.12 to 945.85) | 1.715 | 0.340 | 0.740 | Faster | [1](rows/threeblood-mt-1.json) [2](rows/threeblood-mt-2.json) [3](rows/threeblood-mt-3.json) |
| Three.js r188 | 35.11 (35.03 to 38.10) | 34.290 | 26.695 | 2.905 | Slower | [1](rows/r188-1.json) [2](rows/r188-2.json) [3](rows/r188-3.json) |

Browser CPU time covers the page thread. Godot draws the same objects and poses with different lighting and shadow filters. As it ships, ThreeBlood keeps static shadows between frames. Godot and threerust redraw the shadows.

2026-12-29 history. 42 valid runs, highest other load 3.1. ThreeBlood median FPS by arm was threeblood-native 949.54, threeblood-native-mt 951.10, threeblood 873.52, threeblood-mt 867.02. [Previous round](https://github.com/ThreeNativeHQ/threeblood/blob/690e43d8daba3eb81d8bbbb2ce051e0512da3577/docs/performance/README.md#official-round).

## EXR load time, 2027-01-01

`EXRLoader` reads each test file faster than Three.js r188: from 1.2 times without compression to 5.7 times with ZIPS. The time covers `parse` in Chromium, from the bytes of the file to the texels, without the download. The picture has 1024 × 768 pixels. The Blood side also copies the file into the program and the texels out of it. Each value is the median of 9 alternating rounds, with a load of 2.4 to 2.6. Run it with `node test/exr-speed.mjs`. It needs the OpenEXR tools.

| File | Bytes | ThreeBlood, ms | r188, ms | r188 / ThreeBlood |
|---|---:|---:|---:|---:|
| half-none | 6304104 | 11.2 | 13.5 | 1.20× |
| half-rle | 3784891 | 15.1 | 52.8 | 3.49× |
| half-zips | 486787 | 20.1 | 115.0 | 5.72× |
| half-zip | 185053 | 14.8 | 72.6 | 4.91× |
| half-piz | 1710526 | 36.7 | 88.6 | 2.42× |
| half-pxr24 | 217245 | 16.1 | 45.4 | 2.82× |
| half-b44 | 2753256 | 20.5 | 35.8 | 1.74× |
| half-b44a | 2719365 | 20.6 | 37.2 | 1.81× |
| half-dwaa | 684219 | 32.5 | 110.9 | 3.41× |
| half-dwab | 657917 | 31.6 | 89.9 | 2.84× |
| float-zip | 2440516 | 44.7 | 95.2 | 2.13× |
| float-piz | 4417006 | 79.3 | 183.7 | 2.32× |
| float-dwaa | 323380 | 63.6 | 116.7 | 1.83× |

## Browser picture load, 2027-01-02

The longest time in which the page cannot react while a picture loads. Median of four rounds in turns, graphics card alone, RTX 2080, Chromium. Lower is better.

| Load | Before, ms | After, ms |
|---|---:|---:|
| One PNG, 4096 x 4096 | 207 | 53 |
| One JPG, 4096 x 4096 | 106 | 58 |
| 20 files, 1024 x 1024 | 107 | 34 |

Each of the 12 pairs was faster. Other jobs used the processor. The time until the picture shows did not change clearly. The frame rate of the stress scene is equal. See [the probes](../../PERFORMANCE-LEARNINGS.md#browser-pictures-new-gpu-objects-and-crowd-poses-2027-01-02).

## When to expect a gain

- **Many separate or animated meshes:** expect a large gain. As it ships in the stress scene, Three.js spends 26.1 ms on the CPU and 3.0 ms on the GPU per frame. Most of that is draw calls. With [ThreeRT batching](../../bench/threert/README.md) and equal work, Three.js needs 4.8 ms of CPU time, and ThreeBlood needs 0.8 ms for the same number of triangles.
- **Few draws, or meshes that you already instance:** expect a small gain or a loss. In our test, ThreeBlood took 8% less time per frame for 10,000 instanced boxes and 21% less for 127 terrain meshes, but longer in short bursts of frames. Before these changes, a user measured [both cases](https://github.com/ThreeNativeHQ/threeblood/issues/37). With 127 terrain draws, ThreeBlood took 23% more time per frame than Three.js on WebGPU. With 10,000 boxes in four `InstancedMesh` batches, it took 1.41 ms of CPU time and Three.js took 0.78 ms.
- **Phones:** not measured. Android runs only in an emulator, and the build for a real iPhone is not run.

The same scenes in both engines, with equal pictures, in headless Chromium 161 at 1920×1080 on an RTX 2080 and a Ryzen 9 5900X. Each value is the median of 7 alternating pairs on 2027-01-01 at load 2 to 3, in ms per frame.

| Scene | Engine | Draws | CPU | GPU | Whole frame, sustained | Whole frame, bursts of 12 |
|---|---|---:|---:|---:|---:|---:|
| 10,000 moving boxes, separate meshes | Three.js r188 | 10,001 | 44.680 | 0.148 | 44.128 | 47.444 |
| | ThreeBlood | 2 | 2.630 | 0.484 | 2.316 | 2.611 |
| The same boxes in four `InstancedMesh` | Three.js r188 | 5 | 0.560 | 0.111 | 0.479 | 0.541 |
| | ThreeBlood | 5 | 0.565 | 0.100 | 0.440 | 0.834 |
| Terrain, 127 meshes, 612,660 quads | Three.js r188 | 128 | 0.305 | 0.279 | 0.538 | 0.643 |
| | ThreeBlood | 128 | 0.160 | 0.280 | 0.424 | 0.720 |

**Sustained** is the time of 120 frames in a row, until the GPU has finished them all. ThreeBlood takes 8% less time for the instanced boxes and 21% less for the terrain.

**Bursts of 12** wait for the GPU after each 12 frames. ThreeBlood takes longer to finish a short burst: 54% longer for the instanced boxes and 12% longer for the terrain. Three.js submits the scene and the output step separately, so the GPU can start earlier. ThreeBlood submits them together.

**Other losses:** the separate boxes take more GPU time in ThreeBlood. The CPU time of the instanced boxes is equal.

An earlier version of this table had only the bursts, and called them the whole frame. Run the rows with `BENCH=1 node test/matched-speed.mjs`. [All pairs](rows/cpu/matched-speed.json), [plan and evidence](../PRDs/performance/PRD-043-matched-benchmarks.md).

## CPU checks

Both CPU checks passed with `BENCH=1` in Chromium 161. The [separate browser stress check](rows/cpu/render-speed.json) used Chromium 159. Its median CPU and GPU times fell from 1.045 ms and 1.258 ms on 2026-12-29 to 0.720 ms and 0.816 ms in this round. The browser checks alternate Three.js r188 and ThreeBlood over seven pairs. The chart shows 10,000 objects. It uses the median of the seven ratios. Times under each label are the two median times. Three.js draws each of these objects on its own, in 10,001 draws against 2, so the ratios show the gain from automatic batching. [With four `InstancedMesh`](#when-to-expect-a-gain), the CPU times are equal.

![CPU ratios against Three.js without batching](benchmarks.png)

- [Scene updates and timing rows](rows/cpu/scene-speed.json).
- [Render calls and timing rows](rows/cpu/render-speed.json).

## Public API speed check, 2026-12-28

**AC-10 passed. Native CPU time increased under comparable conditions.** On the RTX 2080, the [quiet quick run](https://github.com/ThreeNativeHQ/threeblood/blob/690e43d8daba3eb81d8bbbb2ce051e0512da3577/docs/performance/rows/threeblood-native-quick.json) at `8209883` took 0.959 ms GPU p50 and 0.989 ms p95. CPU p50 was 1.484 ms at 629.05 FPS. The 1.949 ms historical CPU result came from a busier machine. Comparing only those two rows would hide the slowdown.

We rebuilt the official revision `bacf07e` and alternated it with `8209883` three times under one GPU lock. Median CPU p50 rose from 1.182 to 1.444 ms (+22%). The new build took longer in two of three pairs, including both lowest-load pairs. The first pair reversed direction. GPU p50 fell from 2.068 to 0.981 ms across the medians. Both builds ran the full scene on one thread with 60 s warm-up and 15 s sampling. The comparison covers all intervening changes, so it cannot isolate the API port.

| Run | Other load avg / peak | GPU MHz | CPU p50 ms | GPU p50 / p95 ms | FPS |
|---|---:|---:|---:|---:|---:|
| Quick | 1.7 / 2.1 | 1950 | 1.484 | 0.959 / 0.989 | 629.05 |
| Old 1 | 4.4 / 6.3 | 1920 | 2.159 | 1.966 / 2.209 | 433.38 |
| New 1 | 5.8 / 7.2 | 1905 | 1.434 | 0.962 / 0.989 | 654.58 |
| Old 2 | 2.6 / 4.0 | 1860 | 1.151 | 2.068 / 2.290 | 463.40 |
| New 2 | 1.5 / 1.9 | 1890 | 1.444 | 0.983 / 1.020 | 649.43 |
| Old 3 | 1.6 / 2.0 | 1800 | 1.182 | 2.091 / 2.367 | 460.46 |
| New 3 | 1.3 / 1.7 | 1920 | 1.656 | 0.981 / 1.014 | 563.32 |

Only Quick passed the quiet gate. The six comparisons used `--now` for back-to-back runs and are void for official scoring. MHz is the median of the last 15 one-second graphics clock samples. Every run matched all four r188 image scores at 100%. The existing static shadow cache already clears 1.5 ms. We kept it and made no GPU changes. CPU time now exceeds GPU time in the quick run.

### Browser checks at 10,000 moving objects

- Scene updates passed 2× at both depths. A quiet run passed at load 8.33 to 7.55. A busy repeat measured 2.22× at depth 2 and 3.84× at depth 64, versus 2.85× and 3.71× in PRD-002.
- Rendering passed 2× in all four modes. The paired ratios were 16.41× still, 16.12× camera, 16.10× with 1% moving and 17.95× with all moving (52.120 / 2.915 ms). PRD-003 recorded 32.71×, 31.00×, 30.64× and 26.46×. Load rose during this run, so the ratios alone cannot establish a regression.
- **The separate browser stress CPU check failed.** Repeating the stress portion of `BENCH=1 node test/render-speed.mjs` under Xvfb gave 1.395 ms on `03d8da8` and 2.680 ms now, with GPU 1.814 and 1.270 ms. Load fell from 28.16 to 6.0 over seven alternating pairs. PRD-003 recorded CPU 1.650 and 1.355 ms.

## CPU regression after the animation port (D79)

The largest step was PRD-016 (`7d33a37`). It replaced BodyMixer with AnimationMixer and began writing the publicly readable skeleton matrices before packing shader rows. `7d33a37` declares GroupData twice. The first buildable revision, `5834b5c`, only renames that private type in the engine. The browser baseline `03d8da8` is on the branch squashed into `d397881`.

To isolate engine CPU time, Chromium 161 on CachyOS ran the stress Wasm frame with the original assets, 180 warm-up frames and 100 batches of five frames. This excludes WebGPU submission. The median ms per frame along the bisect were 2.10 (`03d8da8`), 2.04 (`5c96369`), 2.06 (`769de3a`), 3.88 (`5834b5c`), 3.66 (`5e87393`), 3.80 (`4e4d06c`) and 3.84 (`8209883`). Repeating the boundary gave 2.08 and 3.88 ms.

V8 sampling of the release Wasm with symbols at `5834b5c` attributed 27.8% of samples to direct animation tracks, 25.6% to Skeleton.update and 7.6% to packing rows. At `769de3a` the old combined bone writer accounted for 14.6%. The new code uses the scene's SIMD matrix product to write full bone matrices directly as floats. Two-key linear vectors skip the interval search. Both changes keep the r188 arithmetic order.

**This regression was repaired later: see the official round.** At this step, in three alternating pairs on quiet CachyOS, median engine time fell from 3.84 to 3.14 ms (18%). In a separate comparison against `03d8da8`, the old build took 2.12 ms and the repair took 3.16 ms. The browser stress limit is unchanged.

With the GPU lock held exclusively on the desktop, three alternating pairs against `8209883` gave browser CPU medians of 2.575 and 2.080 ms (4 s warm-up, 6 s sample). Native medians were 1.502 and 1.469 ms (12 s warm-up, 10 s sample). Load varied and one pair reversed in each set. The native gain is inconclusive. All five stress poses produced byte-identical PNGs before and after the repair in both hosts.

## Older short tests, 2026-12-28 (5 to 6 s, busy machine, only a direction)

| Browser, WebGPU | FPS |
|---|---:|
| ThreeNative web, one thread | 423 |
| ThreeNative web, multithread | 359 and 366 |
| ThreeNative web, multithread, no shadow cache | 272 |
| ThreeBlood, one thread | 258, 261 and 356 |
| ThreeBlood, two threads | 241 and 427 |

| Native | FPS |
|---|---:|
| Godot, separate render thread | 241 (188 without it) |
| ThreeBlood, two threads | 240 (242 without it) |

The same build changed by up to 1.8 times between these tests. Do not name a browser winner from them.

## Findings of 2026-12-28, on older builds

1. **The pre-cache official build appeared limited by the GPU.** 3.16 ms of its 3.27 ms median frame is GPU time. It redrew all four shadow maps in each frame. A second CPU thread did not help natively in the short test.
2. **ThreeNative does less shadow work.** It keeps the shadows of static objects and redraws what changed. The picture stays the same. The `-redraw` arms turn this off.
3. **Godot is effectively one-threaded by default.** One thread used 94% of a core, the other 37 were almost idle. `--render-thread separate` works, then crashes on exit after it saved its files.
4. **ThreeBlood is young and has fewer features than the game engines.** Part of its speed can come from that.

## Measuring errors found and fixed

- **r188 FPS was doubled.** Three.js has a second callback that draws nothing, and it was counted as a frame. Its real speed was about 28 to 40 FPS. A frame now counts only when it takes a new canvas texture. The wrong rows are removed.
- **Far pictures hid missing humanoids.** They cover 591 of 921,600 pixels, so they now have their own score, plus two close views.
- **ThreeNative desktop looked slow (194 FPS).** The machine was busy, and builds ran on cores 6-11 and 18-23, where ThreeNative places its main thread. Run no builds beside a measured run.
- **A two-thread run used one thread** because of an old build. The tool now refuses it.
- **ThreeNative web used an older Chromium** (151 instead of 159). All browser arms now use the same one.

## Same scene?

The [scene checks](scene.json) compare the full view, the people in that view and two close views with r188. ThreeBlood on native Linux scored 99.66% on the people and 100% on the other three, also with equal work. In the browser, the people score was 99.15% and the close views scored 99.95% and 99.97%. Godot uses different lighting. Its full view scored 83.75% and its people scored 85.96%.

## Decision

The project kept the full Three.js API. In the 2026-12-29 round, the static shadow cache met the native GPU goal and the public API met its CPU goal.

## Resume

1. Run `tools/native/build examples/stress dist-stress-native`. For the browser, run `tools/web/build examples/stress` and copy `dist/` to `dist-stress/`. See the [ThreeNative instructions](../../rivals/threenative/README.md).
2. Start a new round with an empty rows directory. Run `tools/stress-round.sh` on a quiet machine. It skips existing rows. Resume only with the same builds and display on the same day.
3. Run `THREERUST=/dev/null node tools/stress-report.mjs <out.html>` to read only this repository’s rows. The default command also reads results from a local threerust checkout.

## Render CPU probes on 149e840 (D80)

CachyOS, Chromium 161, one quiet offload job at a time. Each build ran the stress Wasm for 180 warm-up frames and 100 groups of five frames. Values are median milliseconds per frame, with each baseline followed by its candidate. These runs include command generation and exclude GPU submission. Two initial baseline runs both measured 3.94 ms. The timer resolves 0.02 ms per frame in this setup.

| Change | Baseline | Candidate | Decision |
|---|---|---|---|
| Skip the empty transparent scan for shadow passes without callbacks | 3.94, 3.94, 3.94 | 3.92, 3.92, 3.90 | Dropped. The 0.02 ms median gain equalled the candidate spread. |
| Return early on unchanged default world flags | 4.02, 3.94, 3.94 | 3.94, 3.94, 3.94 | Dropped. Median unchanged. |

## Renderer comparison with mixer-plan (00342d6)

The same CachyOS bench measured 03d8da8 at 2.12, 2.10, 2.10 ms and 00342d6 at 2.78, 2.78, 2.80 ms. Node V8 self samples over 2,000 frames (30,496 old and 40,192 new) give the following estimates when scaled by each Chromium median. Inlining changes where time appears.

| Work | 03d8da8 | 00342d6 |
|---|---:|---:|
| Pose sampling | sampleInto + interpolate 0.499 ms | runPose 0.654 ms |
| Skinning | writeBoneRows + multiplyMatrices 0.390 ms | updateSkeleton + poseSkeleton 0.492 ms |
| World update | updateBelow 0.262 ms | updateBelow 0.265 ms |
| Collection and selection | collectLit 0.580 ms | collect, mesh, choose, geometry and isInstancedBufferGeometry 0.363 ms |
| Passes, shadows and uploads | renderLit + sphereVisible 0.276 ms | pass 0.103, castShadows 0.235, sync 0.177 ms |

The old renderer emitted addresses into its own arrays. The current renderer stages writes for later submission and tracks retained data for changed ranges. The old collector also did some work now spread across other functions. The table cannot assign the entire residual to one function.

| Change | Baseline | Candidate | Decision |
|---|---|---|---|
| Use the runtime bulk copy for staged and retained writes | 2.80, 2.80, 2.80 | 2.80, 2.80, 2.82 | Dropped. Median unchanged. |
| Inline the geometry cache hit and keep setup on the slow path | 2.80, 2.80, 2.78 | 2.74, 2.74, 2.76 | Repeated below. |
| Same build, second set | 2.80, 2.78, 2.78 | 2.76, 2.76, 2.76 | All six pairs faster. Combined median 2.79 → 2.76 ms, each build spread 0.02 ms. |

The second set alone tied its baseline spread. Across both sets the median gain was 0.03 ms (1.1%). The benchmark used 55,967,744 bytes of Wasm memory for both builds. Starting one-minute loads were 1.33 and 1.59 on four threads, with CPU temperatures of 59 and 62 °C. This measures the engine on the laptop. Desktop browser, native and GPU effects remain unverified.

## D92 retained draw records

Measured on the same CachyOS Chromium 161 engine-only stress bench. Each column lists p50 milliseconds in pair order. Baseline source matches 98c1e5a, including the geometry hit change. The 0.30 ms feasibility gate applied to the first prototype.

| Change | Baseline | Candidate | Decision |
|---|---|---|---|
| Retain a fixed list and packed spheres | 2.74, 2.74, 2.74 | 2.40, 2.42, 2.40 | Proceed. Measured 0.34 ms gain. Discard the unsafe prototype. |
| Guard with the generation, prepare dynamic meshes again | 2.74, 2.76, 2.74 | 2.50, 2.52, 2.52 | Superseded. Repeating material and geometry selection consumed part of the gain. |
| Refresh the pose and sphere directly | 2.74, 2.76, 2.76 | 2.42, 2.44, 2.44 | Extend the same approach to rigid motion and instances. |
| Retain geometry slots and refresh moving bounds, with r188 empty draw accounting | 2.74, 2.74, 2.72 | 2.44, 2.46, 2.46 | Keep. The median gain exceeded both spreads. |

The final measured median fell from 2.74 to 2.46 ms (0.28 ms, 10.2%). Each build spanned 0.02 ms. Measured p95 pairs were 2.86/2.48, 2.78/2.48 and 2.78/3.06 ms. The last sample regressed. An optional follow-up could not secure the quiet slot within five minutes. No tail latency claim. Measured Wasm memory rose from 55,967,744 to 56,164,352 bytes. Starting load was 0.01 on four threads at 45 °C.

The renderer retains an ordinary opaque list only across consecutive calls for the same scene with matching layers and shadow settings. A shared generation invalidates it even for edits in another scene. A callback, LOD, material list, sprite or unsupported variant sends the whole list through the existing collector. The desktop ran picture and native checks only. The desktop CPU target and GPU timing remain unverified.

## Retained draws with deferred rigs

Measured on CachyOS Chromium 161 with the same stress assets, 180 warm-up frames and 100 groups of five frames. Times are engine-only milliseconds per frame, excluding WebGPU submission. All columns of timings below are measured in alternating pair order.

| Change | Baseline p50 | Candidate p50 | Decision |
|---|---|---|---|
| Combine mixer-plan 0a0a556 and retained draws, against b73cac9 | 3.94, 3.90, 3.94 | 1.58, 1.58, 1.56 | Keep. The draw generation and active rigs need separate slots. |
| Use three independent accumulators for the shadow caster signature | 1.58, 1.58, 1.58 | 1.48, 1.48, 1.48 | Keep. All pairs saved 0.10 ms. Measured p95 went from 1.62 in all three runs to 1.52, 1.52, 2.14. |

The combination used a measured 57,409,536 bytes of Wasm memory versus 55,902,208 for b73cac9. The signature change held memory constant. Measured starting load and CPU temperature were 3.18 and 68 °C for the combination comparison, 4.36 and 69 °C for signatures. The last p95 spike prevents a tail latency claim.

## Upload probes after merging 73d0108

Measured p50 milliseconds on the same CachyOS engine bench against 116ed90. Each row starts from that baseline. The minimum gain was 0.05 ms and had to exceed the spread of both builds.

| Change | Baseline | Candidate | Decision |
|---|---|---|---|
| Write both destinations in one loop | 1.50, 1.46, 1.48 | 1.48, 1.48, 1.48 | Drop. Median tied. |
| Give the first large upload of each frame the comparison copy | 1.94, 2.00, 2.06 | 1.82, 1.90, 1.72 | Drop. Gain tied candidate spread at 0.18 ms. Another buffer could displace the copy on the following frame. |
| Reserve the comparison copy for repeated writes across flushes | 1.48, 1.52, 1.48 | 1.38, 1.36, 1.34 | Keep. Measured median gain 0.12 ms (8.1%), spreads 0.04 ms each. |

For the last row, measured p95 pairs were 1.58/1.56, 1.98/1.40 and 1.50/1.38 ms. Both used 57,409,536 bytes of Wasm memory. Starting load and temperature were 1.85 and 62 °C. The desktop was reserved. Native and GPU effects remain unverified.
