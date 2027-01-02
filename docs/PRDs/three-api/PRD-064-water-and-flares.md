# PRD-064 — Water surfaces and lens flares

**Status:** NOT STARTED
**Release:** [v1.12.0](../../releases/v1.12.0.md)
**Priority:** P2 — an app has no water surface, and three official examples wait for these three files (AC-1 to AC-3).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-020 (reflector), PRD-061 (`FlyControls` for the page `lensflares`)

## Context

The numbers come from `tools/api-status.mjs`, `api/r188/usage.json` and the r188 pages, read on 2027-01-01.

| r188 file | Class | Lines | Example |
|---|---|---:|---|
| `objects/WaterMesh` | `WaterMesh`: a sea with waves and sun | 218 | `ocean` |
| `objects/Water2Mesh` | `WaterMesh`: a pool with a flow, reflection and refraction | 236 | `water` |
| `objects/LensflareMesh` | `LensflareMesh`, `LensflareElement` | 382 | `lensflares` |

The parts exist: `reflector()`, `viewportSharedTexture()`, `SkyMesh`, `bloom` and `copyFramebufferToTexture`. The examples `mirror` and `lanterns` draw a flat reflection already.

## Solution

1. Port the three files with their option names and defaults.
2. **Two classes have one name.** r188 separates them by the import path, and Blood has one namespace. `WaterMesh` is the class of `WaterMesh.js`. The other one is `Water2Mesh`, the name of its file. It goes into the [differences](../../api/differences.md).
3. Port the three examples.
4. Add each finished name to `api/r188/checked/`, so that the [API list](../../api/) counts it.

## Non-Goals

- Waves that move objects, foam and water under the surface.
- The WebGL classes `Water`, `Water2` and `Lensflare`.

## Acceptance Criteria

- [ ] AC-1 [local]: `ocean` matches r188 in at least 99.9% of the pixels within 2 levels, in the browser and natively. — proof: `ONLY=ocean node test/official.mjs` — Evidence: pending.
- [ ] AC-2 [local]: `water` matches r188 in the same way. — proof: `ONLY=water node test/official.mjs` — Evidence: pending.
- [ ] AC-3 [local]: `lensflares` matches r188 in the same way, and a flare behind an object is gone, as in r188. — proof: `ONLY=lensflares node test/official.mjs` and `node test/effects.mjs` — Evidence: pending.
- [ ] AC-4 [local]: The GPU time of `ocean` and `water` is at most 1.05 times that of r188. — proof: seven alternating pairs on both pages — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Water | app → `WaterMesh.new(geometry, options)` → `reflector` | New classes on the reflection that exists | AC-1, AC-2, AC-4 |
| Flares | app → `light.add(LensflareMesh)` | New | AC-3 |

## Execution Phases

#### Phase 1: Water

**Status:** NOT STARTED
**Files:** src/addons/water.blood (new), examples/official/ocean/ (new), examples/official/water/ (new)
**Implementation:** Write the two comparisons first.

- [ ] Both kinds of water match r188. — proof: `ONLY=ocean,water node test/official.mjs` — covers AC-1, AC-2, AC-4.

#### Phase 2: Lens flares

**Status:** NOT STARTED
**Files:** src/addons/lensflare.blood (new), examples/official/lensflares/ (new), test/effects.mjs
**Implementation:** r188 tests if the light is visible with a copy of 16 by 16 pixels of the frame. Keep this method.

- [ ] Flares match r188. — proof: `ONLY=lensflares node test/official.mjs && node test/effects.mjs` — covers AC-3.

## References

- [r188 `objects`](https://github.com/mrdoob/three.js/tree/r188/examples/jsm/objects) (MIT)
