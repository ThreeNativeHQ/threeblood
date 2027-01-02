# PRD-066 — Model files that open in Three.js also open here

**Status:** NOT STARTED
**Release:** [v1.10.0](../../releases/v1.10.0.md)
**Priority:** P1 — valid models fail to load, one damaged file stops the app, and some animations give a wrong pose (AC-1 to AC-6).
**Complexity:** 2 (HIGH)
**Risk override:** the path rule is a security boundary. A model must not read files outside `assets/`.
**Owner:** ThreeBlood engineering
**Depends on:** None

## Context

`GLTFLoader` has all names and extensions of r188, and `node test/gltf.mjs` passes ([PRD-004](../done/PRD-004-content.md)). On 2027-01-02, small files went through r188 in Node and through Blood in Wasm. Nine cases differ, and no test covers them:

| # | Case | r188 | Blood | Place |
|---|---|---|---|---|
| 1 | Cubic animation of two morph targets, at 0.5 s | weights `0.4875 0.45` | `0 0` | `gltf.blood`, `createCubicSplineTrack` |
| 2 | Cubic rotation, at 2 s, first matrix value | `0.3589` | `0.4413` | the same track, as a Bezier track |
| 3 | Bounding box of a mesh with morph targets | min `-5 -2 0` | min `0 0 0` | `gltf.blood`, `computeBounds` |
| 4 | `EXT_texture_webp` with a source that does not exist | an error | the app stops (trap) | `gltf.blood`, `loadTextureIndex` |
| 5 | Texture address `My%20Tex.png` or `../tex.png` | loads | refused | `validate.blood`, `plainPath` |
| 6 | A buffer of 65 MiB | loads | refused | `validate.blood`, `MAX_ACCESSOR_BYTES` |
| 7 | A channel of `KHR_animation_pointer` | skips the channel | refuses the model | `validate.blood` |
| 8 | An animated node outside all scenes | loads | refuses the model | `validate.blood` |
| 9 | One damaged KTX2 picture | loads without it | refuses the model | `gltf.blood`, `basisTexture` |

Causes from reading the code, to confirm with the red tests:

- **1:** the accessor of weights is `SCALAR`, so the track takes one value for each key, not one for each target. r188 takes `values / times / 3`.
- **2:** r188 normalizes the quaternion after the spline. The Bezier interpolant does not.
- **3:** r188 grows both sides of the box (`expandByVector`). Blood grows only the maximum, so culling can hide a visible mesh.
- **5:** three places have the same character rule: `plainPath` in `src/loaders/manager.blood`, `safePath` in `host/blood/assets.blood`, and the browser host puts the address into `fetch` unchanged.

## Solution

1. **Write each red test first**, in `test/gltf.mjs`, against r188. Cases 1 and 2 use keys with unequal times and two morph targets.
2. **Animation:** take the number of values from the data, and normalize a cubic quaternion as r188 does. Other Bezier tracks keep their result.
3. **Bounds:** subtract the displacement from the minimum too.
4. **Broken references:** check the source of WebP and AVIF textures before use, and give an error. A picture that does not decode gives a material without that texture, as r188 does, and a console error.
5. **Addresses:** the loader decodes `%XX` one time, joins the address with the folder of the model, and resolves `..`. Then it checks the result. An address that leaves `assets/` is still refused. Names can have spaces and letters of other languages. `\`, `:`, `?`, `#` and control characters stay refused. The browser host encodes the name again for `fetch`, and the native host gets the same rule.
6. **Size:** a buffer has the limit of its real bytes. The 64 MiB limit stays for an accessor without a buffer view, because a small file can ask for any size there.
7. **Skipped channels:** ignore a channel without a target node, and accept a node outside the scenes.

Risks:

- The order in step 5 matters. A check before the decode lets `%2e%2e/` leave the folder, so AC-5 tests that form.
- Two existing tests in `test/assets.mjs` expect a refusal of `../secret.png` and of an `https` buffer. Both must stay green.

## Non-Goals

- Models and pictures from `https://` addresses. `GLTFLoader.load` refuses them, and the native host has no file download. The difference goes into the list (AC-7).
- Playing `KHR_animation_pointer`. r188 does not play it in `GLTFLoader` either.
- Files with NaN values or with an index outside the vertices. Blood refuses them on purpose.
- `GLTFLoader.parse` with a `.bin` file of its own.

## Acceptance Criteria

- [ ] AC-1 [local]: A cubic clip with two morph targets and a rotation gives the weights and matrices of r188 within 1e-5, at four times. — proof: `node test/gltf.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The bounding box and sphere of a mesh with morph targets are equal to r188. — proof: `node test/gltf.mjs` — Evidence: pending.
- [ ] AC-3 [local]: A WebP or AVIF source that does not exist gives an error and no trap. — proof: `node test/gltf.mjs` — Evidence: pending.
- [ ] AC-4 [local]: These files load as in r188: a 65 MiB buffer, a `KHR_animation_pointer` channel, an animated node outside the scenes, and a damaged KTX2 picture. — proof: `node test/gltf.mjs` — Evidence: pending.
- [ ] AC-5 [local]: A model in `assets/models/` shows its pictures `My%20Tex.png` and `../tex.png`, in the browser and in the native Linux host. `../../x.png` and `%2e%2e/%2e%2e/x.png` are refused in both. — proof: `node test/gltf.mjs` — Evidence: pending.
- [ ] AC-6 [local]: Loading and skinning keep their results, and the stress scene is not slower than `main` in three alternating pairs. — proof: `node test/assets.mjs && node test/animation.mjs && node test/textures.mjs`, and the stress gate — Evidence: pending.
- [ ] AC-7 [local]: The list of differences names the address rule and the refused files. — proof: `node tools/api-status.mjs --check` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Cubic clips | `GLTFLoader` → `AnimationMixer` | Repairs the track | AC-1 |
| Morph bounds | `GLTFLoader` → culling in `WebGPURenderer.render` | Repairs the box | AC-2 |
| Addresses | `GLTFLoader.load` → `requestFile` → browser `fetch` or native `readAsset` | One rule replaces the three | AC-5 |
| Checks of a file | `parseDocument` → `validateDocument` | Accepts what r188 accepts | AC-3, AC-4 |

## Decisions

- 2027-01-02 (João): one PRD for all nine cases.

## Execution Phases

#### Phase 1: No wrong pose, no crash

**Status:** NOT STARTED
**Files:** src/loaders/gltf.blood, src/math/interpolant.blood or src/animation/clip.blood, test/gltf.mjs, test/gltf/main.blood
**Implementation:** Cases 1 to 4. Red tests first.

- [ ] Morph animation, rotation, bounds and broken references match r188. — proof: `node test/gltf.mjs` — covers AC-1, AC-2, AC-3.

#### Phase 2: Valid models load

**Status:** NOT STARTED
**Files:** src/loaders/validate.blood, src/loaders/gltf.blood, test/gltf.mjs
**Implementation:** Cases 6 to 9.

- [ ] The four files of AC-4 load. — proof: `node test/gltf.mjs` — covers AC-4.

#### Phase 3: Names with spaces and parent folders

**Status:** NOT STARTED
**Files:** src/loaders/manager.blood, src/loaders/validate.blood, src/loaders/image.blood, host/blood/assets.blood, host/blood/assets_tests.blood, host/web/assets/index.js, api/r188/checked/004a.txt, docs/api/differences.md
**Implementation:** Case 5, then the regression and speed checks.

- [ ] Pictures with these names show in both hosts, and nothing outside `assets/` loads. — proof: `node test/gltf.mjs && node test/assets.mjs` — covers AC-5, AC-6, AC-7.

## References

- [GLTFLoader.js of r188](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/loaders/GLTFLoader.js) (MIT)
- [glTF 2.0: URIs](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#uris)
