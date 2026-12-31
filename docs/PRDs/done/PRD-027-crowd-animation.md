# PRD-027 — Automatic packed animation for crowds

**Status:** DONE
**Priority:** P2 — a large animated crowd spends about half of the pose pass on reading keys (AC-3).
**Complexity:** 8 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-016, PRD-025

## Context

ThreeBlood samples clips with its own Blood code (`rigSample` in `src/animation/rig.blood`). [ACL 2.1.0](https://github.com/nfrechette/acl) (MIT) packs a clip and reads it with SIMD. On 2026-12-30 both sides read the same clips for the same characters: one thread, Ryzen 9 5900X, 65 joints, fastest 10% of frames.

| Characters | Clips | ThreeBlood, Linux | ACL, Linux |
|---:|---:|---:|---:|
| 120 | 1 (walk) | 0.10 ms | 0.08 ms |
| 1,000 | 1 (walk) | 1.6 ms | 0.65 ms |
| 1,000 | 100 | 3.9 ms | 0.9 ms |
| 5,000 | 1 (walk) | 8.9 ms | 3.3 ms |
| 5,000 | 100 | 20.5 ms | 4.1 ms |

In the browser engine, 1,000 characters with 100 clips took about 7 ms against 1.8 ms. The 100 clips are copies of the seven stress clips.

Limits of these numbers: the load of the machine was 55 to 65, ACL used AVX2, and only the animation was timed. Repeat them on a quiet machine before any claim (AC-3). The raw results are in `bench/crowd-animation/`.

### Result in the engine

On 2026-12-30 `bench/crowd-animation/run` timed the whole pose pass of the engine: the same build, one thread, the tracks and the packed clips in turns, fastest 10%. The load of the machine was 5 at the start and 8 to 16 later. The Linux cells have two runs, the Chromium cells one.

| Characters | Clips | Linux, tracks | Linux, packed | Chromium, tracks | Chromium, packed |
|---:|---:|---:|---:|---:|---:|
| 120 | 1 | 0.35 / 0.38 ms | 0.15 / 0.16 ms | 0.42 ms | 0.20 ms |
| 1,000 | 1 | 2.96 / 3.36 ms | 1.32 / 1.79 ms | 3.56 ms | 1.78 ms |
| 1,000 | 105 | 3.25 / 4.90 ms | 1.60 / 2.51 ms | 3.95 ms | 2.03 ms |
| 5,000 | 105 | 24.3 / 21.4 ms | 13.7 / 13.9 ms | 25.8 ms | 14.3 ms |

The gain is smaller than in the first table, because that test timed only the key reading.

The gain depends on the clip. The rows with one clip use the first clip of the file, which has many moving tracks. In the walk clip 173 of 195 tracks have only two keys. With 120 walking characters, a Linux player of the engine project took 0.211 ms on its main thread with packed clips and 0.207 ms without, which is inside the noise. Its browser player took 0.555 ms against 0.670 ms (medians of five alternating pairs).

Known costs of ACL at 30 Hz: poses move by up to 3 mm, because ACL blends sparse keys with a normalized linear blend and r188 uses slerp. Packing the seven clips takes about 75 ms.

## Solution

1. **Pack at build time.** `tools/web/build` and `tools/native/build` pack the clips of each GLB in the assets folder into the copy that ships. The packed clip is an optional glTF extension in the same file. There is no packing during loading, no second download and no compressor in the app.
2. **Use it only to draw.** `poseJoints` already makes 32-bit rows for the GPU only. `finishRig` gives the app exact values when it reads a bone. ACL replaces the key reading inside `poseJoints` and nothing else, so `bone.position` and the other public values stay exact.
3. **Use it only for crowds.** It starts when enough skeletons play packed clips in one frame. The default is 100. A crowd of 120 saves about 0.2 ms. Smaller scenes save less, and keep the exact poses of the current code.
4. **Limit the error.** The packer raises the sample rate of a clip (30, 60, 120 Hz) until the error is at most 0.5 mm. A clip that still misses the limit ships without packed data.
5. **Fall back.** Edited clips, clips made in code, files loaded from elsewhere, cubic tracks and blended actions keep the current code. An edit already calls `invalidatePose`.
6. **One settings file.** `threeblood.json` beside `package.blood` holds the settings of the app. No file means the defaults, with packing on. An unknown setting stops the build with a message.

```json
{ "animation": { "compression": true, "crowd": 100, "maxError": 0.0005 } }
```

`crowd` is the number of playing skeletons that starts the packed path. `maxError` is in meters. `three.AnimationCompression.setEnabled(false)` and `setCrowd(n)` change the first two while the app runs, in the style of `Cache`.

A package for users without a C++ compiler puts the built packer in `tools/acl/bin`. The Wasm decoder has atomics, so it also links into an app with shared memory.

Link ACL as a static library through the package `ffi` block. The engine project links Box3D this way for Linux and Wasm. For browser SIMD, ACL needs the SSE headers of Emscripten (tested on 2026-12-30).

Risks: Wasm size, the link step in each build, and a visible change when a crowd starts to use packed clips.

## Non-Goals

- A compressor inside the app.
- Packed clips for blended, additive or cubic animation.
- Morph target or camera tracks.

## Acceptance Criteria

- [x] AC-1 [local] An app with a GLB in its assets folder ships packed clips after a normal build, with no change to the app. — proof: `node test/crowd-animation.mjs` — Evidence: 2026-12-30, 7 of 7 clips of `mannequin.glb` packed, and the file stays a normal GLB for the r188 loader.
- [x] AC-2 [local] Every drawn joint of the seven stress clips is at most 0.5 mm from r188, for points 10 cm from the joint. — proof: `node test/crowd-animation.mjs` — Evidence: 2026-12-30, 0.354 mm at most, against the engine with the tracks. Linux and Wasm differ by 0.035 mm at most.
- [x] AC-3 [local] On a quiet machine, the pose pass of 1,000 characters with 100 clips takes at most 60% of its current time, on Linux and in Chromium. — proof: `bench/crowd-animation/run` — Evidence: 2026-12-30, 49% and 51% on Linux, 51% in headless Chromium.
- [x] AC-4 [local] The 120-character stress scene keeps its FPS and loading time within 3%, in seven alternating hidden pairs. — proof: seven alternating hidden pairs of the native stress app — Evidence: 2026-12-30, 868 against 867 FPS, CPU 0.46 against 0.51 ms, start 0.96 against 0.99 s (medians, two threads).
- [x] AC-5 [local] Bone values that the app reads equal r188, and an edited clip leaves the packed path. — proof: `node test/animation.mjs && node test/crowd-animation.mjs` — Evidence: 2026-12-30, both pass.
- [x] AC-6 [local] `threeblood.json` sets the defaults of the app, a wrong setting stops the build, and `AnimationCompression.setEnabled(false)` draws with the current code. — proof: `node test/crowd-animation.mjs` — Evidence: 2026-12-30, passes, with six wrong files.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Packed clips | app build → shipped GLB → GLTFLoader | New optional glTF extension | AC-1 |
| Packed sampling | mixer.update → render → `poseJoints` | Replaces `rigSample` for crowds only | AC-2, AC-3, AC-5 |
| Settings | `threeblood.json` → `tools/acl/link` → `configure()` in the entry → `three.AnimationCompression` | New, documented in `README.md` | AC-6 |

## Decisions

- 2026-12-30 (João): add ACL, automatic for crowds, with an off switch. Developers do nothing.
- 2026-12-30 (João): "automatic default on, but create a config system". The code comes before the quiet measurement: "no plan, just implement it!"
- 2026-12-30: an app decodes only clips that its own build packed. The build puts their SHA-256 in the app, because the decoder is C++ and a GLB from another source can be hostile.
- 2026-12-30 (engineering): pack at build time and not during loading, because packing in the app costs about 75 ms for seven clips.
- 2026-12-30 (engineering): the error limit is 0.5 mm. At 30 Hz the error was about 3 mm. At 120 Hz it was at most 0.4 mm.

## Execution Phases

#### Phase 1: Prove it on a quiet machine

**Status:** DONE
**Files:** bench/crowd-animation/
**Implementation:** João asked for the code first, so this phase ran last. `bench/crowd-animation/run` builds the real engine and times it. Our own sampler with one channel table per clip was not tried.

- [x] The quiet table and the crowd size are in this PRD. — proof: `bench/crowd-animation/run` — covers the go or stop decision.

#### Phase 2: Pack at build time

**Status:** DONE
**Files:** tools/acl/, tools/web/build, tools/native/build, src/loaders/gltf.blood
**Implementation:** Pin ACL and RTM by commit. Build a native packer and the two decoder libraries once for each version. Write the extension into the shipped GLB copy. Keep the source assets unchanged.

- [x] A normal build ships packed clips and the loader finds them. — proof: `node test/crowd-animation.mjs` — covers AC-1, AC-2.

#### Phase 3: Draw crowds with it

**Status:** DONE
**Files:** src/animation/rig.blood, src/animation/compression.blood, README.md
**Implementation:** Read all joints of a packed clip once in `poseJoints`. Jobs on other threads touch only their own skeleton. Add the switch.

- [x] A crowd draws with packed clips, and all fallbacks use the current code. — proof: `node test/crowd-animation.mjs` — covers AC-3, AC-4, AC-5, AC-6.
