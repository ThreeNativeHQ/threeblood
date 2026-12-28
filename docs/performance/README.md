# Stress test findings, 2026-12-28

**State: paused by João on 2026-12-28.** Three of 42 official runs exist. No engine is declared the winner.
Machine: RTX 2080, Ryzen 9 5900X, 1280×720, 4× MSAA. Scene: 4,000 trees, 6,000 rocks, 120 houses, 600 props, 120 walking humanoids, one sun with four 2048² shadow maps.

## Official runs (60 s warm-up, quiet machine, 1 of 3 each)

| Engine, native Linux | FPS | Frame p95 | CPU p50 | GPU p50 |
|---|---:|---:|---:|---:|
| ThreeNative desktop, multithread (its default) | 387.1 | 4.63 ms | 0.38 ms | 0.92 ms |
| ThreeBlood, one thread | 305.3 | 4.99 ms | 1.95 ms | 3.16 ms |
| Godot 4.7.1, default (one busy thread) | 210.4 | 6.06 ms | 3.88 ms | 2.99 ms |

This table mixes threaded and one-thread engines. The planned one-thread ThreeNative and two-thread ThreeBlood rows do not exist yet.
threerust has one early run of an older build: 169.0 FPS, p95 10.05 ms.

## Short tests (5 to 6 s, busy machine, only a direction)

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

## Findings

1. **ThreeBlood appears limited by the GPU.** 3.16 ms of its 3.27 ms median frame is GPU time. It redraws all four shadow maps in each frame. A second CPU thread did not help natively in the short test.
2. **ThreeNative does less shadow work.** It keeps the shadows of static objects and redraws what changed. The picture stays the same. The `-redraw` arms turn this off.
3. **Godot is effectively one-threaded by default.** One thread used 94% of a core, the other 37 were almost idle. `--render-thread separate` works, then crashes on exit after it saved its files.
4. **ThreeBlood is 2 days old and has few features.** Part of its speed can come from that.

## Measuring errors found and fixed

- **r188 FPS was doubled.** Three.js has a second callback that draws nothing, and it was counted as a frame. Its real speed was about 28 to 40 FPS. A frame now counts only when it takes a new canvas texture. The wrong rows are removed.
- **Far pictures hid missing humanoids.** They cover 591 of 921,600 pixels, so they now have their own score, plus two close views.
- **ThreeNative desktop looked slow (194 FPS).** The machine was busy, and builds ran on cores 6-11 and 18-23, where ThreeNative places its main thread. Run no builds beside a measured run.
- **A two-thread run used one thread** because of an old build. The tool now refuses it.
- **ThreeNative web used an older Chromium** (151 instead of 159). All browser arms now use the same one.

## Same scene?

ThreeBlood and r188 match on 100% of pixels. ThreeNative matches on 98.6% to 99.4%, because it refuses `CSMShadowNode` and its own shadow edges differ. Godot matches on 83.8%: same objects and poses, other lighting.

## Advice

Continue ThreeBlood only as a short experiment, and keep ThreeNative as the main engine. First step: keep static shadows between frames. Goal: GPU p50 at or below 1.5 ms with the same pictures. Build the full Three.js API only if ThreeBlood then wins natively and in the browser. João has not decided this yet.

## Resume

1. Build: `tools/native/build examples/stress dist-stress-native`. For the browser, run `tools/web/build` and copy `dist/` to `dist-stress/`. ThreeNative: see `rivals/threenative/README.md`.
2. Run `tools/stress-round.sh` on a quiet machine. It skips existing runs. The remaining 39 need about 2 hours.
3. Write the page: `node tools/stress-report.mjs <out.html>`.
