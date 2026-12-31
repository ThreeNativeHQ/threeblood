# PRD-007 — One native host in Blood for Linux, Windows, macOS, Android and iOS, with a CI job for each

**Status:** DONE
**Priority:** P1 — João asked for Windows, mobile and a platform check on 2026-12-30, and only Linux and the browser run today.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-006 (done)

## Context

A host opens the window, sends input and time to the app, and gives the frame commands to the GPU. The native host is now a Rust program of about 6,000 lines in `host/native/`. It works on Linux only. João wants Blood for everything, with other languages only where Blood cannot do the work (2026-12-30).

**Blood can do it.** Blood calls C libraries without any C code of ours. Two finished libraries cover the work, and both publish builds for all five platforms:

- [`wgpu-native`](https://github.com/gfx-rs/wgpu-native) v29.0.1.1: the C interface of the `wgpu` library that the Rust host uses.
- [SDL3](https://github.com/libsdl-org/SDL) 3.4.22: window, keyboard, pointer, touch, gamepads, sound output and microphone.

A test program of about 90 lines, only in Blood 0.0.23, opened SDL3, listed the graphics cards and made a GPU device through a callback (2026-12-30):

| Platform | Result |
|---|---|
| Linux x64 | ✅ Runs. SDL window, and a Vulkan device on the RTX 2080 |
| Windows x64 | ✅ Builds from Linux and runs under Wine with a Vulkan device. ⚠️ The window was not made, because the test used the SDL driver without a display. Real Windows is unverified |
| Android ARM64 | ✅ Links as `libmain.so` with `SDL_main`, the form that SDL expects in an APK. ⚠️ Not run |
| macOS, iOS | ⚠️ Not tried. Both need a Mac, and CI has them |

The app half is ready too. The cube, GPU test and stress apps build for Windows, and their pictures under Wine had 0 of 921,600 pixels different from Linux. The cube builds for Android.

**What the test program showed**

- A callback needs `@c_fn("name")` and a service with `@c_symbol("name")`. A C struct passed by value needs `move` in both places.
- `Link` has no Android entry. The libraries for Android go under `common`.
- Blood has only an ARM64 target for Android, and iOS gets a static library that Xcode links.

**CI:** the repository is public. A probe started the Linux and Windows jobs within seconds and both passed. The macOS job was still in the queue when this PRD was written ([run](https://github.com/ThreeNativeHQ/threeblood/actions/runs/52874756409)).

## Solution

Write the host in Blood under `host/blood/`, and build it with the app into one program. The host then calls the app directly and does not load it as a dynamic library. iOS needs this, because Blood makes only static libraries there. The app source, the public API and the frame commands stay the same.

| Part | Now | Then |
|---|---|---|
| GPU commands | Rust, `wgpu` 31 | Blood, `wgpu-native` 29 |
| Window, input, gamepads, microphone | Rust, `winit`, `gilrs`, ALSA | Blood, SDL3 |
| Image decoding | Rust crates | Blood `image` package |
| Sound graph (filters, 3D sound, analyser) | Rust, `web-audio-api` | **Workaround:** the same Rust code behind a small C interface. SDL3 only plays samples, and Blood has no ready sound graph with HRTF |
| Browser host | JavaScript | JavaScript. A browser gives Wasm no direct access to WebGPU or the page |

Linux comes first, because the Rust host there is the reference for pictures and speed. Delete the Rust host only after the Blood host passes the same tests at the same speed.

One workflow, `.github/workflows/platforms.yml`, has one job for each platform. It runs on a push to `main` and by hand, with read-only permissions, pinned versions with checksums, a time limit for each job and only standard runners. Linux draws the reference pictures. A last job compares the others with them and uploads all.

**Risks**

- `wgpu-native` is two versions behind the Rust host. A shader or feature can behave differently. The picture tests find this.
- The commands carry WebGPU names as text, and `wgpu-native` needs numbers. Generate that table from its header. Do not type it by hand.
- The Android emulator in CI is x64 and the app is ARM64. The emulator translates it, and both Android tests pass in CI (AC-6, AC-7).
- macOS and iOS have no local check, so each fix waits for a macOS runner. Do all work that Linux can prove first, and keep the compile step and the picture step apart in the log.
- CI draws on software or virtual GPUs. It proves correct pictures, not speed.

Apply the [r188 compatibility and measurement rules](../README.md).

## Non-Goals

- Direct Vulkan, Direct3D or Metal code.
- A new sound graph in Blood. It gets its own PRD if João wants the last Rust code gone.
- Store release, signing, notarization and installers.
- Tests on a real Mac or iPhone. CI is the only check for macOS and iOS for now.
- Windows ARM64, Intel Macs, 32-bit phones and phone browsers.

## Acceptance Criteria

A picture **matches** when at least 99% of its pixels are within 8 of 255 levels of the Linux picture from the same run, and the scene covers at least 2% of it. CI draws the unchanged cube, GPU test and stress apps.

Each platform job, macOS and iOS included, runs the same **smoke test**:

1. The app starts, draws 300 frames (150 for stress on Android) and exits with code 0, with no GPU error in the log.
2. The number of live GPU objects is the same after frame 100 and after the last frame.
3. The pictures of all three apps match. The job log shows the share of different pixels and the largest difference.
4. The bytes that the GPU test app reads back are exactly the expected ones.
5. The job uploads the picture, the Linux picture and a picture of the differences, also when it fails.

- [x] AC-1 [local]: On Linux, the Blood host passes every test that the Rust host passes: pictures, errors, windows, input, sound and microphone. — proof: `node test/gpu.mjs`, `native.mjs`, `screen.mjs`, `inputs.mjs`, `audio.mjs` and `capture.mjs` — Evidence: 2026-12-30, after the deletion and on top of v1.4.0: all six exit 0. The Blood tests of the host pass too. Full screen is unverified, because this PC has no `xfwm4`.
- [x] AC-2 [local]: The stress scene is at most 2% slower than with the Rust host, as the median of three alternating pairs on the desktop. Frame p50, p95 and peak memory are recorded for both hosts and the browser. — proof: `python3 tools/stress-gate.py measure`, three alternating pairs — Evidence: 2026-12-30, RTX 2080, the same app source from v1.4.0, hidden display, no void run. Frame p50 of Rust and Blood in ms: 0.941 and 0.950, 1.007 and 0.967, 1.000 and 0.953. The median pair is 3.97% faster. Frame p95: 1.055 and 1.326, 1.332 and 1.431, 1.643 and 1.229, with a median of +7.43% and a spread of −25% to +26%, because other programs ran (load 5 to 11). The Rust host ran with its default of two threads and reports the longer one, 0.499 ms p50. The Blood host does all the work on one thread, 0.694 ms p50 (medians). The GPU is the limit of this scene. A scene that the processor limits can be slower than with two threads, and this is not measured. Peak memory (PSS): Rust 205 MiB, Blood 189 MiB, Chromium 668 MiB. The browser has frame p50 1.025 ms and p95 1.465 ms in [the official round](../../performance/README.md) of 2026-12-29, not measured again here.
- [x] AC-3 [local]: The Rust window, input, image and GPU code is deleted. Only the sound library stays in Rust. — proof: `tools/native/build examples/cube <out>` and the AC-1 tests after the deletion — Evidence: 2026-12-30, `host/native/` holds only `sound/`, and the build and the tests of AC-1 pass.
- [x] AC-4 [shared · push to `main`]: Windows x64 (Direct3D 12) and macOS ARM64 (Metal) pass the smoke test. — proof: `platforms.yml`, jobs `windows` and `macos` — Evidence: [run 52923256828](https://github.com/ThreeNativeHQ/threeblood/actions/runs/52923256828) on `main` at 3e41b21, 2026-12-31. Each app drew 300 frames with the same live objects at frames 100 and 300 (20, 42, 146), and the 64 readback values are exact. Pixels within 8 levels for cube, gpu and stress: Windows 100%, 99.978% and 99.988%, macOS 100%, 99.978% and 99.991%. The largest difference is 124.
- [x] AC-5 [shared · push to `main`]: On Windows and macOS, the test app opens a window, resizes, takes key and pointer input, and closes with exit code 0. — proof: `platforms.yml`, jobs `windows` and `macos` — Evidence: the same run. Both logs show the first frame, a key, the new size, pointer move, press and release, and exit code 0.
- [x] AC-6 [shared · push to `main`]: Android ARM64 (Vulkan) and the iOS simulator (Metal) pass the smoke test. — proof: `platforms.yml`, jobs `android` and `ios` — Evidence: the same run. Android 100%, 99.978% and 99.993%, iOS 100%, 99.978% and 99.991%. Two limits, see Decisions: stress has 150 frames on Android, and the iOS simulator draws the GPU test without indirect commands. The iOS job started on the second try, because GitHub had no free Mac runner.
- [x] AC-7 [shared · push to `main`]: The Android APK and the iOS app start, take a touch, and draw again after a move to the background and back. — proof: `platforms.yml`, jobs `android` and `ios` — Evidence: the same run. Both apps took a touch, went to the background, drew again and took a second touch.

## Unverified, needs hardware

- Frames, input, sound and speed on real Windows and Android hardware. Unblocked by João: a Windows PC with a GPU, and an Android phone with USB debugging.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Native host | `tools/native/build <app> <out> [target]` → one program with app and host | Replaces `host/native/src/` except sound | AC-1, AC-3 |
| Desktop | The same script → Windows and macOS programs | New | AC-4, AC-5 |
| Mobile | The same script → APK or iOS app | New | AC-6, AC-7 |
| Platform check | Push to `main` → `platforms.yml` → picture comparison | New | AC-4 to AC-7 |

## Decisions

- 2026-12-30 (João): use Blood for everything, and a workaround only where Blood cannot do it. This replaces the earlier plan to port the Rust host.
- 2026-12-30 (João): the platforms are Android, iOS, Windows, Linux and macOS. Linux musl, Mac Catalyst, tvOS, visionOS and watchOS are out of scope.
- 2026-12-30 (João): macOS and iOS are built and checked in CI only for now. A claim for them says "checked in CI", with no speed or real-device claim.
- 2026-12-30 (João): a CI job checks the platforms. Local tests stay the gate for a merge.
- 2026-12-30 (engineering): use SDL3 and `wgpu-native`, not the Blood `ui` package. `ui` is a toolkit for controls and text, and its own hosts are C and Objective-C.
- 2026-12-30 (engineering): start with one thread. In the official round, two threads gave 951.1 FPS and one gave 949.5. That scene is limited by the GPU. The game engine measures its scenes that the processor limits, and a loss there makes a drawing thread the next task.
- 2026-12-30 (engineering): the match limit is not exact equality, because each GPU rounds edges in its own way. Change it only with measured pictures.
- 2026-12-30 (João): the native host stays in ThreeBlood. An engine on top of ThreeBlood calls `tools/native/build` with `ENGINE=<its folder>`, and the script takes `tools/workspace` and `tools/lower/build` of that engine. The app name, icon, signing and store packages belong to the engine.
- 2026-12-30 (engineering): the GPU of the iOS simulator has no subgroups and no indirect commands. There, the GPU test app draws the same picture with direct calls. `test/platforms.mjs` refuses this on each other platform. So indirect draws on iOS are unverified until a real iPhone runs them.
- 2026-12-30 (João): the stress run in the Android emulator has 150 frames, not 300, because the emulator draws in software and 300 frames took more than 10 minutes. The time is frozen, so the picture is the same. The live objects are compared after frames 100 and 150. All other runs keep 300 frames.

## Execution Phases

#### Phase 1: The Blood host replaces the Rust host on Linux

**Status:** DONE
**Files:** `host/blood/` (package, `gpu.blood`, `window.blood`, `input.blood`, `main.blood`), `host/native/` (sound library only), `tools/native/setup`, `tools/native/build`
**Implementation:** Work in this order and keep each step green.

1. Download the pinned libraries into `.tools/` with checksums, as `tools/web/setup` does for Blood.
2. Draw one frame to a PNG: the cube, then the GPU test, then stress. Compare each with the Rust host.
3. Add the window, input, gamepads and microphone with SDL3. Images use the Blood `image` package.
4. Put the Rust sound code behind a C interface and link it.
5. Measure the speed. If it is more than 2% slower, find the cause before the next step.
6. Delete the replaced Rust code.

- [x] Linux runs on the Blood host alone, with the same pictures and speed. — proof: the tests of AC-1 and `python3 tools/stress-gate.py measure` — covers AC-1, AC-2, AC-3.

#### Phase 2: Windows and macOS, with the CI workflow

**Status:** DONE
**Files:** `.github/workflows/platforms.yml`, `tools/native/build`, `host/blood/package.blood`, `test/platforms.mjs`
**Implementation:** Add a target argument to the build script. Build Windows from Linux and run it on a Windows runner. Build and run macOS on a macOS runner. `test/platforms.mjs` holds the smoke test for all jobs. Make it fail first on a blank picture, a changed picture and a wrong readback byte.

- [x] The `linux`, `windows` and `macos` jobs are green in one run on `main`. — proof: `platforms.yml` — covers AC-4, AC-5.

#### Phase 3: Android and iOS

**Status:** DONE
**Files:** `host/platforms/android/`, `host/platforms/ios/`, `host/blood/window.blood`, `host/blood/input.blood`, `.github/workflows/platforms.yml`
**Implementation:** Use the Android project and the iOS setup that SDL3 gives. Load assets from the package. Send touch as the pointer events that the browser host sends. Release the drawing surface when the app goes to the background and make it again on return.

- [x] The `android` and `ios` jobs are green in one run on `main`. — proof: `platforms.yml` — covers AC-6, AC-7.
