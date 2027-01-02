# PRD-061 — Five more camera and object controls: map, pointer lock, fly, drag and trackball

**Status:** IN REVIEW
**Release:** [v1.10.0](../../releases/v1.10.0.md)
**Priority:** P2 — an app cannot drag an object, look around with a locked mouse or move over a map without its own control code (AC-1 to AC-4).
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-017 (controls), PRD-024 (host input)

## Context

ThreeBlood has `OrbitControls`, `FirstPersonControls` and `TransformControls`. r188 has six more. The numbers come from `tools/api-status.mjs`, `api/r188/usage.json` and the r188 pages, read on 2027-01-01.

| Class | Lines in r188 | Official examples, WebGL and WebGPU |
|---|---:|---:|
| `MapControls`, a preset of `OrbitControls` | 116 | 2 |
| `PointerLockControls` | 264 | 3 |
| `FlyControls` | 384 | 4 |
| `DragControls` | 452 | 2 |
| `TrackballControls` | 1,101 | 13 |

| Fact | Source |
|---|---|
| Both hosts can lock the pointer and send its movement | `src/gpu/window.blood:8`, `host/web/gpu/screen.js`, `host/blood/window.blood` |
| `test/controls.mjs` gives the same input to the r188 class in Node and to Blood, and compares the camera | `test/controls.mjs` |
| `lensflares`, `volume_fire`, `demo_hall` and `meshlets_city` use one of these classes | the r188 pages |

## Solution

1. `MapControls` uses the state of `OrbitControls` with the r188 mouse buttons, touches and `screenSpacePanning = false`.
2. `PointerLockControls.lock()` and `unlock()` use the command that the hosts have. `isLocked` follows the answer of the host, because a browser can refuse.
3. `DragControls` uses the `Raycaster`. `FlyControls` and `TrackballControls` follow their source.
4. Each class has the r188 events, in the form of the three controls that exist.
5. Add each finished name to `api/r188/checked/`, so that the [API list](../../api/) counts it.
6. Each control stores one handler function with its kind and cell in the registry, and `src/controls/input.blood` calls the stored function. An app links only the controls that it registers.

## Non-Goals

- `ArcballControls` (3,544 lines, one example).
- The package `camera_controls`, which is in the optional packages (PRD-039).
- Gamepads, and a character controller, which BloodVolt has.

## Acceptance Criteria

- [x] AC-1 [local]: `MapControls` and `TrackballControls` give the camera of r188 within 1e-9 for the same mouse, wheel, key and touch input, with damping on and off. — proof: `node test/controls.mjs` — Evidence: `map path matches r188 for 5 flag sets, worst diff 2.220446049250313e-16` (damping and screen space panning on and off) and `trackball path matches r188 for 13 flag sets and 69 frames, worst diff 2.7755575615628914e-16` (damping on and off, perspective and orthographic, each mouse button, wheel modes, keys, touches, resize and reset).
- [x] AC-2 [local]: The same for `FlyControls`, with each key and with `dragToLook`. — proof: `node test/controls.mjs` — Evidence: `fly path matches r188 for 54 frames and 4 flag sets, worst diff 0` (all 14 key codes, pointer drag to look on and off, autoForward, contextmenu and pointercancel).
- [x] AC-3 [local]: `DragControls` moves and rotates the same object to the same place as r188, also inside a turned parent, and sends the same events. — proof: `node test/controls.mjs` — Evidence: `drag path matches r188 for 9 flag sets, worst diff 1.1102230246251565e-16` (plain, turned parent, transformGroup, no recursion and rotateSpeed), with equal hoveron, hoveroff, dragstart, drag and dragend counts and object payloads, and a touch drag that ends on its release.
- [x] AC-4 [local]: `PointerLockControls` gives the camera of r188 for the same movement. `isLocked` is false after a refused lock. — proof: `node test/controls.mjs` — Evidence: `pointer lock path matches r188 for 16 frames, worst diff 1.7763568394002505e-15`. `lock()` sends the request without setting `isLocked`: a lock with no answer from the host keeps `isLocked` false and fires no lock event; the host's answer 2 sets it and fires `lock`.
- [x] AC-5 [local]: The pointer locks and unlocks in Chromium and in the native Linux host. — proof: `node test/screen.mjs` — Evidence: `browser: PointerLockControls locks and unlocks, and isLocked follows the host` and `linux: PointerLockControls locks and unlocks, and isLocked follows the host`.
- [x] AC-6 [local]: An app that uses no control links none of them: `examples/cube` is not larger than main's 3,032,662 bytes, and `examples/official/backdrop`, which uses only `OrbitControls`, is not larger than main's 4,539,059 bytes. — proof: `tools/web/build examples/cube`, `tools/web/build examples/official/backdrop`, `wc -c dist/app.wasm` — Evidence: cube main 3,032,662 bytes (934,026 gzip), branch 2,912,868 bytes (887,060 gzip); backdrop main 4,539,059 bytes (1,460,009 gzip), branch 4,443,059 bytes (1,422,181 gzip).

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Controls | host input records → `src/controls/input.blood` → the new classes → camera or object | Beside the three that exist. `MapControls` shares the code of `OrbitControls` | AC-1 to AC-4 |
| Pointer lock | `PointerLockControls.lock` → `pointerMode` → host | The command exists | AC-4, AC-5 |

## Execution Phases

#### Phase 1: Map, pointer lock and fly

**Status:** DONE
**Files:** src/controls/map.blood (new), src/controls/pointer_lock.blood (new), src/controls/fly.blood (new), test/controls.mjs, test/screen.mjs
**Implementation:** Add the r188 classes to the test first.

- [x] Three controls match r188. — proof: `node test/controls.mjs && node test/screen.mjs` — covers AC-1 for the map, AC-2, AC-4, AC-5. — Evidence: `map path matches r188 for 5 flag sets, worst diff 2.220446049250313e-16`; `fly path matches r188 for 54 frames and 4 flag sets, worst diff 0`; `pointer lock path matches r188 for 16 frames, worst diff 1.7763568394002505e-15`; `browser: PointerLockControls locks and unlocks, and isLocked follows the host`; `linux: PointerLockControls locks and unlocks, and isLocked follows the host`.

#### Phase 2: Drag and trackball

**Status:** DONE
**Files:** src/controls/drag.blood (new), src/controls/trackball.blood (new), test/controls.mjs
**Implementation:** Use the picking of `TransformControls` where it fits.

- [x] Two more controls match r188. — proof: `node test/controls.mjs` — covers AC-1, AC-3. — Evidence: `trackball path matches r188 for 13 flag sets and 69 frames, worst diff 2.7755575615628914e-16`; `drag path matches r188 for 9 flag sets, worst diff 1.1102230246251565e-16`.

#### Phase 3: Review round 1, an app without a control links none

**Status:** DONE
**Files:** src/controls/common.blood, src/controls/input.blood, src/controls/orbit.blood, src/controls/first_person.blood, src/controls/transform.blood, src/controls/map.blood, src/controls/fly.blood, src/controls/drag.blood, src/controls/pointer_lock.blood, src/controls/trackball.blood

**Implementation:** `ctlRegister` stores a handler `fn(cell: u64, what: u32, r: gpu.Record) -> ()` beside the kind and the cell. The record loops of `input.blood` call the stored handler for each job of a record, in the r188 listener order, and name no class.

- [x] An app links only the controls that it registers. — proof: the command of AC-6, then `node test/controls.mjs` and `node test/screen.mjs` — covers AC-6.

## References

- [r188 `controls`](https://github.com/mrdoob/three.js/tree/r188/examples/jsm/controls) (MIT)
