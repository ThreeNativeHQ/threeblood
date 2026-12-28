# PRD-015 — Textures, samplers and image loading

**Status:** NOT STARTED
**Priority:** P1 — 63 of the 254 WebGPU examples load a texture.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-012
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-015.md)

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

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 015` — Evidence: pending.
- [ ] AC-2 [local] A textured quad gives the r188 pixels for each wrap mode, filter, color space, `flipY`, anisotropy, offset, repeat and rotation. — proof: `node test/textures.mjs` — Evidence: pending.
- [ ] AC-3 [local] The native host gives the same pixels as the browser. — proof: `node test/textures.mjs` — Evidence: pending.
- [ ] AC-4 [local] `DataTexture`, `CanvasTexture` data, `CubeTexture`, 3D and array textures sample the same values as r188. — proof: `node test/textures.mjs` — Evidence: pending.
- [ ] AC-5 [local] A late, failed or superseded load cannot change a disposed texture, and an unchanged texture uploads zero bytes. — proof: `node test/textures.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Textures | `TextureLoader.load` → material map → sampler | New | AC-2 |

## Execution Phases

#### Phase 1: Texture objects

**Status:** NOT STARTED
**Implementation:** Texture classes, `Source`, samplers, uploads, mipmaps.

- [ ] Data textures match r188 — proof: `node test/textures.mjs` — covers AC-2, AC-4.

#### Phase 2: Loading

**Status:** NOT STARTED
**Implementation:** `Loader`, `LoadingManager`, `FileLoader`, `ImageLoader`, `ImageBitmapLoader`, `TextureLoader`, `CubeTextureLoader`, `Cache`.

- [ ] Loaded images match r188 in both hosts — proof: `node test/textures.mjs` — covers AC-1, AC-3, AC-5.
