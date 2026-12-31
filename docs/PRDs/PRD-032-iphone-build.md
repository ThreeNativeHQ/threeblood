# PRD-032 — CI builds for a real iPhone, and Apple builds need only the compiler of Xcode

**Status:** NOT STARTED
**Priority:** P3 — it finds iPhone build faults early and prepares the Mac download of the engine. Nobody ships an iPhone game now (AC-1, AC-3).
**Complexity:** 1 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-007, PRD-031 (the same files)

## Context

João, 2026-12-31: a PRD for the gaps that CI can cover. CI builds and runs the macOS app and the iOS simulator app today. Read in the code on 2026-12-31, not yet run:

- No target builds for a real iPhone. The parts exist: Blood 0.0.23 has `ios-arm64`, and wgpu-native 29.0.1.1 has `wgpu-ios-aarch64-release.zip`. SDL builds from source, as for the simulator.
- For macOS and iOS, `tools/native/build` always compiles the sound library with Rust. Linux, Windows and Android accept a ready library, so the engine download works there without Rust.
- Outside CI, `tools/native/build` stops without Clang 23.1.7. CI sets `CI`, so no job shows that a Mac with only Xcode is refused.

## Solution

1. Add the target `ios-arm64` to `tools/native/setup` and `tools/native/build`, beside `ios-sim-arm64`. It uses the `iphoneos` SDK, the Rust target `aarch64-apple-ios` and `CFBundleSupportedPlatforms` = `iPhoneOS`. The app has no signature.
2. For the three Apple targets, compile the sound library only when its source folder is there, as for Linux.
3. Limit the check for Clang 23.1.7 to the targets that build on Linux.
4. The CI job `ios` also builds the cube for `ios-arm64` and checks the program. It does not run it.

## Non-Goals

- Signing, TestFlight, the App Store and an Apple account.
- A new Mac download. PRD-035 of the engine on top of ThreeBlood does that.

## Acceptance Criteria

- [ ] AC-1 [shared]: The cube links for a real iPhone: the program is arm64 for the platform `IOS`, not `IOSSIMULATOR`. — proof: job `ios` in `platforms.yml`, step `Build for a real iPhone`, with `xcrun vtool -show-build` — Evidence: pending.
- [ ] AC-2 [shared]: The macOS and simulator apps still give the pictures of Linux. — proof: jobs `macos`, `ios` and `compare` in `platforms.yml` — Evidence: pending.
- [ ] AC-3 [shared]: Without the variable `CI`, without the sound source and with a ready sound library, the cube builds for macOS with the Clang of Xcode, and `cargo` is not called. — proof: job `macos` in `platforms.yml`, step `Build as a Mac user` — Evidence: pending.

## Blocked on

- A run on a real iPhone: picture, touch, sound and indirect draws. The simulator has no indirect draws. — unblocked by João, with an iPhone, a Mac with Xcode and an Apple account.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| iPhone build | `tools/native/build <game> <folder> ios-arm64` | New target beside the simulator | AC-1 |
| Ready sound library on a Mac | An engine download calls `tools/native/build` | Same rule as Linux, Windows and Android | AC-3 |

## Decisions

- 2026-12-31 (engineering): the iPhone build proves that the code compiles and links. It does not prove that the app runs.

## Execution Phases

#### Phase 1: Both builds pass in CI

**Status:** NOT STARTED
**Files:** tools/native/setup, tools/native/build, host/platforms/ios/Info.plist, .github/workflows/platforms.yml, README.md
**Implementation:** Add the two CI steps first and record how each fails. Then change the scripts.

- [ ] The `platforms` run of the branch is green with both new steps. — proof: `gh workflow run platforms.yml --ref <branch>` — covers AC-1 to AC-3.
