# PRD-029 — KTX2 textures stay compressed on the graphics card

**Status:** NOT STARTED
**Priority:** P2 — a KTX2 texture takes four times the GPU memory that r188 needs, and the port differs from r188 here (AC-1, AC-2).
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-004, PRD-015

## Context

`KTX2Loader` decodes each Basis texture (ETC1S and UASTC) to RGBA. r188 converts it to a format that the graphics card reads: BC7, ASTC or ETC2. [The list of differences](../api/differences.md) names this as open. `detectSupport` already reads the device features, but `basisDecodeKTX2` in `src/loaders/basis.blood` ignores them. The upload already knows the compressed formats (`src/gpu/map.blood`, `writeBlocks` in `src/textures/gpu.blood`).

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

4. **Keep the current code where the library has no answer:** array textures, because the library does not read the layer count, and sizes that are not a multiple of four, because WebGPU refuses them in a compressed format.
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

- [ ] AC-1 [local]: On a device with BC and without ASTC and ETC2, the textures of `coffeemat.glb` have the format `RGBA_BPTC_Format` and one byte for each pixel. — proof: `node test/decoders.mjs` — Evidence: pending.
- [ ] AC-2 [local]: With ASTC, with BC, with ETC2 and with none of them, each Basis fixture gets the format, type, filters and color space of r188. The only exception is UASTC with only ETC2. — proof: `node test/decoders.mjs` — Evidence: pending.
- [ ] AC-3 [local]: The compressed glTF example matches r188 within its current limit, in the browser and on Linux. — proof: `ONLY=loader_gltf_compressed node test/official.mjs` — Evidence: pending.
- [ ] AC-4 [local]: RGBA output stays byte for byte equal to r188, and array textures and odd sizes still load. — proof: `node test/decoders.mjs` — Evidence: pending.
- [ ] AC-5 [local]: The five textures of `coffeemat.glb` decode in at most one third of the current time, on Linux and in Chromium, seven alternating pairs. — proof: `bench/ktx2/run` — Evidence: pending.
- [ ] AC-6 [local]: The Wasm of the cube example grows by at most 100 KB with gzip. — proof: `tools/web/build examples/cube` before and after — Evidence: pending.
- [ ] AC-7 [local]: Each fixture, cut at each length, gives an error or a texture, and no trap. — proof: `node test/decoders.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Compressed Basis textures | `KTX2Loader.load` or `GLTFLoader` → `Loader.decode` → `basisDecodeKTX2` → `writeBlocks` | Replaces the RGBA result where the device has a format | AC-1, AC-2, AC-3 |
| RGBA fallback | The same path without device features | The library replaces our block decoders | AC-4, AC-5 |

## Execution Phases

#### Phase 1: One texture on the graphics card

**Status:** NOT STARTED
**Files:** vendor/blood-3d-formats/, src/package.blood, src/loaders/basis.blood, tools/runtime/build, tools/web/build, tools/native/build, tools/workspace, test/decoders.mjs, test/decoders/main.blood
**Implementation:** Add the packages without rights. Let the test set device features with `three.setDeviceFeatures`. Write the failing format test first. Then choose the format, convert, and make the `CompressedTexture` or `CompressedCubeTexture`.

- [ ] Basis textures reach the graphics card in the format of r188. — proof: `node test/decoders.mjs && ONLY=loader_gltf_compressed node test/official.mjs` — covers AC-1, AC-2, AC-3.

#### Phase 2: One decoder

**Status:** NOT STARTED
**Files:** src/loaders/basis.blood, test/decoders.mjs, bench/ktx2/, api/r188/checked/004b.txt
**Implementation:** Use the library for RGBA. Delete the block code that only the old path used. Update the difference of `KTX2Loader.parse`. Measure time and size.

- [ ] The fallback is equal to r188, faster, and within the size limit. — proof: `node test/decoders.mjs && bench/ktx2/run` — covers AC-4, AC-5, AC-6, AC-7.
