# PRD-041 — Long music plays from its file, without decoding it all into memory

**Status:** PARTIAL: AC-3 is open in the browser, because a loop of an `<audio>` element has silence at each wrap
**Release:** [v1.9.0](../../releases/done/v1.9.0.md)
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

Other engines: Unreal keeps compressed sound in chunks in a cache of limited size and decodes ahead of the playback. ThreeNative wrote its own stream reader and decoder, and keeps about 1.5 MB of live audio for a song of 2 or 60 minutes. Here both hosts already have a finished decoder, so this PRD writes no decoder and no cache. Natively it writes a small reader around that decoder, see [Decisions](#decisions).

## Solution

1. Add one command beside `audioBufferCreate`: `three.gpu.audioStreamCreate(id, contextId, url)`. A stream is a source of a voice, as a buffer is. Add play at an offset, pause, seek, loop, playback rate and destroy, with the existing voice, gain, panner, matrix and effects after it.
2. **Browser:** an `<audio>` element on `./assets/<url>`. Set `preservesPitch` to false, because a sound that plays faster must also sound higher, as a buffer does.
3. **Native:** a reader on the file in the assets folder, on a thread. It feeds the voice through `MediaStreamAudioSourceNode` (`host/native/sound/src/stream.rs`).
4. The host reports once: ready with the length in seconds, or an error. It reports the end with the record that buffers use.
5. Use the path rules of `safePath`. A stream reads only from the assets folder.

Risks, each with a check in phase 1:

- **Android** keeps its assets inside the package, which has no file path. Copy the file to the cache folder of the app at first use.
- The sample rate of the file can differ from the output. Test a 44.1 kHz file on a 48 kHz output by its pitch.
- A browser does not promise a loop without a gap. Measure the gap and record it here.

## Decisions

**Natively, no `MediaElement`.** A small program measured `web-audio-api` 1.8.0 on 2027-01-01, before the commands:

| Fact of `MediaElement` | Result |
|---|---|
| WAV, FLAC, OGG and MP3 open. A missing and a broken file give an error. It opens on a thread in about 1 ms | True |
| A 44.1 kHz file on a 48 kHz output keeps its pitch | False: 1,000 Hz reads 995.14 Hz (0.49% low, about 8 cents) |
| It tells its length, its place at another rate, and its end | False: no length, no end event, and `current_time` ignores the playback rate |
| `creek`, its reader, gives the samples of a buffer | False: OGG has 920 more frames (21 ms) and MP3 1,368 more (31 ms), so loops and offsets differ |

The smallest other way is a reader on `symphonia` 0.6, the decoder that the library already has for buffers. In the same program it gave the samples of `decode_audio_data` for all four formats, also a VBR MP3, and after seeks (largest difference 0). It resamples with linear interpolation, as a buffer source does.

**A pause uses the formula of a buffer** (r188 `Audio.pause`), so a stream and a buffer resume at the same place.

**A sound no longer aborts an Android app under a translator.** On `main` cb14ed7, an app that only calls `audioContextCreate` aborts on the emulator: `jni-0.22.5/src/env.rs:706: Expected an exception after ExceptionCheck`. The first Java call of `cpal` 0.18.2 fails there (`get_mixer_bursts`, after the AAudio stream opens). The emulator runs ARM64 code through `libndk_translation.so`, and the likely cause is a `bool` that the translator returns with other bits set. Where `ro.dalvik.vm.isa.arm64` is set, the sound library now gives `cpal` a Java machine that refuses, so `cpal` takes its own default. A real ARM64 phone takes the same path as before.

## Measured limits

Desktop, Linux, Chromium of Playwright, 2027-01-01.

| Fact | Browser | Native |
|---|---|---|
| Start after a buffer | 40 to 85 ms, one time 149 ms, with 19 elements started at once | Within the 80 ms that the test resolves |
| Silence at a loop wrap (2 s song) | 549 to 967 samples, 11.44 to 20.15 ms: wav 828 samples (17.25 ms), ogg 967 (20.15), mp3 967 (20.15), flac 549 (11.44). A buffer has 1 | 1 sample (0.02 ms), as a buffer |
| Drift against a buffer | About 16 ms for each wrap of a whole-file loop, 5 ms for each seek of a loop region | Not seen |

- **Browser:** an element takes a rate from 0.0625 to 16, and a slower or negative rate pauses it. A seek needs a server that answers byte ranges. In one run, the Ogg stream that started at 5.5 s was ahead of the buffer by at least 30 ms. At load 33 a stream started 250 to 300 ms after a buffer; the test allows 200 ms, and at load 1.9 to 3.6 it passed.
- **Native:** the reader is about 0.3 s ahead, so a change of `loop` during a play acts after that time. A late disk read gives silence, not a skip. A negative rate gives silence.
- **Native build size:** the sound library now holds its first decoder, so each native app grows from 20,111,920 to 21,946,392 bytes. With the default format lists of `symphonia` it was 22,679,952 bytes.
- **Android:** the first stream of a url in a run copies the file out of the package, on the app thread.

## The command, for other engines

BloodVolt builds its streamed clips on this (its PRD-050).

| Call | Use |
|---|---|
| `three.gpu.audioStreamCreate(id, contextId, url)` | Command 88. `url` is a path in the assets folder, with the rules of `safePath`. `id` is in the space of the buffer ids |
| Record 11: `id, ok, length` | One for each create. `ok` is 1 with the length in seconds (the bits of an `f32`), or 0 with 0 for a file that cannot play |
| `audioSetBuffer(audioId, id)`, `audioPlay(audioId, sourceId, id, ...)` | As for a buffer, with delay, offset, duration, loop, loop region, detune and rate |
| `audioPause`, `audioStop`, `audioSetLoop`, `audioSetDetune`, `audioSetPlaybackRate`, the volume, panner, matrix and effect commands | As for a buffer. A seek is `audioStop` and then `audioPlay` with an offset |
| Record 6: `seq, audioId` | The end of a play, as for a buffer |
| `audioDestroy(4, id)` | Stops each voice that plays the stream, without record 6, and frees it |

A play does not wait for record 11. Each play opens the file by itself, so two voices can play one stream at different places.

## Non-Goals

- Streams from another server, live radio, and sound that plays backwards. Short effects keep their buffers.
- `Audio.setMediaElementSource` as a public call. Blood still has no media element type.

## Acceptance Criteria

- [x] AC-1 [local]: A streamed OGG, MP3, WAV and FLAC file plays the tones of its content at the right times in the browser and on Linux, also at 44.1 kHz. — proof: `node test/audio-stream.mjs` — Evidence: exit 0 on 2027-01-01: 8 files (4 formats at 44.1 and 48 kHz) on both hosts. On the merge version (`land` f031611, 2027-01-01) the browser sound part exited 0 at load 1.9 to 3.6, and the native sound part passed at load 33: all 19 cases on each host. A browser stream may be up to 200 ms late in the test, and 250 to 300 ms at load 33, see [Measured limits](#measured-limits).
- [x] AC-2 [local]: A 30-minute stereo song adds at most 8 MB to the memory of the Linux program after 30 seconds of playback, and at most 1 MB more than a 2-minute song. — proof: `node test/audio-stream.mjs` — Evidence: 30 min adds 7.66 MB (load 6.9), 2 min adds 7.54 MB (load 5.7). Three earlier runs gave 7.60 to 7.66 MB. On the merge version: 30 min adds 7.58 MB (load 9.5) and 2 min 7.52 MB (load 13.0), so 0.06 MB more.
- [ ] AC-3 [local]: Gain, matrix, pause, seek, loop and playback rate have the same result as with a buffer of the same file, on both hosts. — proof: `node test/audio-stream.mjs` — Evidence: native passes. In the browser, gain, matrix, pause, seek and rate pass. **Open:** a browser loop has 11 to 20 ms of silence at each wrap, which a buffer does not have: 17.25 ms for wav, 20.15 for ogg, 20.15 for mp3 and 11.44 for flac (load 1.9 to 3.6), while a buffer has 1 sample. The native loop gap is 1 sample (0.02 ms). The risk above expected it.
- [x] AC-4 [local]: A missing file and a broken file each give one error. Destroy during the start gives no late sound and leaves no open file. — proof: `node test/audio-stream.mjs` — Evidence: one error each on both hosts, also for a path outside the assets. A destroyed stream and a destroyed voice stay silent. Natively, no song stays open after the voices go. The merge version passes these checks on both hosts (browser at load 1.9 to 3.6, native at load 33).
- [x] AC-5 [local]: No frame is more than 2 ms longer when a stream starts on Linux. — proof: `node test/audio-stream.mjs` — Evidence: one start costs the app thread at most 0.20 ms of CPU time (3,000 starts, load 8 to 13). The test first took the longest frame of the 12 starts minus the mean of every other frame; a slow frame anywhere in the run moved that mean. On 71ff82a the longest start frame was 2.895, 2.789 and 2.620 ms against a mean of 0.242, 0.320 and 0.278 ms (load 19.0, 17.8, 19.6): 2.653, 2.469 and 2.342 ms over, all over the 2 ms limit. On 5f64ea4 the same was 0.866, 2.224 and 0.734 ms against 0.180, 0.339 and 0.168 ms (load 16.9, 20.7, 16.7): 0.686, 1.885 and 0.566 ms over. The longest other frames reached 17.5 to 40.4 ms. The test now compares the longest of 3 frames after each of the 12 starts with the longest of 3 frames half way between the starts, on the median and on the highest of the 12, limit 2 ms on both, and prints all 24 values. On the merge version (load 10.0) the median was 0.199 and 0.121 ms, the highest 0.648 and 0.208 ms: 0.078 ms and 0.440 ms longer after a start.
- [x] AC-6 [local]: The Android emulator plays a stream from its package. — proof: `node test/platforms.mjs phone android <programs> <pictures>` — Evidence: exit 0 on 2027-01-01 (load 16 to 21): `phone: a stream from the package`, after the three pictures.

## Blocked on

- A stream on a real iPhone — unblocked by João with a device.
- A sound on a real ARM64 Android phone — unblocked by João with a device. Only the emulator was checked.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Audio stream | `three.gpu.audioStreamCreate` → `host/web/gpu/audio.js`, or `host/blood/commands.blood` → `host/native/sound/src/stream.rs` → the existing voice | Added beside buffers | AC-1 to AC-6 |

## Execution Phases

#### Phase 1: Both hosts play a stream

**Status:** PARTIAL (AC-3 in the browser)
**Files:** src/audio/commands.blood, host/web/gpu/audio.js, host/blood/commands.blood, host/native/sound/src/audio.rs, host/native/sound/src/stream.rs, host/native/sound/src/lib.rs, test/audio-stream.mjs, test/audio-stream/
**Implementation:** Generate the test songs with a known tone for each second. Write the failing test. Check the formats, the sample rate and the loop of `MediaElement` before the rest. Then add the commands.

- [ ] A long song plays on both hosts with little memory. — proof: `node test/audio-stream.mjs` — covers AC-1 to AC-5.

#### Phase 2: Android

**Status:** DONE
**Files:** host/blood/sound.blood, host/native/sound/src/lib.rs, test/platforms.mjs, test/platforms/build
**Implementation:** Copy the file out of the package at first use, and use the copy again after that.

- [x] A stream plays in the emulator. — proof: the command of AC-6.
