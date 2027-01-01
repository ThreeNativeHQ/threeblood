# PRD-041 — Long music plays from its file, without decoding it all into memory

**Status:** NOT STARTED
**Priority:** P2 — each sound must be decoded in full before it plays (AC-2).
**Complexity:** 5 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-024 (audio output)

## Context

| Fact | Source |
|---|---|
| A sound reaches the host only as decoded samples | `audioBufferCreate` in `src/audio/commands.blood` |
| Three minutes of stereo at 48 kHz are 69 MB of samples. Calculated: 180 × 48,000 × 2 × 4 bytes | — |
| r188 streams with `Audio.setMediaElementSource(element)`. Blood has no such element, so the member is listed as a difference | `docs/api/differences.md` |
| The native sound library already has a streaming player, `MediaElement`. It reads and decodes a file in parts on its own thread, and has loop, seek, pause and playback rate | `web-audio-api` 1.8.0, `src/media_element.rs` |
| That player takes the path of a file. `MediaElement::new` waits until its first buffer is full | the same file |
| The browser has the same thing: an `<audio>` element with `createMediaElementSource` | Web Audio API |

Other engines: Unreal keeps compressed sound in chunks in a cache of limited size and decodes ahead of the playback. ThreeNative wrote its own stream reader and decoder, and keeps about 1.5 MB of live audio for a song of 2 or 60 minutes. Here both hosts already have a finished player, so this PRD writes no decoder and no cache.

## Solution

1. Add one command beside `audioBufferCreate`: `three.gpu.audioStreamCreate(id, contextId, url)`. A stream is a source of a voice, as a buffer is. Add play at an offset, pause, seek, loop, playback rate and destroy, with the existing voice, gain, panner, matrix and effects after it.
2. **Browser:** an `<audio>` element on `./assets/<url>`. Set `preservesPitch` to false, because a sound that plays faster must also sound higher, as a buffer does.
3. **Native:** `MediaElement` on the file in the assets folder. Open it on a thread, because `new` waits for the disk.
4. The host reports once: ready with the length in seconds, or an error. It reports the end with the record that buffers use.
5. Use the path rules of `safePath`. A stream reads only from the assets folder.

Risks, each with a check in phase 1:

- **Android** keeps its assets inside the package, which has no file path. Copy the file to the cache folder of the app at first use.
- The sample rate of the file can differ from the output. Test a 44.1 kHz file on a 48 kHz output by its pitch.
- A browser does not promise a loop without a gap. Measure the gap and record it here.

## Non-Goals

- Streams from another server, live radio, and sound that plays backwards. Short effects keep their buffers.
- `Audio.setMediaElementSource` as a public call. Blood still has no media element type.

## Acceptance Criteria

- [ ] AC-1 [local]: A streamed OGG, MP3, WAV and FLAC file plays the tones of its content at the right times in the browser and on Linux, also at 44.1 kHz. — proof: `node test/audio-stream.mjs` — Evidence: pending.
- [ ] AC-2 [local]: A 30-minute stereo song adds at most 8 MB to the memory of the Linux program after 30 seconds of playback, and at most 1 MB more than a 2-minute song. — proof: `node test/audio-stream.mjs` — Evidence: pending.
- [ ] AC-3 [local]: Gain, matrix, pause, seek, loop and playback rate have the same result as with a buffer of the same file, on both hosts. — proof: `node test/audio-stream.mjs` — Evidence: pending.
- [ ] AC-4 [local]: A missing file and a broken file each give one error. Destroy during the start gives no late sound and leaves no open file. — proof: `node test/audio-stream.mjs` — Evidence: pending.
- [ ] AC-5 [local]: No frame is more than 2 ms longer when a stream starts on Linux. — proof: `node test/audio-stream.mjs` — Evidence: pending.
- [ ] AC-6 [local]: The Android emulator plays a stream from its package. — proof: `node test/platforms.mjs phone android <programs> <pictures>` — Evidence: pending.

## Blocked on

- A stream on a real iPhone — unblocked by João with a device.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Audio stream | `three.gpu.audioStreamCreate` → `host/web/gpu/audio.js` and `host/native/sound/src/audio.rs` → the existing voice | Added beside buffers | AC-1 to AC-5 |

## Execution Phases

#### Phase 1: Both hosts play a stream

**Status:** NOT STARTED
**Files:** src/audio/commands.blood, host/web/gpu/audio.js, host/native/sound/src/audio.rs, test/audio-stream.mjs, test/audio-stream/
**Implementation:** Generate the test songs with a known tone for each second. Write the failing test. Check the formats, the sample rate and the loop of `MediaElement` before the rest. Then add the commands.

- [ ] A long song plays on both hosts with little memory. — proof: `node test/audio-stream.mjs` — covers AC-1 to AC-5.

#### Phase 2: Android

**Status:** NOT STARTED
**Files:** host/blood/sound.blood, host/platforms/android/, test/platforms.mjs
**Implementation:** Copy the file out of the package at first use, and use the copy again after that.

- [ ] A stream plays in the emulator. — proof: the command of AC-6.
