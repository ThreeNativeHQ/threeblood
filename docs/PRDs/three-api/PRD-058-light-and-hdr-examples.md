# PRD-058 — HDR screens, glass in any order, and three more kinds of light and shadow

**Status:** NOT STARTED
**Release:** [v1.12.0](../../releases/v1.12.0.md)
**Priority:** P2 — five official WebGPU examples of r188 cannot run, because their classes are not ported (AC-1 to AC-5).
**Complexity:** 6 (MEDIUM)
**Owner:** ThreeBlood engineering
**Depends on:** PRD-019 (lights), PRD-020 (post effects), PRD-034 (official examples)

## Context

The [v1.0.0 roadmap](../../releases/done/v1.0.0.md#after-v100) names these parts as missing. One PRD holds them, because each one is a port with an official example as its test.

| Official example | Missing part | Lines in r188 |
|---|---|---:|
| `webgpu_hdr` | `outputType: HalfFloatType` of the renderer, which sets the canvas to the `extended` range, and `AfterImageNode` | 256 |
| `webgpu_oit` | `OITPassNode`: transparent objects that cross each other, without sorting | 352 |
| `webgpu_lights_ies_spotlight` | `IESLoader`: the light pattern of a real lamp from its file | 413 |
| `webgpu_shadowmap_csm` | `CSMHelper`. The shadow with cascades itself is ported | 245 |
| `webgpu_shadowmap_array` | `TileShadowNode` and its helper: one shadow split into tiles | 725 |

Not in this PRD: `materials_node_instance` needs access to properties by a name in text, and `multiple_elements` needs the layout of a web page. A Blood app has neither.

## Solution

1. Port each part with the r188 names and defaults, and its example in `examples/official/`.
2. **HDR output.** The browser host sets the canvas format `rgba16float` with `toneMapping: { mode: "extended" }`, as `WebGPUBackend.js` does. The native host asks the surface for a 16-bit float format, and uses the normal output when it has none.
3. **A test chart** for HDR: gray steps from 0 to 4 times white, and the three base colors. It tells a display error from a material error. The test reads the numbers from a 16-bit target, because a PNG of the screen cuts them at white.

## Non-Goals

- HDR10 and Dolby Vision, and HDR video.
- The WebGL version of each part.
- The other add-ons of r188 that fewer than three official examples use.

## Acceptance Criteria

- [ ] AC-1 [local]: `lights_ies_spotlight` matches r188 in the browser and natively, and a damaged IES file gives an error. — proof: `ONLY=lights_ies_spotlight node test/official.mjs` — Evidence: pending.
- [ ] AC-2 [local]: `shadowmap_csm` with its helper matches r188 in the browser and natively. — proof: `ONLY=shadowmap_csm node test/official.mjs` — Evidence: pending.
- [ ] AC-3 [local]: `shadowmap_array` with its helper matches r188 in the browser and natively. — proof: `ONLY=shadowmap_array node test/official.mjs` — Evidence: pending.
- [ ] AC-4 [local]: `oit` matches r188 from three camera places in the browser and natively. — proof: `ONLY=oit node test/official.mjs` — Evidence: pending.
- [ ] AC-5 [local]: With `outputType: HalfFloatType`, each field of the test chart is within 1% of r188, also above white. Without it, the GPU commands of the cube are the same as before. — proof: `node test/hdr.mjs` — Evidence: pending.
- [ ] AC-6 [local]: The stress scene is not slower than `main`, in the browser and native. — proof: alternating runs — Evidence: pending.

## Blocked on

- A look at `hdr` on a real HDR screen. — unblocked by João with an HDR screen.

## Integration Ledger

| Capability | Consumer path | Disposition | Evidence |
|---|---|---|---|
| Light and shadow parts | app → `IESLoader`, `CSMHelper`, `TileShadowNode` → the light list | New names on the code of PRD-019 | AC-1 to AC-3 |
| Transparent pass | app → `OITPassNode` → `RenderPipeline` | New pass beside `pass` | AC-4 |
| HDR output | `WebGPURenderer.new(outputType:)` → canvas or window surface | The default stays | AC-5 |

## Execution Phases

#### Phase 1: Light and shadow

**Status:** NOT STARTED
**Files:** src/lights/, src/loaders/, src/helpers, examples/official/, test/official.mjs
**Implementation:** One commit for each example. Write the comparison first.

- [ ] Three light and shadow examples run. — proof: `ONLY=lights_ies_spotlight,shadowmap_csm,shadowmap_array node test/official.mjs` — covers AC-1, AC-2, AC-3.

#### Phase 2: Transparent objects

**Status:** NOT STARTED
**Files:** src/post/, examples/official/oit/ (new)
**Implementation:** Port `OITPassNode` with its weights and targets.

- [ ] Objects that cross each other look right from each side. — proof: `ONLY=oit node test/official.mjs` — covers AC-4.

#### Phase 3: HDR

**Status:** NOT STARTED
**Files:** src/render/renderer.blood, src/render/canvas.blood, src/post/, host/web/gpu/exec.js, host/blood/window.blood, test/hdr.mjs (new)
**Implementation:** Coordinate with the branch `canvas-direct`, which changes the same output step.

- [ ] Values above white reach the canvas. — proof: `node test/hdr.mjs && ONLY=hdr node test/official.mjs` — covers AC-5, AC-6.

## References

- r188: [OITPassNode.js](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/tsl/display/OITPassNode.js), [AfterImageNode.js](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/tsl/display/AfterImageNode.js), [IESLoader.js](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/loaders/IESLoader.js), [CSMHelper.js](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/csm/CSMHelper.js), [TileShadowNode.js](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/tsl/shadows/TileShadowNode.js) (MIT)
- [HDR test chart in Blood](https://github.com/CharlExMachina/aionios-engine/blob/main/samples/chart/chart.blood#L24-L85)
