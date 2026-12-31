# PRD-031 — A signed Android release package works

**Status:** NOT STARTED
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

- [ ] AC-1 [local]: With `ANDROID_KEY`, the package is not debuggable and has the signature of that key. — proof: `aapt2 dump badging` and `apksigner verify --print-certs` on `threeblood.apk` — Evidence: pending.
- [ ] AC-2 [shared]: The release cube draws, stays alive in the background and draws after the return. — proof: job `android` in `platforms.yml`, step `Release package` — Evidence: pending.
- [ ] AC-3 [shared]: The debug package still passes its picture and touch tests. — proof: job `android` in `platforms.yml`, steps `Draw` and `Touch, background and return` — Evidence: pending.
- [ ] AC-4 [local]: A missing key file or a wrong password stops the build with an error and leaves no package. — proof: `tools/native/build examples/cube <folder> android-arm64` with each fault — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Release package | `ANDROID_KEY=… tools/native/build <game> <folder> android-arm64` | Added beside the debug package, which stays the default | AC-1, AC-2 |

## Decisions

- 2026-12-31 (engineering): no AAB. Only a store needs it, and João does not want to export now. Add it when a game goes to the Play Store.
- 2026-12-31 (engineering): `STRESS_CPU_ADAPTER` works in a release package. It only permits a slow graphics adapter, and the emulator test needs it.

## Execution Phases

#### Phase 1: The release package runs in the emulator

**Status:** NOT STARTED
**Files:** tools/native/build, host/platforms/android/GameActivity.java, test/platforms.mjs, test/platforms/build, .github/workflows/platforms.yml, README.md
**Implementation:** Write the `release` mode first and run it on a release package without the change in `GameActivity`. It must fail on the CPU adapter. Then make the change.

- [ ] The release cube passes in the emulator, and the debug tests stay green. — proof: job `android` in `platforms.yml` — covers AC-1 to AC-4.
