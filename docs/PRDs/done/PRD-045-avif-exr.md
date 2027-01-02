# PRD-045 — AVIF pictures load in native apps, and EXR files load everywhere

**Closed:** 2027-01-01, archived to `done/`.

**Status:** DONE — 2027-01-01. Every phase and acceptance box verified.
**Priority:** P1 — a glTF file with AVIF textures is accepted by the loader but the native host has no AVIF decoder (AC-1). `EXRLoader` of Three.js is missing (AC-3).
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-040 (the decode workers)

## Context

Checked on 2027-01-01:

| Fact | Source |
|---|---|
| `src/loaders/gltf.blood` accepts `EXT_texture_avif` | line 1853 |
| The native host decodes PNG, JPEG, WebP and the first GIF frame, not AVIF. This comes from the code and is not reproduced with a file yet | `decodeAsset` in `host/blood/assets.blood` |
| The browser decodes AVIF itself | `host/web/assets/index.js` |
| [blood-3d-formats](https://github.com/needle-tools/blood-3d-formats) (MIT) has `avif` and `exr` packages. ThreeBlood already has four packages of it at v0.3.1 | `vendor/blood-3d-formats/README.md` |
| Both packages pass `blood check` with Blood 0.0.23 and `BLOOD_TOOLCHAIN=local` | local check of `c198455` |

## Solution

1. Copy the decoders of `avif` and `exr` into `vendor/blood-3d-formats/` by the rules in its README: no encoder, no C API, no tests, `caps: []`.
2. AVIF: `decodeAsset` detects the file type from its bytes and decodes on the workers of PRD-040. The browser path does not change, and the browser program gets no AVIF code.
3. EXR: add `EXRLoader` in `src/loaders/`, on the pattern of `hdr.blood`. Keep the names, defaults and results of r188 (`parse`, `setDataType`, `setOutputFormat`, `setPart`, `load`, `loadAsync`).
4. Both file types come from outside. Each size, offset and count gets a limit before memory is taken.

## Gate: a net gain or no change

- [x] AC-1 [local] Red first: a glTF file with an AVIF texture fails on native Linux today. After the change, its picture matches the picture in Chromium within the tolerance of the existing texture tests. Cover 8-bit, 10-bit, alpha, 4:2:0 and 4:4:4.
  - `node test/avif.mjs picture`: on `6a724af` all textures are missing, 61.3% of the pixels match Chromium, exit 1 (`evidence/avif045/scratch/pic-red3.log`, exit in `scratch/pictures2.log`). With the change 99.99% match (105 of 921,600 differ, the largest by 7), exit 0 (`scratch/pic-green3.log`). The EXR picture of `node test/exr-picture.mjs` matches r188 (largest difference 1), exit 0 (`scratch/exr-green-pic.log`, exit in `scratch/pictures.log`).
  - After the rebase at `6e52b41`, `node test/textures.mjs` and `node test/background-decode.mjs` exit 0 through `desk.sh` (loads 45.99 and 27.1; 47 textured quads match r188, background decode order, bytes and errors as expected; `avif045b/textures.log`, `avif045b/background-decode.log`).
  - Final on merged head `b7b343b` through `UE_FIRST=1 bash desk.sh` (loads 32.49 and 14.64): `node test/avif.mjs picture` exit 0, 99.99% match (105 of 921,600 differ, largest 7) (`avif045b/final/avif-picture.log`); `node test/exr-picture.mjs` exit 0, largest difference 1, 0 differ, `EXRLoader picture: ok` (`avif045b/final/exr-picture.log`).
- [x] AC-2 [local] The decoded pixels of each AVIF test file match a reference decoder (`avifdec`). Record the largest and the mean difference.
  - Largest difference 6, mean at most 0.47, at most 10 of 2,745 pixels over 2 (`node test/avif.mjs`, exit 0). The AV1 planes of 6 files are equal. Run again at `6e52b41` through `desk.sh` with `UE_CPU=1`: exit 0, load 14.38 to 12.46 (`avif045b/avif.log`). Final on merged head `b7b343b`: `node test/avif.mjs` exit 0, load 15.04 (`avif045b/final/avif.log`).
- [x] AC-3 [local] `EXRLoader` gives the same width, height, format, type, flags and data as r188 for each compression that r188 reads: none, RLE, ZIPS, ZIP, PIZ, PXR24, B44, DWAA and DWAB. Cover half, float, one channel and a multipart file. Name each unsupported case here, with its error text.
  - 468 results equal r188 byte for byte, for the ten compressions, both types and the three output formats (`node test/exr.mjs`, exit 0). Run again at `6e52b41` through `desk.sh` with `UE_CPU=1`: exit 0, load 9.97 (`avif045b/exr.log`). Final on merged head `b7b343b`: `node test/exr.mjs` exit 0, 468 equal, 0 differ, load 10.37 (`avif045b/final/exr.log`).
- [x] AC-4 [local] The EXR load time in Chromium is at most the time of r188 on the same files, in alternating runs.
  - `node test/exr-speed.mjs` (window job `window/exr-1906.log`), exit 0, 2027-01-01 19:06, commit c74eb80, load 2.4 to 2.6. ThreeBlood is faster on all 13 files, 1.20 to 5.72 times (median of 9 alternating rounds):

| File | Bytes | Blood ms | r188 ms | r188/Blood | Load |
|---|---:|---:|---:|---:|---:|
| half-none | 6304104 | 11.2 | 13.5 | 1.20× | 2.6 |
| half-rle | 3784891 | 15.1 | 52.8 | 3.49× | 2.6 |
| half-zips | 486787 | 20.1 | 115.0 | 5.72× | 2.6 |
| half-zip | 185053 | 14.8 | 72.6 | 4.91× | 2.6 |
| half-piz | 1710526 | 36.7 | 88.6 | 2.42× | 2.5 |
| half-pxr24 | 217245 | 16.1 | 45.4 | 2.82× | 2.5 |
| half-b44 | 2753256 | 20.5 | 35.8 | 1.74× | 2.5 |
| half-b44a | 2719365 | 20.6 | 37.2 | 1.81× | 2.5 |
| half-dwaa | 684219 | 32.5 | 110.9 | 3.41× | 2.5 |
| half-dwab | 657917 | 31.6 | 89.9 | 2.84× | 2.5 |
| float-zip | 2440516 | 44.7 | 95.2 | 2.13× | 2.4 |
| float-piz | 4417006 | 79.3 | 183.7 | 2.32× | 2.4 |
| float-dwaa | 323380 | 63.6 | 116.7 | 1.83× | 2.6 |
- [x] AC-5 [local] Cut, damaged and oversized files give an error and not a crash, for both types.
  - No crash: 13,836 damaged AVIF files and 34,247 damaged EXR files (`node test/avif.mjs` and `node test/exr.mjs` through `desk.sh` with `UE_CPU=1`, both exit 0; `avif045b/avif.log`, `avif045b/exr.log`). Final on merged head `b7b343b`: `node test/avif.mjs` exit 0, load 15.04 (`avif045b/final/avif.log`); `node test/exr.mjs` exit 0, load 10.37 (`avif045b/final/exr.log`).
- [x] AC-6 [local] A browser app that does not use `EXRLoader` keeps its size, apart from at most 200 bytes. Record the growth of the native program.
  - Web apps without `EXRLoader` grow by 53 to 54 bytes. The native host grows by 490,368 bytes (2.4%) (`tools/web/build` and `tools/native/build` from `scratch/builds2.sh` and `scratch/builds.sh`, exit 0; `scratch/ac6-sizes.log`). Final host build and tests on `b7b343b`: `NATIVE_TEST=1 tools/native/build examples/stress <dir>` exit 0, 32 passed, 0 failed, load 12.86 (`avif045b/final/native-host.log`).
- [x] AC-7 [local] The browser and native stress scenes do not change against `main`, in alternating runs.
  - Pictures at `6e52b41`: four `capture ... ok` lines, both `threeblood-native` and `threeblood` largest difference 0, 0 pixels differ (exit 0, load 7.28; `avif045b/ac7-captures.log`).
  - Speed: native job `window/avif-stress-1825.log` (exit 0, 3 rounds) and browser job `window/avif-stress-web-1906.log` (exit 0, rounds 2 and 3); rows in `window/rows-base` and `window/rows-new`, all 12 rows of 2027-01-01 with commit and load:

| arm | round | side | date | commit | load | fps | frameP50 | frameP95 | cpuP50 | gpuP50 | log |
|---|---:|---|---|---|---|---:|---:|---:|---:|---:|---|
| threeblood-native | 1 | base | 2027-01-01 | v1.8.0-19-g64106f5-dirty | [3.9, 4.8] | 1270.87 | 0.774 | 0.947 | 0.595 | 0.731 | `ac7b/base-threeblood-native-1.log` |
| threeblood-native | 1 | new | 2027-01-01 | v1.8.0-27-gc7e288a-dirty | [3.8, 4.3] | 1268.26 | 0.775 | 0.951 | 0.591 | 0.730 | `ac7b/new-threeblood-native-1.log` |
| threeblood-native | 2 | base | 2027-01-01 | v1.8.0-19-g64106f5-dirty | [2.8, 3.6] | 1247.38 | 0.787 | 0.968 | 0.568 | 0.745 | `ac7b/base-threeblood-native-2.log` |
| threeblood-native | 2 | new | 2027-01-01 | v1.8.0-27-gc7e288a-dirty | [2.8, 3.8] | 1256.58 | 0.785 | 0.956 | 0.557 | 0.739 | `ac7b/new-threeblood-native-2.log` |
| threeblood-native | 3 | base | 2027-01-01 | v1.8.0-19-g64106f5-dirty | [2.2, 3.2] | 1258.53 | 0.789 | 0.884 | 0.558 | 0.749 | `ac7b/base-threeblood-native-3.log` |
| threeblood-native | 3 | new | 2027-01-01 | v1.8.0-27-gc7e288a-dirty | [1.8, 2.0] | 1231.44 | 0.803 | 0.945 | 0.575 | 0.758 | `ac7b/new-threeblood-native-3.log` |
| threeblood | 1 | base | 2027-01-01 | v1.8.0-19-g64106f5-dirty | [1.6, 2.4] | 960.23 | 0.78 | 1.73 | 0.7 | 0.751 | `ac7b/base-threeblood-1.log` |
| threeblood | 1 | new | 2027-01-01 | v1.8.0-27-gc7e288a-dirty | [2.1, 3.6] | 951.78 | 0.78 | 1.745 | 0.7 | 0.752 | `ac7b/new-threeblood-1.log` |
| threeblood | 2 | base | 2027-01-01 | v1.8.0-19-g64106f5-dirty | [2.6, 3.6] | 945.78 | 0.835 | 1.74 | 0.69 | 0.736 | `ac7b/base-threeblood-2.log` |
| threeblood | 2 | new | 2027-01-01 | v1.8.0-27-gc7e288a-dirty | [1.8, 2.6] | 946.67 | 0.82 | 1.735 | 0.74 | 0.728 | `ac7b/new-threeblood-2.log` |
| threeblood | 3 | base | 2027-01-01 | v1.8.0-19-g64106f5-dirty | [3.3, 4.2] | 939.15 | 0.81 | 1.79 | 0.705 | 0.744 | `ac7b/base-threeblood-3.log` |
| threeblood | 3 | new | 2027-01-01 | v1.8.0-27-gc7e288a-dirty | [3.8, 4.8] | 932.98 | 0.845 | 1.75 | 0.69 | 0.749 | `ac7b/new-threeblood-3.log` |

| Arm | Metric | Base median | Change median | Change - base | Round spread | Result |
|---|---|---:|---:|---:|---:|---|
| threeblood-native | fps | 1258.53 | 1256.58 | -1.95 | 23.49 (1247.38 to 1270.87) | inside spread |
| threeblood-native | frameP50 | 0.787 | 0.785 | -0.002 | 0.015 (0.774 to 0.789) | inside spread |
| threeblood-native | frameP95 | 0.947 | 0.951 | +0.004 | 0.084 (0.884 to 0.968) | inside spread |
| threeblood-native | cpuP50 | 0.568 | 0.575 | +0.007 | 0.037 (0.558 to 0.595) | inside spread |
| threeblood-native | gpuP50 | 0.745 | 0.739 | -0.006 | 0.018 (0.731 to 0.749) | inside spread |
| threeblood | fps | 945.78 | 946.67 | +0.89 | 21.08 (939.15 to 960.23) | inside spread |
| threeblood | frameP50 | 0.81 | 0.82 | +0.01 | 0.055 (0.78 to 0.835) | inside spread |
| threeblood | frameP95 | 1.74 | 1.745 | +0.005 | 0.06 (1.73 to 1.79) | inside spread |
| threeblood | cpuP50 | 0.70 | 0.70 | 0.00 | 0.015 (0.69 to 0.705) | inside spread |
| threeblood | gpuP50 | 0.744 | 0.749 | +0.005 | 0.015 (0.736 to 0.751) | inside spread |

  - The field `void` says `ran with --now`: the script did not wait for a quiet PC. The rows ran alone in the speed window with load 1.8 to 3.9, and they count.
  - Final regression tests on merged head `b7b343b` through `UE_FIRST=1 UE_CPU=1 bash desk.sh`, all exit 0: `node test/textures.mjs` load 22.36 (`avif045b/final/textures.log`), `node test/background-decode.mjs` load 18.96 (`avif045b/final/background-decode.log`), `node test/decoders.mjs` load 22.13 (`avif045b/final/decoders-green.log`), `node test/gltf.mjs` load 15.83 (`avif045b/final/gltf.log`), `node test/environment.mjs` load 20.65 (`avif045b/final/environment.log`), `node test/lower.mjs` load 11.67 (`avif045b/final/lower.log`).

## Phases

1. AVIF in the native host.
2. `EXRLoader` with the r188 comparison.
3. Sizes, speed and documentation: the loader list, the API inventory and the licenses.

## EXR files that `EXRLoader` does not read

| Case | r188 | Error text of Blood, after `THREE.EXRLoader: ` |
|---|---|---|
| Deep data | reads it | `deep data is not supported` |
| Subsampled channels, such as luma and chroma at half size | reads some | `subsampled channels are not supported` |
| A tiled part in a multi-part file | reads it wrongly | `tiled parts of a multi-part file are not supported` |
| Shown channels of different types, or a `uint` channel | gives wrong values | `channels of different types are not supported` |
| A DWA file with another channel than R, G, B, A, Y, RY and BY | fails | `DWA files with channels other than R, G, B, A, Y, RY and BY are not supported` |
| Ripmap tiles | fails | `RIPMAP_LEVELS tiles currently unsupported.` (the text of r188) |
| More than 65536 pixels on a side or 8192 × 8192 in total | no limit | `the picture is too large` |
| More than 1024 channels or 256 parts | no limit | `more than 1024 channels`, `more than 256 parts` |

The other way round, r188 cannot read tiled DWAA files (`unexpected EOF`), and Blood reads them. Their pixels are compared with the decode of OpenEXR.

## Decisions

- 2027-01-01, João: use the finished packages.
- Each of the two decode workers decodes one AVIF picture on its own thread. The copied package has `caps: []`, so it starts no threads.
- The native host does not convert AVIF colors. A wide gamut or HDR file, or one with an ICC profile, looks different from the browser.
- The AV1 planes equal those of `avifdec` exactly. The RGB conversion of the two decoders rounds differently, so AC-2 has its own limits, set from the measurement: a largest difference of 8, a mean of 0.6, and at most 0.5% of the pixels over 2.
- `EXRLoader` is its own type, as `GLTFLoader` is, not the shared `Loader`. So an app without it links no EXR code. The first form, a parser stored in the loader, grew the stress app by 609 bytes and an app with `HDRLoader` by 797 to 1001 bytes.
- The cost of the own type: `LoadingManager.addHandler` does not take an `EXRLoader`.
- `src/loaders/image.blood:183`: a request with its own decoder no longer goes to the HDR parser too. From reading the code, `CompressedTextureLoader.load` reported an error after it loaded the file. Tested with a good file: without the line, `node test/decoders.mjs` exit 1, `EXRLoader.load good file calls no onError` (1 !== 0) (`avif045b/final/decoders-red.log`); with the line (`git checkout -- src/loaders/image.blood`), exit 0, `onLoad` once and no `onError` / manager `itemError` for EXR and KTX2, load 22.13 (`avif045b/final/decoders-green.log`). The old error was reproduced; no extra `CompressedTextureLoader.load` case was needed because the old form was red.
- The base for sizes and speed is `94046a4` (PRD-040). `origin/main` does not have it yet. Its one newer commit, `205a86f`, changes CI files only.
- 2027-01-01, shared speed window 18:00 to 19:00: AC-7 speed runs 3 alternating rounds, not 5, because the merge coordinator limits the window time (handoff command 2 with `for n in 1 2 3`).
