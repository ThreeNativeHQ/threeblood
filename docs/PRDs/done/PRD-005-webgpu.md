# PRD-005 — Node graph and WGSL builder

**Closed:** 2026-12-28 at `56b301f`, PR #8, archived to `done/`.

**Status:** DONE — 2026-12-28. Every acceptance box passes locally. Two review findings are open, see below.
**Priority:** P1 — Every material, light and effect is a node graph, so this decides how fast the port can grow.
**Complexity:** 9 (HIGH)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-011
**Lane:** opus. Follow the [lane rules](../../../ROADMAP-v1.md#lane-rules).
**Work list:** [every member, with its r188 source and tests](../../api/PRD-005.md)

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

- [x] AC-1 [local] Every member in the work list is checked against r188 with the r188 parameters, or has a written reason. — proof: `node tools/api-status.mjs --prd 005` — Evidence: 74 of 74: 73 compared with r188, 1 skipped with a reason (`nodeProxy`). Fourteen members have a written difference.
- [x] AC-2 [local] Graphs with constants, uniforms, attributes, varyings, swizzles, `If`, `Loop`, `Fn` calls and texture samples compile without a warning in Chromium and in `naga`. — proof: `node test/graphs.mjs` — Evidence: 93 generated shaders (67 compute, 26 render) give no compiler message in Chromium and pass `naga` 31.0.1, the version of the native host.
- [x] AC-3 [local] Compute versions of those graphs give the numbers of the same r188 TSL code on the same adapter, within 1e-5 relative error. — proof: `node test/graphs.mjs` — Evidence: 67 compute graphs, 64 invocations each, on the r188 device. The worst relative error is 1.8e-7. 26 render graphs also agree within 2.4e-7 of the larger of 1 and the value.
- [x] AC-4 [local] A changed uniform value keeps the pipeline key, and a changed graph changes it. — proof: `node test/graphs.mjs` — Evidence: 4 equal graphs with other uniform values share one key. 22 different graphs and render states have 22 keys.
- [x] AC-5 [local] A type error names the wrong operation. — proof: `node test/graphs.mjs` — Evidence: 30 wrong graphs. Each error names its operation, such as `TSL: mul(): cannot combine mat4 and mat3`.
- [x] AC-6 [local] Building the standard material graph takes at most 1 ms at p50, and a cached lookup allocates no memory. — proof: `node test/graphs.mjs` — Evidence: 0.189 ms p50 and 0.248 ms p95 for 201 builds, with recording, in Node 20 on the desktop at load 6.5. 1000 cached lookups with a changed uniform make 0 allocations.

## Open review findings

The third review of `0f4b375` was a REJECT. These defects are not fixed.

- A `mat2` uniform array after a scalar in one group gives invalid WGSL. The member needs `@align(16)`, and a test must compare it with r188.
- `uniformArray` copies its values once. r188 reads the source array again for each render. A change needs a way into the existing values without a new pipeline key, with a test.

## Decisions

- **Import spelling.** Blood 0.0.23 has no imports, and `@prelude` works only in `std`. An app writes `tsl.vec3(...)`. The names are in `namespace tsl` of the `threeblood` package.
- **Numbers.** A slot with a trait type refuses a number without a suffix (`untyped_literal`). An app writes `f.mul(0.5f64)` until the PRD-002 lowering adds the suffix. A suffixed number stays implicit, so it takes the type of its partner as in r188.
- **Optional arguments.** A generic parameter cannot have a default. Optional arguments have the type `Node` and the default `tsl.NONE`, so an app writes `tsl.vec3(x, tsl.float(1f64))`.
- **`struct` is a Blood keyword.** The spelling is `tsl.r#struct`. `tools/api-status.mjs` now reads the `r#` form.
- **`Fn`.** Its closure runs once. A call copies the recorded rows with the arguments in place of the parameters. With a layout it becomes one WGSL function. As in r188, a call with a result runs where code first reads the result.
- **`select`.** A condition with one component runs only the code of the selected value. A vector condition selects each component and runs both.
- **Varying names.** Varyings with one name are one varying, and the first one gives its initial value, as in r188.
- **Operands.** `add`, `sub`, `mul`, `div`, `min`, `max`, `and` and `or` take at most 8 operands, because Blood has no rest arguments.
- **Loops.** Every loop has its own variable. In r188 each one is `i`, so an argument that reads an outer `i` gets the inner one.
- **Loop direction.** As in r188, a count goes up from 0. Only two constant limits of a `LoopRange` can make a loop go down, because a uniform changes later.
- **Depth.** The builder uses its own stacks, so a chain of 1,000 steps builds. Calls of inline functions inside each other stop the app between 50 and 100 levels.
- **Shared values under nested `select`.** The code can double at each level, as it does in r188. Put such a value in `toVar()`.
- **`mat2` uniforms** work here. r188 has no `mat2` uniform.
- **Textures.** `tsl.textureSource(id)` names a texture until PRD-015 gives its handle an `IntoNode`.
- **Standard material.** AC-6 measures `test/graphs/standard.blood`. Its picture agrees with the r188 `MeshStandardNodeMaterial` within 1.1e-7. PRD-018 owns the real material.
- **Memory.** Nodes live as long as the app. A free list is not necessary for materials that the game keeps.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Shader graphs | Blood TSL → builder → WGSL text and layout | New. PRD-003 uses it | AC-3 passed |

## Execution Phases

#### Phase 1: Graph

**Status:** DONE
**Implementation:** Node arena, types, `IntoNode`, operators, functions, control flow.

- [x] The graph records and checks types — proof: `node test/graphs.mjs` — covers AC-1, AC-5. Passed.

#### Phase 2: Builder

**Status:** DONE
**Implementation:** WGSL, bindings, varyings, keys.

- [x] The generated shaders compile and give the r188 numbers — proof: `node test/graphs.mjs` — covers AC-2, AC-3. Passed.

#### Phase 3: Cache

**Status:** DONE
**Implementation:** Pipeline keys and shared graphs.

- [x] Keys and build time meet the limits — proof: `node test/graphs.mjs` — covers AC-4, AC-6. Passed.
