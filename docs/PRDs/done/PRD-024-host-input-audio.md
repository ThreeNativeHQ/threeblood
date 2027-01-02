# PRD-024 — Host input, window and audio output

**Status:** DONE
**Priority:** P1 — A game engine on ThreeBlood cannot lock the pointer, pan a voice or read a gamepad.
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-006, PRD-017
**Lane:** Opus. Follow the [lane rules](../../releases/done/v1.0.0.md#lane-rules).

## Context

A game engine with the Unity API runs on ThreeBlood. Its input and audio lanes ask for host calls that neither host has: pointer lock, cursor, focus, window, gamepads, channel gains, channel buffers, audio effects and output samples.

## Solution

- New calls go where the present ones are: `three.gpu.*` commands and frame input records. Every present command number and record keeps its meaning.
- Browser: `host/web/gpu/screen.js` (cursor, window, address), `host/web/input.js` (records), `host/web/gpu/audio.js`.
- Linux: `host/native/src/screen.rs` (cursor, window, address, frame rate), `gamepad.rs`, `input.rs`, `audio.rs`, `effect.rs`.
- A frame without these features costs nothing more.

**Not in this PRD:** the microphone.

## Acceptance Criteria

- [x] AC-1 [local] Pointer lock and confine deliver movement (`movementX`, `movementY`, raw motion on Linux). The app hides the cursor and sets its picture. The browser applies a lock request at the next click. — proof: `node test/screen.mjs` — Evidence: 2026-12-29, Debian laptop, Chromium and the native host on Xvfb with lavapipe: "cursor, pointer lock at the next click, movement" and "cursor, pointer lock, confine, raw motion" pass. XFixes reads the cursor picture of the X server. Without the host changes the test stops at the missing `screen.js`.
- [x] AC-2 [local] Focus and blur give records. A blur releases all held keys and buttons before its record. — proof: `node test/screen.mjs` — Evidence: 2026-12-29, Debian laptop: "a blur releases the keys and the buttons" passes in both hosts.
- [x] AC-3 [local] A voice has a 2x2 gain matrix and a buffer has interleaved channels. Rendered samples of both hosts show the gains. — proof: `node test/sound.mjs` — Evidence: 2026-12-29, Debian laptop: 5 scenes render the expected left and right values in both hosts, within 0.002. With the old `audio.js`, 4 of the 5 scenes fail.
- [x] AC-4 [local] A gamepad gives its name, axes and buttons. — proof: `node test/screen.mjs`, and `cargo test gamepad` with `GAMEPAD_SCRIPT` — Evidence: 2026-12-29: the browser records of a stand-in pad pass in Chromium on the Debian laptop. A virtual pad on `/dev/uinput` of the desktop gives its name, buttons, trigger value, stick and removal through `gilrs`. No real gamepad and no real browser pad was tried.
- [x] AC-5 [local] The app sets the window size, full screen and position, reads the monitor and its modes, and opens an address. — proof: `node test/screen.mjs` — Evidence: 2026-12-29, Debian laptop: "window, full screen, monitor and addresses" passes in Chromium. The native host on Xvfb passes "window position and size, monitor, addresses", with a stand-in `xdg-open`, and "full screen" under xfwm4. Chromium ran headless, and `resizeTo`, `moveTo` and `window.open` were stand-ins.
- [x] AC-6 [local] Delay with feedback, wave shaper, chorus and convolver change the rendered samples by their formulas. The app reads samples of a voice and of the output, in time and frequency. — proof: `node test/sound.mjs` — Evidence: 2026-12-29, Debian laptop: 13 scenes pass in Chromium (`OfflineAudioContext`) and 12 on the native silent output, within 0.002. Record 7 gives the samples of a voice and of the listener, and a spectrum, in both hosts. The sine phase of the chorus is checked in the browser only. With the old `audio.js`, the test stops because record 7 is absent. `node test/audio.mjs` and `cargo test` of the host (21 tests) pass.
- [x] AC-7 [local] A native app on a CPU adapter prints the real message and does not panic. — proof: `node test/screen.mjs` — Evidence: 2026-12-29, Debian laptop: "a failed start says why" passes. Before the fix the host panicked at `main.rs` in `tick` and returned 101.
- [x] AC-8 [local] Both hosts send one adapter record at the start: name, vendor, backend, driver, the main limits and the features that are on. A value that the host does not show is empty. — proof: `node test/screen.mjs` — Evidence: 2026-12-29, Debian laptop: "the adapter record" passes in Chromium, where the record equals `device.limits` and `device.features`, and in the native host on lavapipe (name, `mesa`, `vulkan`, driver, 13 limits, features). With the old hosts both fail. A real graphics card was not read.
- [x] AC-9 [local] `targetFrameRate` limits the frames of both hosts, and -1 gives the rate of the display. — proof: `node test/screen.mjs` — Evidence: 2026-12-29, Debian laptop: at a limit of 10, 2 seconds gave 22 frames in both hosts. Without the limit they gave 123 in Chromium and over 1000 in the native host on Xvfb.

## Calls

Commands, in the stream of `src/gpu/stream.blood`:

| Code | Call | Words |
|---|---|---|
| 80 | `audioBufferCreate(id, contextId, sampleRate, samples, channels)` with more than 1 channel | interleaved samples. 1 channel stays code 43 |
| 81 | `audioSetMatrix(audioId, leftFromLeft, rightFromLeft, leftFromRight, rightFromRight)` | 4 gains |
| 82 | `audioDelayCreate`, `audioShaperCreate`, `audioChorusCreate`, `audioConvolverCreate` | effect kind and values |
| 83 | `audioEffectSet(id, field, value)` | one value of an effect |
| 84 | `audioOutputData(kind, id, channel, domain, count)` | answers with record 7 |
| 90 | `pointerMode(mode)` | 0 free, 1 confined, 2 locked |
| 91 | `cursorVisible(visible)` | |
| 92 | `cursorImage(width, height, pixels, hotspotX = 0, hotspotY = 0)`, `cursorDefault()` | RGBA8, rows from the top. `cursorDefault` sends size 0 |
| 93 | `windowSize(width, height)` | physical pixels |
| 94 | `fullScreen(on)` | |
| 95 | `windowPosition(x, y)` | physical pixels |
| 96 | `openURL(url)` | `http:`, `https:`, `mailto:` |
| 97 | `windowReport()` | a new record 29 |
| 98 | `targetFrameRate(rate)` | frames in a second, -1 or 0 the display rate |

An effect is a filter: `audioSetFilters` and `audioListenerFilter` take its id, and `audioDestroy(5, id)` frees it.

Records, in the frame input:

| Kind | Record | Words |
|---|---|---|
| 7 | output samples | kind, id, channel, domain, count, `f32` values |
| 25 | pointer movement, while locked or confined | movementX, movementY (`f64`) |
| 26 | pointer mode that the host has now | mode |
| 27 | focus | 0 blur, 1 the focus comes back. An app starts with the focus |
| 28 | gamepad, after each change | index, connected, standard layout, axis count, button count, pressed bits, axes (`f64`), button values (`f64`), name |
| 29 | window, after `windowReport()` and then after each change | x, y, width, height, full screen, scale × 1000, monitor width, height, refresh in mHz, mode count, then width, height, mHz of each mode |
| 30 | adapter, once at the start | name, vendor, backend, driver (texts), limit count, limits (`f64`), feature count, feature names (texts) |

The limits of record 30, in order: `maxTextureDimension1D`, `maxTextureDimension2D`, `maxTextureDimension3D`, `maxTextureArrayLayers`, `maxBufferSize`, `maxUniformBufferBindingSize`, `maxStorageBufferBindingSize`, `maxComputeWorkgroupStorageSize`, `maxComputeInvocationsPerWorkgroup`, `maxComputeWorkgroupSizeX`, `maxComputeWorkgroupSizeY`, `maxComputeWorkgroupSizeZ`, `maxComputeWorkgroupsPerDimension`. A text is its byte length, then its bytes in words.

## Decisions

- **Movement records** come only while a lock or a confine is active. A free pointer has positions, and the movement is their difference.
- **A lock request stays** until the app sends mode 0. The browser asks again at each click while it has no lock, so Escape and then a click locks again.
- **A browser cannot confine** the pointer. Mode 1 keeps the pointer free there, and record 26 says 0.
- **Addresses** other than `http:`, `https:` and `mailto:` do not open. A game can get a URL from a server, and `xdg-open` also runs local files.
- **A browser tab cannot change its size or position.** `resizeTo` and `moveTo` work only in a window that a script opened. The canvas size stays with `renderer.setSize`.
- **A browser has one monitor mode** and no refresh rate.
- **Gamepads on Linux** come from `gilrs` 0.11 with the SDL mappings, without its dead zone, in the standard layout of the Gamepad API. A stick value is a `gilrs` value, so +y of a stick is negated.
- **Limits of record 30** are the ones of the device, which the app can use. A browser shows no backend and no driver, so both are empty there. A native vendor is the name of its PCI or Khronos id, or the id in hex.
- **A browser cannot draw faster than the display.** A limit above that rate has no effect there.

## Execution Phases

#### Phase 1: Pointer and cursor

**Status:** DONE

- [x] Both hosts — covers AC-1.

#### Phase 2: Focus

**Status:** DONE

- [x] Both hosts — covers AC-2.

#### Phase 3: Matrix and channels

**Status:** DONE

- [x] Both hosts — covers AC-3.

#### Phase 4: Gamepads

**Status:** DONE

- [x] Both hosts — covers AC-4.

#### Phase 5: Window

**Status:** DONE

- [x] Both hosts — covers AC-5.

#### Phase 6: Effects and output samples

**Status:** DONE

- [x] Both hosts — covers AC-6.

#### Phase 7: Hidden window error

**Status:** DONE

- [x] The real message shows — covers AC-7.

#### Phase 8: Adapter record and frame rate limit

**Status:** DONE

- [x] Both hosts — covers AC-8, AC-9.
