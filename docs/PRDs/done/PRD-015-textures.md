# PRD-015 — Textures, samplers and image loading

**Status:** DONE
**Priority:** P1 — 63 of the 254 WebGPU examples load a texture.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-012
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-015.md)

## Context

The public API has no texture. The first GLB loader decodes one PNG for tests only.

## Solution

Textures are `Copy` handles on `std.web.root(3)`. Uploads go through the executor of PRD-012.

- `TextureLoader.load(url)` returns a texture at once, as r188 does. The picture arrives later through the `assets` host module, and the version goes up. Do not store a capturing closure: Blood cannot do that. Prove the `onLoad` shape with a compiler probe first and record it.
- The browser host decodes with `createImageBitmap`. The native host decodes PNG, JPEG and WebP in Rust and gives the same bytes, color space and flip.
- Build mipmaps on the GPU with one Blood shader. Cache samplers by their state.
- Reuse the path rules and the request generations of `src/loaders/manager.blood`.

**Files this lane owns:** `src/textures/`, `src/loaders/manager.blood`, `src/loaders/image.blood`, `src/loaders/texture.blood`, `src/loaders/file.blood`, `host/web/assets/`, `host/native/src/assets.rs`, `test/textures.mjs`, `test/textures/`

## Non-Goals

- Compressed KTX2 files (PRD-004) and HDR files (PRD-022).

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 015` — Evidence: prints `PRD-015 is complete`; `test/textures/check.mjs` compares the values with r188 and `api/r188/checked/015.txt` lists the members or their reasons.
- [x] AC-2 [local] A textured quad gives the r188 pixels for each wrap mode, filter, color space, `flipY`, anisotropy, offset, repeat and rotation. — proof: `node test/textures.mjs` — Evidence: 27 compared cases (including explicit mips), 0 differing pixels against r188 for every case; a translucent PNG is checked between the hosts.
- [x] AC-3 [local] The native host gives the same pixels as the browser. — proof: `node test/textures.mjs` — Evidence: every one of the 28 cases has `within >= 0.999` between the native capture and the browser capture, including the translucent PNG with alpha 0.
- [x] AC-4 [local] `DataTexture`, `CanvasTexture` data, `CubeTexture`, 3D and array textures sample the same values as r188. — proof: `node test/textures.mjs` — Evidence: cases 16 to 24 cover data, mipmapped data, canvas, cube, 3D and array textures; all match r188 with 0 differing pixels.
- [x] AC-5 [local] A late, failed or superseded load cannot change a disposed texture, and an unchanged texture uploads zero bytes. — proof: `node test/textures.mjs` — Evidence: cases 30 to 32 equal the blank default texture in both hosts, and every second frame of a case writes 0 texture bytes.

## Integration Ledger

Material-map rendering (`MeshBasicMaterial.map` and the node materials) is deferred to PRD-018; this PRD renders through the direct `Texture.view()`/`Texture.sampler()` bindings of the executor.

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Textures | `TextureLoader.load` → asset request command 65 in the version 4 frame → `processAssets()` in `WebGPURenderer.render` | New | AC-2, standard-host onLoad test |
| Textures | `Texture.view()` and `Texture.sampler()` → bind group in the test app and executor | New | AC-2 |

## Execution Phases

#### Phase 1: Texture objects

**Status:** DONE
**Implementation:** Texture classes, `Source`, samplers, uploads, mipmaps.

- [x] Data textures match r188 — proof: `node test/textures.mjs` — covers AC-2, AC-4.

#### Phase 2: Loading

**Status:** DONE
**Implementation:** `Loader`, `LoadingManager`, `FileLoader`, `ImageLoader`, `ImageBitmapLoader`, `TextureLoader`, `CubeTextureLoader`, `Cache`.

- [x] Loaded images match r188 in both hosts — proof: `node test/textures.mjs` — covers AC-1, AC-3, AC-5.

## Decisions

- 2026-12-28 (coordinator): `Texture.dispose()` frees the GPU copy only, as in r188. The image and the mipmaps stay, and the next use uploads them again. Blood has no garbage collector, so `Texture.disposeSource()` is a Blood extra that also lets go of the pixels. A load that is on the way when the app calls `dispose()` stays cancelled (AC-5), which r188 does not do.
- **Compiler probe for `onLoad`.** Blood 0.0.23 rejects a stored closure that captures anything ("unsupported closure: a closure or function can be stored or returned only as a `fn(T) -> R`, and only if it captures nothing"), so a loader cannot keep a JS-style closure per request. The API takes `Option<fn(Texture) -> ()>` / `Option<fn(str) -> ()>` callbacks that capture nothing, and the probe with `fn done(t: three.Texture)` compiles. State that a callback needs travels through the loader request or global store the app owns.
- **LoadingManager on `std.web.root(9)`.** Root 8 is the buffer attribute store of another lane; the loading manager keeps its table on root 9. Textures stay on root 3 as the PRD says.
- **Assets protocol.** A loader queues a request block (command 65) with a ticket; the hosts answer with chunked input records 32 to 35 (image, image error, file, file error) before the next frame. `processAssets()` walks the records each frame and `WebGPURenderer.render` calls it, so a standard renderer app receives its loads after PRD-003's version 4 frames carry the request. The ticket holds the loader kind, request generation and destination texture, so a dispose or a second load ignores a late answer. Disposing a texture invalidates its generation before any queued reply can reach it. The worker packet readers copy command 65's request block like other frame bytes.
- **Fetch options and `abort()`.** A request block also has the fetch options of its loader as JSON: headers, credentials, priority and cache. The browser gives them to `fetch`. The native host reads files, so it ignores them. A stop request ends the fetch of `FileLoader` and `ImageBitmapLoader`, and an answer that is already on the way counts as aborted.
- **Straight RGBA decode in the browser.** `createImageBitmap` runs with `premultiplyAlpha: 'none'` and `colorSpaceConversion: 'none'`, then `copyExternalImageToTexture` into `rgba8unorm` with `premultipliedAlpha: false`, `copyTextureToBuffer` and `mapAsync`. This keeps straight RGB values at alpha 0 that an OffscreenCanvas 2D read would premultiply away.
- **Frame-owned upload storage.** Upload bytes that the app stages (flipped or padded rows) and direct image bytes live in frame-owned storage until the next frame starts, after the host has executed the current frame. Disposing or re-uploading a texture in the same frame cannot free bytes the host still reads.
- **Explicit image ownership.** Blood has no destructors. Texture sources and live textures are counted; a loader-made image's pixels are freed when its last source is disposed. An image the app made or got from `ImageLoader`/`ImageBitmapLoader` lives until `image.dispose()` (a Blood extra). A 60-round load/dispose plateau test checks that loader pixels are reused rather than accumulated.
- **`texture.source` holds the source.** An app can read `texture.source`, dispose the texture and give the source to another texture, as in r188. So the first read gives the app a hold on the source, and `source.dispose()` (a Blood extra) ends it. An app that never reads `source` has nothing to dispose. The engine reads the source without a hold.
- **Constructor images.** The pixels that `DataTexture`, `Data3DTexture`, `DataArrayTexture` and the other sized constructors make go with the last source. A disposed texture keeps its settings (about 650 bytes), because r188 lets the app read them.
- **Cube mipmaps.** `texture.mipmaps` of a cube holds the levels from 1 on, as in r188. The base faces always go to level 0.
- **Two nearest filters.** With `NearestFilter` for both filters r188 reads only level 0, so the shared sampler stops at level 0. The node lanes (PRD-018, PRD-021) use `textureLoad` when a shader asks such a texture for an explicit level.
- **Flip and premultiply.** `flipY` and `premultiplyAlpha` apply to each level, also to explicit mipmaps and cube faces. A flipped data texture with explicit mipmaps flips only level 0, once for each level, because r188 does that.
- **Bytes on the way to the host.** Uploads and load requests from before the first frame stay until that frame ends. Later ones go when the next frame starts.
- **Cube slot ownership.** A cube group is released only when the calling texture and load generation match the slot's owner, so a late reply or a second cube cannot clear a reused slot.
- **InstancedMesh morph texture slots.** PRD-003's renderer stores sphere data in words 15 to 19 of the instanced mesh part, so `morphTexture` and `previousMorphTexture` occupy words 20 to 23.
- **Standard `WebGPURenderer` onLoad proof.** `test/textures/standard` loads a translucent texture in `start`; its `onLoad` marks the texture and the next frame turns the clear color green. `node test/textures.mjs` checks the green pixel in both the browser host and the native capture.
- **`copy` and `clone` are reserved method names** in Blood 0.0.23; the public API uses `copyFrom` and `cloneOf`. The check list marks `Texture.copy` and `Texture.clone` as `differs` with this reason.
- **`Object3D.toJSON`, `InstancedMesh.morphTexture` and `InstancedMesh.previousMorphTexture`** were moved to this PRD by `tools/api-status.mjs` because `Object3D.toJSON` serialises textures. `Object3D.toJSON` serialises plain objects and their children like r188; geometry, material, animation, skeleton and instance buffer JSON wait for their own PRDs and are listed as `differs`. The morph textures are `Option<Texture>` slots on the instanced mesh part.
- **`tools/api-status.mjs`** keeps classes that share a file with a function in the class kind (so members of `MaterialNode`, `ClippingNode` and similar stay visible). No other tool change.
- **No `Cache.size()`.** r188 exposes no such method; only `Cache.enabled`, `Cache.files`, `Cache.add`, `Cache.get`, `Cache.remove`, `Cache.clear` are present.
- **Not in the work list, added because the check app needs them:** `Texture.toJSON`/`TextureSource.toJSON` plus `Object3D.toJSON` cover JSON; `VideoTexture`, `VideoFrameTexture` and `HTMLTexture` are present as class shells like r188's constructors.
- **Cached files.** `FileLoader` gives a file of the cache to `onLoad` in the next `processAssets()` call, then ends the item of its manager, and calls no `onProgress`. r188 does this in a later task.
- **Members with another owner.** `Renderer.copyFramebufferToTexture` goes to PRD-020, because it needs the targets of a frame. `Renderer.hasFeature` goes to PRD-004: `KTX2Loader` is its user, and the hosts must send the device features. The storage textures go to PRD-021 with the nodes that write them. `tools/api-status.mjs` keeps them open in the lists of those PRDs.
