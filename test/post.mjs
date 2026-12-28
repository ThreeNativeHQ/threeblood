// Render targets against r188. Run: node test/post.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'

const folder = mkdtempSync(join(tmpdir(), 'threeblood-post-'))
try {
  execFileSync('tools/runtime/build', ['test/post', 'threeblood_post.root', join(folder, 'post.wasm')], { stdio: 'inherit' })
  const { instance: { exports: wasm } } = await WebAssembly.instantiate(readFileSync(join(folder, 'post.wasm')))
  wasm.__wasm_call_ctors()
  const at = wasm.blood_alloc(8192 * 8, 16) >>> 0
  const count = wasm.targets(at, 8192)
  const got = [...new Float64Array(wasm.memory.buffer, at, count)]

  const want = [], names = []
  let part = ''
  const add = (name, v) => { want.push(typeof v === 'boolean' ? +v : v); names.push(part + ' ' + name) }
  const picture = (x, owner) => {
    const image = Array.isArray(x.image) ? x.image[0] : x.image
    add('image.width', image.width); add('image.height', image.height); add('image.depth', image.depth ?? 0)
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

  const bad = want.flatMap((v, i) => got[i] === v ? [] : [`${names[i]}: ${got[i]}, r188 ${v}`])
  assert.deepEqual(bad.slice(0, 20), [], bad.length + ' values differ')
  assert.equal(got.length, want.length)
  console.log(`render targets: ${want.length} values match r188`)
} finally { rmSync(folder, { recursive: true, force: true }) }
