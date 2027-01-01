# PRD-033 — A game sets its name, id, version and icon for Android and iPhone

**Status:** DONE — 2027-01-01. Every phase and acceptance box verified.
**Priority:** P2 — every exported game is named "ThreeBlood" and has the id `org.threeblood.app`, so two games replace each other on one phone (AC-1, AC-3).
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-027 (`threeblood.json`), PRD-031, PRD-032

## Context

João approved the plan on 2026-12-31. Read in the code on 2026-12-31:

- `host/platforms/android/AndroidManifest.xml` and `host/platforms/ios/Info.plist` have one fixed name, id and version, and no icon.
- `tools/acl/pack.cpp` is the only reader of `threeblood.json`, and refuses each setting other than `animation`.
- `tools/acl/build` has no `ios-arm64` line, so a game with a `.glb` file stops with `unknown target ios-arm64`.

## Solution

```json
{ "app": { "name": "My Game", "id": "com.me.mygame", "version": "1.0", "build": 1, "company": "Me", "icon": "icon.png" } }
```

1. The reader in `tools/acl/pack.cpp` also takes `app`. A wrong value stops the build and names the setting. Each field is optional. Text goes into XML, a property list and Blood source, so each of the three gets its own escape.
2. Android: name, id, version, build number and icon go into the debug and the release package, through `aapt2` and its options where they exist. The Java class keeps its package name.
3. iPhone: the same values go into the simulator app and the app for a real iPhone.
4. `tools/acl/build` gets the target `ios-arm64`.
5. A game reads the values with `three.AppSettings.name()`, `id()`, `version()`, `build()` and `company()`, on the web and natively. r188 has no such API. It is an addition, like `three.AnimationCompression`.
6. All work is in the scripts that an engine already calls with `ENGINE=<folder>`. An engine writes no packaging code.
7. Without `app`, a package has the values of today.

## Non-Goals

- Play Store bundles (AAB), App Store uploads and iPhone signing.
- Names and icons for Windows, macOS, Linux and web pages.

## Acceptance Criteria

- [x] AC-1 [shared]: Two games with different ids are installed together in the Android emulator, and each one draws. — proof: job `android` in `platforms.yml` — Evidence: Run 53083558621 at `9619c2e`. The emulator found both `org.threeblood.first` and `org.threeblood.second` before launch. Each drew 300 frames on llvmpipe. Both pictures matched the default cube exactly.
- [x] AC-2 [local]: The Android debug and release packages have the name, id, version, build number and icon. — proof: `node test/app-settings.mjs android`, which reads them with `aapt2 dump badging` — Evidence: At `9619c2e`, both APKs have `org.threeblood.first`, version `2.3.4`, build `42`, label `Jãm "Sky" & <Sea> \ North` and `res/drawable-nodpi-v4/app_icon.png`. Only the debug APK has `application-debuggable`.
- [x] AC-3 [shared]: The simulator app has the name, id, version and icon, and draws. — proof: job `ios` in `platforms.yml` — Evidence: Run 53083558621 at `9619c2e`. The simulator package had `Jãm "Sky" & <Sea> \ North`, `org.threeblood.first`, version `2.3.4`, build `42` and `AppIcon.png`. It drew 300 frames. The largest pixel difference from the default cube was 0.
- [x] AC-4 [shared]: The stress scene, which has `.glb` models, links for a real iPhone, and its `Info.plist` has the values. It does not run. — proof: job `ios` in `platforms.yml` — Evidence: Run 53083558621 at `9619c2e`. The stress build packed 7 of 7 clips in `mannequin.glb`. The app contained the model and icon. Its plist passed the same checks as AC-3. The unsigned link gave `architecture: arm64`, `platform IOS`, `minos 17.4` and `sdk 18.5`.
- [x] AC-5 [local]: A wrong id, version, build number or icon, and an unknown name in `app`, each stop the build with a message that names the setting. Quotes, `&`, `<` and letters such as `ã` in the name arrive unchanged. — proof: `node test/app-settings.mjs` — Evidence: At `9619c2e`, all nine invalid inputs exited 1. The messages named `app.id`, `app.version`, `app.build`, `app.icon` or `app.unknown`. The name with quotes, ã, &, angle brackets and a backslash passed the Blood and Android checks.
- [x] AC-6 [local]: A game on the web and on Linux reads the values with `three.AppSettings`, also through a minimal test engine with `ENGINE=<folder>`. Without `app`, the packages have the values of today. — proof: `node test/app-settings.mjs` — Evidence: At `9619c2e`, Linux saved a frame and Wasm started in all three cases (defaults, direct build and test engine). The game checked all five getters. The default APK has `ThreeBlood`, `org.threeblood.app`, version `1.0`, build `1` and an empty icon. Run 53083558621 also checked the default simulator name, id, version and build.

## Blocked on

- A run on a real iPhone, and iPhone signing. — unblocked by João, with an iPhone, a Mac with Xcode and an Apple account.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| App settings | `threeblood.json` → `tools/acl/pack.cpp` → `tools/native/build` and `tools/web/build` | One reader, extended | AC-2, AC-5, AC-6 |
| iPhone with models | `tools/native/build <game> <folder> ios-arm64` → `tools/acl/build` | New target | AC-4 |

## Execution Phases

#### Phase 1: The settings reach the packages and the game

**Status:** DONE
**Files:** tools/acl/pack.cpp, tools/acl/build, tools/workspace, tools/native/build, tools/web/build, host/platforms/, src/ (one small file), test/app-settings.mjs, test/app-settings/
**Implementation:** Write the failing test first. The Android work runs on Linux, so prove it locally.

- [x] `node test/app-settings.mjs` passed at `9619c2e` with exit 0. The Android-only check also exited 0. — covers AC-2, AC-5, AC-6.

#### Phase 2: CI proves the emulator, the simulator and the iPhone link

**Status:** DONE
**Files:** .github/workflows/platforms.yml, test/platforms.mjs, README.md
**Implementation:** Run the workflow on the branch with `gh workflow run platforms.yml --ref <branch>`. The README gets the settings, how an engine uses them, the `keytool` command for an Android key, and a warning to back up that key.

- [x] All seven jobs passed in [run 53083558621](https://github.com/ThreeNativeHQ/threeblood/actions/runs/53083558621) at `9619c2e`. The Android and iOS pictures matched Linux within 8 levels for 100.000% of cube pixels, 99.978% of GPU pixels and 99.993% and 99.991% of stress pixels, respectively. — covers AC-1, AC-3, AC-4.
