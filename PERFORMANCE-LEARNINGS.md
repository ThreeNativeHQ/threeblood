# Renderer performance probes

On 2026-12-28, branch render-speed-gains, the 149e840 stress profile put 6.03% of Wasm samples in updateBelow, 5.52% in castShadows and 4.22% in GpuCache.sync. The earlier native profile put castShadows first among these at 9.28%. See [the alternating runs](docs/performance/README.md#render-cpu-probes-on-149e840). Probe patches live under ~/.cache/herdr-prd-fleet/threeblood-v1/tbspeed2-probes/.

- single.patch — Inconclusive. Removing the second item scan saved one timer tick. Frame.pass also does culling and grouping, so skipping the empty scan only addresses part of its cost.
- clean.patch — Rejected. Checking the most common clean flags before updateNode left CPU time unchanged. The walk still reads each parent.
- bulk.patch — Rejected on 00342d6. Replacing word copies with rt_memcpy did not reduce the median. GpuCache.sync also compares ranges and maintains two destinations.
- fastgeo.patch — On 00342d6 the geometry lookup used about 0.055 ms of the 2.78 ms engine frame. Inlining the validated slot hit avoided entering the larger setup function. Six alternating CachyOS pairs saved 0.03 ms at the median, above the 0.02 ms spread.
- editgeo.patch — Unmeasured. Combining geometry generation validation with an arbitrary generic callback in a single Ref.edit failed Blood ownership checks. Returning a generic result may expose a borrowed view. The typed boolean probe compiled but was not measured.
- D92 — A retained list can skip the scene walk and the material and geometry selection together. The fixed-list prototype saved a measured 0.34 ms but failed the mutation test. Re-entering mesh selection for dynamic items reduced the measured saving to 0.22 ms. Keep the geometry slot alongside the batch because pooled meshes can share a batch while having different local bounds. Keep the original sphere for decisions close to a plane. See [measurements](docs/performance/README.md#d92-retained-draw-records).
