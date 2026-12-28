# PRD-022 — Environment maps and sky

**Status:** NOT STARTED
**Priority:** P2 — Physical materials need image light to look right.
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-015, PRD-018
**Lane:** leanpi. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-022.md)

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

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 022` — Evidence: pending.
- [ ] AC-2 [local] Decoded HDR pixels equal the r188 values, and a truncated file gives an error. — proof: `node test/environment.mjs` — Evidence: pending.
- [ ] AC-3 [local] A rough and a smooth metal sphere under `RoomEnvironment` and under an HDR map match r188 on 99% of pixels within 4 levels. — proof: `node test/environment.mjs` — Evidence: pending.
- [ ] AC-4 [local] A static environment is filtered once, and the native host gives the same pictures. — proof: `node test/environment.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Image light | `scene.environment = texture` → PMREM → material | New | AC-3 |

## Execution Phases

#### Phase 1: Loading

**Status:** NOT STARTED
**Implementation:** HDR, UltraHDR and HDR cube files.

- [ ] Decoded pixels match r188 — proof: `node test/environment.mjs` — covers AC-2.

#### Phase 2: Filtering and sky

**Status:** NOT STARTED
**Implementation:** PMREM, background, `RoomEnvironment`, `SkyMesh`.

- [ ] Pictures match r188 in both hosts — proof: `node test/environment.mjs` — covers AC-1, AC-3, AC-4.
