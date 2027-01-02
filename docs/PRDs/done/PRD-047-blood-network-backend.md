# PRD-047 — The native network connection runs in Blood

**Status:** REJECTED · 2027-01-01, on paper. No new build, no connection test and no speed test ran.

Keep `wtransport` and `tokio-tungstenite` of [PRD-042](PRD-042-network-connection.md). [blood-net](https://github.com/CapacityLove/blood-net) (`cfdd5ba`) with `vtls` of [blood-rtc](https://github.com/CapacityLove/blood-rtc) (v0.2.0, `df8980a`) can save at most 2.5 MB. Against that, its cryptography has no audit, and the login token of a player goes through this connection.

## Why

1. **Login tokens.** The engine on top sends "the credential of the player, such as a login token" in its first message (BloodVolt, branch `network-transport`, `src/net/driver.blood:203`). The README of blood-net says: "The cryptography has had no audit. Do not protect anything with it that matters." The WebSocket client of Blood 0.0.23 uses TLS with the same warning (`pkg/http/package.blood`). So both paths fail the condition that this plan set.
2. **A young library.** blood-net has one commit, by one author, of 2026-12-24. A server controls each byte that arrives.

## Possible gains

| | Rust version, on main | blood-net | Possible gain |
|---|---|---|---|
| Size, Linux program of `examples/stress` | 2,527,408 bytes of 24,473,800 (PRD-042, AC-6) | Not measured | Less than 2.5 MB, 10.3%. João accepted this size on 2027-01-01 |
| Speed | Not measured alone | Its README compares it with quic-go, and not with the Rust library | Unknown. Without a connection, no network code runs in either version |
| Our code | 670 lines in `net.rs` | New socket, thread, limit and certificate code, and a copy of most of its 24,000 lines with tests | None |
| Build tools | Rust | Rust stays, because the sound library needs it | None |
| Platforms | Linux, Windows, macOS, iOS simulator and Android pass the connection test | Its author tested Linux only | None |

A mixed version, with blood-net for WebTransport and Rust for WebSocket, keeps `rustls`, `ring` and `tokio` in the program. So it loses most of the size gain.

## When to open this again

All of these are true:

- Independent experts audited the cryptography of `vtls`, or Blood has audited TLS with QUIC support.
- 2.5 MB matters for a real app, or a profile of a real game shows the network code.

Then measure both versions from one commit, in alternating runs. Each gate must pass:

- `test/net.mjs` passes on all five platforms without a changed limit.
- A wrong certificate hash, an expired certificate and a wrong host name each close the connection before the session request.
- The Linux program and the Android package are smaller.
- Messages per second, CPU time and the p95 round trip are equal or better, with 0% and 2% packet loss.
- The stress scene is not slower.

## Decisions

- 2027-01-01, João: try `blood-net`, with Rust as the fallback, and merge only a net gain.
- 2027-01-01 (agent): rejected without a build. No size result can remove the reason in point 1.
