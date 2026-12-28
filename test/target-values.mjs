// Render targets against r188. Run: node test/target-values.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import * as T from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { gaussianBlur, premultipliedGaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js'

const folder = mkdtempSync(join(tmpdir(), 'target-values-'))
try {
  execFileSync('tools/runtime/build', ['test/target-values', 'target_values.root', join(folder, 'values.wasm')], { stdio: 'inherit' })
  const { instance: { exports: wasm } } = await WebAssembly.instantiate(readFileSync(join(folder, 'values.wasm')))
  wasm.__wasm_call_ctors()
  const at = wasm.blood_alloc(8192 * 8, 16) >>> 0
  const count = wasm.targets(at, 8192)
  const got = [...new Float64Array(wasm.memory.buffer, at, count)]
  const more = wasm.effects(at, 8192)
  assert.ok(count && more)
  got.push(...new Float64Array(wasm.memory.buffer, at, more))

  const want = [], names = []
  let part = ''
  const add = (name, v) => { want.push(typeof v === 'boolean' ? +v : v); names.push(part + ' ' + name) }
  const picture = (x, owner) => {
    const image = Array.isArray(x.image) ? x.image[0] : x.image
    // r188 gives new DepthTexture() its size at the first draw.
    add('image.width', image.width ?? 1); add('image.height', image.height ?? 1); add('image.depth', image.depth ?? 0)
    for (const k of ['mapping', 'wrapS', 'wrapT', 'magFilter', 'minFilter', 'anisotropy', 'format', 'type']) add(k, x[k])
    add('internalFormat', x.internalFormat !== null); add('colorSpace', x.colorSpace === 'srgb')
    for (const k of ['generateMipmaps', 'mipmapsAutoUpdate', 'flipY', 'isRenderTargetTexture', 'isArrayTexture', 'isCubeTexture', 'isData3DTexture']) add(k, !!x[k])
    add('renderTarget', x.renderTarget === owner)
  }
  const target = (name, a) => {
    part = name
    for (const k of ['width', 'height', 'depth', 'samples']) add(k, a[k])
    for (const k of ['isRenderTarget', 'isRenderTarget3D', 'isCubeRenderTarget', 'scissorTest', 'depthBuffer', 'stencilBuffer', 'resolveColorBuffer', 'resolveDepthBuffer', 'resolveStencilBuffer',
      'storeMultisampledColorBuffer', 'storeMultisampledDepthBuffer', 'storeMultisampledStencilBuffer', 'multiview', 'useArrayDepthTexture']) add(k, !!a[k])
    for (const k of ['viewport', 'scissor']) for (const n of a[k]) add(k, n)
    add('textures.length', a.textures.length)
    for (const x of a.textures) picture(x, a)
    if (a.textures.length) add('texture', a.texture === a.textures[0])
    if (a.depthTexture) { picture(a.depthTexture, a); add('isDepthTexture', a.depthTexture.isDepthTexture) } else add('depthTexture', -1)
  }
  const blend = (name, b) => {
    part = name
    for (const k of ['blending', 'blendSrc', 'blendDst', 'blendEquation', 'blendSrcAlpha', 'blendDstAlpha', 'blendEquationAlpha']) add(k, b[k] ?? 9999)
    add('premultiplyAlpha', b.premultiplyAlpha)
  }

  const plain = new THREE.RenderTarget()
  target('plain', plain)
  const full = new THREE.RenderTarget(64, 32, {
    generateMipmaps: true, internalFormat: 'RGBA8', minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false, stencilBuffer: true,
    resolveColorBuffer: false, resolveDepthBuffer: false, resolveStencilBuffer: false,
    storeMultisampledColorBuffer: false, storeMultisampledDepthBuffer: false, storeMultisampledStencilBuffer: false,
    depthTexture: new THREE.DepthTexture(64, 32), samples: 4, count: 3, depth: 5, multiview: true, useArrayDepthTexture: true,
    mapping: THREE.EquirectangularReflectionMapping, wrapS: THREE.RepeatWrapping, wrapT: THREE.MirroredRepeatWrapping,
    magFilter: THREE.NearestFilter, format: THREE.RedFormat, type: THREE.HalfFloatType, anisotropy: 4,
    colorSpace: THREE.SRGBColorSpace, flipY: true, mipmapsAutoUpdate: false
  })
  target('full', full)
  full.viewport.set(1, 2, 3, 4); full.scissor.set(5, 6, 7, 8); full.scissorTest = true
  target('full boxes', full)
  const twin = full.clone()
  target('clone', twin)
  add('own texture', twin.texture !== full.texture); add('own depth', twin.depthTexture !== full.depthTexture)
  full.setSize(64, 32, 5); target('same size', full)
  full.setSize(20, 10); target('new size', full)
  target('clone later', twin)
  plain.setSize(8, 9, 3); target('plain size', plain)
  target('copy', plain.copy(full))

  const volume = new THREE.RenderTarget3D(7, 6, 5, { format: THREE.RGFormat, wrapR: THREE.RepeatWrapping })
  target('3D', volume); add('wrapR', volume.texture.wrapR)
  volume.setSize(3, 4, 2); target('3D size', volume)
  target('cube', new THREE.CubeRenderTarget(16, { type: THREE.HalfFloatType }))

  const depth = new THREE.DepthTexture(12, 13)
  const first = new THREE.RenderTarget(12, 13, { depthTexture: depth, count: 0 }), second = new THREE.RenderTarget(12, 13)
  second.depthTexture = depth
  target('depth only', first); target('shared depth', second)
  add('clone keeps the shared depth', second.clone().depthTexture === depth)
  second.setSize(40, 41); target('shared depth size', second)
  first.setSize(20, 21); target('depth only size', first)
  first.depthTexture = null; target('no depth', first); add('depth.renderTarget', depth.renderTarget === null)

  const set = new THREE.RenderTarget(2, 2)
  Object.assign(set, { width: 5, height: 6, depth: 7, samples: 4, depthBuffer: false, stencilBuffer: true, resolveColorBuffer: false, resolveDepthBuffer: false, resolveStencilBuffer: false,
    storeMultisampledColorBuffer: false, storeMultisampledDepthBuffer: false, storeMultisampledStencilBuffer: false, multiview: true, useArrayDepthTexture: true,
    viewport: new THREE.Vector4(1, 2, 3, 4), scissor: new THREE.Vector4(5, 6, 7, 8) })
  const empty = () => Object.assign(new THREE.Texture(), { image: { width: 0, height: 0, depth: 0 } })
  const other = empty()
  set.texture = other
  target('set', set)
  set.textures = [other, empty()]
  target('set textures', set)

  const b = new THREE.BlendMode()
  blend('blend', b); blend('additive', new THREE.BlendMode(THREE.AdditiveBlending))
  Object.assign(b, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendEquation: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.ZeroFactor, blendEquationAlpha: THREE.MinEquation, premultiplyAlpha: true })
  const c = b.clone()
  b.blending = THREE.NoBlending
  blend('blend clone', c); blend('blend copy', c.copy(b))

  const passOf = (name, p) => {
    part = name
    add('isPassNode', p.isPassNode); add('color', p.scope === THREE.PassNode.COLOR); add('depth', p.scope === THREE.PassNode.DEPTH)
    for (const k of ['transparent', 'opaque', 'autoClear', 'autoClearColor', 'autoClearDepth', 'autoClearStencil']) add(k, p[k])
    add('scale', p.getResolutionScale()); add('overrideMaterial', p.overrideMaterial !== null); add('mrt', p.getMRT() !== null); add('layers', p.getLayers()?.mask ?? -1)
    target(name, p.renderTarget)
  }
  const rttOf = (name, r) => {
    part = name
    add('isRTTNode', r.isRTTNode); add('width', r.width ?? -1); add('height', r.height ?? -1); add('autoResize', r.autoResize); add('autoUpdate', r.autoUpdate)
    add('textureNeedsUpdate', r.textureNeedsUpdate); add('value', r.value === r.renderTarget.texture); add('scale', r.getResolutionScale())
    target(name, r.renderTarget)
  }
  const blurOf = (name, b) => {
    part = name
    add('isGaussianBlurNode', b.isGaussianBlurNode); add('sigma', b.sigma); add('resolutionScale', b.resolutionScale); add('resolution x', b.resolution.x); add('resolution y', b.resolution.y); add('premultipliedAlpha', b.premultipliedAlpha); add('directionNode', b.directionNode === null)
    const { value } = b.getTextureNode()
    add('output width', value.image.width); add('output height', value.image.height); add('output name', value.name === 'Gaussian Blur / Vertical')
  }
  const bloomOf = (name, b) => {
    part = name
    for (const k of ['strength', 'radius', 'threshold', 'smoothWidth']) add(k, b[k].value)
    for (const c of b.bloomTintColors) for (const v of c) add('tint', v)
    add('scale', b.getResolutionScale())
    const { value } = b.getTextureNode()
    add('output name', value.name === 'Unreal Bloom / Horizontal 0'); add('output type', value.type)
  }
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 20), p = T.pass(scene, camera)
  passOf('pass', p)
  add('scene', p.scene === scene); add('camera', p.camera === camera); add('output', p.getTexture('output') === p.renderTarget.texture); add('depth', p.getTexture('depth') === p.renderTarget.depthTexture)
  const layers = new THREE.Layers()
  layers.enable(3)
  p.setLayers(layers).setResolution(0.75)
  add('resolution', p.getResolution())
  p.setResolutionScale(0.5)
  p.setScissor(3, 5, 21, 11); p.setViewport(1, 2, 31, 15); p.setMRT(T.mrt({ output: T.output }))
  Object.assign(p, { overrideMaterial: new THREE.MeshBasicMaterial(), transparent: false, opaque: false, autoClear: false, autoClearColor: false, autoClearDepth: false, autoClearStencil: false })
  p.setSize(65, 33)
  passOf('pass values', p)
  const normal = p.getTexture('normal'), before = p.getPreviousTexture('normal')
  add('name', normal.name === 'normal'); add('previous', before === normal)
  p.getTextureNode('normal'); p.getPreviousTextureNode('normal')
  add('node', p.getTextureNode('normal').value === normal); add('previous node', p.getPreviousTextureNode('normal').value === before)
  p.toggleTexture('normal')
  add('toggled', p.getTexture('normal') === before); add('toggled previous', p.getPreviousTexture('normal') === normal)
  add('toggled node', p.getTextureNode('normal').value === before); add('toggled previous node', p.getPreviousTextureNode('normal').value === normal)
  add('view z', p.getViewZNode() === p.getViewZNode()); add('linear depth', p.getLinearDepthNode() === p.getLinearDepthNode())
  add('textures', p.renderTarget.textures.length)
  p.scene = new THREE.Scene(); p.camera = new THREE.OrthographicCamera()
  add('new scene', p.scene !== scene); add('new camera', p.camera.isOrthographicCamera)
  const d = T.depthPass(scene, camera, { samples: 4, type: THREE.FloatType, stencilBuffer: true, magFilter: THREE.NearestFilter, autoClear: false, autoClearStencil: false })
  d.setSize(16, 8)
  passOf('depth pass', d)

  const free = T.rtt(T.uv())
  rttOf('rtt', free)
  free.setResolutionScale(0.5)
  rttOf('rtt scale', free)
  const fixed = T.rtt(T.uv(), 33, 17, { autoUpdate: false, type: THREE.UnsignedByteType, depthBuffer: false })
  fixed.textureNeedsUpdate = false
  rttOf('rtt fixed', fixed)
  fixed.setResolutionScale(0.5)
  rttOf('rtt fixed scale', fixed)
  fixed.autoUpdate = true
  fixed.setSize(12, 10)
  rttOf('rtt size', fixed)

  const source = T.texture(new THREE.Texture()), blurred = gaussianBlur(source)
  blurOf('blur', blurred)
  add('textureNode', blurred.textureNode === source)
  Object.assign(blurred, { sigma: 7, resolutionScale: 0.5, premultipliedAlpha: true, directionNode: T.vec2(1, 0) })
  blurred.setSize(33, 1)
  blurOf('blur values', blurred)
  blurOf('blur options', gaussianBlur(source, T.float(2), 3, { resolutionScale: 0.25, premultipliedAlpha: true }))
  blurOf('premultiplied blur', premultipliedGaussianBlur(source, T.float(2), 5))

  const glow = bloom(source)
  bloomOf('bloom', glow)
  add('inputNode', glow.inputNode === source)
  glow.setResolutionScale(0.25)
  glow.strength.value = 2
  glow.smoothWidth.value = 0.25
  Object.assign(glow, { radius: T.uniform(0.75), threshold: T.uniform(0.5), bloomTintColors: [new THREE.Vector3(1, 0.5, 0.25), new THREE.Vector3(0, 0.5, 1)] })
  bloomOf('bloom values', glow)
  bloomOf('bloom arguments', bloom(source, 0.5, 0.25, 0.125))

  part = 'pipeline'
  const pipeline = new THREE.RenderPipeline({ toneMapping: 0, outputColorSpace: 'srgb', dithering: false }, source)
  const state = () => { for (const k of ['isRenderPipeline', 'outputColorTransform', 'needsUpdate']) add(k, pipeline[k]); add('outputNode', pipeline.outputNode === source) }
  state()
  Object.assign(pipeline, { outputColorTransform: false, needsUpdate: false, outputNode: T.uv() })
  state()
  add('PostProcessing', new THREE.PostProcessing({ toneMapping: 0 }, source).isRenderPipeline)
  part = 'quad'
  const material = new THREE.MeshBasicMaterial(), quad = new THREE.QuadMesh(material)
  add('isQuadMesh', quad.isQuadMesh); add('material', quad.material === material); add('camera', quad.camera.isOrthographicCamera)
  for (const k of ['left', 'right', 'top', 'bottom', 'near', 'far']) add(k, quad.camera[k])

  globalThis.self ??= globalThis
  const r = new THREE.WebGPURenderer({ canvas: { width: 300, height: 150, style: {}, addEventListener() {}, removeEventListener() {} }, antialias: true })
  const outputOf = name => {
    part = name
    for (const k of ['isOutputTarget', 'currentDithering', 'needsFrameBufferTarget']) add(k, r[k])
    add('currentColorSpace', r.currentColorSpace === 'srgb'); add('getOutputRenderTarget', r.getOutputRenderTarget() !== null)
    add('currentToneMapping', r.currentToneMapping); add('currentSamples', r.currentSamples); add('getOutputBufferType', r.getOutputBufferType()); add('samples', r.samples)
  }
  outputOf('output')
  Object.assign(r, { toneMapping: THREE.ACESFilmicToneMapping, dithering: true })
  outputOf('output with tone mapping')
  const into = new THREE.RenderTarget(4, 4, { samples: 0 })
  r.setRenderTarget(into); outputOf('target')
  r.setOutputRenderTarget(into); outputOf('output target')
  r.setRenderTarget(null); outputOf('output target of null')
  Object.assign(r, { toneMapping: THREE.NoToneMapping, outputColorSpace: THREE.LinearSRGBColorSpace, dithering: false }); outputOf('plain output')

  const bad = want.flatMap((v, i) => got[i] === v ? [] : [`${names[i]}: ${got[i]}, r188 ${v}`])
  assert.deepEqual(bad.slice(0, 20), [], bad.length + ' values differ')
  assert.equal(got.length, want.length)
  console.log(`render targets and effects: ${want.length} values match r188`)
} finally { rmSync(folder, { recursive: true, force: true }) }
