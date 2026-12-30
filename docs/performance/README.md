# Stress test findings, 2026-12-29

**State: the official round is complete.** ThreeBlood is the fastest engine of this scene, native and in the browser.
Scene: 4,000 trees, 6,000 rocks, 120 houses, 600 props, 120 walking humanoids, one sun with four 2048² shadow maps.

## Official round

| Row data | 42 runs, 3 for each engine, all with `"void": null`, 2026-12-29 01:29 to 03:12, highest other load 3.1 |
|---|---|
| Machine | RTX 2080, Ryzen 9 5900X, 1280×720, 4× MSAA, 60 s warm-up, 15 s sample |
| Builds | ThreeBlood `73d0108`, ThreeNative `8ad75395f6`, threerust and the Godot project `ea951bc` |

**Native Linux, Vulkan**

| Engine | Runs | FPS (lowest to highest) | Frame p95 ms | CPU p50 ms | GPU p50 ms |
|---|---:|---:|---:|---:|---:|
| ThreeBlood, two threads | 3 | 951.1 (940.3 to 954.1) | 1.27 | 0.62 | 0.98 |
| ThreeBlood, one thread | 3 | 949.5 (942.6 to 949.6) | 1.27 | 0.77 | 0.98 |
| ThreeNative desktop, no shadow cache | 3 | 507.1 (502.4 to 513.6) | 3.41 | 0.33 | 0.89 |
| ThreeNative desktop, multithread | 3 | 499.3 (492.3 to 507.4) | 3.40 | 0.33 | 0.91 |
| Godot 4.7.1, separate render thread | 3 | 435.8 (433.1 to 488.9) | 2.85 | 0.81 | 1.71 |
| ThreeNative desktop, one thread and one helper | 3 | 377.4 (371.6 to 385.2) | 3.98 | 0.46 | 0.91 |
| threerust, one thread | 3 | 374.5 (369.1 to 376.6) | 2.95 | 2.54 | 2.54 |
| Godot 4.7.1, default | 3 | 342.8 (337.7 to 346.4) | 3.07 | 2.39 | 1.70 |

**Chromium 159, WebGPU**

| Engine | Runs | FPS (lowest to highest) | Frame p95 ms | CPU p50 ms | GPU p50 ms |
|---|---:|---:|---:|---:|---:|
| ThreeBlood, one thread | 3 | 873.5 (838.9 to 878.0) | 1.47 | 0.95 | 1.01 |
| ThreeBlood, two threads | 3 | 867.0 (865.5 to 868.7) | 2.56 | 0.34 | 1.01 |
| ThreeNative web, one thread | 3 | 492.6 (483.5 to 497.1) | 4.00 | 1.50 | 0.92 |
| ThreeNative web, no shadow cache | 3 | 470.7 (436.7 to 477.2) | 4.00 | 1.68 | 0.92 |
| ThreeNative web, multithread | 3 | 424.4 (423.4 to 435.1) | 4.22 | 1.77 | 0.91 |
| Three.js r188 | 3 | 38.5 (38.1 to 39.4) | 32.59 | 25.32 | 2.96 |

The ThreeNative frames take longer than their CPU and GPU p50 explain. The cause was not measured. Values are medians of the three runs. Browser CPU time counts the page thread only, so compare CPU times inside one table.

**Browser stress CPU check** (`BENCH=1 node test/render-speed.mjs`, 73d0108, load 3.7): CPU p50 1.045 ms, GPU 1.258 ms. The commit before PRD-003 takes 1.365 and 1.804 ms in the same run. The same check gave 2.680 ms at `8209883` on 2026-12-28, with more load.

After the round, two upload and shadow changes ([D92 section](#d92-retained-draw-records) and below) lowered it to CPU p50 0.940 ms, GPU 1.256 ms (load 4.2, control 1.360 and 1.803 ms). The tables above do not contain this gain.

## Public API speed check, 2026-12-28

**AC-10 passed. Native CPU time increased under comparable conditions.** On the RTX 2080, the [quiet quick run](rows/threeblood-native-quick.json) at `8209883` took 0.959 ms GPU p50 and 0.989 ms p95. CPU p50 was 1.484 ms at 629.05 FPS. The 1.949 ms historical CPU result came from a busier machine. Comparing only those two rows would hide the slowdown.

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

ThreeBlood and r188 match on 100% of pixels. ThreeNative matches on 98.6% to 99.4%, because it refuses `CSMShadowNode` and its own shadow edges differ. Godot matches on 83.8%: same objects and poses, other lighting.

## Decision

João chose to build the full Three.js API. The static shadow cache met the native GPU goal. The CPU cost of the public API met its goal on 2026-12-29. The GPU now sets the frame time.

## Resume

1. Build: `tools/native/build examples/stress dist-stress-native`. For the browser, run `tools/web/build` and copy `dist/` to `dist-stress/`. ThreeNative: see `rivals/threenative/README.md`.
2. Run `tools/stress-round.sh` on a quiet machine. It skips existing runs. All 42 take about 1 hour 40 minutes. The windows open on an invisible screen (`tools/hidden-display`), and the rows before 2026-12-30 used visible windows. Do not mix rows of different days: the old Godot row was 38% slower than the rows of the quiet session.
3. Write the page: `node tools/stress-report.mjs <out.html>`.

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
