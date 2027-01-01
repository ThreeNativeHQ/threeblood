# PRD-031 — A signed Android release package works

**Closed:** 2027-01-01 at `9462b49`, archived to `done/`.

**Status:** DONE — 2027-01-01. Every phase and acceptance box verified.
**Priority:** P3 — only the debug package is tested today. Nobody ships an Android game yet (AC-1, AC-2).
**Complexity:** 1 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-007

## Context

`tools/native/build <game> <folder> android-arm64` always links with `aapt2 --debug-mode` and signs with its own debug key. João wants proof that a release package works (2026-12-31). Publishing a game is not a goal now.

Read in the code on 2026-12-31, not yet run:

- `GameActivity.java` passes the `STRESS_` settings to the host only in a debug package.
- `host/blood/gpu.blood` refuses a CPU graphics adapter without `STRESS_CPU_ADAPTER`. The CI emulator has only such an adapter (lavapipe). So a release package would stop there with "refusing the CPU adapter".
- The `phone` and `touch` tests read `files/host.log` with `run-as`, which Android permits only for a debug package. A release test must use the screen and the process.

## Solution

1. `ANDROID_KEY=<keystore>` and `ANDROID_KEY_PASSWORD` select a release build: no `--debug-mode`, and `apksigner` signs with that key. It reads the password with `env:`, so the password is not in the process list. Without `ANDROID_KEY`, the build stays as it is.
2. `GameActivity` accepts `STRESS_CPU_ADAPTER` in each package. All other settings stay limited to a debug package.
3. A new mode, `node test/platforms.mjs release android <programs> <pictures>`, removes the debug app, installs the release cube and starts it. It checks the picture on the screen, goes to the background and back, and checks again.
4. The CI job `linux` makes a temporary key and builds the release cube. The job `android` runs the new mode.

An engine on top of ThreeBlood calls the same script, so its command gets the release build from the environment after it pins the next ThreeBlood release.

## Non-Goals

- AAB files, Play Store upload, and the name, icon, package id and version of a game.
- iPhone builds, and a macOS or iOS export from the engine download.
- Speed on a real phone.

## Acceptance Criteria

- [x] AC-1 [local]: With `ANDROID_KEY`, the package is not debuggable and has the signature of that key. — proof: `aapt2 dump badging` and `apksigner verify --print-certs` on `threeblood.apk` — Evidence: 2026-12-31, release cube at `db6d26c`: `aapt2 dump badging` has no `application-debuggable` (the debug cube has it), and `apksigner verify --print-certs` gives `CN=threeblood`, SHA-256 `d6ac3aed0ab344b6bdcf727d00e1eac9a6f7a851c68425b5215e06d4ec44292b`, the same as `keytool -list -v` of the release key.
- [x] AC-2 [shared]: The release cube draws, stays alive in the background and draws after the return. — proof: job `android` in `platforms.yml`, step `Release package` — Evidence: 2026-12-31, run 53059551798 at `db6d26c`, step `Release package`: `release-start has 56.8% background and 35.3% cube`, `release-return has 61.0% background and 31.1% cube`.
- [x] AC-3 [shared]: The debug package still passes its picture and touch tests. — proof: job `android` in `platforms.yml`, steps `Draw` and `Touch, background and return` — Evidence: 2026-12-31, run 53059551798 at `db6d26c`: `Draw` ends cube, gpu and stress on `llvmpipe (LLVM 21.1.8, 256 bits)` with 300, 300 and 150 frames and `gpu: 64 readback values are exact`; `Touch, background and return` shows `screen-start covers 43.9%`, `a touch`, `screen-return covers 43.5%`, `a touch after the return`.
- [x] AC-4 [local]: A missing key file or a wrong password stops the build with an error and leaves no package. — proof: `tools/native/build examples/cube <folder> android-arm64` with each fault — Evidence: 2026-12-31: a missing key exits 1 with `ANDROID_KEY /tmp/tb031/keys/nope.key is not a file`, and a wrong password exits 2 with `Failed to load signer "signer #1"` and `keystore password was incorrect`; the output folder holds no package in either case.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Release package | `ANDROID_KEY=… tools/native/build <game> <folder> android-arm64` | Added beside the debug package, which stays the default | AC-1, AC-2 |

## Decisions

- 2026-12-31 (engineering): no AAB. Only a store needs it, and João does not want to export now. Add it when a game goes to the Play Store.
- 2026-12-31 (engineering): `STRESS_CPU_ADAPTER` works in a release package. It only permits a slow graphics adapter, and the emulator test needs it.

## Execution Phases

#### Phase 1: The release package runs in the emulator

**Status:** DONE — 2027-01-01.
**Files:** tools/native/build, host/platforms/android/GameActivity.java, test/platforms.mjs, test/platforms/build, .github/workflows/platforms.yml, README.md
**Implementation:** Write the `release` mode first and run it on a release package without the change in `GameActivity`. It must fail on the CPU adapter. Then make the change.

- [x] The release cube passes in the emulator, and the debug tests stay green. — proof: job `android` in `platforms.yml` — covers AC-1 to AC-4.
