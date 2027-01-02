# PRD-049 — A game creator starts with a download of 25 MB

**Status:** IN PROGRESS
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

### Quick start once a release carries the archives

This text waits here until an archive is attached to a release. `README.md` keeps the present clone quick start as its first block, because the quick-start steps must work only when the release has the archive.

**Linux x86-64** — Use Clang and wasm-ld 23.1.7.

```sh
curl -fL https://github.com/ThreeNativeHQ/threeblood/releases/download/<tag>/threeblood-<version>-linux-x64.tar.xz -o threeblood.tar.xz
echo '<sha256>  threeblood.tar.xz' | sha256sum -c - && tar xJf threeblood.tar.xz
cd threeblood-<version>
tools/web/build examples/cube
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

**macOS arm64** — Use Clang and wasm-ld 23.1.8. With Homebrew's `llvm` and `lld` at this version, put them ahead of Apple's system compiler for this shell.

```sh
export PATH="$(brew --prefix llvm)/bin:$(brew --prefix lld)/bin:$PATH"
curl -fL https://github.com/ThreeNativeHQ/threeblood/releases/download/<tag>/threeblood-<version>-macos-arm64.tar.xz -o threeblood.tar.xz
echo '<sha256>  threeblood.tar.xz' | shasum -a 256 -c - && tar xJf threeblood.tar.xz
cd threeblood-<version>
tools/web/build examples/cube
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

When the archives are published, change `README.md` and `test/release.mjs` together: the release check serves `dist/threeblood-<version>-<platform>.tar.xz` to the download step, runs that first block in an empty folder, and checks that the cube builds; the clone path still builds `lanterns`, `cube`, `arena` and `stress` and compares their pictures as today.

**Out of scope:** FTLC in place of Clang. Version 0.6.2 refuses LLVM IR, static libraries and `-shared`. Native libraries stay as they are, because `tools/native/setup` already downloads them for one target at a time.

## Risks

- **We host a part of Blood.** Keep its license and notice files in the archive. A new Blood version needs a new archive.
- **The cache is missing.** The first build can be slower. AC-3 decides.
- **A file is missing for one kind of game.** AC-2 builds every example, not only the cube.
- **The release check reads the first code block of the quick start** (`test/release.mjs`), and gives `curl` its files. Change both together.

### Decisions recorded while building it

- The archive includes the built animation packer `tools/acl/bin/pack` (stripped) and its decoder library (`libacl.a` on Linux, `libacl.macos-arm64.a` on macOS), both produced by `tools/acl/build`. The hand-made archive left them out; a game with an animated GLB (`examples/arena`) uses them, and `tools/acl/build` takes them when present, so no game build needs git or a C++ compiler (AC-5). The web decoder `tools/acl/lib/libacl.wasm.a` is tracked in the repository and comes with `tools/`.
- The Blood compiler source is left out. `.tools/blood-<pin>/` has only `std`, `pkg/image` and the license files, with `*_tests.blood` removed. `tools/lower/build` uses the prebuilt `.tools/lower-<key>` from the archive, so no build reads `compiler/package.blood` or `blood_core`.
- No build script changes: the archive puts every file where `tools/web/build`, `tools/lower/build`, `tools/acl/build` and `tools/native/build` already look.
- After v1.9.0 added WebGL2, `tools/web/build` calls `tools/web/shaders/build`, which builds or reuses `.tools/shaders-<key>/shaders.wasm` (with `LICENSE-bnaga`). `tools/package` runs that builder when the cache is absent and puts the result in the archive as `.tools/shaders-<key>/`; without it a clean offline container failed the cube build with `curl: not found`. With the cache, the merged-source archive is 22,084,096 bytes and its cube `app.wasm` is `2bfdcfbd…`, equal to the full toolchain.
- The tar is reproducible: names sorted, owner and group 0, fixed mtime 2000-01-01 and fixed file times, then `xz -6 -T2`. GNU tar uses `--sort=name ...`; the macOS bsdtar path sorts `find` output in the C locale.
- `tools/package` refuses an archive over 25,000,000 bytes, with the compiler source, with a `pkg/` package beside `pkg/image`, with `std-store` or `.store`, or with files of another system (`.dll`, `.dylib`, `.exe`, `.aar`, `.so` on macOS, `.tools/native-*`, a foreign `libacl`). `test/package.mjs` runs these checks against hand-made bad archives.
- The quick start text stays in this PRD and `README.md` keeps the clone quick start until a release carries the archives; AC-8 stays open for that reason. `test/release.mjs` changes together with `README.md` once the archive is published.
- The macOS CI job runs `brew update` before `brew install llvm lld` and `xz`: the runner's cached Homebrew index had LLVM 23.1.7 while the Blood macOS 0.0.23 archive requires Clang and wasm-ld 23.1.8.
- On 2027-01-01 the owner reserved the PC, the laptop and GitHub for release v1.9.0. Builds, tests and CI runs wait until a tag exists; the measured proofs so far stay recorded here and in `/home/joao/.cache/herdr-prd-fleet/small-download/evidence/small049.md`.

## Acceptance criteria

- [x] AC-1 [local]: `tools/package` writes the Linux archive, and it has at most 25,000,000 bytes. **Result:** after merging v1.9.0 `dist/threeblood-0.0.1-test-linux-x64.tar.xz` is 22,084,160 bytes (SHA-256 `74c6975cc22bfa85cd2e1961ae699cba6b205b498b6b7b10265e33bde9ba8352`), exit 0 at 02:17; before that merge it was 21,615,600 bytes (`41302fbb…`).
- [x] AC-2 [local]: From the unpacked archive, in a clean container with Clang and wasm-ld and without internet, each example builds for the web. Each `app.wasm` has the same SHA-256 as from the full toolchain. **Result:** slim archive matrix 148/148 ok and full-toolchain matrix 148/148 ok in clean Debian 12 containers with `--network none`; `node scripts/compare-matrix.mjs` reports `slim=148 full=148 common_ok_same=148 differ=0 fail=0 missing=0`, exit 0. All 148 hashes and sizes equal; total app.wasm 502,215,709 bytes.
- [x] AC-3 [local]: The first and the second web build of the cube are not more than 10% slower than with the full toolchain. Median of three runs each. **Result:** quiet run at load 2.18, alternating slim/full rounds, `nice -n 0` without desk.sh, all six cube hashes `accc85b8…`: slim first 7.34 / 8.35 / 23.72 s (median 8.35), second 6.19 / 7.84 / 12.33 s (median 7.84); full first 17.10 / 16.58 / 29.31 s (median 17.10), second 8.69 / 20.40 / 18.35 s (median 18.35). Slim is 51% faster on the first build median and 57% faster on the second; both within the 10% slower limit. (Earlier noisy run under desk.sh had median second 20.27 vs 17.36 s; superseded by the quiet run.)
- [x] AC-4 [local]: From the unpacked archive, `tools/native/build` makes the Linux app of `lanterns` and `cube`, and its picture is the same as from a clone. **Result:** desk.sh picture run (no UE_CPU), `ac4-all.sh` exit 0: archive `lanterns` build 135 s, `cube` 94 s; clone `lanterns` 141 s, `cube` 40 s. Pictures are byte-identical: `lanterns` PNG 1,476,039 bytes SHA-256 `3f85eeaea2df71e2d7d04b9bfda06ddec2278951188d0006477f95929a426d1f` for both archive and clone; `cube` PNG 4,458 bytes SHA-256 `42dd2342c88481a1852390e81a1734396b61b00f906029156058f92322bf1958` for both; `cmp` exit 0.
- [x] AC-5 [local]: A game with an animated GLB file builds without git and without a C++ compiler. **Result:** final archive unpacked in clean container `--network none` with PATH `/nocxx` (git absent, clang++/c++/g++ absent): `git: none`, `c++: none none`, `clang: /nocxx/clang`, `wasm-ld: /nocxx/wasm-ld`; `examples/arena` (warden.glb, Idle/Run/Attack) built to `app.wasm` SHA-256 `442f532de92e4e2510aca4da4d9ffa75f99240f34f97e3a530275cd308c2706e`, matching the full-toolchain arena matrix row; `final-check.sh` exit 0.
- [x] AC-6 [local]: An archive over its budget, or with the compiler source, the cache or files of another system, stops `tools/package`. A red test proves it. **Result:** `node test/package.mjs` exit 0 at 02:17 (`package: 22084160 bytes, and the guard stops an archive over budget and one with the compiler source, the cache or another system`); guards refused over-budget, compiler source, `std-store` cache, `.tools/native-macos-arm64` and `.dll` archives, accepted clean.
- [x] AC-7 [CI]: The `platforms` job makes the Linux and macOS archives, checks the budget and builds the cube from each. **Result:** run 53277405075 on head `19813fb3` completed **success**: all jobs green (`linux`, `web`, `windows-programs`, `macos`, `windows`, `ios`, `android`, `compare`). macOS steps `Clang, LLD and xz`, `Package and check the macOS download`, `Build the cube from the macOS download` all success; Linux `web` job steps `Package and check the Linux download` and `Build the cube from the Linux download` success; android passed on this run without a retry. Earlier runs failed on Homebrew 23.1.7 (`brew update` fixed), an unrelated android `spawnSync adb ETIMEDOUT`, and were canceled for release v1.9.0.
- [ ] AC-8 [local]: `node test/release.mjs` passes with the new quick start, and the clone path still builds. **Open:** no published archive; README keeps the clone quick start.

## Phases

### Phase 1 — Prove it
- [x] Build each example from a hand-made archive and from the full toolchain, and compare the SHA-256 and the time (AC-2, AC-3). If a result differs, add the missing file. If the first build is too slow, measure which part of the cache is worth its size, and record the decision here.

### Phase 2 — The archive
- [x] Write the failing size test, then `tools/package` with its budget (AC-1, AC-4, AC-5, AC-6).

### Phase 3 — CI and the quick start
- [ ] Add the archives to the `platforms` job, and change the quick start and the release check (AC-7, AC-8).

### Phase 4 — The compilers
- [ ] When BloodVolt PRD-057 has its result, add the optional archive of Clang and wasm-ld, with its own budget. Record its size here.

**Decision for João:** attaching the archives to a public release. The work up to there needs no release.
