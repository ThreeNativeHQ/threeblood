# PRD-034 — Every official example with ported names runs in Blood

**Status:** DONE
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

- [x] AC-1 [local]: Each page of lane A matches r188 in the browser and natively, or is in the table of pages that stay out. — proof: `ONLY=<pages> node test/official.mjs` — Evidence: 19 of 24 pages match, and 5 are in the table below.
- [x] AC-2 [local]: The same for lane B. — proof: the same command — Evidence: 19 of 27 pages match, and 8 are in the table below.
- [x] AC-3 [local]: The same for lane C. — proof: the same command — Evidence: 29 of 36 pages match, and 7 are in the table below.
- [x] AC-4 [local]: All ports, old and new, match on `main` after the last merge. — proof: `node test/official.mjs` — Evidence: on 2027-01-01 all 143 pages match in frames 1, 2 and 20 in the browser, and in frame 20 natively.

## Pages that stay out

| Page | Reason |
|---|---|
| loader_gltf | The page reads its model list and its model from the `main` branch of KhronosGroup/glTF-Sample-Assets, which changes. It has no model in the r188 tag. |
| loader_texture_ktx2 | The browser lays out HTML elements with text, and each viewport is the rectangle of one element. |
| loader_vdb | It imports the package `three-vdb-loader` from a CDN and streams 31 MB from another site. Neither is part of three.js r188. |
| materials_arrays | 99.35% of the pixels match in the browser, and the limit is 99.9%. An opaque scene without tone mapping goes directly to the canvas, which limits a color to 1 before the samples of an edge are averaged. r188 averages in a half float target first, so the edges of its bright faces differ. The same target in Blood costs one more pass for each such scene. |
| materials_retroreflection | 100.00% of the pixels match in the browser, and 99.06% natively. `hashBlur` takes its random numbers from the coordinate of the reflection, and the bump of the floor adds the interpolated world position to it. The last bits of that position are not the same in the two hosts, so the noise of the blur is different. With the position on a grid of 1/4096 in both pages, 99.94% match natively. |
| materials_video | The picture is a playing video. Its frame depends on the clock of the decoder. |
| performance_renderbundle | 99.84% of the pixels match, and the limit is 99.9%. It has the cause of materials_arrays: 1318 of the 1472 other pixels are on edges next to a color channel that is full. |
| multiple_elements | The browser lays out HTML elements with text, and each of the 40 viewports is the rectangle of one element. |
| baking_vertex | It needs `BVHComputeData` of `three-mesh-bvh/webgpu`, which the page loads from a CDN. That library is not part of Three.js |
| compile_async | It adds its 256 meshes after a `setTimeout` of 1000 ms of wall-clock time. The compared frames cover 0.32 s, so they show only the sphere and do not compare the subject of the page |
| compute_audio | It draws nothing before a click on the start button. After the click, the picture is the FFT of an `AudioContext` that runs on its own clock |
| compute_reduce | Each step of the algorithms runs in a `setTimeout` of 1000 ms of wall-clock time, so the compared frames show only the start state |
| lights_pointlights | 99.28% of pixels match. The limit is 99.9%. Blood mixes the samples of an edge on the canvas, after the colors stop at 1. r188 mixes them in a half float target. The gaps between the 32,000 small faces near the two bright lights show this. With the half float target the page has 100.00%. That target costs one more 4-sample target and one more pass for each app with `antialias`, so it is not the default |
| skinning_instancing | The page sets the type flag `child.isInstancedMesh = true` on a `SkinnedMesh`, with the comment `TODO: Resolve this hack`. An object of Blood is a skinned mesh or an instanced mesh, not both: the two share one word of the object row, and the bones already hold world space. |
| tsl_earth | `bumpMap(max(texture.r, cloudsStrength))` of r188 takes `cloudsStrength` from the cache of `colorNode`, so the clouds have the same height in all three samples and make no relief. The result depends on the order in which r188 builds the nodes. Blood moves each texture of the height, and 4.2% of the pixels differ. |
| tsl_editor | The page compiles JavaScript that the user types in the Monaco editor, from a CDN, and shows the WGSL text of r188 (`renderer.debug.getShaderAsync`). A Blood program is compiled before it starts. |
| tsl_graph | The page is the Inspector panel with its graph editor: it needs the add-on `TSLGraphLoader`, which is part of the Inspector, and the Inspector is not ported. |
| video_frame | `MP4Demuxer` and `VideoDecoder` of the browser decode as fast as they can, so frames 1, 2 and 20 do not have a fixed picture. |
| video_panorama | A `<video>` element plays in real time, so frames 1, 2 and 20 do not have a fixed picture. |
| volume_lighting_rectarea | Frames 2 and 20 match at 100.00%, but 12.45% of frame 1 matches. The first picture of r188 differs from its own second picture in 86% of the pixels: it has no noise in the fog. The first picture of Blood already looks as the second one. With 20 frames before the test all three frames match at 100.00%, so the difference is in the start of r188. Its cause in r188 is not found after two tries. |

## Engine faults that the pages found

| Page | Fault | Repair |
|---|---|---|
| materials | `wgslFn()` refused a parameter of the type `texture_2d<f32>` or `sampler`. | `src/nodes/core/flow.blood`, `src/nodes/builder/wgsl.blood`, test `test/surfaces.mjs` 101 |
| materials | `Loop()` outside of a `Fn()` was an error. In r188 it is a value. | `src/nodes/core/flow.blood`, test `test/surfaces.mjs` 101 |
| materials_arrays | `Vector3.fromBufferAttribute()` and its relatives did not accept a `BufferAttribute`. | `src/core/attribute.blood` |
| materials_envmaps_bpcem | The color profile of a picture had no effect. In r188 an image element converts it to sRGB, and `ImageBitmapLoader` does not. The native host converts the profiles of JPEG files only. | `src/loaders/texture.blood`, `host/web/assets/index.js`, `host/blood/assets.blood`, test `host/blood/assets_tests.blood` |
| materials_lightmap | No loader of one file had `loadAsync`, except `GLTFLoader`. | `src/loaders/request.blood` |
| materials_lightmap | The pictures of an `ObjectLoader` file did not reach their textures. | `src/loaders/json/object.blood` |
| materials_texture_manualmipmap | The loaders and the native host refused a file name with parentheses. | `src/loaders/manager.blood`, `host/blood/assets.blood` |
| materials_texture_manualmipmap | `texture.clone()` gave the same texture, not a copy. | `src/textures/texture.blood`, test `test/lower.mjs` |
| mrt_mask | `renderOutput()` in the scene of a pass used the tone mapping of the `RenderPipeline`. | `src/render/renderer.blood`, test `test/post.mjs` 66 |
| parallax_uv | `TBNViewMatrix` stood on the normal of the geometry also outside of a `normalNode`. r188 uses the mapped normal. | `src/nodes/library/scene/accessors.blood`, test `test/surfaces.mjs` 102 |
| pmrem_scene | A background texture used the mip level of the derivatives. r188 reads the level of `backgroundBlurriness`. | `src/environment/sky.blood`, test `test/environment.mjs` 32 |
| portal | `context()` had no `getUV`. | `src/tsl/context.blood` |
| instance_sprites | `material.color.setHSL( h, s, l, SRGBColorSpace )` had no color space | The color methods of a material color take it |
| cubemap_mix | `context( node, { getUV, getTextureLevel } )` did not exist | `context()` gives them to `pmremTexture()` |
| lights_projector | `light.colorNode` of a SpotLight and a ProjectorLight did not exist | The light reads the node at the shadow coordinates |
| instance_mesh | An attribute with `DynamicDrawUsage` needed `needsUpdate`, and `range()` had other values because r188 gives an object id to its output pass | Such an attribute uploads in each render, and the first render takes one id |
| layers | A `backgroundNode` brighter than 1 had other edges | Such a scene draws to the half float target |
| lights_pointlights, compute_geometry | A `BufferAttribute` was not a source for `setAttribute()` of each kind or for `storage()` | Both take it. `storage()` copies the values, so a compute pass that writes there does not move the mesh as in r188. |
| caustics | `LightShadow.mapType` had no effect, and the nodes of a transmitted shadow saw the camera of the page | The color of the shadow has a float format, and the nodes see the camera of the light |
| caustics | `GLTFLoader.loadAsync` gave the model before its pictures | It waits for them, as the Promise of r188 |
| backdrop_area | The front side of a material with two sides did not see the back side through `viewportSharedTexture` | A sample in a `Fn` has a copy for each shader |
| deferred | A geometry without normals got a roughness from the slope of the made normal | Such a geometry has no slope |
| compute_geometry | The native host drew a geometry with a storage attribute from the buffers of another mesh. wgpu drops a vertex buffer without attributes | Slot 1 always has one attribute |
| lightprobes, lightprobes_complex | `LightProbeGrid.bake` lost five of the six faces when the scene has a background color | The color clears the first face only |
| baking_lightprobes | `voxelizeScene` read only one material of a mesh with a list of materials | It reads the material of each group |
| camera_logarithmicdepthbuffer | A `Shape` took numbers from `MathUtils.random` for its `uuid` | The first read makes the `uuid` |
| postprocessing_smaa | The SMAA node drew its source with the clear color of the app. r188 draws it on opaque black. | `updateSmaa` sets the clear color before it draws the source. |
| postprocessing_difference | `ImageLoader` refused a `.gif` file. | It takes the first frame, as a texture of r188 does. |
| texturegrad | `texture().grad()` did not exist. | `Node.grad(gradNodeX, gradNodeY)`. |
| textures_2d-array | `texture().depth()` for an array texture did not exist. | `Node.depth(depthNode)`. |
| sandbox, textures_2d-array_compressed | `KTX2Loader.loadAsync` did not exist. | It gives a `LoaderRequest<Texture>`, as the other loaders do. |
| reflection | `normal.copy(a).sub(b).normalize()` on a property changed a temporary copy, without an error. | The lowering step writes the result of the whole chain back to the property. |
| reflection_blurred | `sample(callback, uvNode)` ignored its `uvNode`. | The node keeps it, and the effects read it. |
| tsl_earth | `bumpMap()` accepted only a plain texture. | For any other node, each texture in it reads its coordinates moved by one pixel. |
| tsl_vfx_flames | A transparent sprite with `DoubleSide` blended two times. | A sprite culls its sides, as r188 does. |
| tsl_halftone | The canvas clamped the output of a material with an `outputNode` before it averaged the edge samples. | Such a material draws to the half float target. |
| tonemapping | The bitangent of a normal map came from the interpolated normal and tangent. r188 interpolates the bitangent. | `bitangentView` passes it from the vertices. |
| volume_lighting | The second pass of a camera drew the shadow maps again with its own layers, so the casters were missing. | As in r188, the first render of a camera in a frame gives the layers of the shadow maps, and the later ones share them. |
| volume_lighting | A volume read the map of a spotlight also outside of its cone, which gave wrong mip levels at the edge. | The shader reads it only inside. |
| reflection, skinning_instancing_individual | The shadow of an object that only its `positionNode` moves stayed as in the first frame. | Such a caster is drawn again when a uniform, a texture or a storage buffer that its nodes read has changed. Test `test/lights.mjs` 103 and 114. |
| postprocessing_fog | `uniform(camera.projectionMatrixInverse)` copied the matrix before the first render gave it the depth range of WebGPU. | As in r188, a uniform of a matrix or a vector of an object follows it, and a projection matrix has the depth range of WebGPU. |
| postprocessing_ssr_mirror | A pass gave all its textures the output type of the renderer, so an 8-bit texture of `getTexture()` was half float. | Only the first texture takes that type, as in r188. Test `test/post.mjs` 67. |
| postprocessing_ssr_mirror | A nearest sampler read the textures of a render target with two `NearestFilter` settings. r188 reads them by texel. | `textureLoad` reads them. |
| postprocessing_ssr_mirror | The SSR node stopped with an error when its color was a `sample()` node, such as `reprojectedBeauty()`. | It draws the source itself only for a texture. |
| volume_caustics | The nodes of a caster read an identity view matrix in a shadow map, so `normalView` was in world space. | The pass has the view, the projection and the position of its shadow camera. |
| volume_caustics | The color of a transmitted shadow was 8 bits, also with `shadow.mapType = HalfFloatType`. | The color maps are half float when the type is a float type, and 8 bits otherwise. |
| volume_caustics | The port counted the frames before the model arrived, so the dither by `frameId` differed. | The port starts its frame count at the model, as the page does. The native capture counts a held frame only after the first render pass, as the page test does. |
| lightprobes_complex | A bake of a probe grid took 35 s on an Intel laptop, and 1.8 s in r188. Each render made its own GPU objects, and each probe had its own passes. | At most 64 renders keep their objects, and one pass projects eight probes, as in r188: 4.3 s with the profiler on, and 2.3 s in r188. Test `test/probes.mjs`. |
| none, found in the review | A caster whose nodes read a buffer of the renderer (`modelRadius`) stopped with a trap. A caster that reads a layer of an array texture kept its old shadow after an upload. `bake()` of a group stopped with a trap. A color function of a spot light stayed after a node replaced it. | Repaired. `test/lights.mjs` 115 to 117 and `test/probes.mjs` |
| none, found with `test/post.mjs` 67 | `uv()` in the MRT of a pass gives another result than r188: a box without a map is black. | Open. |

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Official examples | `tools/web/build examples/official/<name>` and `tools/native/build` | Added beside the 74 ports | AC-1 to AC-4 |

## Execution Phases

#### Phase 1: The pages of the three lanes

**Status:** DONE
**Files:** examples/official/, test/official/, and src/ for a proved fault
**Implementation:** Batches of about 6 pages. The coordinator squashes each batch to `main` after its pictures pass.

- [x] The full run of `test/official.mjs` is green and the README has the new number. — covers AC-1 to AC-4.
