# PRD-065 — STL models, TGA pictures and the materials of OBJ files load

**Closed:** 2027-01-02 at `337be9f7`, archived to `done/`.

**Status:** DONE — 2027-01-02. Every phase and acceptance box verified.
**Release:** [v1.12.0](../../releases/v1.12.0.md)
**Priority:** P3 — an OBJ model loses its materials, because nothing reads its MTL file, and STL and TGA files do not load (AC-1 to AC-3).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-006 (add-ons), PRD-015 (textures)

## Context

r188 has 44 more loader files. Most are for rare formats. These three are common outside of Three.js: STL for 3D printing and CAD, MTL as the second half of an OBJ model, and TGA for its textures. The numbers come from `tools/api-status.mjs`, `api/r188/usage.json` and the r188 pages, read on 2027-01-01.

| Class | Lines in r188 | Today |
|---|---:|---|
| `STLLoader` | 423 | Not in Blood |
| `MTLLoader` | 601 | `OBJLoader.setMaterials` exists, but nothing makes its materials from an MTL file (`src/addons/loaders/obj.blood`) |
| `TGALoader` | 539 | Not in Blood |

No WebGPU example uses them, so the files of the WebGL examples `webgl_loader_stl`, `webgl_loader_obj` and `webgl_loader_texture_tga` are the test data.

## Solution

1. Port `STLLoader` for binary and text files, with colors and groups.
2. Port `MTLLoader` with `setPath`, `setResourcePath`, `setMaterialOptions`, `preload` and `create`. It gives the `MaterialCreator` that `OBJLoader.setMaterials` takes already.
3. Port `TGALoader`, with and without run-length packing, for 8, 16, 24 and 32 bits.
4. Use the request and manager code of the loaders that exist. Each class has `load`, `loadAsync` and `parse`.
5. Treat each file as not trusted: a short or damaged file gives an error, and does not stop the app.
6. Add each finished name to `api/r188/checked/`, so that the [API list](../../api/) counts it.

## Non-Goals

- FBX ([PRD-055](../assets/PRD-055-fbx-files.md)), Collada, 3MF, USD, SVG and point clouds.
- Exporters.
- Conversion in the build.

## Acceptance Criteria

- [x] AC-1 [local]: A text, a binary and a colored STL file give the attributes and groups of r188. — proof: `node test/addons.mjs` — Evidence: 2027-01-02: `addons: STLLoader matched r188`. The block compares ASCII solids (a group per solid, a missing normal, two normals and four vertices, cut and unclosed solids), binary files (`COLOR=rgba` header, packed 15-bit face colors, a face count past the file) and the r188 example files `slotted_disk.stl`, `pr2_head_pan.stl` and `colored.stl`: the position, normal and color attributes, the groups and the other geometry fields equal r188.
- [x] AC-2 [local]: An OBJ model with its MTL file has the materials of r188, and its picture matches in at least 99.9% of the pixels within 2 levels, in the browser and natively. — proof: `node test/addons.mjs`, `node test/addons-picture.mjs` — Evidence: 2027-01-02: `addons: MTLLoader matched r188`, `addons: OBJLoader with MTLLoader matched r188`. `test/addons-picture.mjs` draws `test/addons-picture/app` (`male02.obj`, `male02.mtl` and its three JPG maps through `MTLLoader.loadAsync`, `MaterialCreator.preload`, `OBJLoader.setMaterials` and `OBJLoader.loadAsync`) beside the same scene in the r188 WebGPU build: browser against r188 `{"within":1,"differing":0,"worst":1,"covered":0.0907}`, native against r188 `{"within":1,"differing":0,"worst":1,"covered":0.0907}`, native against browser `{"within":1,"worst":0}`.
- [x] AC-3 [local]: Each kind of TGA file gives the bytes of r188. — proof: `node test/addons.mjs` — Evidence: 2027-01-02: `addons: TGALoader matched r188`. Grey 8 and 16 bits, RGB 16, 24 and 32 bits, indexed 8 and 16 bits with a colormap offset and an index outside the colormap, with and without run-length packing, the four origin corners, an id field, and the r188 example files `crate_grey8.tga` and `crate_color8.tga`: width, height, flipY, generateMipmaps, minFilter, format, type and every byte of the RGBA picture equal r188.
- [x] AC-4 [local]: 1,000 files that are cut or changed at random give a result or an error, and no trap. — proof: `node test/addons.mjs` — Evidence: 2027-01-02: `addons: 1000 cut and changed files, none trapped: 334 stl, 500 tga, 166 mtl, 505 errors, 495 results`. Each round takes an STL, TGA or MTL file, cuts it at random or changes one to four bytes, and requires parse to return a result or an error.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Loaders | app → `STLLoader.loadAsync`, `MTLLoader.loadAsync`, `TGALoader.load` | New names on the loader code that exists | AC-1 to AC-4 |
| Materials of OBJ | `MTLLoader` → `OBJLoader.setMaterials` | The setter exists and gets its source | AC-2 |

## Execution Phases

#### Phase 1: Three loaders

**Status:** DONE
**Files:** src/addons/loaders/stl.blood (new), src/addons/loaders/mtl.blood (new), src/addons/loaders/tga.blood (new), src/addons/loaders/store.blood, src/loaders/request.blood, test/addons.mjs, test/addons-picture.mjs (new)
**Implementation:** Compare the parsed numbers with r188 in Node first. One commit for each loader.

- [x] The three file types load as in r188. — proof: `node test/addons.mjs` — covers AC-1 to AC-4. Evidence: 2027-01-02: `node test/addons.mjs` exits 0, with the STL, TGA and MTL lines above and `addons: the load paths of STLLoader, TGALoader and MTLLoader compile`; `examples/cube` builds to the same 3034043 byte Wasm with the same SHA-256 as before the three loaders.

## References

- [r188 `loaders`](https://github.com/mrdoob/three.js/tree/r188/examples/jsm/loaders) (MIT)
