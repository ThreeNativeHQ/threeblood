# ThreeBlood project instructions

This file has all rules. `CLAUDE.md` only loads it with `@AGENTS.md`, so edit this file.

Read [CHARTER.md](CHARTER.md) before planning, editing or reviewing. Its principles are non-negotiable. Preserve the Three.js public API in Blood. Choose internals using measured performance and efficiency.

Use the [PRD roadmap](docs/PRDs/README.md) for scope, dependencies and verification. Resolve any conflicting plan in favor of the charter.

**Keep call signatures, names, argument order, defaults and property syntax as similar as possible to Three.js, so AIs can recall them from training data.**

**Name each new public function, type and property as the Three.js public API does.**

## Before you write

1. **Search first.** Look in `src/`, `src/addons/`, `vendor/` and [docs/api](docs/api/) before you add a file or a long helper. For a solved problem such as a codec or a solver, measure a finished library on our own case before you write one.
2. **Search the symptom before you debug it.** Before speed work, read [PERFORMANCE-LEARNINGS.md](PERFORMANCE-LEARNINGS.md) and the [results](docs/performance/README.md). Record each probe there, also the rejected ones.
3. **Read the source that you port.** The reference is the pinned r188 in `node_modules/three`. For a method from another engine, record its version, file and line, and check its license before you copy code.
4. **Blood first, in the host too.** Use another language only where Blood cannot do the work, and name it as a workaround in the PRD.
5. **Automatic by default.** If the engine can measure a value, it decides the value. An optimization is on by default, keeps the r188 picture, and has a named switch, as `AnimationCompression.setEnabled` does.
6. **Do slow work in the build, one time.** Prefer a build step in `tools/` to work that each app start repeats.

## Where a change goes

| Change | Place |
| --- | --- |
| Public API and renderer | `src/`, and `src/addons/` for the Three.js add-ons |
| Window, input, audio, files and network of one platform | `host/` |
| Build steps and compiler patches | `tools/` |
| Behavior and picture tests | `test/<part>.mjs` |
| Speed measurements | `bench/`, with the results in `docs/performance/` |
| A scene that shows a feature | `examples/` |
| Gameplay and the Unity API | The BloodVolt repository |

A difference from r188 that must stay goes in [docs/api/differences.md](docs/api/differences.md). Public docs name only commands and features that work on `main`. If the two disagree, correct the text.

## Proof

1. **Picture first, speed second.** Prove each port with the `port-parity` skill: the same scene in both engines, and a pixel comparison. The test must fail without the feature.
2. **A feature that works only in the browser is not finished.** Prove it in the browser and in the native host. Name each platform that you did not run.
3. **No slower merge.** Compare the browser and native stress scenes with the current `main`, in alternating runs, with no other build or test running. A slower row or a reduced picture needs João's decision.
4. **A Blood compiler upgrade is its own change.** Run all benchmarks before and after it.
5. **Keep tests off the screen.** Run each test that opens a window through `tools/hidden-display <command>`, and run builds with `nice -n 19`.
6. **Run the tests of the part that you changed**, from the [list](README.md#engineering-checks). After an API change, also run `node tools/api-status.mjs --check`.
7. **Stay in your own worktree.** `.claude/worktrees/` holds the work of other agents. Leave it out of searches and edits.

## Lessons

- **One graphics card job at a time**, through the `tools/gpu-lock` of BloodVolt (`-s` for pictures). Parallel picture jobs crashed the PC.
- **One build at a time.** Three parallel builds raised the load to 75 and failed the tests of other projects.
- **Keep work out of `/tmp`.** It is in memory, and a crash empties it. Use a folder on the disk for logs, builds and results.
- **Put no `timeout` on a job that waits for a lock.** It stops before it starts. Run it in the background and wait for its process ID, because `pgrep -f` also finds your own script.
- **One fast run is not a win.** Claim a gain only after at least three alternating pairs agree, and check that the run wrote new rows.
- **Run a new test on the faulty build first.** Several first versions passed there, because nothing was drawn yet or the case was wrong.
- **Read the exit code of the test**, not of the `cut` or `tail` after it.
- **Native capture uses one thread.** Set `STRESS_THREADS=2` to test the threaded host.
- **Parts that pass alone can fail together.** After a renderer change, run the related pages of `test/official.mjs`.
- **Blood frees a value at its last use.** Keep a later use of `v` after `v.view_of()`, or the raw address points to freed memory.
- **Try it before you call it impossible.** Documentation alone gave a wrong answer.
- **Delete with a literal path or `"${DIR:?}"`.** A hook refuses `rm` with a bare variable.

## Working rules

1. Use the `prd-manager` skill before picking work. Run `node ~/.codex/skills/prd-manager/scripts/prd-board.mjs` from the repository root. Follow dependency order and report progress through `prd-dashboard` when available.
2. Keep changes scoped to the active PRD. Preserve other contributors' edits and stage files by path. Open a draft PR on the first implementation commit when a remote is configured. Merge or deploy only on request.
3. Reproduce bugs with a failing test first. Run the affected checks and record actual results beside each criterion. Leave unverified criteria open and name the blocker.
4. Keep game code in Blood. Check behavior against the pinned Three.js reference before comparing performance. Document compiler limits with a minimal example.
5. Once all phases and criteria pass, review the `prd-manager` close preview. Mark the PRD done, use `git mv` into `docs/PRDs/done/`, and fix incoming and relative links in the finishing commit. Recheck the board.
6. Keep release work listed on docs/releases, move to docs/releases/done when finished, and update the release notes.

## PRDs

Write a PRD with the `prd-creator` skill. Choose, check and close it with `prd-manager`.

- **One PRD, one pull request**, a draft from the first commit. Open no other pull request unless João asks. Repair a red check on the branch of the same pull request.
- **Each box names its proof**: a command, a CI job or a pull request. Tick it in the commit that does the work, with the result beside it. A test that did not run leaves its box open.
- **At most 3 phases and about 8 boxes.** Put more work in a second PRD.
- **Work that you cannot reach is not a box.** Write it under `## Blocked on` with the person or thing that unblocks it. Try the blocked step one time first. When only blocked work is left, move the PRD to `docs/PRDs/BLOCKED/<reason>/`.
- **A decision can delete a box.** Record the decision, its date and its reason under `## Decisions`.
- **A finished PRD stays in `done/`.** For a regression, open a new PRD that links to it, or reopen the same file with its ticks and results.

## Checks

- **Name the layer before you repair a bug**: the engine, the host, the compiler or the app. A repair in the wrong layer leaves the other apps broken.
- **Nearest check first, CI last.** Prove the repair with the smallest local test, then push. All repositories of ThreeNativeHQ share 20 CI jobs.
- **Push one time for each finished batch.** Start the repair at the first red job, and cancel the run that it replaces. `gh run rerun --failed` is for a flaky job on the same commit, not for a repair.
- **Merge only on green, as a squash.** Only João decides to merge without green checks.
- **Add a CI proof to an existing workflow**, not to a new file for each feature.
- **A check fails closed**: bad input, a missing result and an empty list of tests are failures.
- **A change of the picture needs a second look.** Capture the same view before and after. A new read-only agent that did not write the change compares them and answers better, equal or worse. Worse means repair it. A pixel comparison alone is not this answer.
