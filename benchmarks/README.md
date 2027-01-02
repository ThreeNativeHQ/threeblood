# ThreeBlood benchmarks as text

The numbers of the ThreeBlood stress scene, for people, scripts and AI tools. The same rows are in [stress-scene.csv](stress-scene.csv).

ThreeBlood is the Three.js r188 API as fast native code, written in Blood. It runs in the browser with WebAssembly and WebGPU, and as a native program.

## Results in short

- Native on Linux with equal shadow work, ThreeBlood has 700 FPS, Godot 4.7.1 has 443 and threerust has 340. That is 1.6 times as many as Godot.
- Native as it ships, ThreeBlood has 1,410 FPS. It simplifies the shadow meshes and keeps the shadows of still objects.
- In the browser with equal work, ThreeBlood has 787 FPS and Three.js r188 with ThreeRT batching has 197. That is 4.0 times as many, with the same number of triangles.
- In the browser as it ships, with simplified shadow meshes, ThreeBlood has 957 FPS. Three.js r188 has 37. It has no automatic batching, so it makes 4,508 draw calls in each frame, and ThreeBlood makes 19.

## Scene and computer

- Scene: 4,000 trees, 6,000 rocks, 120 houses, 600 crates and barrels, 120 walking people, and one sun with four shadow maps of 2048 × 2048.
- Computer: NVIDIA GeForce RTX 2080, AMD Ryzen 9 5900X, Linux.
- Picture: 1280 × 720, 4× MSAA, no limit on the frame rate.
- Date: 2027-01-01 for the browser, 2027-01-02 for native. Each row is the median of three runs. CPU and GPU are the median times of one frame.
- The native rows and the browser rows are two separate rounds.

## Native program, Linux, Vulkan

| Engine | Setup | FPS, median | FPS, lowest to highest | CPU ms | GPU ms | Million triangles | Draw calls |
|---|---|---:|---:|---:|---:|---:|---:|
| ThreeBlood | equal work, one thread | 699.81 | 695.32 to 719.43 | 0.763 | 1.319 | 6.96 | 36 |
| Godot 4.7.1 | separate render thread | 442.86 | 383.71 to 451.62 | 0.845 | 1.694 | 5.80 | 2,007 |
| threerust | one thread | 340.10 | 335.13 to 359.19 | 2.748 | 2.485 | 10.35 | 46 |
| ThreeBlood | as it ships, one thread | 1410.38 | 1357.05 to 1413.26 | 0.559 | 0.648 | 2.27 | 19 |

## Browser, WebAssembly and WebGPU, Chromium 161

| Engine | Setup | FPS, median | FPS, lowest to highest | CPU ms | GPU ms | Million triangles | Draw calls |
|---|---|---:|---:|---:|---:|---:|---:|
| ThreeBlood | equal work | 787.07 | 777.35 to 800.13 | 0.835 | 1.198 | 7.20 | 21 |
| Three.js r188 | with ThreeRT batching | 196.86 | 194.93 to 214.13 | 4.825 | 1.536 | 7.21 | 23 |
| ThreeBlood | as it ships | 957.01 | 926.78 to 957.78 | 0.760 | 0.705 | 2.27 | 19 |
| Three.js r188 | no automatic batching | 36.94 | 33.65 to 38.07 | 26.130 | 2.994 | 8.96 | 4,508 |

## What is equal, and what is not

- **Equal work** means that ThreeBlood draws the full shadow meshes and the same number of triangles as Three.js with batching.
- **No automatic batching** means that the app must combine its meshes itself, with `InstancedMesh` or `BatchedMesh`. The Three.js scene does that for the trees and rocks. The houses, props and people are separate meshes.
- **Equal work** in the native rows means full shadow meshes, and all shadows drawn again in each frame. Each engine keeps its own culling, so the numbers of triangles differ. [How we measured it](../bench/native/README.md).
- In the browser rows, ThreeBlood and ThreeRT keep the shadows of still objects between frames. Three.js without ThreeRT draws them again in each frame.
- ThreeBlood has no output pass, and Three.js has one.
- Godot draws the same objects and poses with its own lighting and shadow filter.
- ThreeBlood gains the most in scenes with many separate or animated meshes. [Results by scene type](../docs/performance/README.md#when-to-expect-a-gain).

## What v1.9.0 made faster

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

### v1.9.0 against Three.js r188

| What | Three.js r188 | ThreeBlood | Gain |
|---|---:|---:|---|
| Stress scene with WebGL2, one frame | 27.82 ms | 4.38 ms | 6.4 times faster |
| Stress scene with ThreeRT batching, the same triangles | 197 FPS | 787 FPS | 4.0 times as many |
| EXR files, 13 kinds | 13.5 to 183.7 ms | 11.2 to 79.3 ms | 1.2 to 5.7 times faster |
| 127 terrain meshes, 120 frames in a row, one frame | 0.538 ms | 0.424 ms | 21% less |
| 10,000 boxes in four `InstancedMesh`, 120 frames in a row, one frame | 0.479 ms | 0.440 ms | 8% less |

The sources of these rows: [docs/performance](../docs/performance/README.md#v190-against-v180).

## Sources

- Native rows: [bench/native](../bench/native/README.md), with one JSON file for each run.
- Browser rows: [bench/threert](../bench/threert/README.md), with a command that repeats them, and [all runs as JSON](../bench/threert/results-2027-01-01.json).
- EXR load times: [docs/performance](../docs/performance/README.md#exr-load-time-2027-01-01).

`node benchmarks/picture.mjs` draws [stress-scene.png](stress-scene.png) from the CSV file.
