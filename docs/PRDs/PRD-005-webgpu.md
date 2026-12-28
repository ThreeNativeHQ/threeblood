# PRD-005 — Node graph and WGSL builder

**Status:** NOT STARTED
**Priority:** P1 — Every material, light and effect is a node graph, so this decides how fast the port can grow.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011
**Lane:** opus. Follow the [lane rules](../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../api/PRD-005.md)

## Context

Shaders are hand-written files today. r188 builds every material from TSL nodes. TSL uses JavaScript proxies, closures and operator-like methods, and Blood has none of these.

## Solution

A node is a `Copy` handle: an index in one graph arena on `std.web.root(4)`. One arena row holds the operation, type, inputs and constant.

- `Fn`, `If`, `Loop` and `Switch` take scoped Blood closures. They run once and record a graph.
- `color.mul(0.5).add(uv().x)` chains, because node handles are `Copy`. Numbers, vectors, colors and textures convert to nodes through one `IntoNode` trait. Swizzles are fields that PRD-002 lowers, or methods until then.
- The builder walks the graph once: type check, common subexpressions, stage split with varyings, then WGSL text, bind groups and vertex layout.
- A pipeline key holds the graph shape and the render state, and leaves out uniform values. Equal graphs from two materials share one pipeline.
- Type errors name the operation that caused them.
- Put TSL names in their own Blood namespace, as `three/tsl` is a separate module. Prove the import spelling with a compiler probe first and record it here.
- The builder output is text plus layout, so this lane needs no executor. Validate the text with the browser compiler and with `naga` natively.

**Files this lane owns:** `src/nodes/core/`, `src/nodes/builder/`, `src/tsl.blood`, `test/graphs.mjs`, `test/graphs/`

## Non-Goals

- The function library (PRD-021) and lighting models (PRD-018).
- Drawing a scene. PRD-003 connects the builder to the renderer.

## Acceptance Criteria

- [ ] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 005` — Evidence: pending.
- [ ] AC-2 [local] Graphs with constants, uniforms, attributes, varyings, swizzles, `If`, `Loop`, `Fn` calls and texture samples compile without a warning in Chromium and in `naga`. — proof: `node test/graphs.mjs` — Evidence: pending.
- [ ] AC-3 [local] Compute versions of those graphs give the numbers of the same r188 TSL code on the same adapter, within 1e-5 relative error. — proof: `node test/graphs.mjs` — Evidence: pending.
- [ ] AC-4 [local] A changed uniform value keeps the pipeline key, and a changed graph changes it. — proof: `node test/graphs.mjs` — Evidence: pending.
- [ ] AC-5 [local] A type error names the wrong operation. — proof: `node test/graphs.mjs` — Evidence: pending.
- [ ] AC-6 [local] Building the standard material graph takes at most 1 ms at p50, and a cached lookup allocates no memory. — proof: `node test/graphs.mjs` — Evidence: pending.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Shader graphs | Blood TSL → builder → WGSL text and layout | New. PRD-003 uses it | AC-3 |

## Execution Phases

#### Phase 1: Graph

**Status:** NOT STARTED
**Implementation:** Node arena, types, `IntoNode`, operators, functions, control flow.

- [ ] The graph records and checks types — proof: `node test/graphs.mjs` — covers AC-1, AC-5.

#### Phase 2: Builder

**Status:** NOT STARTED
**Implementation:** WGSL, bindings, varyings, keys.

- [ ] The generated shaders compile and give the r188 numbers — proof: `node test/graphs.mjs` — covers AC-2, AC-3.

#### Phase 3: Cache

**Status:** NOT STARTED
**Implementation:** Pipeline keys and shared graphs.

- [ ] Keys and build time meet the limits — proof: `node test/graphs.mjs` — covers AC-4, AC-6.
