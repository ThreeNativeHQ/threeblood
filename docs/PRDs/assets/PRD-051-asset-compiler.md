# PRD-051 — The build makes the models of a game small by itself

**Status:** NOT STARTED
**Release:** [v1.10.0](../../releases/v1.10.0.md)
**Priority:** P1 — a game ships its models as the artist saved them, so the ship of `lanterns` is 8.8 MB and its pictures need 54.5 MB of GPU memory (AC-1, AC-5).
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-027 (the build step that packs clips), PRD-029 (KTX2 in the loader)

## Context

João, 2027-01-01: "that automatic asset compiler (with config escape hatches) would be nice".

The build already changes GLB files. `tools/acl/pack.cpp` writes packed clips into the copy that ships, and `threeblood.json` holds its settings. This PRD adds more steps at that place.

Measured on 2027-01-01, load 14 to 22, one run each. `blood-3d-formats` is at commit `c198455`, gltfpack is 1.3:

| File | Source | `gltf_compress` in Blood, meshopt | The same, Draco | `gltfpack -kn -km -ke -noq -c` |
|---|---:|---:|---:|---:|
| `ship.glb` (168,317 triangles, 21 pictures) | 8,830,820 | **3,232,752**, 30 ms | 2,453,300 | 5,794,264 |
| `mannequin.glb` (7 clips, skinned) | 816,828 | **373,568**, 11 ms | 419,580 | 314,000 |
| Names and types of all nodes after `GLTFLoader` of r188 | — | the same | not checked | different for `mannequin.glb` |
| Animation tracks lost in one clip | — | 0 | not checked | up to 143 |
| Largest move of a bounding box | — | 0.0009 of 30.2 (ship), 0.000007 of 1 (mannequin) | not checked | 0 |

**So gltfpack is not the base.** It removes nodes and tracks that an app can read by name. `gltf_compress` keeps them, is written in Blood, and built with our pinned Blood 0.0.23 in 5 s, although its workspace asks for 0.0.30 (`BLOOD_TOOLCHAIN=local`). We already ship a pinned copy of other packages of that repository.

The pictures of `ship.glb`, encoded with Basis Universal through gltfpack:

| Form | In the file | GPU memory, calculated |
|---|---:|---:|
| JPEG, today | 1.69 MB | 54.5 MB |
| KTX2, ETC1S | 2.10 MB | 13.6 MB at most |
| KTX2, UASTC | 10.50 MB | 13.6 MB |

KTX2 saves GPU memory and not download size. With both steps the ship needs about 3.6 MB (calculated).

| Fact | Source |
|---|---|
| The loader reads meshopt, quantized and KTX2 files, equal to r188 | `src/loaders/gltf.blood`, [PRD-004](../done/PRD-004-content.md), [PRD-029](../done/PRD-029-compressed-textures.md) |
| It stops when the app did not call `setMeshoptDecoder` or `setKTX2Loader`, as r188 does | `src/loaders/gltf.blood:1843` and `:3199` |
| The clip packer reads plain keys, and the app accepts only clips with the SHA-256 that its own build wrote | `tools/acl/pack.cpp`, [PRD-027](../done/PRD-027-crowd-animation.md) |
| `blood-3d-formats` writes KTX2 files but has no encoder for ETC1S or UASTC | its README |
| `dedup` and `prune` alone saved 32 bytes of the ship | the same run |

`threenative-engine` has a complete asset compiler in TypeScript. We take its rules and not its code: an unknown setting stops the build, each picture has a quality limit, a cache holds finished files, and the **delete test**: without the compiled files the game runs the same, only slower.

## Solution

1. **One step for each GLB file in `assets/`**, on the copy that ships. The source files do not change. The order is: remove duplicates and unused parts, encode pictures, pack clips (ACL), compress geometry.
2. **Geometry** uses the `gltf` and `gltf_compress` packages of `blood-3d-formats` with meshopt. Copy them into `vendor/` with a pinned commit, as in PRD-029. Meshopt decodes faster than Draco, so the 0.8 MB that Draco saves does not decide.
3. **Pictures** become KTX2 files with the encoder of [Basis Universal](https://github.com/BinomialLLC/basis_universal) (Apache-2.0). Color uses ETC1S. Normal maps use UASTC. Each result is decoded and compared with its source. A picture that misses the limit tries UASTC, and then ships unchanged.
4. **The app changes nothing.** The loader uses the built-in decoders for files that the build wrote. Another compressed file without a decoder still gives the error of r188.
5. **A cache** in `.tools/` holds each finished file under the hash of its source, its settings and the tool version.
6. **Escape hatches** in `threeblood.json`. No section means the defaults. The last override that fits a file wins:

```json
{ "assets": { "geometry": true, "textures": true,
  "overrides": [ { "files": "ui/**", "textures": false }, { "files": "hero.glb", "geometry": false } ] } }
```

`"assets": false` ships each file as it is, apart from the clips, which keep their own setting.

Risks:

- **Two packers write clips.** `gltf_compress` also packs animations, and ACL needs plain keys and fixed buffer views. `prune` and `dedup` refuse an extension that they do not know. Keep the animation keys of a file with ACL clips plain, and prove it with the clip test.
- **Lossy pictures.** ETC1S changes colors by more than the r188 picture limit allows. See `## Blocked on`.
- **The small download.** [PRD-049](../platform/PRD-049-small-download.md) has a limit of 25 MB and uses 21.6 MB. Ship the encoder built, as the clip packer, and measure it.
- **BloodVolt** has its own web build. It reaches this step only through `tools/acl/link`, which its `tools/lower/build` calls (read on 2027-01-01). So `tools/acl/link` must call the new step, and not `tools/web/build`. Its model import already sets both decoders.

## Non-Goals

- PNG and JPEG files outside a GLB. `TextureLoader` gives the app their pixels, and a KTX2 file has none.
- Fewer triangles ([PRD-052](../performance/PRD-052-automatic-detail-levels.md)), FBX files ([PRD-055](PRD-055-fbx-files.md)), sound, and a maximum picture size.
- Draco output, and files that already use Draco, meshopt or KTX2. They ship unchanged.

## Acceptance Criteria

- [ ] AC-1 [local]: A normal build of `lanterns`, with no change to the app, ships `ship.glb` with at most 45% of its source bytes. The source file is unchanged. — proof: `node test/asset-build.mjs` — Evidence: pending.
- [ ] AC-2 [local]: With the geometry step, the nine Khronos test models, the ship and the mannequin keep the hierarchy, names, `userData`, materials and clips of r188, and their pictures match r188 in at least 99.9% of the pixels within 2 levels, in the browser and natively. — proof: `node test/asset-build.mjs` — Evidence: pending.
- [ ] AC-3 [local]: `"assets": false` ships the same bytes as today. An override changes only its files. A wrong setting stops the build and names it. — proof: `node test/asset-build.mjs` — Evidence: pending.
- [ ] AC-4 [local]: A second build with unchanged files does no compression, and takes at most 1 s more than a build with `"assets": false`. — proof: `node test/asset-build.mjs` — Evidence: pending.
- [ ] AC-5 [local]: With the picture step, the textures of the ship need at most 30% of their GPU bytes of today, and each picture is inside the limit or is its source. — proof: `node test/asset-build.mjs` — Evidence: pending.
- [ ] AC-6 [local]: The time from the request of `ship.glb` to its first frame is not longer than today, in the browser and natively, and an app without a GLB has the same Wasm bytes. — proof: alternating runs of the old and the new build — Evidence: pending.

## Blocked on

- The default of the picture step. ETC1S changes what a player sees, and [charter 1](../../../CHARTER.md) keeps that decision for João. Phase 2 makes the pictures side by side. Until then `textures` is off by default. — unblocked by João.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Compiled models | the builds of ThreeBlood and BloodVolt → `tools/acl/link` → `tools/assets` → shipped GLB → `GLTFLoader` | Called by `tools/acl/link`, which keeps the clips | AC-1, AC-2 |
| Decoders without a call | entry `configure()` → `GLTFLoader` | The call of the app stays valid and wins | AC-2 |
| Settings | `threeblood.json` → `tools/assets` | New section beside `animation` and `app` | AC-3 |

## Execution Phases

#### Phase 1: Geometry

**Status:** NOT STARTED
**Files:** vendor/blood-3d-formats/, tools/assets/ (new), tools/acl/link, src/loaders/gltf.blood, test/asset-build.mjs (new)
**Implementation:** Write the failing test. Settle the order with ACL first. Add the settings, the cache and the decoders without a call.

- [ ] Models ship smaller, look the same, and keep their packed clips. — proof: `node test/asset-build.mjs && node test/crowd-animation.mjs` — covers AC-1 to AC-4.

#### Phase 2: Pictures

**Status:** NOT STARTED
**Files:** tools/assets/, test/asset-build.mjs
**Implementation:** Build the encoder one time, as `tools/acl/build` does. Use the limit of ThreeNative as a start: SSIM 0.95 and a mean color error of 3 (CIEDE2000). Save the pictures of the ship and of a skinned character for João.

- [ ] The pictures need less GPU memory and stay inside the limit. — proof: `node test/asset-build.mjs` — covers AC-5, AC-6.

#### Phase 3: README and BloodVolt

**Status:** NOT STARTED
**Files:** README.md, tools/package
**Implementation:** Document the section beside `animation`. Put the built tools in the archive of PRD-049. Build the BloodVolt sample game with this version.

- [ ] A game from the small download compiles its models without a C++ compiler. — proof: `node test/package.mjs`.

## References

- [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT) · [glTF Transform: dedup](https://github.com/donmccurdy/glTF-Transform/blob/main/packages/functions/src/dedup.ts) and [prune](https://github.com/donmccurdy/glTF-Transform/blob/main/packages/functions/src/prune.ts) (MIT), a reference for the rules · [Basis Universal encoder](https://github.com/BinomialLLC/basis_universal/blob/master/encoder/basisu_comp.h) (Apache-2.0)
- [gltf-compress of blood-3d-formats](https://github.com/needle-tools/blood-3d-formats/tree/main/gltf-compress) (MIT)
- [ThreeNative asset compiler](https://github.com/ThreeNativeHQ/threenative-engine/tree/main/packages/assets): `src/config-keys.ts`, `src/image-quality.ts`, `src/cook-cache.ts`
