# PRD-055 — A game loads FBX files

**Status:** NOT STARTED
**Release:** [v1.12.0](../../releases/v1.12.0.md)
**Priority:** P2 — many characters and animations come as FBX files, and a user must convert each one in another program first (AC-1).
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-051 (asset compiler)

## Context

| Fact | Source |
|---|---|
| ThreeBlood has no `FBXLoader` | `src/loaders/`, `src/addons/loaders/` |
| r188 has one of 4,657 lines. It reads binary and text files, and makes Phong or Lambert materials, skins, morph targets and clips | `examples/jsm/loaders/FBXLoader.js` |
| [ufbx](https://github.com/ufbx/ufbx) reads FBX in one C file, under MIT or public domain | its repository |
| Two of the official r188 WebGPU examples use `FBXLoader` | `api/r188/usage.json` |
| The build already has a step for each model file | PRD-051 |

Two ways:

| Way | Good | Bad |
|---|---|---|
| ⭐⭐⭐⭐ Convert in the build with ufbx, and give the result through `FBXLoader` | No parser in the game. The file gets all steps of PRD-051. BloodVolt gets FBX through its GLB import | Only files in `assets/`. Needs a built C tool |
| ⭐⭐⭐ Port the r188 loader to Blood | Also loads files from a server. Direct comparison with r188 | More code in each game that uses it, and no compression |

## Solution

1. **The build converts each `.fbx` in `assets/` to a GLB** with ufbx, before the steps of PRD-051. The source does not change, and the FBX file does not ship.
2. **The app writes the r188 code:** `FBXLoader.new().loadAsync("hero.fbx")` gives a `Group` with its `animations`. The loader opens the converted file.
3. **Keep what r188 gives:** the scale and axes of the file, names, Phong and Lambert values, skins, morph targets, clips, and pictures by their relative path. The GLB stores the Phong values in `extras`, and the loader makes the material from them.
4. `FBXLoader.parse` and an address outside `assets/` fail with a message that names this limit. It goes into the [differences](../../api/differences.md).

Risks:

- ufbx and r188 can read one file in different ways. Phase 1 compares them before any loader work. When more than two files of the set differ and ufbx is not wrong, use the port.
- FBX files with clear redistribution rights are few. Make the test files in Blender, which is on this computer, and add files of the ufbx and r188 tests with their licenses.
- BloodVolt writes the list of its `Resources` files in `tools/resources`, with their names. It needs a small change there, so that `hero.fbx` finds its converted file. That change is work in BloodVolt.

## Non-Goals

- Writing FBX files, NURBS, cameras and lights of a file, and constraints.
- OBJ and PLY, which are ported, and USD, Collada and 3MF.
- New tangents for normal maps. r188 derives them in the shader, and MikkTSpace tangents would change the picture against r188.

## Acceptance Criteria

- [ ] AC-1 [local]: A static, a skinned, a morphed and a multi-material FBX file match the `FBXLoader` of r188: hierarchy, names, attributes within 1e-5, and at least 99.9% of the pixels within 2 levels, in the browser and natively. — proof: `node test/fbx.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The clips give the pose of r188 at ten times of each clip, within 1e-4 of the size of the model. — proof: `node test/fbx.mjs` — Evidence: pending.
- [ ] AC-3 [local]: A build with a damaged FBX file stops, and names the file and the reason. — proof: `node test/fbx.mjs` — Evidence: pending.
- [ ] AC-4 [local]: The shipped folder has no FBX file, and an app without `FBXLoader` has the same Wasm bytes as before. — proof: `node test/fbx.mjs` — Evidence: pending.
- [ ] AC-5 [local]: A game from the small download converts an FBX file without a C compiler. — proof: `node test/package.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Conversion | app build → `tools/assets` → GLB | New first step | AC-3, AC-4 |
| Loading | `FBXLoader.loadAsync` → the converted file → `GLTFLoader` | New name, the parser is shared | AC-1, AC-2 |

## Execution Phases

#### Phase 1: Choose the reader

**Status:** NOT STARTED
**Files:** test/fbx.mjs (new), test/fbx/ (new)
**Implementation:** Load each test file with r188 and with ufbx, and compare the numbers.

- [ ] The differences and the choice are in `## Decisions`. — proof: `node test/fbx.mjs --readers`.

#### Phase 2: Load a file

**Status:** NOT STARTED
**Files:** tools/assets/, src/addons/loaders/fbx.blood (new), tools/package
**Implementation:** Convert, then give the r188 objects.

- [ ] FBX files look and move as in r188. — proof: `node test/fbx.mjs` — covers AC-1 to AC-5.

## References

- [ufbx.c](https://github.com/ufbx/ufbx/blob/main/ufbx.c) (MIT or public domain)
- [FBXLoader.js of r188](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/loaders/FBXLoader.js) (MIT)
