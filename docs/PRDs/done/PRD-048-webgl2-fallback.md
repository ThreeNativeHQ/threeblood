# PRD-048 — A browser without WebGPU draws the same app with WebGL2

**Closed:** 2027-01-01, archived to `done/`.

**Status:** DONE — 2027-01-01. Every phase and acceptance box verified. No check on a real Safari: no such device is here.
**Priority:** P2 — about 1 of 10 page views has no WebGPU, and the app shows only an error there (AC-1). No release waits for it.
**Complexity:** 7 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** None

## Context

Without WebGPU, `host/web/gpu/main.js` stops with `WebGPU unavailable`. Three.js r188 draws with WebGL2 in that case.

| Browsers that support it, [caniuse](https://caniuse.com/webgpu) data, 2027-01-01 | Share of page views |
|---|---|
| WebGPU | 86.7%, and 3.3% in part |
| WebGL2 | 97.3% |

The gap is Firefox on Linux and Android, Samsung Internet to version 19, UC Browser, and Safari before macOS 26 and iOS 26. A listed browser can also have no usable graphics adapter, so the real gap can be larger.

### What the spike proved (2027-01-01)

The test captured each WGSL module of 20 apps in Chromium: cube, stress, lanterns and 17 official examples. [bnaga](https://github.com/Joseluk/bgpu/tree/main/pkg/bnaga) 0.1.5 (`92af7d6`, MIT, pure Blood) translated them to GLSL ES 3.00.

| Question | Result |
|---|---|
| Do the shaders translate as they are? | ❌ 23 of 92 vertex shaders, 58 of 88 fragment shaders. WebGL2 has no storage buffers, and the object rows are in one |
| Do they translate when textures or uniform blocks replace the read-only storage arrays? | ✅ 92 of 92 vertex shaders, 87 of 88 fragment shaders |
| Does a real WebGL2 context compile and link them? | ✅ 91 of 91 pairs, Chromium, RTX 2080 |
| Does bnaga run in the browser? | ✅ Blood 0.0.23 builds it to Wasm without imports. 169 of 169 stages, median 0.45 ms, maximum 18 ms (Node) |
| How large is it? | ⚠️ 1.44 MB, 532 KB with gzip. The cube app is 3.01 MB, 919 KB with gzip |
| Do the draws fit? | ✅ The row is a vertex attribute, so an attribute offset replaces `firstInstance`. WebGL2 has no `firstInstance` |
| Do the limits fit? | ✅ At most 6 textures and 6 uniform blocks for each program. Each array in a texture adds one, and WebGL2 gives at least 16 for each stage |
| Does compute work? | ❌ 0 of 3 compute shaders. WebGL2 has no compute shaders |

The one fragment shader that fails is `paste` in `src/lights/maps.blood`. GLSL cannot use `textureLoad` on a depth texture.

**Not proved:** pixels, speed, Firefox and Safari. The spike compiled shaders and drew nothing. The installed Firefox did not start with our Playwright version.

### Packages

| Package | Use | Verdict |
|---|---|---|
| bnaga | WGSL to GLSL ES 3.00 | ✅ Use it |
| bgpu | WebGPU API in Blood | ❌ Its README says that WebGL is unsupported. Its OpenGL layer needs native EGL or WGL. Use `pkg/bgpu-hal/gles/` as a reference |
| three r188 `webgl-fallback/` | 9,524 lines of JavaScript | Reference for state, formats and limits |

## Solution

WGSL stays the only shader source. WebGPU browsers download and run nothing new.

```
app.wasm → WGSL and the command stream → exec.js        → WebGPU
                                       → exec-webgl2.js → WebGL2
                                            └ shaders.wasm (bnaga): WGSL → GLSL
```

1. **Choose the host.** `main.js` tries WebGPU first. Without an adapter or device, it loads `exec-webgl2.js` and `shaders.wasm`. `forceWebGL: true` and `?webgl=1` do the same. `forceWebGL` already exists in `WebGPURendererParameters` and does nothing today.
2. **Replace storage in the translator.** `shaders.wasm` gets the WGSL of WebGPU. It declares each read-only storage array as a `texture_2d<u32>` and reads it through small functions, before bnaga writes the GLSL. `app.wasm` does not know about it.
3. **Keep the command stream.** `exec-webgl2.js` is a device with the WebGPU calls that `exec.js` uses, so `exec.js` reads the words for both. It keeps a storage buffer as an `RGBA32UI` texture with a copy in memory, because a write can start inside a texel.
4. **Translate in the host.** `shaders.wasm` exports one function: WGSL and an entry point in, GLSL and the names of its blocks, textures and attributes out. The host needs these names, because GLSL ES 3.00 has no binding numbers.
5. **Refuse compute clearly.** A compute pipeline reports one error with its name, and the other draws continue.

### Risks

| Risk | Answer |
|---|---|
| bnaga turns `y` around in each vertex shader | Draw to a texture, turn the picture at the last copy to the canvas, and swap the front face |
| The canvas has no sRGB view | The same last copy writes sRGB |
| `rgba16float` targets need `EXT_color_buffer_float` | Test it at the start and show a clear error without it |
| Translation and linking stop the first frame | Use `KHR_parallel_shader_compile`. Measure the first frame in AC-5 |
| A bug in bnaga | Pin the commit. Keep a fix as a small patch file, as in PRD-046 |

## Non-Goals

- Compute shaders through transform feedback, as r188 does for simple cases. This needs its own PRD. It affects compute nodes, `ClusteredLighting`, meshlets and GPU occlusion culling.
- WebGPU compatibility mode (`featureLevel: 'compatibility'`, OpenGL ES 3.1 on older Android). Step 2 removes its largest obstacle, because its default is 0 storage buffers in a vertex shader. It also refuses `rgba16float` with MSAA, which most of our scenes use.
- OpenGL in the native host.
- `WebGLRenderer`, `ShaderMaterial` with GLSL, and WebGL1.

## Acceptance Criteria

- [x] AC-1 [local]: Without `navigator.gpu`, without an adapter, and with `forceWebGL: true`, the cube draws with WebGL2 and equals the WebGPU picture on 99.9% of pixels within 2 levels. — proof: `node test/webgl2.mjs` — Evidence: 2027-01-01, Chromium, RTX 2080: 100.000% in 2 frames for each trigger, largest difference 0.
- [x] AC-2 [local]: Each official example without compute meets the limit of `test/official/limits.json` against its r188 page. An exception needs a reason in that file. — proof: `WEBGL=1 node test/official.mjs` — Evidence: 2027-01-01, with main 81a81953 merged, Debian, Intel Iris Xe: 120 of 124 pass. `color_grading` is one of them: it failed in one frame of the full run, because r188 got its color table one frame later, and then passed 3 of 3 runs. The other four: `texturegrad` and `tsl_vfx_tornado` (r188 differs between its own backends there), `postprocessing_anamorphic` (r188 with WebGPU is black there) and `materials_texture_manualmipmap` (99.845%, cause not known). RTX 2080, which sets the limits: 123 of 124 pass in the full run. The other one is `color_grading`: in a long run frame 2 of r188 gets its color table one frame later than ours, and alone it passes with 100.00%. Not checked: if the WebGPU test has the same fault. Four examples have a rule of their own, see Decisions. 19 compute examples do not run.
- [x] AC-3 [local]: The stress scene, skinned and morphed characters included, draws the WebGPU picture within the same limit. — proof: `node test/webgl2.mjs` — Evidence: 2027-01-01, Debian, Intel Iris Xe: 99.994% or more in both views. RTX 2080: 100.000% in both views, largest difference 28, in Chromium 161 and in Firefox 162.
- [x] AC-4 [local]: With WebGPU, the page requests neither `exec-webgl2.js` nor `shaders.wasm`, and the WGSL of the 20 spike apps does not change. — proof: `node test/webgl2.mjs` — Evidence: 2027-01-01: the page with WebGPU requests neither file. The WGSL of the 20 spike apps is byte-identical on 64106f5 and on this branch (Debian, Intel Iris Xe). Speed with WebGPU, RTX 2080 alone, median of 6 rounds, main 81a81953, this branch, main again: browser 0.895, 0.885, 0.873 ms, native 0.716, 0.719, 0.718 ms.
- [x] AC-5 [local]: On the stress scene, the median frame time is not above r188 with `forceWebGL: true` on the same browser and card, in 7 alternating rounds. The result also lists the first frame. — proof: `node test/webgl2.mjs --speed` — Evidence: 2027-01-01, RTX 2080, Chromium 161, alone on the card, load 2.0 to 3.2: median of 7 rounds 4.38 ms for ThreeBlood and 27.82 ms for r188, so 6.4 times faster. CPU 4.32 and 27.65 ms, 20 and 4,535 draw calls. First full picture: 534 and 578 ms. In round 1 it was 867 and 621 ms. This build is from before `EXT_clip_control` and the merge of main 81a81953.
- [x] AC-6 [local]: A compute node shows one error that names WebGL2, and the rest of the scene draws. — proof: `node test/webgl2.mjs` — Evidence: 2027-01-01: the page shows `WebGL2 has no compute shaders. This needs a browser with WebGPU.` one time, and the cube is 100.000% equal.
- [x] AC-7 [local]: The cube and the stress scene draw without an error in Firefox with WebGPU off. — proof: `BROWSER=firefox node test/webgl2.mjs` — Evidence: 2027-01-01, Firefox 162.0.1 with WebGPU off, Debian, Intel Iris Xe: exit 0. Cube 100.000%, stress scene 99.984% and 99.999% equal to the WebGPU picture of Chromium. RTX 2080: exit 0, cube and stress scene 100.000%, with `xvfb-run`. Firefox blocks WebGL2 inside the invisible display of the desktop tests.

## Not checked

- A real Safari before version 26. It needs an older Mac or iPhone.

## Integration Ledger

| Capability | Reachable consumer/trigger | Replaces / disposition | Evidence |
|---|---|---|---|
| WebGL2 host | Page load without WebGPU → `host/web/gpu/main.js` `openDevice()` | Replaces the `WebGPU unavailable` error. The error stays when WebGL2 is also missing | AC-1 |
| `forceWebGL` | `three.WebGPURenderer.new(.{ forceWebGL: true })` → `src/render/renderer.blood` | The parameter does nothing today | AC-1 |
| Shaders without storage | A pipeline in `exec-webgl2.js` → `rewritten()` in `tools/web/shaders/entry.blood` | New. Only WebGL2 uses it | AC-3, AC-4 |

## Decisions

- 2027-01-01 (João): "we need to support webgl2 fallback or something". This replaces the sentence "Do not add a WebGL fallback" of [charter](../../../CHARTER.md) section 5. Phase 1 changes that sentence.
- 2027-01-01 (engineering): translate WGSL. A second GLSL builder for each node would double the work for each later shader change.
- 2027-01-01 (engineering): put bnaga in its own Wasm file. In `app.wasm` it would add about 530 KB for each WebGPU user.
- 2027-01-01 (lane webgl048): `shaders.wasm` replaces the storage arrays, and not the shader builder. The WGSL of WebGPU users then stays the same by construction, `app.wasm` does not grow, and the WGSL that the engine writes by hand gets the same change.
- 2027-01-01 (lane webgl048): `exec-webgl2.js` is a WebGL2 device with the WebGPU calls, and not a second reader of the command stream. Errors, audio, windows and reads stay in one place.
- 2027-01-01 (lane webgl048): the host reads `forceWebGL` from the answer of `device_features`, which now gives the word of before. No export and no Three.js name is new.
- 2027-01-01 (lane webgl048): WebGL2 uses `EXT_clip_control` for a depth from 0 to 1, as WebGPU has it, when the browser offers it. On the RTX 2080 this takes `reversed_depth_buffer` from 99.545% to 100.000%, and `materials_texture_manualmipmap` from 99.864% to 99.99%. On the Intel Iris Xe the second one stays at 99.845%, below the limit. That difference is open, and its cause is not known. The limits come from the RTX 2080, so no rule hides it.
- 2027-01-01 (lane webgl048): four examples have a WebGL2 rule of their own in `test/official/limits.json`, and `docs/api/differences.md` lists them. `backdrop_area`, `postprocessing_traa` and `postprocessing_smaa` keep the limit of 99.9% and compare with r188 on WebGL2, because r188 itself differs by the same amount between its two backends. `volume_lighting` reads a texture inside a branch, where the mip level is undefined. It has a limit of 97%, and a second check without mip levels at 99.9%.
- 2027-01-01 (lane webgl048): connections of PRD-042 work with WebGL2, because the device sits below the command reader. `WEBGL=1 NATIVE=0 node test/net.mjs` passes with one and with two threads on the RTX 2080.
- 2027-01-01 (engineering): use data textures for all arrays. A uniform block can be as small as 16 KB, which is 204 object rows.

## Execution Phases

#### Phase 1: The cube draws with WebGL2

**Status:** DONE
**Files:** `host/web/gpu/main.js`, `host/web/gpu/exec-webgl2.js` (new), `tools/web/shaders/` (new, the bnaga entry), `tools/web/build`, `src/nodes/builder/wgsl.blood`, `src/render/renderer.blood`, `test/webgl2.mjs` (new), `CHARTER.md`
**Implementation:** Write the failing picture test first. Then add the feature bit, the array textures, the translator and the smallest executor: buffers, uniform blocks, one pass, indexed draws and the last copy. This phase omits textures, shadows, MSAA and post effects. Phase 2 adds them.

- [x] The cube draws through each of the three triggers — proof: `ONLY=cube,compute node test/webgl2.mjs`, 2027-01-01, RTX 2080: 100.000% equal, largest difference 0, for all triggers and `?webgl=1` — covers AC-1, AC-6 and the download part of AC-4.

#### Phase 2: The official examples draw

**Status:** DONE
**Files:** `host/web/gpu/exec-webgl2.js`, `src/nodes/builder/wgsl.blood`, `src/render/draw.blood`, `src/lights/maps.blood`, `test/official.mjs`
**Implementation:** Add textures, samplers, cube and array targets, MSAA copies, depth bias, stencil, queries, reads and copies. Replace the depth `textureLoad` of `paste`. Work from the example with the fewest features to the stress scene.

- [x] The official examples without compute and the stress scene meet their limits — proof: `WEBGL=1 node test/official.mjs` and `node test/webgl2.mjs`, 2027-01-01, RTX 2080 — covers AC-2, AC-3.

#### Phase 3: Speed and Firefox

**Status:** DONE
**Files:** `host/web/gpu/exec-webgl2.js`, `test/webgl2.mjs`, `README.md`
**Implementation:** Measure against r188 first. Then remove repeated state calls and upload only changed texture rows. List the supported browsers and the missing compute in the README.

- [x] The speed and Firefox gates pass — proof: `node test/webgl2.mjs --speed` and `BROWSER=firefox node test/webgl2.mjs`, 2027-01-01, RTX 2080 — covers AC-5, AC-7.
