# PRD-053 — Near textures load sharp, and far textures stay small

**Status:** NOT STARTED
**Release:** [v1.11.0](../../releases/v1.11.0.md)
**Priority:** P2 — a model shows nothing until each of its pictures arrived at full size, and keeps that size in GPU memory at each distance (AC-1, AC-2).
**Complexity:** 8 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-051 (the build makes KTX2 files)

## Context

| Fact | Source |
|---|---|
| A KTX2 file stores its smallest level first, and its header says where each level is. So the first bytes of a file are a complete small picture | KTX 2.0 specification |
| A GLB file holds its pictures inside. A part of a picture is then a part of the GLB | `src/loaders/gltf.blood` |
| `loadAsync` of a model is ready only when its pictures are loaded, as in r188 | [release notes of v1.8.0](https://github.com/ThreeNativeHQ/threeblood/releases/tag/v1.8.0) |
| `threenative-engine` has this. Its test scene read 26,720 bytes before the first picture, in place of 707,658 (−96.2%), at 20 Mbit/s and 40 ms | its PRD-963, AC-4 |
| BloodVolt already chooses the level of a texture by distance, with a memory limit, for pictures with `streamingMipmaps` in `Resources`. Each file is still loaded in full and stays in CPU memory | `src/render/streaming.blood` and `tools/resources` of BloodVolt |

What ThreeNative learned: its first version read the small levels and then loaded the whole file again from byte 0. A server that ignores `Range` answers 200 with the whole file, and the loader must then keep that file.

## Solution

1. **The build writes each KTX2 picture beside the GLB** as its own file, with its address in the GLB. r188 can read such a file too.
2. **Load the small levels first.** One request with `Range` takes the header and all levels up to 64 pixels. The model is then ready.
3. **Ask for finer levels by size on the screen:** the renderer knows the pixels that each draw covers. The nearest objects go first. Only the missing bytes are read.
4. **Keep a limit for GPU memory.** Above it, the textures that need the fewest pixels lose their finest level.
5. **One owner for each choice.** ThreeBlood loads the bytes and changes the GPU texture. In a BloodVolt game, the Unity settings choose the level, and the choice of steps 3 and 4 is off.
6. **Off by default:** `"streaming": true` in the `assets` section. A model is ready earlier than in r188 and is not sharp at once, which an app can notice ([charter 1](../../../CHARTER.md)).

WebGPU cannot add levels to a texture. A finer level needs a new texture, a copy of the old levels on the GPU, and new bind groups. The repair of old bind groups in PRD-039 is the base for this.

Risks:

- A change of bind groups in each frame costs CPU time. Limit the number of textures that change in one frame.
- A picture on a mesh with a custom UV scale needs more pixels than its size on the screen says. Include the repeat of the texture, and load the full picture when the material has its own UV node.

## Non-Goals

- Streaming of meshes, sounds and whole worlds. BloodVolt PRD-049 and PRD-051 own the files and cells of a game.
- Pictures that are not KTX2, render targets, and virtual textures with pages.

## Acceptance Criteria

- [ ] AC-1 [local]: At 20 Mbit/s and 40 ms, `lanterns` reads at least 40% fewer picture bytes before its first complete frame than without streaming. — proof: `node test/texture-streaming.mjs` — Evidence: pending.
- [ ] AC-2 [local]: In a scene with 200 textured models at mixed distances, the textures need at most half of the GPU bytes of the same scene without streaming. — proof: `node test/texture-streaming.mjs` — Evidence: pending.
- [ ] AC-3 [local]: When the camera stands still and all requests are done, at least 99.9% of the pixels are within 2 levels of the scene without streaming, in the browser and natively. — proof: `node test/texture-streaming.mjs` — Evidence: pending.
- [ ] AC-4 [local]: No byte of a file is read two times, also with a server that ignores `Range`. — proof: `node test/texture-streaming.mjs`, with the log of its server — Evidence: pending.
- [ ] AC-5 [local]: In a flight past the 200 models, the p95 frame time is at most 1.05 times that of the scene without streaming. — proof: `BENCH=1 node test/texture-streaming.mjs` — Evidence: pending.
- [ ] AC-6 [local]: Without the setting, the requests and the GPU commands of `lanterns` are the same as before. — proof: `node test/texture-streaming.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Picture files | app build → `tools/assets` → KTX2 files beside the GLB | Only with the setting | AC-6 |
| Small levels first | `GLTFLoader.loadAsync` → `KTX2Loader` → host request with a range | Added to the host of the browser and the native host | AC-1, AC-4 |
| Finer levels | `render` → size on the screen → request → new texture | New | AC-2, AC-3, AC-5 |

## Execution Phases

#### Phase 1: The small levels first

**Status:** NOT STARTED
**Files:** tools/assets/, src/loaders/ktx2.blood, src/loaders/file.blood, host/web/gpu/, host/blood/assets.blood, test/texture-streaming.mjs (new)
**Implementation:** Write the test server with a speed limit, a log and a mode without `Range`. Load the small levels, then the rest in order.

- [ ] The first frame comes earlier, and no byte is read again. — proof: `node test/texture-streaming.mjs` — covers AC-1, AC-4, AC-6.

#### Phase 2: Levels by distance

**Status:** NOT STARTED
**Files:** src/textures/gpu.blood, src/render/draw.blood, src/gpu/stream.blood
**Implementation:** Compute the needed level in the pass that already tests the sphere of each object. Add the memory limit.

- [ ] Far textures stay small, and near ones are sharp. — proof: `node test/texture-streaming.mjs` — covers AC-2, AC-3, AC-5.

## References

- [ThreeNative texture streaming](https://github.com/ThreeNativeHQ/threenative-engine/blob/main/packages/core/src/texture-streaming.ts): the reader of the level index and the range requests
- [KTX 2.0 specification](https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html)
