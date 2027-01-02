# PRD-057 — Each public name has a page with its Blood form

**Status:** NOT STARTED
**Release:** [v1.12.0](../../releases/v1.12.0.md)
**Priority:** P3 — a developer or an AI who knows Three.js cannot look up how a name is written in Blood, and must read the source (AC-1, AC-2).
**Complexity:** 3 (LOW)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011 (API list)

## Context

| Fact | Source |
|---|---|
| The source has 5,980 lines that start with `pub fn`, and 6 lines with a `///` comment | `git grep` on `src/`, 2027-01-01 |
| `docs/api/` lists the members for each PRD. It has names, and no types or defaults | `docs/api/PRD-0*.md` |
| The places where Blood needs another form are in one long table | `docs/api/differences.md` |
| threeblood.com has pages for scenes and speed, and no API pages. `site/build.mjs` makes it without a framework | `site/` |

Three.js has its own good documentation for what a class does. The missing part is the **Blood form**: the signature, the defaults and the differences.

## Solution

1. `site/build.mjs` reads the `pub` lines of `src/`, `api/r188/` and `differences.md`. It writes one page for each class, and one for the TSL functions of each group.
2. A page has: the constructor and members with types and defaults, the difference to r188 when there is one, a link to the official example that uses it, a link to the page of Three.js, and a link to the source line.
3. One search field on the overview page filters all names in the browser, without a server.
4. `llms.txt` links one plain text file with all signatures, so that an AI reads one file.

No text is copied from the Three.js documentation, and no `///` comments are added to 5,980 functions.

## Non-Goals

- Tutorials, pages for private functions, and pages for BloodVolt, which has `engine api`.
- A page for each version. The pages show `main`, with the version in the footer.

## Acceptance Criteria

- [ ] AC-1 [local]: Each ported member of the API list has an entry with its signature. The build fails and names a member that has none. — proof: `PAGES=1 node site/build.mjs && node site/check.mjs` — Evidence: pending.
- [ ] AC-2 [local]: The search finds `PerspectiveCamera`, `lookAt` and `fsr1` or another TSL name by a part of the word, with the keyboard only, at 390 px and 1280 px width. — proof: `node site/check.mjs` and a look at the pictures — Evidence: pending.
- [ ] AC-3 [local]: Ten signatures from the text file, chosen with a fixed seed, compile in a test app. — proof: `node site/check.mjs --signatures` — Evidence: pending.
- [ ] AC-4 [local]: No link on the new pages is dead, and the page build takes at most 10 s longer. — proof: `node site/check.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| API pages | threeblood.com → API → class page | New pages from the source | AC-1, AC-2, AC-4 |
| One text file | `llms.txt` → `api.txt` | New | AC-3 |

## Execution Phases

#### Phase 1: The pages

**Status:** NOT STARTED
**Files:** site/build.mjs, site/api.mjs (new), site/check.mjs, site/page.js, site/style.css
**Implementation:** Read the signatures with the reader of `tools/api-status.mjs` when it fits. Start with the check for missing members.

- [ ] Each ported name can be found and read. — proof: `PAGES=1 node site/build.mjs && node site/check.mjs` — covers AC-1 to AC-4.

## References

- [API pages from Blood source](https://github.com/jonathanperis/fletch/blob/main/site/scripts/gen-api-docs.mjs#L509-L598)
- [Three.js documentation](https://threejs.org/docs/)
