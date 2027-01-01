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
