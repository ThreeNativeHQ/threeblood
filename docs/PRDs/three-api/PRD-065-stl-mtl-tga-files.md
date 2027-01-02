# PRD-065 — STL models, TGA pictures and the materials of OBJ files load

**Status:** NOT STARTED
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

- [ ] AC-1 [local]: A text, a binary and a colored STL file give the attributes and groups of r188. — proof: `node test/addons.mjs` — Evidence: pending.
- [ ] AC-2 [local]: An OBJ model with its MTL file has the materials of r188, and its picture matches in at least 99.9% of the pixels within 2 levels, in the browser and natively. — proof: `node test/addons.mjs` — Evidence: pending.
- [ ] AC-3 [local]: Each kind of TGA file gives the bytes of r188. — proof: `node test/addons.mjs` — Evidence: pending.
- [ ] AC-4 [local]: 1,000 files that are cut or changed at random give a result or an error, and no trap. — proof: `node test/addons.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Loaders | app → `STLLoader.loadAsync`, `MTLLoader.loadAsync`, `TGALoader.load` | New names on the loader code that exists | AC-1 to AC-4 |
| Materials of OBJ | `MTLLoader` → `OBJLoader.setMaterials` | The setter exists and gets its source | AC-2 |

## Execution Phases

#### Phase 1: Three loaders

**Status:** NOT STARTED
**Files:** src/addons/loaders/stl.blood (new), src/addons/loaders/mtl.blood (new), src/addons/loaders/tga.blood (new), src/addons/loaders/obj.blood, test/addons.mjs
**Implementation:** Compare the parsed numbers with r188 in Node first. One commit for each loader.

- [ ] The three file types load as in r188. — proof: `node test/addons.mjs` — covers AC-1 to AC-4.

## References

- [r188 `loaders`](https://github.com/mrdoob/three.js/tree/r188/examples/jsm/loaders) (MIT)
