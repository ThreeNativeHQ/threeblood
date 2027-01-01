# PRD-033 — A game sets its name, id, version and icon for Android and iPhone

**Status:** NOT STARTED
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

- [ ] AC-1 [shared]: Two games with different ids are installed together in the Android emulator, and each one draws. — proof: job `android` in `platforms.yml` — Evidence: pending.
- [ ] AC-2 [local]: The Android debug and release packages have the name, id, version, build number and icon. — proof: `node test/app-settings.mjs android`, which reads them with `aapt2 dump badging` — Evidence: pending.
- [ ] AC-3 [shared]: The simulator app has the name, id, version and icon, and draws. — proof: job `ios` in `platforms.yml` — Evidence: pending.
- [ ] AC-4 [shared]: The stress scene, which has `.glb` models, links for a real iPhone, and its `Info.plist` has the values. It does not run. — proof: job `ios` in `platforms.yml` — Evidence: pending.
- [ ] AC-5 [local]: A wrong id, version, build number or icon, and an unknown name in `app`, each stop the build with a message that names the setting. Quotes, `&`, `<` and letters such as `ã` in the name arrive unchanged. — proof: `node test/app-settings.mjs` — Evidence: pending.
- [ ] AC-6 [local]: A game on the web and on Linux reads the values with `three.AppSettings`, also through a minimal test engine with `ENGINE=<folder>`. Without `app`, the packages have the values of today. — proof: `node test/app-settings.mjs` — Evidence: pending.

## Blocked on

- A run on a real iPhone, and iPhone signing. — unblocked by João, with an iPhone, a Mac with Xcode and an Apple account.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| App settings | `threeblood.json` → `tools/acl/pack.cpp` → `tools/native/build` and `tools/web/build` | One reader, extended | AC-2, AC-5, AC-6 |
| iPhone with models | `tools/native/build <game> <folder> ios-arm64` → `tools/acl/build` | New target | AC-4 |

## Execution Phases

#### Phase 1: The settings reach the packages and the game

**Status:** NOT STARTED
**Files:** tools/acl/pack.cpp, tools/acl/build, tools/workspace, tools/native/build, tools/web/build, host/platforms/, src/ (one small file), test/app-settings.mjs, test/app-settings/
**Implementation:** Write the failing test first. The Android work runs on Linux, so prove it locally.

- [ ] `node test/app-settings.mjs` passes. — covers AC-2, AC-5, AC-6.

#### Phase 2: CI proves the emulator, the simulator and the iPhone link

**Status:** NOT STARTED
**Files:** .github/workflows/platforms.yml, test/platforms.mjs, README.md
**Implementation:** Run the workflow on the branch with `gh workflow run platforms.yml --ref <branch>`. The README gets the settings, how an engine uses them, the `keytool` command for an Android key, and a warning to back up that key.

- [ ] The jobs `android`, `ios` and `compare` are green on the branch. — covers AC-1, AC-3, AC-4.
