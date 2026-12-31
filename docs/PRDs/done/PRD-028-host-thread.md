# PRD-028 — The app and the drawing on two threads in the native host

**Status:** DONE
**Priority:** P1 — the game engine stays on the old Rust host until this is done.
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-007

Apply the [r188 compatibility and measurement rules](../README.md).

## Context

The Rust host ran the app on a second thread by default. The Blood host of PRD-007 runs the app and the drawing on one thread. On 2026-12-31 the game engine measured both hosts on the desktop (RTX 2080, three alternating pairs, load 10 to 16). Main is the longer thread of the old host, and the one thread of the new host. All values are p50 in ms.

| Case | Main, Rust | Main, Blood | Frame, Rust | Frame, Blood |
|---|---:|---:|---:|---:|
| stress of the engine | 0.976 | 1.597 | 1.105 | 1.679 |
| cubes | 0.340 | 0.494 | 0.343 | 0.573 |
| characters | 0.265 | 0.346 | 0.319 | 0.456 |
| game | 0.199 | 0.273 | 0.381 | 0.383 |
| particles | 0.087 | 0.119 | 0.215 | 0.210 |
| empty | 0.058 | 0.075 | 0.153 | 0.151 |

A second check on the same day ran the old host with one thread too. It was then as slow as the new host, within 8 to 14%, at a load of 11 to 17. So the missing thread is the main cause.

## Solution

1. **One app thread.** A task of `std.tasks.PoolTasks` runs each call of the app: start, frame, resize and dispose. The state of the engine hangs off its thread, so the app stays on one thread. SDL and the surface stay on the main thread, as macOS and iOS require.
2. **Turns, not locks.** The main thread takes the finished packet, hands the input to the app, orders the next frame and then draws the packet. Between the take and the order the app waits, so reads, files and input need no lock.
3. **Packets.** The app can overwrite its memory in the next frame. So the app thread copies the commands, and the data that commands 16, 17 and 65 point at, into one of two packets.
4. **Reads.** A packet that destroys a buffer cancels the open reads of that buffer before the host writes to the app.
5. **`STRESS_THREADS=1`** keeps one thread. A capture uses one thread unless `STRESS_THREADS=2`.

6. **Android.** Blood picks the numbers of its system calls from the processor that the kernel reports. The x86 emulator reports x86 to an ARM app, and Android ends the app at its first wait for a thread. `tools/native/build` corrects that answer in its copy of std for `android-arm64`.
7. **`--lto thin`.** Without it, small hot functions stay separate calls between the parts of a large program. iOS builds without it.

## Phases

- [x] Phase 1: packet copy with host tests. **Status:** DONE
- [x] Phase 2: app thread in the window and in the capture. **Status:** DONE
- [x] Phase 3: speed against the Rust host, and all platforms. **Status:** DONE

## Acceptance criteria

- [x] AC-1 [local]: A packet draws the same after the app overwrites its memory, and a read does not write to a destroyed buffer. — proof: `NATIVE_TEST=1 tools/native/build examples/cube <out>` — Evidence: 2026-12-31, 29 of 29 host tests pass at `978609a`. The packet test and the read test fail when their code is broken on purpose.
- [x] AC-2 [local]: The stress pictures match r188 with one and with two threads, and a capture with `STRESS_STEP` gives the same picture with both. — proof: `node test/native.mjs` — Evidence: 2026-12-31, exit 0 at `1c25c0d`, with the host tests, the r188 pictures and the stepped capture with one and two threads.
- [x] AC-3 [local]: Main p50 and frame p50 of the ThreeBlood stress scene are at most 2% higher than with the Rust host at 29e0b46, as the median of three alternating pairs. — Evidence: 2026-12-31, RTX 2080, load 5.5 to 8.2, host code of `1c25c0d`: main 0.463 → 0.422 ms, frame 1.156 → 1.142 ms. One thread of the new host has main 0.603 ms.
- [x] AC-4 [engine]: The game engine measures its six cases again, and no case loses more than 2% of main p50 or frame p50. — Evidence: 2026-12-31, the engine coordinator accepted the new host. Three alternating pairs each, load 6 to 13, p50 in ms, Rust → Blood:

  | Case | Main | Frame |
  |---|---:|---:|
  | game | 0.1752 → 0.1697 | 0.3753 → 0.3638 |
  | stress of the engine | 0.8702 → 0.8235 | 1.1016 → 1.1012 |
  | characters | 0.2070 → 0.1939 | 0.3025 → 0.2952 |
  | cubes | 0.3340 → 0.3236 | 0.3355 → 0.3330 |
  | particles | 0.0819 → 0.0795 | 0.2150 → 0.2028 |
  | empty | 0.0522 → 0.0542 | 0.1331 → 0.1233 |

  `empty` lost 0.002 ms of main (3.8%) in these three pairs. So 15 more pairs decide it: main 0.0535 → 0.0529 ms, the new host is faster in 10 of 15, and its frame is faster in 15 of 15. Ten more pairs of `cubes` at load 6.7: main 0.3549 → 0.3484 ms, but frame 0.357 → 0.361 ms (+1.1%), and frame p95 0.468 → 0.512 ms.
- [x] AC-5 [CI]: `platforms.yml` is green on all five platforms. — Evidence: 2026-12-31, run 52941336958 at `1c25c0d`, all seven jobs green, and each picture comes from two threads. Android failed in runs 52934470997 and 52938403863 before the processor fix.
