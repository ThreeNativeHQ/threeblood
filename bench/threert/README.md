# ThreeBlood against Three.js with ThreeRT batching

[ThreeRT](https://github.com/meshy-dev/ThreeRT) adds automatic batching to Three.js with one call, `enableBatching(renderer)`. Its authors measured it in our stress scene. This benchmark runs that scene in ThreeBlood, in Three.js r188 with ThreeRT batching, and in plain Three.js r188, on the same computer and in the same browser.

## Result

![FPS of the four engines in the stress scene](result.png)

NVIDIA GeForce RTX 2080, AMD Ryzen 9 5900X, Linux, Chromium 161.0.8219.4, 1280×720, 4× MSAA, one thread, no cap on the frame rate. ThreeBlood `72778ac`, ThreeRT `3598746`, 2027-01-01. Three runs of 40 s each. [All runs](results-2027-01-01.json).

| Engine | FPS (lowest to highest) | Mean FPS | CPU ms | GPU ms | GPU samples | Draws | Million triangles |
|---|---:|---:|---:|---:|---:|---:|---:|
| ThreeBlood | 957 (927 to 958) | 946 | 0.76 | 0.70 | 73% | 19 | 2.27 |
| ThreeBlood, equal work | 787 (777 to 800) | 759 | 0.83 | 1.20 | 20% | 21 | 7.20 |
| Three.js r188 with ThreeRT batching | 197 (195 to 214) | 192 | 4.83 | 1.54 | 100% | 23 | 7.21 |
| Three.js r188 | 37 (34 to 38) | 37 | 26.13 | 2.99 | 100% | 4,508 | 8.96 |

- **Batching works.** It makes Three.js 5.3 times as fast in this scene, and the picture stays the same.
- **ThreeBlood with equal work has 4.0 times the FPS of batched Three.js.** Both draw the same number of triangles, within 1%.
- ThreeBlood batches by default. An app calls nothing for it.
- An earlier round on the same computer, in Chromium 151, gave 784 and 204 FPS for these two, which is 3.8 times.

## Run it

You need Linux x86-64, a graphics card with Vulkan, Node 20.19.6, and the Linux steps of the [quick start](../../README.md#quick-start), with `tools/web/setup`. Close other programs first.

```sh
npm ci
node bench/threert/run.mjs
```

The command takes about 15 minutes, and a little more the first time. It does these steps, and it stops when a check fails:

1. Get ThreeRT at commit `3598746`, and the Chromium of the pinned Playwright version. Both go to `.tools/threert-bench`.
2. Build the stress scene two times from your commit: the normal build, and the build for equal work.
3. Compare four pictures of each engine with Three.js r188.
4. Count the draws and the triangles of a moving frame. Equal work must be within 3% of ThreeRT.
5. Measure three runs of each engine, in alternating order. Each run has 15 s of warm-up and 40 s of measurement, which is one orbit of the camera. A run starts again when other programs use the computer, and `result.json` lists the dropped run.

The command prints the table and writes `result.json` with each run, the versions and the file hashes. `SHADOWS=0` measures the scene without shadows. `RUNS=1 SETTLE=3 PROFILE=5` makes a short trial, which is not a result.

## What is equal, and what is not

All engines draw 4,000 trees, 6,000 rocks, 120 houses, 600 crates and barrels, 120 walking figures, and one sun with four shadow maps of 2048². The size is 1280×720 with 4× MSAA. The [Three.js scene](../../test/stress/stress.mjs) and the [ThreeBlood scene](../../examples/stress/main.blood) have the same positions, materials, lights and camera path.

**Equal work** turns off three things that ThreeBlood does by default. The change is [equal.patch](equal.patch), and the clip file:

| Default of ThreeBlood | Equal work |
|---|---|
| Simplified meshes in the shadow maps | Full meshes |
| Skips figures whose shadow cannot reach the visible part of a shadow map | Draws them, as Three.js does |
| Packs the animation clips during the build | Plays the clip file that Three.js reads |

These differences stay:

- ThreeBlood draws straight to the canvas. Three.js draws to a half float target and adds an output pass.
- ThreeBlood and ThreeRT keep the shadows of objects that stand still. Plain Three.js draws them again in each frame.
- We made this scene. It has many separate and animated meshes, which is where ThreeBlood gains the most. [When to expect a gain](../../docs/performance/README.md#when-to-expect-a-gain) has cases with a small gain or a loss.
- This is one computer. ThreeRT published 345 FPS for batching and 72 FPS for plain Three.js on an Apple M5, and we did not measure that hardware.
- The native app and the ray tracing of ThreeRT are not part of this benchmark.

## How to read the columns

- **FPS** is the median of groups of 120 frames, and the median of three runs. **Mean FPS** has all frames of a run.
- **CPU** is the time of the main thread in the frame callback.
- **GPU** is the time in the render passes, without uploads. Fast engines do not get a time for each frame. **GPU samples** is the share of the frames that have one, so a low share makes the GPU time less certain.
- **Draws** and **triangles** include the shadow maps and the full-screen passes.
