# PRD-022 — Environment maps and sky

**Closed:** 2026-12-28 at `0e07179`, archived to `done/`.

**Status:** DONE — 2026-12-28. Every phase and acceptance box verified.
**Priority:** P2 — Physical materials need image light to look right.
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-015, PRD-018
**Lane:** leanpi. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-022.md)

## Context

Materials after PRD-018 accept an environment map, but nothing can load or filter one.

## Solution

- Port `PMREMGenerator` on compute or render passes, with the r188 cube UV layout.
- `scene.environment`, `scene.background`, blur, intensity and rotation follow r188.
- Port `HDRLoader`, `UltraHDRLoader` and `HDRCubeTextureLoader`. Decode in Blood, so both hosts share the code.
- Port `RoomEnvironment` and `SkyMesh`.
- Cache a filtered map by its source texture and version.

**Files this lane owns:** `src/environment/`, `src/loaders/hdr.blood`, `src/loaders/ultrahdr.blood`, `test/environment.mjs`, `test/environment/`

## Acceptance Criteria

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 022` — Evidence: 80 of 80 members, 2026-12-28.
- [x] AC-2 [local] Decoded HDR pixels equal the r188 values, and a truncated file gives an error. — proof: `node test/environment.mjs` — Evidence: 5 HDR files in two types byte-equal, 6 bad files and every cut of an HDR and an UltraHDR file give an error.
- [x] AC-3 [local] A rough and a smooth metal sphere under `RoomEnvironment` and under an HDR map match r188 on 99% of pixels within 4 levels. — proof: `node test/environment.mjs` — Evidence: 100.00% in cases 23, 25 and 0 to 8, browser and native.
- [x] AC-4 [local] A static environment is filtered once, and the native host gives the same pictures. — proof: `node test/environment.mjs` — Evidence: the last frame of each of the 31 cases has at most 2 render passes and makes 0 GPU objects; native 100.00% in all 31.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Image light | `scene.environment = texture` → PMREM → material | New | AC-3 |

## Decisions

- 2026-12-28 (Claude, AFK): methods of `PMREMGenerator` that draw take the renderer as the first argument, because a Blood app owns the renderer as a value.
- 2026-12-28 (Claude, AFK): a cut HDR file is an error. r188 leaves the rest of the picture black.
- 2026-12-28 (Claude, AFK): `RectAreaLightTexturesLib.init()` and `RectAreaLightNode.setLTC()` do nothing, because the engine has the tables.

## Execution Phases

#### Phase 1: Loading

**Status:** DONE
**Implementation:** HDR, UltraHDR and HDR cube files.

- [x] Decoded pixels match r188 — proof: `node test/environment.mjs` — covers AC-2.

#### Phase 2: Filtering and sky

**Status:** DONE
**Implementation:** PMREM, background, `RoomEnvironment`, `SkyMesh`.

- [x] Pictures match r188 in both hosts — proof: `node test/environment.mjs` — covers AC-1, AC-3, AC-4.
