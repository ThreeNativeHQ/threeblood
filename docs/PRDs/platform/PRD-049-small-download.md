# PRD-049 — A game creator starts with a download of 25 MB

**Status:** PLANNED
**Release:** [v1.10.0](../../releases/v1.10.0.md)
**Priority:** P2 — a game creator downloads 206 MB before the first web build, and 188 MB of it is the compiler archive and the source of Blood.
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-007 (native host), PRD-027 (animation packer)

## Context

Measured on 2027-01-01, Linux x86-64. 1 MB is 1,000,000 bytes.

| What a game creator downloads today | Size |
|---|---:|
| ThreeBlood 1.8.0, `git clone --depth 1` | 18.3 MB |
| `blood-0.0.23-linux-x86_64.tar.gz` | 134.3 MB |
| The source of Blood, from `tools/web/setup` | 53.5 MB |
| **Total** | **206.1 MB** |
| Clang and wasm-ld 23.1.7, which the creator installs | Not counted |

What a build reads is much smaller. Packed with `xz -6`:

| Part | Size |
|---|---:|
| `src`, `vendor`, `host`, `tools` and the cube example | 1.1 MB |
| The program `blood`, `std` and `pkg/image` without their test files, the built `tools/lower` program and the licenses | 20.4 MB |
| **Both in one archive** | **21.5 MB** |

| Fact | Source |
|---|---|
| The source of the Blood compiler is needed only to build `tools/lower`, and for `tools/compiler/build --threads` | `tools/lower/build`, `tools/compiler/build` |
| `tools/lower/build` takes `.tools/lower-<key>` when it exists. The key is the hash of `tools/lower/*.blood` | the same file |
| `tools/acl/build` takes `tools/acl/bin/pack` when it exists. Without it, a game with a GLB file needs git, the ACL source and a C++ compiler | the same file |
| A native build copies `pkg/image` | `tools/native/build` |
| The Blood archive unpacks a cache, `std-store`, of about 150 MB | the archive |
| BloodVolt ships without that cache. Its split 0.1.1 parts built a new game for Linux and the web in a clean container without internet | BloodVolt PRD-057 |

**Not proven yet:** a ThreeBlood game built from the 21.5 MB archive. A first try on 2027-01-01 kept the compiler source, missed the package `blood_core` and failed. The full toolchain built the cube in 75 s the first time and in 31 s the second time, as the reference for AC-2 and AC-3.

## Solution

1. Add one script, `tools/package`. It writes `threeblood-<version>-linux-x64.tar.xz` with the parts above, at the paths where the build scripts look for them. So no build script changes.
2. Put the built `tools/lower` program in `.tools/`, stripped, and the built animation packer with its Linux library in `tools/acl/bin/`.
3. Make the same archive for macOS arm64 on a Mac.
4. Attach the archives and their SHA-256 to the ThreeBlood release. The quick start becomes: download, check the SHA-256, unpack, build.
5. Keep the clone and `tools/web/setup` as they are, for people who change the engine. They need the tests and the compiler source.
6. Offer Clang and wasm-ld as a second, optional archive, for a creator who does not have version 23.1.7. It is 94.9 MB today. BloodVolt PRD-057 measures a smaller one, so take its result and do not measure it again here.

**Out of scope:** FTLC in place of Clang. Version 0.6.2 refuses LLVM IR, static libraries and `-shared`. Native libraries stay as they are, because `tools/native/setup` already downloads them for one target at a time.

## Risks

- **We host a part of Blood.** Keep its license and notice files in the archive. A new Blood version needs a new archive.
- **The cache is missing.** The first build can be slower. AC-3 decides.
- **A file is missing for one kind of game.** AC-2 builds every example, not only the cube.
- **The release check reads the first code block of the quick start** (`test/release.mjs`), and gives `curl` its files. Change both together.

## Acceptance criteria

- [ ] AC-1 [local]: `tools/package` writes the Linux archive, and it has at most 25,000,000 bytes.
- [ ] AC-2 [local]: From the unpacked archive, in a clean container with Clang and wasm-ld and without internet, each example builds for the web. Each `app.wasm` has the same SHA-256 as from the full toolchain.
- [ ] AC-3 [local]: The first and the second web build of the cube are not more than 10% slower than with the full toolchain. Median of three runs each.
- [ ] AC-4 [local]: From the unpacked archive, `tools/native/build` makes the Linux app of `lanterns` and `cube`, and its picture is the same as from a clone.
- [ ] AC-5 [local]: A game with an animated GLB file builds without git and without a C++ compiler.
- [ ] AC-6 [local]: An archive over its budget, or with the compiler source, the cache or files of another system, stops `tools/package`. A red test proves it.
- [ ] AC-7 [CI]: The `platforms` job makes the Linux and macOS archives, checks the budget and builds the cube from each.
- [ ] AC-8 [local]: `node test/release.mjs` passes with the new quick start, and the clone path still builds.

## Phases

### Phase 1 — Prove it
- [ ] Build each example from a hand-made archive and from the full toolchain, and compare the SHA-256 and the time (AC-2, AC-3). If a result differs, add the missing file. If the first build is too slow, measure which part of the cache is worth its size, and record the decision here.

### Phase 2 — The archive
- [ ] Write the failing size test, then `tools/package` with its budget (AC-1, AC-4, AC-5, AC-6).

### Phase 3 — CI and the quick start
- [ ] Add the archives to the `platforms` job, and change the quick start and the release check (AC-7, AC-8).

### Phase 4 — The compilers
- [ ] When BloodVolt PRD-057 has its result, add the optional archive of Clang and wasm-ld, with its own budget. Record its size here.

**Decision for João:** attaching the archives to a public release. The work up to there needs no release.
