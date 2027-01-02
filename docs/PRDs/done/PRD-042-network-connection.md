# PRD-042 — An app talks to a server over WebTransport or WebSocket

**Closed:** 2027-01-01 at `288bc5e8`, archived to `done/`.

**Status:** DONE — 2027-01-01. Every phase and acceptance box verified.
**Priority:** P1 — no app can open a connection to a server (AC-1, AC-2), and PRD-055 of the engine on top needs this first.
**Complexity:** 8 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-024 (host input records), PRD-028 (the two threads of the host)

## Context

João, 2027-01-01: "for network can't we use UDP and ws as fallback". A browser has no raw UDP. **WebTransport** is its UDP path: it runs over QUIC, and its datagrams can get lost without a delay for later ones.

Read in the code on 2027-01-01:

| Fact | Source |
|---|---|
| There is no WebSocket, WebTransport or other socket in the library or the hosts | search of `src/` and `host/` |
| An app reaches host services through commands in the frame stream. Answers arrive as input records of the next frame | `src/gpu/window.blood`, `src/gpu/stream.blood` |
| A record can carry bytes. The browser host allocates app memory for each such record | `push` in `host/web/gpu/app.js`, `Inbox.give` in `host/blood/inbox.blood` |
| The native sound library is a Rust crate behind five C functions: new, run, sample, take, free | `host/native/sound/`, `host/blood/sound.blood` |
| `tools/native/build` already builds that crate for each native target | `tools/native/build` |
| The Rust crate `wtransport` 0.7.2 has a client, datagrams, streams and certificate hashes. License: MIT or Apache-2.0 | its source in the cargo registry |
| The match server of the Omaha Beach game already serves both transports on one port | `server/fps-server/tests/online.rs` in that game |

## Solution

**This PRD gives raw connections only.** The engine on top chooses the transport, does the handshake and has the public API. So the hosts hold no game protocol, and the protocol exists once, in Blood.

1. **Commands**, in the new file `src/gpu/net.blood`, named as the other host calls of `three.gpu`:

   | Call | Code | Does |
   |---|---:|---|
   | `netOpen(id: u32, kind: u32, url: str, certificateHash: Vec<u8> = [])` | 100 | Starts a connection. `kind` is `WEBTRANSPORT` (0) or `WEBSOCKET` (1). The SHA-256 hash has 32 bytes and is for a WebTransport test server with its own certificate |
   | `netStream(id: u32, stream: u32)` | 101 | Opens one reliable stream in both directions. WebTransport only. The app chooses the number, and 0 is not a stream |
   | `netSend(id: u32, stream: u32, bytes: [u8])` | 102 | Stream 0 is a datagram, or one binary message of a WebSocket. At most 1 MiB (`NET_BYTES`) |
   | `netClose(id: u32, reason: str = "")` | 103 | Closes the connection and frees it. No record of it follows |

   The app chooses each connection id and uses a new one for each connection. The host keeps the calls until the connection is open.
2. **Records**, codes 48 to 51:

   | Record | Payload |
   |---|---|
   | 48 open | id, the most bytes of one datagram (0 for a WebSocket) |
   | 49 closed | id, the code of the server (0 without one), the reason as a text (`record.text(2)`). Once for each `netOpen` that the app did not end with `netClose` |
   | 50 waiting | id, the bytes of streams and messages that did not go out yet, when the number changes |
   | 51 data | All received data of the frame in one block of bytes. `netMessages() -> Vec<NetMessage { id, stream, bytes }>` reads it |

   An empty message on a stream says that the server ended that stream. A wrong call, such as a stream that is not open, closes the connection with a reason.
3. **Browser:** `host/web/gpu/net.js` uses `WebTransport` and `WebSocket`. Load it at the first `netOpen`.
4. **Native:** a module `net.rs` in the existing Rust crate, with `wtransport` and `tokio-tungstenite`. Its thread starts at the first `netOpen`. Keep one crate: two Rust static libraries in one program can define the same symbols of the Rust standard library. Use the root certificates of `webpki-roots`, so that Android and iOS need no system access.
5. **Limits.** At most 8 connections. Received datagrams: keep the newest 256. Received reliable data: 1 MiB, and then a WebTransport stream stops reading and a WebSocket closes with a reason. Each open stream can add one part of 64 KiB at most to that, because all streams of a connection read at the same time. Streams that the server opens: the app cannot read them. On native they hold at most 4 MiB for each connection, and a browser has its own limits. An app in a hidden tab gets no frames, so these limits matter.
6. **Addresses.** `https` and `wss`, and `http` and `ws` only for `localhost` and `127.0.0.1`. Refuse an address with a user name, a password or a fragment. WebTransport takes only `https`. A WebSocket takes all four, so one `https` address can serve both transports.

Risks, each with a check in phase 1:

- The cryptography of `wtransport` must build for all five native targets. Build them before the rest.
- The program gets larger for each app. Measure it (AC-6).
- A match server can refuse a client without an `Origin` header. Native programs send none. Record what the Omaha Beach server does. Result, 2027-01-01: it accepts both transports without the header, and it answers 403 to a foreign one.

## Non-Goals

- The choice between the transports, the handshake, channels and the public API: PRD-055 of the engine.
- A server or a peer-to-peer connection in an app. A browser cannot listen.
- HTTP requests, logins and voice codecs.
- Delivery of a message before the next frame.

## Acceptance Criteria

The test server is a small Rust program in `test/net/server/`. It sends back what it gets, over both transports.

- [x] AC-1 [local]: In Chromium and on Linux, an app opens a WebTransport connection and gets back 1,000 datagrams and 1 MB on a reliable stream. The stream bytes are equal and in order. — proof: `node test/net.mjs` — Evidence: passes in Chromium with 1 and 2 threads (ad824ae, 10 of 10 runs) and on Linux (9623943): 1,000 datagrams and 1 MiB.
- [x] AC-2 [local]: The same app gets its messages back over a WebSocket, in order, in Chromium and on Linux. — proof: `node test/net.mjs` — Evidence: 302 messages in order, in the same runs.
- [x] AC-3 [local]: With 5% of the UDP packets dropped by a proxy in the test, all stream bytes arrive in order, and datagrams after a lost one still arrive. — proof: `node test/net.mjs` — Evidence: Chromium: 160 of 3,037 packets dropped, 446 of 500 datagrams arrive. Linux: 105 of 1,947 and 452 of 500. The 1 MiB is in order in both.
- [x] AC-4 [local]: A closed port, a wrong certificate, a refused address and a server that stops each give one closed record with a reason. No socket and no thread stays after `netClose`. — proof: `node test/net.mjs` — Evidence: passes in Chromium with 1 and 2 threads on the merged tree (bbdab53). On Linux, `net.rs` passes two full runs and 6 more runs of this part in a program without a window (bbdab53). The real host passes this part in 5 of 5 runs.
- [x] AC-5 [local]: An app that gets no frames for 10 seconds while the server sends stays inside the limits of point 5. — proof: `node test/net.mjs` — Evidence: passes in Chromium, 10 of 10 runs (ad824ae): 257 to 285 datagrams, 983,040 bytes and 87,382 empty messages after 10 seconds. Streams that a server opens take 240.8 MiB on Linux without the receive limits, and 0 to 2.8 MiB with them (d4efe84). On Linux without a window, `net.rs` passes 10 of 10 runs at a load of 13 to 20, and two full runs (bbdab53): 257 to 267 datagrams, 983,040 bytes, 87,382 empty messages, and at most 19.8 MiB more memory. The real host passes 3 of 3 runs in a row (70817910): gaps of 10.9 to 16.3 seconds, 258 to 265 datagrams, and 16.6 to 20.9 MiB more memory. One run before that stopped because its long frame took only 8.4 seconds, so the frame is longer now.
- [x] AC-6 [local]: An app without a connection starts no thread, opens no socket and loads no `net.js`. The stress scene is not slower than on `main`, as the median of three alternating pairs. The growth of the Linux program is recorded here. — proof: `BENCH=1 node test/net.mjs` — Evidence: the Linux program of `examples/stress` has 24,473,800 bytes (bbdab53), 2,527,408 more than `main` with audio (21,946,392). It was 3,280,168 more before the release build dropped the log text and made small code of 13 network packages. Without a connection the program has no network thread and no socket, and the page does not load `net.js` (70817910). The stress scene is not slower than on `main` (7ec45c4), as the median of three alternating pairs: 0.718 ms against 0.721 ms on native (load 3.3), and 0.855 ms against 0.865 ms in the browser with 2 threads (load 3.9).
- [x] AC-7 [local]: The Android emulator connects over both transports, and the Windows program builds. — proof: `node test/platforms.mjs phone android <programs> <pictures>` and `tools/native/build` for `windows-x64` — Evidence: `phone android` in the emulator exits 0 (d64d463), and it passes on GitHub too. The Windows program builds, and it connects over both transports on GitHub (run 53219626147, ad824ae).
- [x] AC-8 [shared]: macOS and the iOS simulator connect over both transports. — proof: the `platforms` job of `.github/workflows/platforms.yml`, started by the lane — Evidence: macOS and the iOS simulator connect over both transports, and all jobs pass (run 53242674880, 2f966da6). Before that, macOS did not link, because the host did not name the Security framework.

## Not tested

A connection from a real iPhone. No criterion asks for it, and it needs a device of João.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Browser connection | `three.gpu.netOpen` → `host/web/gpu/exec.js` → `host/web/gpu/net.js` → frame records | New | AC-1 to AC-5 |
| Native connection | `three.gpu.netOpen` → `host/blood/commands.blood` → Rust `net.rs` → `Inbox` | New, in the crate of the sound library | AC-1 to AC-5, AC-7, AC-8 |

## Decisions

- 2027-01-01 (João): UDP first, WebSocket as the fallback.
- 2027-01-01 (João): "Accept 2.5 MB in every native app". The network code adds 2,527,408 bytes to the Linux program. So there is no cargo feature and no second build without it.
- 2027-01-01 (agent): WebTransport on native too, and not raw UDP. Raw UDP needs a second protocol on the server and our own encryption and resend logic.
- 2027-01-01 (agent): Three.js has no network API, so there is no name to keep. The calls stay in `three.gpu` beside the other host calls and follow their style.
- 2027-01-01 (agent): commands 100 to 103 and records 48 to 51. PRD-041 takes command 88 and record 11, and the window has 90 to 99.
- 2027-01-01 (agent): the app gives a hash of the certificate as a `Vec<u8>`, because Blood 0.0.23 refuses a default for a slice parameter. Minimal example: `fn f(a: [u8] = []) {}` and a call `f()` give `unsupported construct: field_default`.
- 2027-01-01 (agent): each native connection has its own thread, which ends with the connection. One shared thread needs a list of connections and a rule for its end, for no gain with at most 8 connections.
- 2027-01-01 (agent): `wtransport` 0.7.2 and `tokio-tungstenite` 0.30.0 with `ring` build for `linux-x64`, `windows-x64` and `android-arm64` on this desktop. macOS and iOS build only on a Mac, so the job of AC-8 shows them.
- 2027-01-01 (agent): a known limit of Chromium 161. A hostile server can stop the network of a page with an endless flood of empty WebSocket messages, with any WebSocket client. In a page with one plain `WebSocket`, the network process answers no other request and grows by about 250 MiB each second. A page cannot prevent it, so the test server sends 50,000 empty messages each second. That is still more than the limit of point 5.
- 2027-01-01 (agent): the program keeps the Unicode tables for host names. Without them it has 0.13 MiB less, but a name such as `müller.de` then works in a browser and not on native.
- 2027-01-01 (agent): `netSend` has no limit of its own. An app that sends faster than the server reads fills its own memory, and record 50 tells it the number of bytes.
- 2027-01-01 (agent): each Android app has the `INTERNET` permission, also one without a connection. The build script does not know if an app calls `netOpen`.

## Execution Phases

#### Phase 1: Both hosts connect

**Status:** DONE
**Files:** src/gpu/net.blood, src/gpu/stream.blood, host/web/gpu/net.js, host/web/gpu/exec.js, host/native/sound/Cargo.toml, host/native/sound/src/net.rs, host/native/sound/src/lib.rs, host/blood/net.blood, host/blood/commands.blood, test/net.mjs, test/net/
**Implementation:** Build the crate for all targets first. Write the test server and the failing test. Then WebSocket, then WebTransport, in both hosts.

- [x] An app exchanges data with the test server over both transports. — proof: `node test/net.mjs` — covers AC-1 to AC-6. Evidence: passes in Chromium with 1 and 2 threads after the merge of AVIF and EXR (288bc5e8), and in the real Linux host (70817910).

#### Phase 2: The other systems

**Status:** DONE
**Files:** tools/native/build, host/platforms/android/, test/platforms.mjs
**Implementation:** Add the internet permission to the Android package. Add the connection to the platform test.

- [x] Android, Windows, macOS and the iOS simulator have the connection. — proof: the commands of AC-7 and the job of AC-8 — covers AC-7, AC-8. Evidence: run 53253173184 on the merge of AVIF and EXR (288bc5e8), all jobs pass.
