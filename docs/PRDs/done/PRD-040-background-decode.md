# PRD-040 — A native app reads and decodes files without stopping its frames

**Closed:** 2027-01-01 at `f2e5195`, archived to `done/`.

**Status:** DONE — 2027-01-01. Every phase and acceptance box verified.
**Priority:** P1 — a large picture that loads during play stops the native frame (AC-1), and the asset streaming of the engine on top needs this first.
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-028 (the two threads of the host)

## Context

Read in the code on 2027-01-01, before the change:

| Fact | Source |
|---|---|
| The native host reads and decodes each file inside the frame | `Assets.poll` in `host/blood/assets.blood` |
| It starts no new request after 4 ms, but it finishes the one that it started. One large picture can therefore pass the limit | the same function |
| The app thread waits during this time | `App.feed` in `host/blood/main.blood` |
| The browser host already fetches and decodes with asynchronous browser calls. This PRD does not change it | `host/web/assets/index.js` |
| The host already uses `fork` and `std.sync.Channel` for the app thread | `host/blood/main.blood`, `host/blood/turns.blood` |

ThreeNative had the same problem on the web. Parallel picture decode cut its model loading in a forest scene from about 5.8 s to 2.9 s (its `PERFORMANCE-LEARNINGS.md`, 2026-11-04). That is a different engine and scene, so it is a reason to measure and not a goal.

Unreal also decodes away from the game thread and limits the work of each frame on the game thread in milliseconds (`s.AsyncLoadingTimeLimit`).

## Solution

1. **Measure first.** A test app draws a moving cube, then loads one 4096 × 4096 PNG, one JPG of the same size and 20 PNG files of 1024 × 1024. It records the longest frame.
2. `Assets.poll` sends each request to worker threads through a channel. The workers run the existing `readAsset` and `decodeAsset`. The next poll takes the finished results and gives the same records (32 to 35) as today.
3. Start with two workers. More workers stay only if the 20 files finish faster without a longer frame.
4. **Order stays.** Results go to the app in the order of the requests, as today. A result that is early waits.
5. **Limits.** Bound the finished pictures that wait, so that a long list does not fill the memory. A stopped request gives its `Stopped` error and drops its pixels.
6. A capture (`all`) waits for every request, so that test pictures do not change.

Risks:

- `readFile` uses SDL. On Android it reads from the package. Check that the call works from a worker thread before the change.
- The copy of the finished pixels into the memory of the app stays on the frame. Measure it alone. If one copy is longer than 2 ms, record it here for a decision.

## Measurements

Desktop, Ryzen 9 5900X, Linux, 2027-01-01. Other jobs ran at the same time, so the load stands beside each number. Longest frame in milliseconds:

| Build | Load | Idle | PNG 4096² | JPG 4096² | 20 files | Time for 20 files |
|---|---|---|---|---|---|---|
| `main` (code of cb14ed7) | 11.4 | 39.0 | 143.1 | 83.9 | 36.1 | 371.0 |
| This PRD, run 1 | 12.3 | 20.7 | 14.6 | 16.0 | 17.1 | 113.5 |
| This PRD, run 2 | 13.3 | 18.5 | 15.4 | 14.4 | 14.6 | 136.9 |

The longest frame grew on `main`, so the workers were needed.

**The copy on the app thread** (risk 2), measured alone with a temporary log of the app frame time, capture mode, two threads, software adapter, load about 7.5:

- With the workers but with the copy: 18.0 ms and 17.3 ms for the frame that takes one 4096² picture, 27 ms for 20 pictures of 1024². This is over the limit of 2 ms.
- Without the copy: each frame that takes a picture is under 1 ms. The log shows frames over 1 ms only, and its one line is the frame that hashes the pictures and reports.

## Decisions

- **The app takes the pixels of record 32 without a copy.** With a copy of 17 ms, AC-1 cannot hold for a 4096² picture. The native host gives up the buffer (`std.web.leak`), and `processAssets` takes it over (`std.web.adopt`) as the data of the texture. The record layout, the public API and the browser host do not change. The owner of the memory does change: code that reads record 32 itself must read it before `processAssets`, or read the texture. The pixels of a record that `processAssets` never takes stay allocated. Each request of the loaders is taken, and `menstrual-blood` does not read records 32 to 35.
- `std.web.exact`, `leak` and `adopt` are runtime functions. Three.js has no counterpart, so the naming rule does not give them a name.
- **Two workers.** More than two was not measured, because two meet AC-3.
- **Limits.** At most 4 requests are at a worker or wait for their turn. One frame gives no more records after 8 MiB. This replaces the limit of 4 ms. One file larger than 8 MiB still comes in one frame, and the app copies it there (about 0.3 ms for each MiB).
- **Order.** On `main`, a stopped request gave its error before earlier requests, and the test fails there for that reason. Now each record comes in the order of the requests (Solution 4).
- **A Blood 0.0.23 limit.** A value is freed at its last use, not at the end of its scope, so a raw address of it can dangle without an error:

  ```
  let bytes: Vec<u8> = [7]
  let from = std.web.address(bytes.view_of())
  assert std.web.load<u8>(from) == 7   // can fail: no later line uses bytes
  ```

## Non-Goals

- The glTF, Draco, KTX2 and meshopt decoders. They run in the app and keep their place.
- A change of the public API, of the browser host or of the record layout.
- The upload to the graphics card.

## Acceptance Criteria

- [x] AC-1 [local]: On Linux, the longest frame while the three loads run is at most 4 ms longer than the longest frame without a load. The test fails before the change. — proof: `node test/background-decode.mjs` — Evidence: passes twice (table above). On `main` the run stops at the order check, and its frame times also break this limit (143.1 ms against 39.0 ms idle).
- [x] AC-2 [local]: The 20 files arrive in the order of the requests, with the same bytes as before the change. A missing file, a broken file and a stopped request each give one error. — proof: `node test/background-decode.mjs` — Evidence: passes twice. The hashes match the generated pixels and the JPG hash of `main` (389137686). The errors are `missing.png`, `broken.png` and `Stopped`. The host tests pass, 32 of 32.
- [x] AC-3 [local]: The 20 files are complete in at most 70% of the time of `main`, as the median of three alternating pairs. — proof: `BENCH=1 node test/background-decode.mjs` — Evidence: median 94.1 ms against 183.0 ms, 51.4%. Pairs old/new: 176.2/94.1, 183.0/86.3, 196.5/110.6, load 6.7 to 9.7.
- [x] AC-4 [local]: The pictures of the existing loader tests do not change in the browser and on Linux. — proof: `node test/textures.mjs`, `node test/gltf.mjs`, `node test/decoders.mjs` — Evidence: each command exits 0. `textures.mjs` matches r188 in all 47 cases.
- [x] AC-5 [local]: The Android emulator loads a PNG from its package on a worker. — proof: `node test/platforms.mjs phone android <programs> <pictures>` — Evidence: passes on `threenative_api35` (x86_64 with arm64 programs). The app `test/platforms/picture` gets record 32 with 16 × 16 pixels from its package and draws it over 24.0% of the screen. Only the workers read files.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Background decode | `TextureLoader`, `FileLoader` and `GLTFLoader` pictures → command 65 → `Assets.poll` → workers → records 32 to 35 | Replaces the decode inside `Assets.poll` | AC-1, AC-2 pass |

## Execution Phases

#### Phase 1: Measure, then move the work

**Status:** DONE
**Files:** host/blood/assets.blood, host/blood/main.blood, host/blood/window.blood, host/blood/assets_tests.blood, test/background-decode.mjs, test/background-decode/. For the pixel handover also: host/blood/inbox.blood, host/blood/inbox_tests.blood, src/loaders/image.blood, src/gpu/stream.blood (comment), tools/runtime/state.blood
**Implementation:** Write the test and record the numbers of `main` here. Add the workers, the ordered results and the limit. Close the channel and join the workers when the host stops.

- [x] A moving scene stays smooth while large pictures load. — proof: `node test/background-decode.mjs` — covers AC-1, AC-2, AC-3.

#### Phase 2: The other loaders and Android

**Status:** DONE
**Files:** test/platforms.mjs, test/platforms/
**Implementation:** Run the loader tests on both hosts and the Android check.

- [x] The existing loaders give the same pictures. — proof: the commands of AC-4 and AC-5.
