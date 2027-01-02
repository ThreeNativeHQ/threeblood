# PRD-066 — Model files that open in Three.js also open here

**Closed:** 2027-01-02 at `838980c3`, PR #50, archived to `done/`.

**Status:** DONE — 2027-01-02. Every phase and acceptance box verified.
**Release:** [v1.9.1](../../releases/done/v1.9.1.md)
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

Blood accepts what r188 accepts, and a broken reference is an error, not a trap. The steps for each case are in [How to do it](#how-to-do-it).

Risks:

- The order of the address steps matters. A check before the decode lets `%2e%2e/` leave the folder, so AC-5 tests that form.
- `test/assets.mjs` and `probeLoadPaths` in `test/gltf.mjs` expect that a direct `load` refuses `../x.glb`, `a/../x.glb`, `a%2fb.glb` and `https://` addresses. They stay green, because only the addresses inside a model get the new rule.

## How to do it

Names, not line numbers, because the lines move. The behavior to copy is in `node_modules/three/examples/jsm/loaders/GLTFLoader.js`.

### Case 1: morph weights (`src/loaders/gltf.blood`)

`createAnimationTracks` gives `components` to `createCubicSplineTrack`. For `weights` it is 1, because the accessor is `SCALAR`, but each key has one value for each morph target.

1. In `createCubicSplineTrack`, remove the parameter `components`. Use `let size = raw.len() / (times.len() * 3)`, as r188 does with `getValueSize() / 3`.
2. Integer division keeps each read inside `raw`. Give `.InvalidGLB` from `loadAnimationIndex` when `times` is empty or `size` is 0, because `newTrackData` asserts on empty times.
3. `LINEAR` and `STEP` need no change. Their tracks get all values, and the track divides by the number of keys.

### Case 2: cubic rotation (`src/animation/clip.blood`, `src/animation/sample.blood`, `src/math/interpolant.blood`)

r188 normalizes only the quaternion spline of glTF, and not at the first and last key. A plain Bezier track of r188 is not normalized, so do not normalize all of them.

1. Add `unit: bool = false` to `TrackData`. Copy it in `KeyframeTrack.duplicate`, because r188 `clone()` copies `createInterpolant`.
2. Set it in `createCubicSplineTrack` when `kind == 2`, through a small function in `clip.blood` that is not public.
3. **The mixer** uses `sampleActionTrackRaw`. In `actionTrackFill`, store 2 in `C_HAS_TAN` when `unit` is true and the value size is 4. In the branch `interp == 2303`, divide the four values at `dst` by their length after the loop when that word is 2. Skip a length of 0. The hot record does not change, so other tracks cost nothing.
4. **`createInterpolant`** uses `interpolantInterpolate`. Give `Interpolant` a private `unit` field, set it in `trackInterpolant`, and do the same division after the Bezier loop.

### Case 3: morph bounds (`src/loaders/gltf.blood`)

Done in the branch: `computeBounds` also calls `boxMin.sub(maxDisplacement)`. The sphere comes from the same box.

### Case 4: WebP and AVIF source (`src/loaders/gltf.blood`)

`loadTextureIndex` reads `doc.images[source].uri` before a check, one time for WebP and one time for AVIF. Add `if source >= doc.images.len() { fail .Bounds }` before each. `loadTextureImageIndex` already checks the KTX2 source.

### Case 5: addresses of files in a model

1. Add one function beside `plainPath` in `src/loaders/manager.blood`: `modelFile(folder, uri) -> Option<str>`.
   1. Decode each `%XX` one time. Refuse a bad code, and a code that gives `/`, `\`, `%` or a control character.
   2. Join with `LoaderUtils.resolveURL`.
   3. Remove each `name/..` pair. Return `.None` when a `..` is left or the result starts with `/`.
   4. Check the result with `validAssetPath` and `plainPath`.
2. Widen `plainPath`, and `safePath` in `host/blood/assets.blood`, by the same characters: space, `+ , @ ~ ! & ' =` and each byte from 128. Both still refuse `\ : ? # %` and control characters.
3. Call `modelFile` where the address is used: `modelArrived` for buffers and KTX2 files, and `loadImageSourceIndex` for other pictures. Keep the original `uri` as the key of `files`.
4. `validateDocument` has no folder, so remove its two address checks. `parseDocument` has `path`: check all `uri` values there with `modelFile`, before any scene resource exists.
5. In `host/web/assets/index.js`, `get` uses `url.split('/').map(encodeURIComponent).join('/')`. The bytes of the address are UTF-8 on both sides already.
6. In `host/blood/assets_tests.blood`, `a b.png` and `é.png` become accepted. Keep `a%20.png`, `../a.png` and `a/../b.png` refused, because the app side resolves them first. Run with `NATIVE_TEST=1 tools/native/build <app> <out>`.
7. Use `test/avif.mjs picture` as the pattern for AC-5. It builds one app for both hosts and compares the pictures. Put the model in `assets/models/`, one picture beside it and one in `assets/`.

### Case 6: large buffers (`src/loaders/validate.blood`)

1. Remove `if declared > MAX_ACCESSOR_BYTES`. `bytes.len() < declared` is the real limit.
2. In `checkAccessor`, apply the byte limit only when `a.bufferView is .None`. With a view, the span check limits it. Keep `MAX_COUNT` in all cases, because it prevents an overflow.
3. Keep the limit in `decodeMeshoptViews`. A small packed file can ask for a large result there.

### Cases 7 and 8: animation targets (`src/loaders/validate.blood`)

1. Check `path` only when `ch.target.node` has a value. `loadAnimationIndex` already skips a channel without a node.
2. Remove the `inScene` list and its check. A node outside the scenes gets a track, and the mixer does not find the node, as in r188.

### Case 9: damaged or missing KTX2 picture (`src/loaders/gltf.blood`)

In r188, `loadTextureImage` returns `null` after a failed picture, and `assignTexture` leaves the map out. A missing `KTX2Loader` still fails the model when the extension is required.

1. Let only a failed decode in `basisTexture` and a missing KTX2 file take this path. Add `Picture { message }` to `AssetError` for them, with its text in `assetErrorText`.
2. In `GLTFParser.assignTexture`, turn `.Picture` into `.None` and call `manager.itemError` with the name of the picture. Other errors go on as now.
3. Cache the failure for each texture, so that five maps with one damaged file decode it one time.
4. A separate `.ktx2` file that does not arrive calls `modelFailed` through `failRequest` and the host answer (`src/loaders/image.blood`, two places). For a part whose name ends in `.ktx2`, count the part as arrived without bytes. A missing `.bin` still fails the model.

## Non-Goals

- Models and pictures from `https://` addresses. `GLTFLoader.load` refuses them, and the native host has no file download. The difference goes into the list (AC-7).
- Playing `KHR_animation_pointer`. r188 does not play it in `GLTFLoader` either.
- Files with NaN values or with an index outside the vertices. Blood refuses them on purpose.
- `GLTFLoader.parse` with a `.bin` file of its own.

## Acceptance Criteria

- [x] AC-1 [local]: A cubic clip with two morph targets and a rotation gives the weights and matrices of r188 within 1e-5, at four times. — proof: `node test/gltf.mjs` — Evidence: 2027-01-02 exit 0, "ok morph fixture: bounds and 4 cubic poses" (0, 0.5, 1.3, 2 s compared with r188).
- [x] AC-2 [local]: The bounding box and sphere of a mesh with morph targets are equal to r188. — proof: `node test/gltf.mjs` — Evidence: 2027-01-02 exit 0, the morph fixture dump matches r188 boundingBox and boundingSphere.
- [x] AC-3 [local]: A WebP or AVIF source that does not exist gives an error and no trap. — proof: `node test/gltf.mjs` — Evidence: 2027-01-02 exit 0, "ok EXT_texture_webp: a missing picture is an error" and "ok EXT_texture_avif: a missing picture is an error".
- [x] AC-4 [local]: These files load as in r188: a 65 MiB buffer, a `KHR_animation_pointer` channel, an animated node outside the scenes, and a damaged KTX2 picture. — proof: `node test/gltf.mjs` — Evidence: 2027-01-02 exit 0, "ok 65 MiB buffer", "ok KHR_animation_pointer channel", "ok animated node outside the scenes", "ok damaged KTX2 picture", "ok missing KTX2 file" and "ok aborted KTX2 model load" (review repair: an aborted model whose only KTX2 file is pending fails with AbortError and gives no model).
- [x] AC-5 [local]: A model in `assets/models/` shows its pictures `My%20Tex.png` and `../tex.png`, in the browser and in the native Linux host. `../../x.png` and `%2e%2e/%2e%2e/x.png` are refused in both. — proof: `node test/gltf.mjs picture` — Evidence: 2027-01-02 exit 0 under `tools/hidden-display`: "native Linux host shows the pictures, both accents and the refused escapes"; "native against Chromium: within 1, differing 0, worst 0"; "Chromium shows the pictures, both accents and the refused escapes" (`é.png` loads as plain text and as `%C3%A9`; the native host reads request addresses as UTF-8 and refuses invalid bytes). `node test/gltf.mjs` exit 0 ("model file addresses passed") and `NATIVE_TEST=1 tools/native/build test/gltf-pictures/app <out>` ran 33 host tests, 0 failed.
- [x] AC-6 [local]: Loading and skinning keep their results, and the stress scene is not slower than `main` in three alternating pairs. — proof: `node test/assets.mjs && node test/animation.mjs && node test/textures.mjs`, and the stress gate — Evidence: 2027-01-02, all three exit 0 ("Asset bounds, path restrictions, fetch errors and stale completions passed", "1049 seeded action steps matched r188", textures pass in browser and native). Stress: build of `95ad6324` against a build of `main` `0db2b2a1`, `python3 tools/stress-gate.py measure threeblood-native --run 1..3`, alternating branch and main, all six rows `"void": null`, RTX 2080, load 1.7 to 11.9. Frame p50 ms (branch / main): 0.684 / 0.701, 0.705 / 0.691, 0.689 / 0.691; median 0.689 vs 0.691 (0.3% faster). CPU p50 median 0.550 vs 0.550 ms; GPU p50 median 0.638 vs 0.644 ms. Same scene picture: far 100.00%, people 99.66%, close 100.00%, close 15 s later 100.00%. After the review repairs (load-time host and abort paths only), `node test/gltf.mjs`, `node test/gltf.mjs picture`, `node test/assets.mjs`, `node test/textures.mjs` and the host tests ran again through the coordinator's `desk.sh`: all exit 0, host tests 33 passed and 0 failed.
- [x] AC-7 [local]: The list of differences names the address rule and the refused files. — proof: `node tools/api-status.mjs --check` — Evidence: 2027-01-02 exit 0; `docs/api/differences.md` `GLTFLoader.parseAsync` row: "A model reads files only inside assets/ (no https:// or other scheme): each %XX is decoded before the check and a name/.. pair is removed; My%20Tex.png and ../tex.png load, ../../x.png and %2e%2e/%2e%2e/x.png are refused".

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Cubic clips | `GLTFLoader` → `AnimationMixer` | Repairs the track | AC-1 |
| Morph bounds | `GLTFLoader` → culling in `WebGPURenderer.render` | Repairs the box | AC-2 |
| Addresses | `GLTFLoader.load` → `requestFile` → browser `fetch` or native `readAsset` | One rule replaces the three | AC-5 |
| Checks of a file | `parseDocument` → `validateDocument` | Accepts what r188 accepts | AC-3, AC-4 |

## Decisions

- 2027-01-02 (João): one PRD for all nine cases. Another agent does the work from this file.
- 2027-01-02 (João asked): `GLTFLoader` stays in this package and does not get its own repository. It uses private parts of the engine, and r188 ships it in the same package.

## Execution Phases

#### Phase 1: No wrong pose, no crash

**Status:** DONE
**Done in the branch:** cases 1, 2 and 4 repaired. `node test/gltf.mjs` on 2027-01-02: exit 0; the bounds of the 12 models match r188, the morph fixture matches bounds and its 4 cubic poses, and a missing WebP or AVIF picture is an error in both engines.
**Files:** src/loaders/gltf.blood, src/animation/sample.blood, src/math/interpolant.blood, src/animation/clip.blood, test/gltf.mjs, test/gltf/main.blood
**Implementation:** Cases 1, 2 and 4.

- [x] Morph animation, rotation, bounds and broken references match r188. — proof: `node test/gltf.mjs` — covers AC-1, AC-2, AC-3. Evidence 2027-01-02: exit 0, "ok morph fixture: bounds and 4 cubic poses" and "ok EXT_texture_webp/EXT_texture_avif: a missing picture is an error".

#### Phase 2: Valid models load

**Status:** DONE
**Done in the branch:** cases 6 to 9 repaired. `node test/gltf.mjs` on 2027-01-02: exit 0 after the four new dumps match r188 (65 MiB buffer, KHR_animation_pointer channel, animated node outside the scenes, damaged KTX2 picture), and a missing KTX2 file leaves its map out too.
**Files:** src/loaders/validate.blood, src/loaders/gltf.blood, src/loaders/image.blood, test/gltf.mjs
**Implementation:** Cases 6 to 9. Red tests first, with `makeMorphGlb` and `withTexture` of `test/gltf.mjs`.

- [x] The four files of AC-4 load. — proof: `node test/gltf.mjs` — covers AC-4. Evidence 2027-01-02: exit 0, "ok 65 MiB buffer", "ok KHR_animation_pointer channel", "ok animated node outside the scenes", "ok damaged KTX2 picture", "ok missing KTX2 file".

#### Phase 3: Names with spaces and parent folders

**Status:** DONE
**Done in the branch:** case 5 repaired. `node test/gltf.mjs` exits 0 ("model file addresses passed"), `node test/assets.mjs` exits 0, the picture test `node test/gltf.mjs picture` shows both pictures, `é.png` as plain text and as `%C3%A9`, and refuses both escapes in the native Linux host and Chromium, and the stress scene matches `main` in three alternating pairs. Review repairs: the native host reads request addresses as UTF-8 and refuses invalid bytes (red picture test: `é.png plain text shows 0 0 0 255`), and an aborted KTX2 part fails the model instead of finishing it without the picture (red test: `an aborted model load gave a model`).
**Files:** src/loaders/manager.blood, src/loaders/validate.blood, src/loaders/gltf.blood, src/loaders/image.blood, host/blood/assets.blood, host/blood/assets_tests.blood, host/web/assets/index.js, api/r188/checked/004a.txt, docs/api/differences.md, test/gltf.mjs, test/gltf/main.blood, test/gltf/package.blood, test/gltf-picture.mjs, test/gltf-pictures/, test/reference/browser.mjs
**Implementation:** Case 5, then the regression and speed checks.

- [x] Pictures with these names show in both hosts, and nothing outside `assets/` loads. — proof: `node test/gltf.mjs && node test/assets.mjs && node test/gltf.mjs picture`, `NATIVE_TEST=1 tools/native/build test/gltf-pictures/app <out>`, `node tools/api-status.mjs --check` — covers AC-5, AC-6, AC-7. Evidence 2027-01-02: those commands exit 0 through the coordinator's `desk.sh` after the review repairs; picture test under `tools/hidden-display` reports within 1, differing 0, worst 0; the native host Blood tests ran 33, 0 failed; `node test/textures.mjs` exit 0; the stress pairs and the regression tests are under AC-6.

## References

- [GLTFLoader.js of r188](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/loaders/GLTFLoader.js) (MIT)
- [glTF 2.0: URIs](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#uris)
