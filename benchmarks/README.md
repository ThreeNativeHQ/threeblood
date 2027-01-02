# ThreeBlood benchmarks as text

The numbers of the ThreeBlood stress scene, for people, scripts and AI tools. The same rows are in [stress-scene.csv](stress-scene.csv).

ThreeBlood is the Three.js r188 API as fast native code, written in Blood. It runs in the browser with WebAssembly and WebGPU, and as a native program.

## Results in short

- Native on Linux, ThreeBlood draws the scene at 1,309 FPS, Godot 4.7.1 at 441 and threerust at 354.
- In the browser with equal work, ThreeBlood has 787 FPS and Three.js r188 with ThreeRT batching has 197. That is 4.0 times as many, with the same number of triangles.
- In the browser as it ships, with simplified shadow meshes, ThreeBlood has 957 FPS. Three.js r188 without batching has 37.

## Scene and computer

- Scene: 4,000 trees, 6,000 rocks, 120 houses, 600 crates and barrels, 120 walking people, and one sun with four shadow maps of 2048 × 2048.
- Computer: NVIDIA GeForce RTX 2080, AMD Ryzen 9 5900X, Linux.
- Picture: 1280 × 720, 4× MSAA, no limit on the frame rate.
- Date: 2027-01-01. Each row is the median of three runs. CPU and GPU are the median times of one frame.
- The native rows and the browser rows are two separate rounds.

## Native program, Linux, Vulkan

| Engine | Setup | FPS, median | FPS, lowest to highest | CPU ms | GPU ms | Million triangles |
|---|---|---:|---:|---:|---:|---:|
| ThreeBlood | one thread | 1309.07 | 1308.46 to 1309.18 | 0.543 | 0.720 | not counted |
| ThreeBlood | two threads (default) | 1301.79 | 1300.16 to 1307.95 | 0.399 | 0.724 | not counted |
| Godot 4.7.1 | separate render thread | 441.04 | 437.53 to 475.84 | 0.855 | 1.691 | not counted |
| threerust | one thread | 354.23 | 338.59 to 362.46 | 2.680 | 2.519 | not counted |
| Godot 4.7.1 | default | 329.16 | 320.32 to 343.35 | 2.461 | 1.686 | not counted |

## Browser, WebAssembly and WebGPU, Chromium 161

| Engine | Setup | FPS, median | FPS, lowest to highest | CPU ms | GPU ms | Million triangles |
|---|---|---:|---:|---:|---:|---:|
| ThreeBlood | equal work | 787.07 | 777.35 to 800.13 | 0.835 | 1.198 | 7.20 |
| Three.js r188 | with ThreeRT batching | 196.86 | 194.93 to 214.13 | 4.825 | 1.536 | 7.21 |
| Three.js r188 | no batching | 36.94 | 33.65 to 38.07 | 26.130 | 2.994 | 8.96 |
| ThreeBlood | as it ships | 957.01 | 926.78 to 957.78 | 0.760 | 0.705 | 2.27 |

## What is equal, and what is not

- **Equal work** means that ThreeBlood draws the full shadow meshes and the same number of triangles as Three.js with batching.
- ThreeBlood and ThreeRT keep the shadows of still objects between frames. The other engines draw them again in each frame.
- ThreeBlood has no output pass, and Three.js has one.
- Godot draws the same objects and poses with its own lighting.
- ThreeBlood gains the most in scenes with many separate or animated meshes. [Results by scene type](../docs/performance/README.md#when-to-expect-a-gain).

## Sources

- Native rows: [docs/performance](../docs/performance/README.md), with one JSON file for each run.
- Browser rows: [bench/threert](../bench/threert/README.md), with a command that repeats them, and [all runs as JSON](../bench/threert/results-2027-01-01.json).
- EXR load times: [docs/performance](../docs/performance/README.md#exr-load-time-2027-01-01).

`node benchmarks/picture.mjs` draws [stress-scene.png](stress-scene.png) from the CSV file.
