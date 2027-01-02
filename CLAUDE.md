# ThreeBlood project instructions

Read [CHARTER.md](CHARTER.md) before planning, editing or reviewing. Its principles are non-negotiable. Preserve the Three.js public API in Blood. Choose internals using measured performance and efficiency.

Use the [PRD roadmap](docs/PRDs/README.md) for scope, dependencies and verification. Resolve any conflicting plan in favor of the charter.

**Keep call signatures, names, argument order, defaults and property syntax as similar as possible to Three.js, so AIs can recall them from training data.**

**Name each new public function, type and property as the Three.js public API does.**

## Working rules

1. Use the `prd-manager` skill before picking work. Run `node ~/.codex/skills/prd-manager/scripts/prd-board.mjs` from the repository root. Follow dependency order and report progress through `prd-dashboard` when available.
2. Keep changes scoped to the active PRD. Preserve other contributors' edits and stage files by path. Open a draft PR on the first implementation commit when a remote is configured. Merge or deploy only on request.
3. Reproduce bugs with a failing test first. Run the affected checks and record actual results beside each criterion. Leave unverified criteria open and name the blocker.
4. Keep game code in Blood. Check behavior against the pinned Three.js reference before comparing performance. Document compiler limits with a minimal example.
5. Once all phases and criteria pass, review the `prd-manager` close preview. Mark the PRD done, use `git mv` into `docs/PRDs/done/`, and fix incoming and relative links in the finishing commit. Recheck the board.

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
