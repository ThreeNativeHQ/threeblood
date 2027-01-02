# PRD-042 — An app talks to a server over WebTransport or WebSocket

**Status:** NOT STARTED
**Priority:** P1 — no app can open a connection to a server (AC-1, AC-2), and PRD-055 of the engine on top needs this first.
**Complexity:** 8 (HIGH)
**Release:** [v1.9.0](../../releases/v1.9.0.md)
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

   | Call | Does |
   |---|---|
   | `netOpen(id, kind, url, certificateHash)` | Starts a WebTransport or a WebSocket connection. The SHA-256 hash is optional and is for a test server with its own certificate |
   | `netStream(id, stream)` | Opens one reliable stream in both directions. WebTransport only |
   | `netSend(id, stream, bytes)` | Stream 0 is a datagram, or one binary message of a WebSocket |
   | `netClose(id, reason)` | Closes the connection and frees it |

   Choose free command and record codes at the start. The lane of PRD-041 also adds codes.
2. **Records:** opened with the largest datagram size, closed with a reason, bytes that still wait to go out, and received data. All received data of one frame is **one** record with one block of bytes, so a busy connection costs one allocation for each frame.
3. **Browser:** `host/web/gpu/net.js` uses `WebTransport` and `WebSocket`. Load it at the first `netOpen`.
4. **Native:** a module `net.rs` in the existing Rust crate, with `wtransport` and `tokio-tungstenite`. Its thread starts at the first `netOpen`. Keep one crate: two Rust static libraries in one program can define the same symbols of the Rust standard library. Use the root certificates of `webpki-roots`, so that Android and iOS need no system access.
5. **Limits.** At most 8 connections. Received datagrams: keep the newest 256. Received reliable data: 1 MiB, and then a WebTransport stream stops reading and a WebSocket closes with a reason. An app in a hidden tab gets no frames, so these limits matter.
6. **Addresses.** `https` and `wss`, and `http` and `ws` only for `localhost` and `127.0.0.1`. Refuse an address with a user name or a password.

Risks, each with a check in phase 1:

- The cryptography of `wtransport` must build for all five native targets. Build them before the rest.
- The program gets larger for each app. Measure it (AC-6).
- A match server can refuse a client without an `Origin` header. Native programs send none. Record what the Omaha Beach server does.

## Non-Goals

- The choice between the transports, the handshake, channels and the public API: PRD-055 of the engine.
- A server or a peer-to-peer connection in an app. A browser cannot listen.
- HTTP requests, logins and voice codecs.
- Delivery of a message before the next frame.

## Acceptance Criteria

The test server is a small Rust program in `test/net/server/`. It sends back what it gets, over both transports.

- [ ] AC-1 [local]: In Chromium and on Linux, an app opens a WebTransport connection and gets back 1,000 datagrams and 1 MB on a reliable stream. The stream bytes are equal and in order. — proof: `node test/net.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The same app gets its messages back over a WebSocket, in order, in Chromium and on Linux. — proof: `node test/net.mjs` — Evidence: pending.
- [ ] AC-3 [local]: With 5% of the UDP packets dropped by a proxy in the test, all stream bytes arrive in order, and datagrams after a lost one still arrive. — proof: `node test/net.mjs` — Evidence: pending.
- [ ] AC-4 [local]: A closed port, a wrong certificate, a refused address and a server that stops each give one closed record with a reason. No socket and no thread stays after `netClose`. — proof: `node test/net.mjs` — Evidence: pending.
- [ ] AC-5 [local]: An app that gets no frames for 10 seconds while the server sends stays inside the limits of point 5. — proof: `node test/net.mjs` — Evidence: pending.
- [ ] AC-6 [local]: An app without a connection starts no thread, opens no socket and loads no `net.js`. The stress scene is not slower than on `main`, as the median of three alternating pairs. The growth of the Linux program is recorded here. — proof: `BENCH=1 node test/net.mjs` — Evidence: pending.
- [ ] AC-7 [local]: The Android emulator connects over both transports, and the Windows program builds. — proof: `node test/platforms.mjs phone android <programs> <pictures>` and `tools/native/build` for `windows-x64` — Evidence: pending.
- [ ] AC-8 [shared]: macOS and the iOS simulator connect over both transports. — proof: the `platforms` job of `.github/workflows/platforms.yml`, started by the lane — Evidence: pending.

## Blocked on

- A connection from a real iPhone — unblocked by João with a device.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Browser connection | `three.gpu.netOpen` → `host/web/gpu/exec.js` → `host/web/gpu/net.js` → frame records | New | AC-1 to AC-5 |
| Native connection | `three.gpu.netOpen` → `host/blood/commands.blood` → Rust `net.rs` → `Inbox` | New, in the crate of the sound library | AC-1 to AC-5, AC-7, AC-8 |

## Decisions

- 2027-01-01 (João): UDP first, WebSocket as the fallback.
- 2027-01-01 (agent): WebTransport on native too, and not raw UDP. Raw UDP needs a second protocol on the server and our own encryption and resend logic.
- 2027-01-01 (agent): Three.js has no network API, so there is no name to keep. The calls stay in `three.gpu` beside the other host calls and follow their style.

## Execution Phases

#### Phase 1: Both hosts connect

**Status:** NOT STARTED
**Files:** src/gpu/net.blood, src/gpu/stream.blood, host/web/gpu/net.js, host/web/gpu/exec.js, host/native/sound/Cargo.toml, host/native/sound/src/net.rs, host/native/sound/src/lib.rs, host/blood/net.blood, host/blood/commands.blood, test/net.mjs, test/net/
**Implementation:** Build the crate for all targets first. Write the test server and the failing test. Then WebSocket, then WebTransport, in both hosts.

- [ ] An app exchanges data with the test server over both transports. — proof: `node test/net.mjs` — covers AC-1 to AC-6.

#### Phase 2: The other systems

**Status:** NOT STARTED
**Files:** tools/native/build, host/platforms/android/, test/platforms.mjs
**Implementation:** Add the internet permission to the Android package. Add the connection to the platform test.

- [ ] Android, Windows, macOS and the iOS simulator have the connection. — proof: the commands of AC-7 and the job of AC-8 — covers AC-7, AC-8.
