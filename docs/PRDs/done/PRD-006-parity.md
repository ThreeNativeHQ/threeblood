# PRD-006 — Add-ons, audio and the v1 release check

**Status:** DONE
**Priority:** P2 — v1 ends when the whole work list and the release build pass.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-004, PRD-010, PRD-016, PRD-017, PRD-018, PRD-019, PRD-020, PRD-021, PRD-022, PRD-023
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-006.md)

## Context

The other PRDs cover core classes and the most used add-ons. A few loaders, geometries, utilities and the audio classes are left. No check proves that a new user can build a project from a clean machine.

## Solution

- Port the add-ons of the work list from `node_modules/three/examples/jsm/`, most used first.
- Audio goes through one more host module: the browser uses Web Audio, the native host uses one Rust audio crate.
- The release check copies the SDK into an empty folder, builds the cube, the arena and the stress scene for the web and for Linux, and runs them.
- `docs/api/differences.md` lists every signature difference and every skipped member with its reason. `tools/api-status.mjs` generates it.

**Files this lane owns:** `src/addons/`, `src/audio/`, `host/web/gpu/audio.js`, `host/native/src/audio.rs`, `test/addons.mjs`, `test/addons/`, `test/release.mjs`

## Non-Goals

- Add-ons that fewer than three WebGPU examples use.
- Safari, Android and XR devices. PRD-007 has them.

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 006` — 2026-12-29 · 197/197 members accounted for.
- [x] AC-2 [local] Each add-on gives the r188 data or picture for its fixture. — proof: `node test/addons.mjs` — 2026-12-29 · BufferGeometryUtils, PLYLoader and OBJLoader matched r188.
- [x] AC-3 [local] Audio nodes get the same gain, position and play state as r188. — proof: `node test/audio.mjs` — 2026-12-29 · Gain, position, playback state and delays matched r188. Analyser peak bin 18, maximum bin difference 1.
- [x] AC-4 [local] A clean folder builds and runs the three example apps for the web and for Linux. — proof: `node test/release.mjs` — 2026-12-29 · Clean web and Linux runs for cube, arena and stress produced 2/2, 8277/7989 and 11539/10718 distinct colors respectively.
- [x] AC-5 [local] The status chart has no gray or amber cell in v1, and the differences page lists each exception. — proof: `node tools/api-status.mjs --check && node test/release.mjs` — 2026-12-29 · 4,383/4,383 v1 members accounted for, zero unchecked. The generated chart and differences page passed the drift check.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Release | Clean Blood project → web and Linux apps | New | AC-4 |

## Decisions

- 2026-12-28 (coordinator): **Audio lifetime.** `AudioContext.close()` and `AudioNode.dispose()` free the host objects after the last sound, listener or filter that uses them. The sounds of a disposed listener stop and detach. r188 leaves this to its garbage collector.
- 2026-12-28 (coordinator): **Long clips.** Samples go to the host in parts of 1,048,576, because one GPU stream command holds 2^24 words at most.

## Execution Phases

#### Phase 1: Add-ons

**Status:** DONE
**Implementation:** Loaders, geometries, utilities, pipelines.

- [x] Add-ons match r188 — proof: `node test/addons.mjs` — covers AC-1, AC-2.

#### Phase 2: Audio

**Status:** DONE
**Implementation:** Listener, audio, positional audio, analyser.

- [x] Audio state matches r188 — proof: `node test/audio.mjs` — covers AC-3.

#### Phase 3: Release

**Status:** DONE
**Implementation:** Clean builds and the final status.

- [x] The release check passes — proof: `node test/release.mjs` — covers AC-4, AC-5.
