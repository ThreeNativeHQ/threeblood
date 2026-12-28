# PRD-011 — Inventory the r188 public API and show the port status

**Status:** DONE
**Priority:** P1 — The lanes need to know what to build, and João needs one picture of the state.
**Complexity:** 4 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** None

## Context

The first inventory gave 486,628 raw rows that nobody could read. João asked on 2026-12-28 for a chart like the Unreal port dashboard of ThreeNative, and for priorities.

## Solution

`tools/api-status.mjs` reads the types of three r188 and the Blood source. It writes the [chart](../../api/status.svg), one work list for each PRD in [docs/api](../../api/) and the block in the [README](../../../README.md). Priority is the number of official r188 examples that use a class. A member is green only when a named r188 test uses it and its parameters have the r188 names and order.

## Acceptance Criteria

- [x] AC-1 [local] Every public r188 name has a PRD, an "after v1" mark or an "out of scope" reason. — proof: `node tools/api-status.mjs` — Evidence: 2026-12-28: 5,040 members in v1, 2,079 after v1, 901 out of scope (WebGL, WebXR, tools, internals). The tool stops when a name has no PRD.
- [x] AC-2 [local] A false claim fails. — proof: `node tools/api-status.mjs --check` — Evidence: 2026-12-28: exit 1 for a member that r188 lacks, a member that Blood lacks, a test that does not use the member, a wrong signature, a missing reason and a stale file.
- [x] AC-3 [local] The README shows the chart. — proof: a Chromium screenshot of `docs/api/status.svg` — Evidence: 2026-12-28: labels readable at 1200 px.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Port status | `tools/api-status.mjs` → README, docs/api | Replaces `api/r188/inventory.mjs` | AC-1, AC-3 |

## Execution Phases

#### Phase 1: Inventory and chart

**Status:** DONE
**Files:** `tools/api-status.mjs`, `api/r188/`, `docs/api/`, `README.md`

- [x] The tool writes the chart and the work lists — proof: `node tools/api-status.mjs --check` — covers AC-1, AC-2, AC-3.
