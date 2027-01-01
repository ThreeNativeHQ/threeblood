# ThreeBlood v1 roadmap

**v1 is the Three.js r188 public API in Blood, on WebGPU, in the browser and on Linux, with the same pictures and faster than r188.** [Status chart](README.md#port-status) · [work lists](docs/api/) · [charter](CHARTER.md) · [PRD index](docs/PRDs/README.md)

**In v1:** core `three` and `three/webgpu` without WebGL and WebXR, all TSL functions, and each add-on that three or more of the 254 official WebGPU examples use: 5,040 members. 4,386 are ported and 654 are skipped with a [reason](docs/api/differences.md).

## After v1

- The remaining add-ons and node classes (2,053 members).
- Done: Windows, macOS, Android and iOS ([007](docs/PRDs/done/PRD-007-native.md)), checked in CI. Real Windows, Android and Apple hardware is unverified.
- `hdr` needs extended HDR canvas output and `AfterImageNode` (D76).
- `oit` needs `OITPassNode` for order-independent transparency (D76).
- `lights_ies_spotlight` needs `IESLoader` to read photometric profiles (D85).
- `shadowmap_csm` needs `CSMHelper` to display cascade frustums (D85).
- `shadowmap_array` needs `TileShadowNode` and its helper for tiled shadows (D85).
- `materials_node_instance` needs `materialReference` to look up JavaScript properties by name (D85).
- `multiple_elements` needs DOM layout rectangles for each element (D85).

## Order

Start a lane as soon as the PRDs it needs are merged. The waves show the earliest start, not a barrier. Run at most four lanes.

```mermaid
graph LR
  002[002 Scene handles] --> 003[003 Renderer]
  005[005 Node graph] --> 003
  012[012 GPU executor] --> 003
  003 --> 018[018 Materials]
  003 --> 019[019 Lights, shadows]
  003 --> 020[020 Post effects]
  003 --> 023[023 Lines, helpers]
  012 --> 015[015 Textures] --> 018
  013[013 Math] --> 016[016 Animation]
  013 --> 017[017 Cameras, controls]
  002 --> 016
  002 --> 017
  012 --> 017
  014[014 Geometry] --> 023
  005 --> 021[021 TSL library] --> 020
  018 --> 022[022 Environment]
  019 --> 010[010 Speed gate]
  018 --> 004[004 glTF, arena]
  019 --> 004
  010 --> 006[006 Add-ons, release]
  004 --> 006
```

**Longest path:** 002, 005 and 012 → 003 → 019 → 010 or 004 → 006. When two lanes are ready, start the one on this path first.

| Wave | PRD | Needs | Tier | Main files |
|---|---|---|---|---|
| 1 | [002 Scene handles and property syntax](docs/PRDs/done/PRD-002-scene.md) | done | opus | `src/core/`, `src/scene.blood`, `tools/lower/` |
| 1 | [012 GPU executor](docs/PRDs/done/PRD-012-executor.md) | done | opus | `src/gpu/`, `host/` |
| 1 | [005 Node graph and WGSL builder](docs/PRDs/done/PRD-005-webgpu.md) | done | opus | `src/nodes/core/`, `src/nodes/builder/` |
| 1 | [013 Math and curves](docs/PRDs/done/PRD-013-math.md) | done | leanpi | `src/math/`, `src/extras/curves/` |
| 1 | [014 Geometry](docs/PRDs/done/PRD-014-geometry.md) | done | leanpi | `src/geometries/`, `src/extras/shapes/` |
| 2 | [003 Renderer](docs/PRDs/done/PRD-003-renderer.md) | done | opus | `src/render/`, `host/web/gpu/` |
| 2 | [015 Textures](docs/PRDs/done/PRD-015-textures.md) | 012 | leanpi | `src/textures/`, `host/web/assets/` |
| 2 | [016 Animation](docs/PRDs/done/PRD-016-animation.md) | done | leanpi | `src/animation/` |
| 2 | [017 Cameras, picking, controls](docs/PRDs/done/PRD-017-input.md) | 002, 012, 013 | leanpi | `src/cameras/`, `src/controls/` |
| 2 | [021 TSL library and compute](docs/PRDs/done/PRD-021-tsl.md) | 005 | leanpi | `src/nodes/library/`, `src/nodes/compute/` |
| 3 | [019 Lights and shadows](docs/PRDs/done/PRD-019-lights.md) | 003 | opus | `src/lights/` |
| 3 | [018 Materials](docs/PRDs/done/PRD-018-materials.md) | 003, 015 | leanpi | `src/materials/`, `src/nodes/lighting/` |
| 3 | [020 Targets and post effects](docs/PRDs/done/PRD-020-post.md) | 003, 021 | leanpi | `src/post/` |
| 3 | [023 Lines, points, helpers](docs/PRDs/done/PRD-023-helpers.md) | done | leanpi | `src/helpers/`, `src/objects/` |
| 4 | [010 Speed gate](docs/PRDs/done/PRD-010-stress-gate.md) | 019 | opus | `examples/stress/` |
| 4 | [022 Environment](docs/PRDs/done/PRD-022-environment.md) | done | leanpi | `src/environment/` |
| 4 | [004 glTF and arena](docs/PRDs/done/PRD-004-content.md) | 003, 014 to 019 | leanpi | `src/loaders/gltf.blood`, `examples/arena/` |
| 5 | [006 Add-ons, audio, release](docs/PRDs/done/PRD-006-parity.md) | all above | leanpi | `src/addons/`, `src/audio/` |

Each PRD has the full list of files that its lane owns. On 2026-12-28 a script found no path that two concurrent lanes own.

## Gates

| Gate | Limit | PRD |
|---|---|---|
| Scene update | At least 2× r188 with 10,000 moving nodes. After one failed redesign, stop and ask João | 002 |
| Frame boundary | One host call for each frame, zero Wasm imports, zero memory growth after warm-up | 012, 003 |
| Pictures | Same as r188 on the same adapter, browser and Linux, within the limit of each PRD | all |
| Draw cost | 10,000 separate meshes at least 2× r188 CPU p50 | 003 |
| GPU cost | Stress scene at most 1.5 ms p50, 0.98 ms on 2026-12-29 | 019, 010 |
| API | `node tools/api-status.mjs --prd <id>` exits 0 | all |

## API rules

An AI or a person who knows Three.js must be able to write the code from memory.

1. Use the r188 name, argument order, argument names, defaults, return value and property syntax. `tools/api-status.mjs` rejects a checked member with other parameters.
2. These are the only general differences. Do not invent more:

| Three.js | ThreeBlood |
|---|---|
| `new THREE.Mesh(geometry, material)` | `three.Mesh.new(geometry, material)` |
| `new MeshStandardMaterial({ color: 0xff0000 })` | `MeshStandardMaterial.new(color: 0xff0000)` |
| `cube.position.x = 2` | The same. The build step rewrites it to the setter |
| `new BoxGeometry(1, 1, 1)` | `BoxGeometry.new(1, 1, 1)`. The build step makes the numbers floats |
| Overloads and union arguments | One function with default arguments or one trait-typed argument |

3. An engine object is a `Copy` handle. Two variables with one object see the same change. No `move`, no IDs, no flush calls in an app.
4. The getter of property `name` is `name()` and the setter is `setName(value)`. The build step finds both by name.
5. When Blood cannot express a signature, write a minimal example in the PRD and add `differs Class.member: reason` to your status file.

## Lane rules

1. Read the PRD, its work list, the r188 source file and the upstream test that the list names. Work from the most used class down.
2. Edit only the files that your PRD owns, your tests and `api/r188/checked/<prd>.txt`. If you need a change elsewhere, make the smallest one and name it in the PR.
3. The status file has three kinds of lines: `test/x.mjs: Class.member ...`, `differs Class.member: reason`, `skip Class.member: reason`. List a member only when that test compares its result with r188. `skip` is for a member that has no meaning in Blood, not for hard work.
4. Do not commit `docs/api/` or the README chart. The coordinator regenerates them after each merge.
5. Write the failing r188 comparison first. Build test programs with `tools/runtime/build`, `tools/web/build` and `tools/native/build`. Run only the related tests.
6. Performance rules: columns and typed arrays, no allocation for each frame, upload only what changed, no host call for each object. The host has no scene logic.
7. Hold `flock /tmp/threeblood-gpu.lock` for a speed number, and run no build beside it. Do not run the 2-hour benchmark round.
8. Port r188 code with its license note (`src/core/LICENSE-three`). Do not copy GPL code.
9. Setup in a new worktree: link `.tools` and `node_modules` from the main checkout. Do not write into them.
10. Leave `test/playback.mjs` and `test/reference/interaction.blood` as they are. João has uncommitted work there.
11. Open a draft PR at the first commit and push after each commit. When all boxes pass, close the PRD with `git mv` into `docs/PRDs/done/` and fix its links.
