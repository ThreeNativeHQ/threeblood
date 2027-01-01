# PRD-029 — KTX2 textures stay compressed on the graphics card

**Status:** DONE
**Priority:** P2 — a KTX2 texture takes four times the GPU memory that r188 needs, and the port differs from r188 here (AC-1, AC-2).
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-004, PRD-015

## Context

`KTX2Loader` decodes each Basis texture (ETC1S and UASTC) to RGBA. r188 converts it to a format that the graphics card reads: BC7, ASTC or ETC2. [The list of differences](../../api/differences.md) names this as open. `detectSupport` already reads the device features, but `basisDecodeKTX2` in `src/loaders/basis.blood` ignores them. The upload already knows the compressed formats (`src/gpu/map.blood`, `writeBlocks` in `src/textures/gpu.blood`).

[needle-tools/blood-3d-formats](https://github.com/needle-tools/blood-3d-formats) (MIT) has a finished converter in Blood, `blood_ktx2`. On 2026-12-31 commit `743b8de` was built to Wasm with our pinned Blood 0.0.23 and compared in Node. Ryzen 9 5900X, one thread, best of 7 (ours) or 15 (Needle) runs, all mip levels:

| File | Ours, RGBA | Needle, RGBA | Needle, BC7 | GPU memory |
|---|---:|---:|---:|---:|
| `coffeemat.glb`, image 0, 4096², ETC1S | 278 ms | 35 ms | 43 ms | 85.3 → 21.3 MB |
| `coffeemat.glb`, image 1, 4096², ETC1S | 266 ms | 46 ms | 56 ms | 85.3 → 21.3 MB |
| `coffeemat.glb`, image 2, 4096², ETC1S | 220 ms | 27 ms | 32 ms | 85.3 → 21.3 MB |
| `facecap.glb`, 1024², ETC1S | 10.5 ms | 2.3 ms | 5.8 ms | 5.3 → 1.3 MB |
| A wall texture, 1024², UASTC | 111 ms | 4.6 ms | 5.9 ms | 5.3 → 1.3 MB |

- The RGB values of the first level were equal in all nine files. For UASTC this needs `srgb: false`. With `srgb: true`, 120,042 bytes of the test texture differ by 1.
- Limits: the load of the machine was 11 to 17. Our time includes the copy of the file into Wasm and the `Texture`. The GPU memory is calculated from the sizes, not measured. No picture was drawn, and BC7 was not compared with r188.

### Safety of the source

The repository was created on 2026-12-31 and has one author, Felix Herbst of Needle. GitHub lists the organization as verified, and it exists since 2020. The commits are not signed.

A scan of commit `743b8de` found no binary, hidden character, submodule, install hook or `unsafe`. The packages that this PRD uses call no file, network or process function. The built `ktx2.wasm` has zero imports. The scan was a search and not a review of each line. All ten KTX2 fixtures, cut at each length (15,292 calls), gave an error and no trap.

## Solution

1. **Copy the code, pinned.** Put `ktx2`, `zstd` and `deflate` of commit `743b8de` in `vendor/blood-3d-formats/`, with `LICENSE` and the parts of `NOTICE.md` that apply. A copy keeps a new repository from changing our build.
2. **Give it no rights.** Add the packages with `caps: []`. `ktx2/write.blood` and `zstd/encode.blood` use threads, so leave them out if the compiler refuses.
3. **Choose the format as r188 does**, from `workerConfig` and the priorities of `FORMAT_OPTIONS` in `KTX2Loader.js`:

| Texture | First choice | Then | Without either |
|---|---|---|---|
| UASTC | ASTC 4x4 | BC7 | RGBA |
| ETC1S | ETC2 | BC7 | RGBA |

4. **Keep the current code where the library has no answer:** array textures, because the library does not read the layer count, ETC1S green slices, which it only decodes to RGBA, and textures with mipmaps whose level 0 width or height is not a multiple of four, because WebGPU refuses a compressed texture with such a size (a single level is padded to whole blocks and stays compressed, as r188 picks).
5. **Use the library for RGBA too**, and delete the parts of `basis.blood` that nothing calls after that.

The app changes nothing. `ktx2Loader.detectSupport(renderer)` is the same call as in r188.

Risks:

- `tools/runtime/build`, `tools/web/build`, `tools/native/build` and `tools/workspace` copy only `src` and `std`. Each needs the new packages.
- The engine project builds ThreeBlood from source, so its build has to find `vendor/` too. Check it before a release.
- `ktx2.wasm` alone is 288 KB, or 98 KB with gzip. AC-6 limits the growth.

## Non-Goals

- UASTC HDR and other HDR textures in KTX2.
- UASTC to ETC2. The library does not have it, so a device with only ETC2 gets RGBA. Write this in the differences.
- Writing KTX2 files, or converting textures while an app is built.
- The glTF, WebP, AVIF, EXR and MaterialX packages, Gaussian splats and the Needle effects of the same repository.

## Acceptance Criteria

- [x] AC-1 [local]: On a device with BC and without ASTC and ETC2, the textures of `coffeemat.glb` have the format `RGBA_BPTC_Format` and one byte for each pixel. — proof: `node test/decoders.mjs` — Evidence: 2026-12-31 on the Debian laptop, 5/5 KTX2 images with features bit 2 (BC only): format `RGBA_BPTC_Format` (36492), `UnsignedByteType`, one byte for each pixel at level 0 (16,777,216 bytes for 4096², 262,144 for 512²) and `ceil(w/4)*ceil(h/4)*16` bytes for every mip; EXIT 0.
- [x] AC-2 [local]: With ASTC, with BC, with ETC2 and with none of them, each Basis fixture gets the format, type, filters and color space of r188. The only exception is UASTC with only ETC2. — proof: `node test/decoders.mjs` — Evidence: 2026-12-31 on the Debian laptop, 45 cases (9 Basis fixtures × none, ASTC, BC, ETC2, ASTC+BC+ETC2) matched r188's format, type, min/mag filters, premultiplyAlpha, color space, mip count and per-mip width/height/transcoded bytes; UASTC with only ETC2 gives `RGBAFormat` as documented; EXIT 0.
- [x] AC-3 [local]: The compressed glTF example matches r188 within its current limit, in the browser and on Linux. — proof: `ONLY=loader_gltf_compressed node test/official.mjs` — Evidence: 2026-12-31 on the Debian laptop Intel GPU (`laptop.sh --gpu`): `loader_gltf_compressed 99.99% (49)` for all three browser frames and `native 99.99% (49)`; `1 official examples match r188 in 3 frames and natively`; EXIT 0.
- [x] AC-4 [local]: RGBA output stays byte for byte equal to r188, and array textures and odd sizes still load. — proof: `node test/decoders.mjs` — Evidence: 2026-12-31 on the Debian laptop, all 9 Basis fixtures (ETC1S and UASTC, alpha, 5×3 odd size, 16×16 mip chains) decode RGBA byte for byte equal to the r188 transcoder; the 5×3 sizes and the layered BC7 KTX2 case still load; a 10×10 UASTC file with 4 mip levels stays `RGBAFormat` with ASTC, BC and ETC2 features and matches the r188 RGBA bytes at 10×10, 5×5, 2×2 and 1×1; the Basis array path is unchanged; EXIT 0.
- [x] AC-5 [local]: The five textures of `coffeemat.glb` decode in at most one third of the current time, on Linux and in Chromium, seven alternating pairs. — proof: `bench/ktx2/run` — Evidence: 2026-12-31 on the Debian laptop (shared, load printed): Linux 490.9 → 124.8 ms (25%, load 11.8) and 450.6 → 110.5 ms (25%, load 13.2); Chromium 518.1 → 124.7 ms (24%, load 11.2) and 477.2 → 114.3 ms (24%, load 12.4); both runs EXIT 0.
- [x] AC-6 [local]: The Wasm of the cube example grows by at most 100 KB with gzip. — proof: `tools/web/build examples/cube` before and after — Evidence: 2026-12-31 on the Debian laptop, base db3535e and branch: 2,943,175 bytes raw and 891,963 bytes with `gzip -9` both times (0 growth); browser and native cube builds EXIT 0.
- [x] AC-7 [local]: Each fixture, cut at each length, gives an error or a texture, and no trap. — proof: `node test/decoders.mjs` — Evidence: 2026-12-31 on the Debian laptop, every prefix (0..len-1) and every single-byte flip of all 10 KTX2 fixtures returns a clean answer or a message, never a trap; hostile Basis headers up to 65535×255 fail without growing memory by 8 MB; EXIT 0.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Compressed Basis textures | `KTX2Loader.load` or `GLTFLoader` → `Loader.decode` → `basisDecodeKTX2` → `writeBlocks` | Replaces the RGBA result where the device has a format | AC-1, AC-2, AC-3 |
| RGBA fallback | The same path without device features | The library replaces our block decoders | AC-4, AC-5 |

## Execution Phases

#### Phase 1: One texture on the graphics card

**Status:** DONE
**Files:** vendor/blood-3d-formats/, src/package.blood, src/loaders/basis.blood, tools/runtime/build, tools/web/build, tools/native/build, tools/workspace, test/decoders.mjs, test/decoders/main.blood
**Implementation:** Add the packages without rights. Let the test set device features with `three.setDeviceFeatures`. Write the failing format test first. Then choose the format, convert, and make the `CompressedTexture` or `CompressedCubeTexture`.

- [x] Basis textures reach the graphics card in the format of r188. — proof: `node test/decoders.mjs && ONLY=loader_gltf_compressed node test/official.mjs` — 2026-12-31: 45 format cases and 5 coffeemat BC7 images pass; loader_gltf_compressed matches r188 at 99.99% in Chromium and natively; EXIT 0. — covers AC-1, AC-2, AC-3.

#### Phase 2: One decoder

**Status:** DONE
**Files:** src/loaders/basis.blood, test/decoders.mjs, bench/ktx2/, api/r188/checked/004b.txt
**Implementation:** Use the library for RGBA. Delete the block code that only the old path used. Update the difference of `KTX2Loader.parse`. Measure time and size.

- [x] The fallback is equal to r188, faster, and within the size limit. — proof: `node test/decoders.mjs && bench/ktx2/run` — 2026-12-31: RGBA is byte-equal to r188, cuts clean, decode is 24–25% of the old time and cube wasm growth is 0 bytes; EXIT 0. — covers AC-4, AC-5, AC-6, AC-7.

## Decisions

- Coordinator check before the merge, 2026-12-31: `node test/decoders.mjs`, `test/gltf.mjs`, `test/textures.mjs`, `test/boundary.mjs`, `test/game.mjs`, `test/crowd-animation.mjs` and `test/engine.mjs` exit 0 on the Debian laptop. `ONLY=loader_gltf_compressed node test/official.mjs` exits 0 on the NVIDIA card: 99.92% in the browser and on Linux.
- All build scripts take the packages with `vendor/**`, also `bench/frame-cost/run`, `test/game.mjs` and `test/crowd-animation/build`. The web and native builds ship `LICENSE-blood-3d-formats`.

- Vendor pin: `vendor/blood-3d-formats/` holds the `ktx2`, `zstd` and `deflate` packages of commit `743b8de1b84009b2f185819ad72fe412a41a4245` (MIT, `LICENSE`), without `cabi/`, the writers (`ktx2/write.blood`, `zstd/encode.blood`) and their tests. `ktx2/package.blood` and `zstd/package.blood` added `caps: []` and lost `test_caps`; their deps got `caps: []`. `vendor/blood-3d-formats/README.md` records the commit and each edit. The upstream `NOTICE.md` has no entry for these packages.
- Format choice follows r188 `FORMAT_OPTIONS` and `getTranscoderFormat`. Formats `blood_ktx2` cannot write (BC1, BC3, ETC1, PVRTC and ETC2 from UASTC) are skipped as if the device lacked them. Remaining differences from r188, recorded in `api/r188/checked/004b.txt`: UASTC on ETC2-only devices, ETC1S green slices and Basis array textures stay RGBA32.
- Mipmapped textures whose level 0 width or height is not a multiple of four stay RGBA32 even when the device has compressed formats (coordinator decision, review round 1): WebGPU refuses `createTexture` for a compressed format with such a size, so r188's texture would stop drawing, while before this PRD it was RGBA and drew. A single level keeps r188's compressed format and padded size (5×3 fixtures get BC7/ASTC/ETC2 per AC-2). RGBA output crops each level to the original size. All other cases follow r188.
- BC7 uses `srgb = false`: compared with the r188 BC7 transcoder on every fixture it differed in fewer bytes for every UASTC fixture (e.g. `compressed_upload.ktx2` 1512 vs 1572 of 5488 bytes, `uastc_alpha8.ktx2` 2 vs 11 of 64); ETC1S ignores `srgb` and `alpha = hasAlpha` matched r188 exactly on `etc1s_alpha53.ktx2`. RGBA uses `srgb = false` too, as measured before.
- Nothing in `basis.blood` became uncalled after the library took single-layer RGBA: array textures and the ratio guard still reach every block decoder, function and table (each of the 26 functions and 21 constants/tables is still referenced), so no deletion was possible without dropping arrays. The ratio guard (output at most 4096 bytes per input byte) sends extreme files to the incremental block decoders, so hostile headers fail without allocating their full pixel buffers.
- `basisDecodeLevels` transcodes level 0 alone so its image takes the buffer without a copy, and the rest in one call (ETC1S codebook read at most twice).
- Engine project `/home/joao/projects/menstrual-blood` (read only): `tools/workspace` must copy `$three/vendor` into `$work/vendor` and add the three vendor packages to its workspace members; `tools/package` must copy `$three/vendor` into `$stage/.tools/threeblood/` and copy `$three/vendor/blood-3d-formats/LICENSE` into `$stage/licenses/`; `tools/threeblood.version` must point at a ThreeBlood tag that has `vendor/` after merge. No change is needed in `tools/lower/build`, `tools/web/build`, `tools/native/build`, `tools/runtime/build` or `tools/libraries`, which use `tools/workspace`.
