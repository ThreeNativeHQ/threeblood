# Renderer performance probes

On 2026-12-28, branch render-speed-gains, the 149e840 stress profile put 6.03% of Wasm samples in updateBelow, 5.52% in castShadows and 4.22% in GpuCache.sync. The earlier native profile put castShadows first among these at 9.28%. See [the alternating runs](docs/performance/README.md#render-cpu-probes-on-149e840). Probe patches live under ~/.cache/herdr-prd-fleet/threeblood-v1/tbspeed2-probes/.

- single.patch — Inconclusive. Removing the second item scan saved one timer tick. Frame.pass also does culling and grouping, so skipping the empty scan only addresses part of its cost.
- clean.patch — Rejected. Checking the most common clean flags before updateNode left CPU time unchanged. The walk still reads each parent.
- bulk.patch — Rejected on 00342d6. Replacing word copies with rt_memcpy did not reduce the median. GpuCache.sync also compares ranges and maintains two destinations.
- fastgeo.patch — On 00342d6 the geometry lookup used about 0.055 ms of the 2.78 ms engine frame. Inlining the validated slot hit avoided entering the larger setup function. Six alternating CachyOS pairs saved 0.03 ms at the median, above the 0.02 ms spread.
- editgeo.patch — Unmeasured. Combining geometry generation validation with an arbitrary generic callback in a single Ref.edit failed Blood ownership checks. Returning a generic result may expose a borrowed view. The typed boolean probe compiled but was not measured.
- D92 — A retained list can skip the scene walk and the material and geometry selection together. The fixed-list prototype saved a measured 0.34 ms but failed the mutation test. Re-entering mesh selection for dynamic items reduced the measured saving to 0.22 ms. Keep the geometry slot alongside the batch because pooled meshes can share a batch while having different local bounds. Keep the original sphere for decisions close to a plane. See [measurements](docs/performance/README.md#d92-retained-draw-records).
- Deferred rigs plus retained draws — Node V8 self samples put shadow work at a measured 14.07% of the engine frame, a projected 0.222 ms. The caster signature mixed every pair of matrix words into one serial dependency. Three accumulators consume the same data and combine at the end. Measured median saving was 0.10 ms across [three alternating pairs](docs/performance/README.md#retained-draws-with-deferred-rigs).
- Uploads — Sharing a read across two stores left the measured median unchanged. A large rewrite can instead queue the retained comparison copy itself. The staging area owns the bytes across disposal. A second write before flush clones them, and an evicted owner uploads in full on return. Restricting this to rewrites and preserving the slot through the next frame saved a measured [0.12 ms on CachyOS](docs/performance/README.md#upload-probes-after-merging-73d0108).

## Frame collection and uploads (PRD-025)

Desktop Ryzen 5900X, Blood 304e45c1 release, engine at 8b35b9f plus the successive changes below. Run `bench/frame-cost/run` on Linux with user perf counters. Each pair alternates the previous and modified shared libraries with the same driver. After 100 warm-up frames, perf counts 500 frames at 1280×720, including animation, transforms, collection and command generation through flush. No window or GPU submission. The driver sets scene renderOrder to zero each frame to invalidate retained draws and exercise the full collector seen in ua026b. The workloads isolate ThreeBlood and omit the Unity API layer.

| Probe | Instructions before | Instructions after | Cycles before | Cycles after |
|---|---|---|---|---|
| 10,000 cubes (b87f5eb), reuse adjacent selections | 11479188244, 11469460114, 11479415052 | 9184506991, 9184617494, 9174669421 | 2828613887, 2857804666, 2841632883 | 2367243282, 2357839479, 2357465597 |
| 120 walkers (a2c8b5c), skip layer work on plain nodes | 2087397168, 2087038366, 2087269348 | 2009097774, 2008979948, 2009029704 | 775886541, 779181825, 777801366 | 771940685, 748260247, 750407544 |
| 120 walkers (1783e48), copy 16 words at a time | 2009408277, 2009109209, 2008717325 | 1862820630, 1862771784, 1862579851 | 750608809, 748012844, 754613070 | 752537356, 740630576, 765072323 |

- Keep the cube change. The repro put 9.47% of samples in Frame.mesh and 7.91% in GpuCache.choose. Sharing the selection of consecutive matching Basic or Standard meshes, reading count from the current page and reusing handedness cut instructions by about 20%. Clear the match across collections and node-specific draws.
- Keep the plain-node check. Frame.collect had 5.96% of character samples. Bones still need traversal because a child can draw. Skipping the layer read and dispatch on nodes without a scope, light or draw cut instructions by 3.7%.
- Keep the wider word loop. copyWords had 5.65% of character samples. Copying 64 bytes per iteration with word alignment and the original tails cut instructions by 7.3%. Cycles increased in two pairs. No latency claim.

The first counter setup using process-local enable with perf stat disabled returned no counts. The control FIFO with acknowledgement fixes the measurement boundary. All paired runs produced 62,500 command words for cubes or 74,000 for rigs.

A separate check hashed all 500 command streams and writeBuffer payloads with host addresses zeroed. Both workloads matched across the baseline and all three builds. SHA-256 for cubes was `595fecc0d808e9af3fd2898364b9f60abca1ba6c3a7c59d876558523a0512742` and for rigs was `7f9992d75e354e000a9e6af3be59bdef47f5180e5a9c4470798fa5490826392b`.

### Recheck with in-place Ref.edit (eaef6cc)

The same paired protocol, rebuilding each step with the coordinator's runtime. Counts exclude setup and warm-up. All five binaries matched both command and upload digests above.

| Probe | Instructions before | Instructions after | Cycles before | Cycles after |
|---|---|---|---|---|
| Cubes, adjacent selection | 9636402948, 9636141417, 9636156380 | 7446471174, 7446888544, 7446632297 | 2356263062, 2325298295, 2337994985 | 1840564908, 1842632265, 1863823772 |
| Walkers, plain nodes | 1761992516, 1762240364, 1761917604 | 1689107934, 1688839362, 1688660439 | 643716784, 636982142, 650988550 | 746189649, 620401923, 620500127 |
| Walkers, sixteen-word copies | 1688845861, 1688938630, 1688881845 | 1542460914, 1542380400, 1542804233 | 613316160, 622763933, 619713823 | 606792927, 608183220, 616960574 |
| Walkers, lend palette (cbb7c8c) | 1542629792, 1542483498, 1542637014 | 1477857430, 1477851877, 1477828402 | 613204254, 624592359, 624820225 | 565728262, 595844707, 575906441 |
| Cubes, all four | 9636187062, 9636312009, 9636436423 | 7065228926, 7065316994, 7065262369 | 2347469378, 2327998165, 2332157874 | 1777503050, 1900726588, 1758403276 |
| Walkers, all four | 1781217358, 1781483815, 1781323414 | 1477791493, 1477969461, 1478012018 | 655464543, 650266006, 652287068 | 575129188, 572281275, 573822154 |

Keep all four. Each reduced instructions in every pair. Combined median instructions fell 26.7% for cubes and 17.0% for walkers. The new palette path keeps the assembled vector alive through host flush and compares it directly next frame. It saves the second copy on large rewrites. The first assembly in writePosedRows remains because each skeleton owns its public matrices. Two renders per flush for 20 frames produced identical reconstructed buffer contents across 45 large writes before and after the change.

Separate release builds with symbols, perf record cycles:u every 100,000 cycles, over the same 500 frames. The compiler wrapper reset oversized LLVM debug columns to zero. Before lending the palette, the cube profile (24,449 samples) put 23.67% in Frame.mesh and 17.21% in Frame.pass. Walkers (6,917) put 47.75% in drawRig, 6.62% in Frame.collect and 6.29% in copyWords. After lending, cubes (25,726) put 25.08% in Frame.mesh and 16.73% in Frame.pass. Walkers (6,419) put 52.44% in drawRig, 7.26% in Frame.collect and under 1% in copyWords. These shares cover the standalone workload. The coordinator's earlier key-pair and angle cache probe was left out. The Unity API cross-engine CPU target remains unverified here.

## Native WebGPU library (PRD-046)

On `64106f5` with an RTX 2080, bgpu matched all 12 stress pictures. Across seven alternating rounds, CPU p50 rose 1.9% and process CPU per frame rose 0.4% against the pooled baseline. Both changes were within noise. Keep wgpu-native and [measure the full scene](docs/PRDs/done/PRD-046-blood-gpu-library.md) before relying on draw-only benchmarks.

## Mesh simplification (PRD-050)

On `mesh-simplifier` at `8c745143`, one-eighth passes took 49.7% to 68.3% of main’s time. Within two levels of r188, frame 106-0 fell from 98.05% to 97.56% and 108-8 from 98.15% to 97.20%. Cube Wasm grew by 7,961 bytes. Keep [main’s simplifier](docs/PRDs/performance/PRD-050-mesh-simplifier.md).

## Browser pictures, new GPU objects and crowd poses (2027-01-02)

RTX 2080, Ryzen 9 5900X, Chromium, against main at `a34edb24`, builds in turns. The speed runs had the graphics card alone, but other jobs used the processor.

- **The app keeps the pixels of a browser picture, and a flipped upload copies rows.** Keep. Median of the longest page task, four rounds: a 4096² PNG 207 to 53 ms, a 4096² JPG 106 to 58 ms, twenty files of 1024² 107 to 34 ms. Each of the 12 pairs was faster. An earlier run, together with the next idea, gave 206 to 58, 106 to 30 and 103 to 44 ms. The loop in `stagedBytes` copied one byte at a time. The longest gap between two frames stays at about 500 ms. It is outside the page task and not explained. The stress scene is equal.
- **`processAssets` walks the records of a frame two times.** Take the pixels of a record with `Record.take`, which empties the record. Without that, the second walk frees the same memory again, and a picture that no load waits for stays in memory. `test/textures/check.mjs` fails for both faults.
- **A new buffer, texture or bind group holds no browser frame.** Parked. Do not merge it for its first number. All rows are the stress scene with 4 cascades (5 passes) and one new 256² texture in each frame.

  | Version | Main, FPS | Version, FPS | Fault |
  |---|---|---|---|
  | No wait, one submit, busy PC | 658 | 841 | A refused object spoils the frame, and the next frame can use it too |
  | No wait, one submit, run again | 743 | 835 | The same |
  | The next frame waits, one submit | 743 | 195 | A static shadow map that draws in the frame of a refused object stays wrong for the whole run. Main and r188 recover |
  | The next frame waits, a submit for the passes with a new object | 743 | 169 | Slow |
  | The next frame waits, one submit for each pass | 808 | 163 | Slow. The shadow is right |
  | No wait, one submit for each pass | 743 | 658 | Slow, and the next frame can use the refused object |

  The wait of the next frame gives gaps of about 18 ms at p95, where main has 2 ms. Each version that is safe is slower than main. Not tested: no wait, with a second submit only for the passes that use a new object.
- **Discard the MSAA color and depth after the resolve.** No gain on this desktop: 983 FPS without and 969 FPS with it, six rounds. Not tested on a phone, where the memory of the tiles can make a difference.
- **A native CPU row of 5% can be noise.** One run gave 0.612 ms for the picture change and 0.583 ms for main, higher in 7 of 8 pairs. In a control of 9 rounds in rotating order, two builds of main were the same file, byte for byte, and gave 0.595 and 0.597 ms. The change gave 0.595 ms. One file varied from 0.549 to 0.630 ms while other jobs used the processor. The control also gave the three programs paths of equal length. It does not show if the paths or the load caused the first result. Put a second copy of main in the turns before you look for a cause in the code.
- **Crowd poses in a small array.** Rejected. Writing the joint matrices to one array on the stack, and not to the pages of the nodes, stayed in the noise at 120 and 960 characters.
- **Crowd poses on the GPU.** Parked, not built. At 960 characters the browser frame took 5.84 ms of CPU time and 2.30 ms of GPU time, so the CPU is the limit there. A native build without the pose pass is the ceiling: the median CPU time went from about 6.5 to 3.5 ms at 960 characters, and by 0.1 to 0.2 ms at the 120 characters of the stress scene. Shadows, culling and motion vectors read the poses on the CPU, so the port must move these too. Start it when a game needs more than about 500 characters on the screen.

## GPU time of the official examples (PRD-067, 2027-01-02)

A page script counted the WebGPU calls and timed each pass of all 143 official examples, in this engine and in r188. Read the pass times one page at a time: two examples that were slower in a parallel run were equal alone.

- **Noise functions without a branch.** Accepted. r188 marks `mx_select` and `mx_negate_if` with `uniformFlow()`, so both values run and the shader has no `if`. The port had a branch for each. The sea of `tsl_raging_sea` went from 1285 to 1104 µs, and four more examples gained 2 to 5%.
- **Remove unused statements and varyings from a shader.** Rejected. Three pairs showed no change, because the driver removes them too.
- **16-bit indices.** Rejected for speed. Three pairs showed no change with the 16-bit buffers active. They would only halve the index memory.
- **The number 1 is a node here.** r188 tests `directionNode === 1` before it merges the samples of a Gaussian blur. An app of this engine passes `tsl.float(1)`, so the test failed and the blur read 85 samples in place of 43.
