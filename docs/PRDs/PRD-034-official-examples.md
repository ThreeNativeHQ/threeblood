# PRD-034 — Every official example with ported names runs in Blood

**Status:** NOT STARTED
**Priority:** P2 — 74 of 254 official WebGPU examples are ported. Each new port tests the "100% ported" claim on real code (AC-1).
**Complexity:** 3 (LOW) for each page, in three lanes
**Owner:** ThreeBlood engineering
**Depends on:** PRD-006

## Context

`node tools/api-status.mjs` counts 159 official examples that use only ported names and add-ons. 87 more pages were ready on 2026-12-31. This PRD ports them. The other pages need an add-on that is after v1.

## Solution

Port each page to `examples/official/<name>/`, beside its unchanged r188 page in `test/official/<name>.html`. `test/official.mjs` compares frames 1, 2 and 20 in the browser and natively: at least 99.9% of the pixels within 2 levels.

A fault in the engine gets a repair in `src/` with a failing test first. Do not hide it with a limit. A page gets another limit in `test/official/limits.json` only with a measured reason.

A page that cannot be compared stays out, with its reason in the table below: for example real timers, a video without a fixed frame, or layout of HTML elements.

## Non-Goals

- New add-ons and node classes, WebXR and the panels of the pages.

## Lanes

| Lane | Pages |
|---|---|
| A (24) | backdrop_area, baking_lightprobes, baking_vertex, camera_logarithmicdepthbuffer, caustics, compile_async, compute_audio, compute_cloth, compute_geometry, compute_reduce, cubemap_dynamic, cubemap_mix, deferred, instance_mesh, instance_sprites, layers, lightprobes, lightprobes_complex, lights_phong, lights_physical, lights_pointlights, lights_projector, lights_selective, lights_spotlight |
| B (27) | loader_gltf, loader_texture_ktx2, loader_vdb, materials, materials_arrays, materials_basic, materials_cubemap_mipmaps, materials_displacementmap, materials_envmaps, materials_envmaps_bpcem, materials_lightmap, materials_retroreflection, materials_texture_manualmipmap, materials_toon, materials_transmission, materials_video, mirror, mrt_mask, multiple_elements, multiple_rendertargets, multiple_rendertargets_readback, parallax_uv, particles, performance_renderbundle, pmrem_scene, pmrem_test, portal |
| C (36) | postprocessing_bloom_emissive, postprocessing_difference, postprocessing_fog, postprocessing_masking, postprocessing_smaa, postprocessing_ssr_mirror, postprocessing_traa, reflection, reflection_blurred, reflection_roughness, refraction, sandbox, skinning_instancing, skinning_instancing_individual, skinning_points, texturegrad, textures_2d-array, textures_2d-array_compressed, textures_anisotropy, textures_partialupdate, tonemapping, tsl_angular_slicing, tsl_earth, tsl_editor, tsl_graph, tsl_halftone, tsl_occlusion_dither, tsl_procedural_terrain, tsl_vfx_flames, tsl_vfx_tornado, video_frame, video_panorama, volume_aurora, volume_caustics, volume_lighting, volume_lighting_rectarea |

## Acceptance Criteria

- [ ] AC-1 [local]: Each page of lane A matches r188 in the browser and natively, or is in the table of pages that stay out. — proof: `ONLY=<pages> node test/official.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The same for lane B. — proof: the same command — Evidence: pending.
- [ ] AC-3 [local]: The same for lane C. — proof: the same command — Evidence: pending.
- [ ] AC-4 [local]: All ports, old and new, match on `main` after the last merge. — proof: `node test/official.mjs` — Evidence: pending.

## Pages that stay out

| Page | Reason |
|---|---|
| loader_gltf | The page reads its model list and its model from the `main` branch of KhronosGroup/glTF-Sample-Assets, which changes. It has no model in the r188 tag. |
| loader_texture_ktx2 | The browser lays out HTML elements with text, and each viewport is the rectangle of one element. |
| loader_vdb | It imports the package `three-vdb-loader` from a CDN and streams 31 MB from another site. Neither is part of three.js r188. |
| materials_arrays | 99.35% of the pixels match in the browser, and the limit is 99.9%. An opaque scene without tone mapping goes directly to the canvas, which limits a color to 1 before the samples of an edge are averaged. r188 averages in a half float target first, so the edges of its bright faces differ. The same target in Blood costs one more pass for each such scene. |
| materials_video | The picture is a playing video. Its frame depends on the clock of the decoder. |
| performance_renderbundle | 99.84% of the pixels match, and the limit is 99.9%. It has the cause of materials_arrays: 1318 of the 1472 other pixels are on edges next to a color channel that is full. |
| multiple_elements | The browser lays out HTML elements with text, and each of the 40 viewports is the rectangle of one element. |

## Engine faults that the pages found

| Page | Fault | Repair |
|---|---|---|
| materials | `wgslFn()` refused a parameter of the type `texture_2d<f32>` or `sampler`. | `src/nodes/core/flow.blood`, `src/nodes/builder/wgsl.blood`, test `test/surfaces.mjs` 101 |
| materials | `Loop()` outside of a `Fn()` was an error. In r188 it is a value. | `src/nodes/core/flow.blood`, test `test/surfaces.mjs` 101 |
| materials_arrays | `Vector3.fromBufferAttribute()` and its relatives did not accept a `BufferAttribute`. | `src/core/attribute.blood` |
| materials_lightmap | No loader of one file had `loadAsync`, except `GLTFLoader`. | `src/loaders/request.blood` |
| materials_lightmap | The pictures of an `ObjectLoader` file did not reach their textures. | `src/loaders/json/object.blood` |
| materials_texture_manualmipmap | The loaders and the native host refused a file name with parentheses. | `src/loaders/manager.blood`, `host/blood/assets.blood` |
| materials_texture_manualmipmap | `texture.clone()` gave the same texture, not a copy. | `src/textures/texture.blood`, test `test/lower.mjs` |
| mrt_mask | `renderOutput()` in the scene of a pass used the tone mapping of the `RenderPipeline`. | `src/render/renderer.blood`, test `test/post.mjs` 66 |
| parallax_uv | `TBNViewMatrix` stood on the normal of the geometry also outside of a `normalNode`. r188 uses the mapped normal. | `src/nodes/library/scene/accessors.blood`, test `test/surfaces.mjs` 102 |
| pmrem_scene | A background texture used the mip level of the derivatives. r188 reads the level of `backgroundBlurriness`. | `src/environment/sky.blood`, test `test/environment.mjs` 32 |
| portal | `context()` had no `getUV`. | `src/tsl/context.blood` |

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Official examples | `tools/web/build examples/official/<name>` and `tools/native/build` | Added beside the 74 ports | AC-1 to AC-4 |

## Execution Phases

#### Phase 1: The pages of the three lanes

**Status:** NOT STARTED
**Files:** examples/official/, test/official/, and src/ for a proved fault
**Implementation:** Batches of about 6 pages. The coordinator squashes each batch to `main` after its pictures pass.

- [ ] The full run of `test/official.mjs` is green and the README has the new number. — covers AC-1 to AC-4.
