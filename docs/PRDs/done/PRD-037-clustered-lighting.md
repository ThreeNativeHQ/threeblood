# PRD-037 — ClusteredLighting: many lights without a loop over all of them

**Status:** DONE
**Priority:** P1 — each pixel computes every light of the scene, so 256 lights cost 2.85 ms of GPU time (AC-4).
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-019, PRD-021

## Context

`lightLoop` in `src/lights/shade.blood` goes through all lights of the scene for each pixel. PRD-019 left the selection of lights out "until a measured scene with 16 or more lights needs it". Measured on 2026-12-31 with the native host on an RTX 2080, 1280×720, three rounds, point lights with a range of 6:

| Point lights | 1 | 16 | 64 | 256 |
|---|---:|---:|---:|---:|
| GPU ms, p50 | 0.07 | 0.23 | 0.75 | 2.85 |

r188 has the answer as an add-on: `examples/jsm/lighting/ClusteredLighting.js` and `examples/jsm/tsl/lighting/ClusteredLightsNode.js` (1,147 lines, MIT). It divides the view into tiles of 32 pixels and 24 depth slices. A compute pass lists up to 64 lights for each part, and a pixel reads only the list of its part. Two official pages use it. ThreeBlood does not have it.

## Solution

1. Port both files. `renderer.lighting = new ClusteredLighting(maxLights, tileSize, zSlices, maxLightsPerCluster)` becomes the same call in Blood, with the r188 names, order and defaults (1024, 32, 24, 64). It sits beside `DynamicLighting` in `src/render/renderer.blood`.
2. Only point and spot lights without a shadow, a map, a color node or their own light node go into the lists, as in r188. The others stay in `lightLoop`.
3. Keep the limits of r188: lights after `maxLights` and after `maxLightsPerCluster` are not drawn, and a light with distance 0 is in every part.
4. Use the compute path of `src/render/compute.blood` and the existing light math. An app that does not set `ClusteredLighting` must get the same shaders as now.

## Non-Goals

- Turning it on by itself. r188 does not, and the limits of step 3 can change a picture.
- Shadows or area lights in the lists, and the WebGL path of r188.

## Acceptance Criteria

- [x] AC-1 [local]: The constructor, its defaults and the public members of both classes are checked against r188. — proof: the new test, listed in `api/r188/checked/`, and `node tools/api-status.mjs` — Evidence: The reference and Blood assertions cover default and custom options, nested render identity, mixed lists and sizing. The box displays the count from slice 14. The API check passed with all 16 declared add-on entries in 037.txt.
- [x] AC-2 [local]: The official pages `webgpu_lights_clustered` and `webgpu_lights_clustered_city` match r188 on frames 1, 2 and 20, in the browser and natively: at least 99.9% of the pixels within 2 levels. — proof: `ONLY=lights_clustered,lights_clustered_city node test/official.mjs` — Evidence: All six browser and six native pictures passed. The lowest match was 99.9962% for the grid and 99.9981% for the city. See the table below.
- [x] AC-3 [local]: A scene with point and spot lights in the lists, and with one shadow light, one light with a map and one light with distance 0, matches r188 in both hosts. It also matches after a resize, in a render target, and with more than 64 lights in one part. The test fails when one part loses a light. — proof: the new test — Evidence: 100% within 2 on both hosts. The maximum errors were 1, 1 and 2 on frames 1, 2 and 20. The scene resizes on frame 2 and uses a 640 by 360 target on frame 20. The single-cell fault failed frame 1 at 99.889%.
- [x] AC-4 [local]: With the 256 lights of the context the GPU time, with the compute pass, is at most one third of `lightLoop`. Record 1, 16 and 64 lights too, and the number of lights where the lists start to win. — proof: a bench script, seven alternating pairs under the card lock — Evidence: At 256 lights the GPU took 0.418 ms with the lists and 3.090 ms with the full loop (7.39 times as fast). Four lights gave the first GPU win in the square grids. Frame time first improved at 16 lights.
- [x] AC-5 [local]: Without `ClusteredLighting`, the WGSL of the test scenes is byte for byte the same as on `main`, and the Wasm of the cube grows by less than 1%. — proof: a compare of both builds — Evidence: The cube grew from 2,941,078 to 2,963,243 bytes (+0.754%). The WGSL matched main byte for byte with cmp (58,754 bytes from lights_dynamic and 827,507 bytes from nine light cases).

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Clustered lights | `renderer.lighting` → the light plan and a compute pass → the surface shader | Added beside `lightLoop` and `DynamicLighting` | AC-1 to AC-5 |

## Execution Phases

#### Phase 1: The lists and the shader

**Status:** DONE
**Files:** src/lights/clustered.blood, src/lights/list.blood, src/lights/shade.blood, src/render/renderer.blood, src/render/surface.blood, test/clustered.mjs, test/clustered/
**Implementation:** Write the failing picture test first. Port the sort by depth, the range of each slice, the compute pass and the loop of a pixel.

- [x] `node test/clustered.mjs` and `node test/lights.mjs` pass. — The mixed scene passed. All 112 light cases passed, including 16,788 values and the 600-frame resource check. After the color-node change, nine related cases passed again on both hosts.

#### Phase 2: The official pages and the speed

**Status:** DONE
**Files:** examples/official/lights_clustered/, examples/official/lights_clustered_city/, test/official/, bench/lights/
**Implementation:** Port both pages line by line. Measure AC-4.

- [x] Both pages pass and the table of AC-4 is in this PRD. — All 12 pictures passed. Seven alternating pairs passed the GPU target. See AC-2 and AC-4.

## Decisions

- Keep the sorted point and spot records after the regular lights. The header counts only regular lights. The list indices select the same four-row records in the same light loop. Use the compute commands and timestamps of the renderer with a fixed WGSL kernel. Keep the buffers per render call in `src/lights/maps.blood` next to the light rows so that a second render does not overwrite a pending pass.
- The native test first failed at `three.ClusteredLighting` (unbound name). Before adding resize and target checks, the mixed scene matched r188 at 100% within 2, maximum 1 on browser frames 1, 2 and 20 and native frame 20. Replacing the first light of cell 13343 with the last and reducing the count by one failed at 99.889%, maximum 164. The last light alone was too dim to fail. The browser used a separate Wasm build and the same comparison as the official pages.
- The first cube build grew from 2,941,078 to 2,972,173 bytes (1.06%). Two attempts to isolate the add-on with a callback taking a mutable light list failed in Blood lowering with UseUninit (askCasters and renderScene). Keep direct calls and reuse the renderer's integer sort.
- `tools/api-status.mjs` dropped the first constructor argument when the add-on file also exported a function. The check reported tileSize as the first argument even though the source declares maxLights. Keep all constructor arguments for this group.
- The mixed test with a green color node on a red point light first failed with unknown field `Object3D.colorNode`. Keep this light in the regular loop. `src/lights/light.blood` owns the color node and `src/lights/filter.blood` assigns the light index using the existing context for light overrides. The sorted indices also apply to the shadow and material contexts. With the color node the browser and native comparison still passes (maximum 2).
- Two uninterrupted eight-build commands received SIGTERM after seven and five builds. Build the remaining native variants individually. The benchmark uses the same camera, mesh layout, movement and finite ranges as the original probe.
- Two timing attempts stopped at shutdown after the first host wrote its measurements. Running outside tmux also failed. GDB traced SIGABRT to the NVIDIA driver calling xcb_present_select_input_checked after SDL shutdown. In host/blood/window.blood, close the surface before Sdl.quit(). The same one-light host then exited with code 0. Discard the failed runs and rebuild all variants.

## Picture checks

r188, RTX 2080, 1280 by 720. Each entry gives the number of pixels outside two levels, then the largest difference. The limit is 921 pixels. The mixed scene also tests a map, a shadow, an unlimited light, 65 points, a spot and a custom light color.

| Page and host | Frame 1 | Frame 2 | Frame 20 |
|---|---:|---:|---:|
| Grid, browser | 1 / 3 | 2 / 11 | 5 / 8 |
| Grid, native | 35 / 23 | 28 / 64 | 27 / 38 |
| City, browser | 11 / 152 | 16 / 208 | 11 / 179 |
| City, native | 11 / 152 | 17 / 208 | 16 / 179 |

The desktop was busy. The test ran in parts. The laptops built Wasm with Blood 304e45c1 and LLVM 23.1.7. The desktop built the native apps and ran the comparisons with the same frames, clock, seed and limits as `test/official.mjs`. The official runner checks native frame 20. Extra native captures checked frames 1 and 2. The pages start with their original settings. The inspector controls and hidden helpers are outside these checks.

## GPU time

Native RTX 2080, Vulkan, 1280 by 720. Each row gives the median of seven run medians in milliseconds. The grid includes the compute pass. Each pair alternates the starting path. Each run warms up for two seconds and records three seconds without a frame cap. The last column gives the five-minute system load before each run in order.

| Lights | Path | GPU | CPU | Frame | Load (12 CPUs) |
|---:|---|---:|---:|---:|---|
| 1 | loop | 0.07168 | 0.10559 | 0.20957 | 18.31, 17.64, 24.85, 18.81, 16.78, 20.53, 25.96 |
| 1 | grid | 0.08589 | 0.11374 | 0.22897 | 18.29, 17.67, 24.92, 18.94, 16.80, 20.84, 25.61 |
| 4 | loop | 0.10429 | 0.09826 | 0.21628 | 24.82, 24.17, 24.12, 23.43, 18.35, 18.23, 18.31 |
| 4 | grid | 0.09158 | 0.11458 | 0.22455 | 24.73, 24.46, 24.02, 23.65, 18.41, 18.23, 18.27 |
| 16 | loop | 0.22938 | 0.10760 | 0.28313 | 18.18, 17.56, 25.01, 18.95, 16.92, 20.20, 25.55 |
| 16 | grid | 0.10422 | 0.11691 | 0.23322 | 18.26, 17.56, 25.09, 18.86, 16.89, 20.22, 25.35 |
| 64 | loop | 0.76528 | 0.13091 | 0.91027 | 18.12, 17.43, 24.94, 18.73, 16.69, 20.16, 25.24 |
| 64 | grid | 0.16394 | 0.12116 | 0.23092 | 18.05, 17.55, 24.99, 18.95, 16.65, 20.18, 24.87 |
| 256 | loop | 3.08950 | 0.18038 | 3.14258 | 17.92, 17.07, 25.06, 18.57, 16.69, 19.81, 24.71 |
| 256 | grid | 0.41786 | 0.12695 | 0.46227 | 17.95, 17.22, 24.99, 18.77, 16.42, 19.91, 24.56 |

The four-light pairs ran separately with the same settings. Native captures from the two paths matched within two levels at all five counts. The largest error was one level.
