// Compares the texture and loader API values of src/textures and src/loaders with r188.
// test/textures/check holds the Blood script; the r188 side runs the same operations on the
// r188 classes from node_modules/three. Run: node test/textures/check.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three'

const folder = mkdtempSync(join(tmpdir(), 'threeblood-check-'))
try {
  execFileSync('tools/runtime/build', ['test/textures/check', 'threeblood_check.root', join(folder, 'check.wasm')], { stdio: 'inherit' })
  const { instance: { exports: wasm } } = await WebAssembly.instantiate(readFileSync(join(folder, 'check.wasm')))
  wasm.__wasm_call_ctors()
  const floats = wasm.blood_alloc(512 * 8, 16) >>> 0
  const bytes = wasm.blood_alloc(65536, 16) >>> 0
  const words = wasm.blood_alloc(65536, 16) >>> 0
  assert(floats && bytes && words, 'allocation failed')
  const out = n => new Float64Array(wasm.memory.buffer, floats, n)
  const ptr = wasm.init()
  let failures = 0
  function near(a, b) { return a === b || Math.abs(a - b) <= 1e-12 }
  function compare(name, mine, expected, ignored = []) {
    const skip = new Set(ignored)
    const n = Math.max(mine.length, expected.length)
    const bad = []
    for (let i = 0; i < n; i++) {
      if (skip.has(i)) continue
      if (!(i < mine.length && i < expected.length && near(mine[i], expected[i]))) bad.push(`[${i}] ours=${mine[i]} r188=${expected[i]}`)
    }
    if (bad.length) {
      failures++
      console.error(`FAIL ${name}: ${bad.slice(0, 12).join(', ')}${bad.length > 12 ? ` (+${bad.length - 12})` : ''}`)
    } else console.log(`ok ${name}`)
  }
  function call(name, args, count) {
    out(512).fill(0)
    const n = wasm[name](...args, floats, count)
    return Array.from(out(n))
  }

  // ---------- snapshot: mirrors snapshot() in test/textures/check/main.blood ----------
  function snapshot(t) {
    const isCube = t.isCubeTexture === true
    const img = t.image
    const imageBytes = img && img.data && typeof img.data.byteLength === 'number' ? img.data.byteLength : 0
    const wrapR = t.wrapR !== undefined ? t.wrapR : 1001 // WebGPU samples a 2D texture with wrapR ClampToEdge
    return [
      t.isTexture === true ? 1 : 0,
      t.isArrayTexture === true ? 1 : 0,
      t.isRenderTargetTexture === true ? 1 : 0,
      t.isPMREMTexture === true ? 1 : 0,
      t.mapping, t.channel, t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.anisotropy,
      t.format,
      t.internalFormat !== null && t.internalFormat !== undefined ? 1 : 0,
      t.type, t.rotation,
      t.matrixAutoUpdate ? 1 : 0,
      t.generateMipmaps ? 1 : 0,
      t.mipmapsAutoUpdate ? 1 : 0,
      t.premultiplyAlpha ? 1 : 0,
      t.flipY ? 1 : 0,
      t.unpackAlignment,
      t.colorSpace === '' ? 0 : t.colorSpace === 'srgb' ? 1 : t.colorSpace === 'srgb-linear' ? 2 : t.colorSpace === 'display-p3' ? 3 : 9,
      t.normalized ? 1 : 0,
      t.version, t.pmremVersion,
      t.width ?? 0, t.height ?? 0, t.depth ?? 0,
      img === null || img === undefined ? 1 : 0,
      isCube ? 0 : imageBytes,
      t.mipmaps.length,
      t.source instanceof THREE.TextureSource ? 1 : 0,
      t.source.dataReady ? 1 : 0,
      t.source.version,
      t.updateRanges.length,
      t.userData && typeof t.userData === 'object' && !Array.isArray(t.userData) ? 1 : 0,
      t.onUpdate ? 1 : 0,
      t.renderTarget === null || t.renderTarget === undefined ? 0 : t.renderTarget.width,
      t.isCubeTexture === true ? 1 : 0,
      t.isDataTexture === true ? 1 : 0,
      t.isData3DTexture === true ? 1 : 0,
      t.isDataArrayTexture === true ? 1 : 0,
      t.isCanvasTexture === true ? 1 : 0,
      t.isDepthTexture === true ? 1 : 0,
      t.isCompressedTexture === true ? 1 : 0,
      t.isCompressedArrayTexture === true ? 1 : 0,
      t.isCompressedCubeTexture === true ? 1 : 0,
      t.isCubeDepthTexture === true ? 1 : 0,
      t.isExternalTexture === true ? 1 : 0,
      t.isFramebufferTexture === true ? 1 : 0,
      t.internalFormat === null || t.internalFormat === undefined ? -1 : String(t.internalFormat).length,
      wrapR
    ]
  }

  function snap64(t, extras = []) {
    const a = new Array(64).fill(0)
    snapshot(t).forEach((v, i) => { a[i] = v })
    extras.forEach((v, i) => { a[56 + i] = v })
    return a
  }

  // ---------- Texture ----------
  {
    const t = new THREE.Texture()
    const mine = call('texture', [], 303)
    const expected = new Array(303).fill(0)
    expected.splice(0, 52, ...snapshot(t))
    // defaults beyond the snapshot
    const defaults = [THREE.Texture.DEFAULT_MAPPING, THREE.Texture.DEFAULT_ANISOTROPY, THREE.Texture.DEFAULT_IMAGE === null ? 1 : 0, new THREE.Texture().id !== t.id ? 1 : 0,
      t.offset.x === 0 && t.offset.y === 0 ? 1 : 0, t.repeat.x === 1 && t.repeat.y === 1 ? 1 : 0, t.center.x === 0 && t.center.y === 0 ? 1 : 0]
    expected.splice(56, defaults.length, ...defaults)
    // setters
    t.mapping = THREE.CubeRefractionMapping
    t.channel = 2
    t.wrapS = THREE.RepeatWrapping
    t.wrapT = THREE.MirroredRepeatWrapping
    t.magFilter = THREE.NearestFilter
    t.minFilter = THREE.LinearMipmapNearestFilter
    t.anisotropy = 8
    t.format = THREE.RedFormat
    t.internalFormat = 'R8'
    t.type = THREE.UnsignedShortType
    t.rotation = 0.35
    t.matrixAutoUpdate = false
    t.generateMipmaps = false
    t.mipmapsAutoUpdate = false
    t.premultiplyAlpha = true
    t.flipY = false
    t.unpackAlignment = 2
    t.colorSpace = 'srgb'
    t.normalized = true
    t.name = 'tex'
    t.uuid = 'my-uuid'
    t.renderTarget = new THREE.RenderTarget(42, 1)
    t.isRenderTargetTexture = true
    t.isPMREMTexture = true
    t.offset.set(0.1, 0.2)
    t.repeat.set(2, 3)
    t.center.set(0.5, 0.25)
    t.offset.y = 0.3
    t.repeat.x = 4
    t.center.copy(new THREE.Vector2(0.25, 0.75))
    t.offset.copy(new THREE.Vector2(0.1, 0.2))
    t.needsUpdate = true
    t.needsUpdate = true
    t.needsPMREMUpdate = true
    expected.splice(64, 52, ...snapshot(t))
    expected.splice(117, 10, t.offset.x, t.offset.y, t.repeat.x, t.repeat.y, t.center.x, t.center.y,
      t.offset.x, t.offset.y, t.name === 'tex' ? 1 : 0, t.uuid === 'my-uuid' ? 1 : 0)
    // matrix
    t.rotation = 0.4
    t.offset.set(0.1, 0.2)
    t.repeat.set(2, 3)
    t.center.set(0.5, 0.5)
    t.updateMatrix()
    expected.splice(256, 9, ...t.matrix.elements)
    const fresh = new THREE.Texture()
    fresh.updateMatrix()
    expected.splice(266, 9, ...fresh.matrix.elements)
    // update ranges
    t.addUpdateRange(2, 3)
    t.addUpdateRange(5, 6)
    expected.splice(272, 5, t.updateRanges.length, t.updateRanges[0].start, t.updateRanges[0].count, t.updateRanges[1].start, t.updateRanges[1].count)
    t.addUpdateRange(9, 1)
    t.clearUpdateRanges()
    expected[277] = t.updateRanges.length
    t.addUpdateRange(7, 2)
    t.updateMatrix()
    expected[278] = t.updateRanges.length
    // copy and clone
    const dest = new THREE.Texture()
    const same = dest.copy(t)
    expected.splice(128, 52, ...snapshot(dest))
    expected[179] = same === dest ? 1 : 0
    expected[180] = dest.source === t.source ? 1 : 0
    const cloned = t.clone()
    expected.splice(192, 52, ...snapshot(cloned))
    expected[243] = cloned.id !== t.id ? 1 : 0
    expected[244] = cloned.source === t.source ? 1 : 0
    // onUpdate and dispose
    let updates = 0
    const before = cloned.version
    if (cloned.onUpdate) { cloned.onUpdate(cloned); updates++ }
    expected[288] = cloned.onUpdate ? 1 : 0
    expected[289] = cloned.version === before ? 1 : 0
    expected[290] = updates
    cloned.dispose()
    expected[291] = cloned.version === before ? 1 : 0
    // image and mipmaps
    const image = { data: new Uint8Array(0), width: 2, height: 3, depth: 4 }
    t.image = image
    expected.splice(292, 4, t.width, t.height, t.depth, t.image.data.byteLength)
    t.mipmaps = [{ data: image, width: 2, height: 3 }, { data: null, width: 1, height: 1 }]
    expected[296] = t.mipmaps.length
    expected[297] = t.mipmaps[0].width
    expected[298] = t.mipmaps[1].height
    // setValues
    const beforeAnisotropy = t.anisotropy
    t.setValues({ name: 'from-values', anisotropy: 16, flipY: true, rotation: 0.5, wrapS: THREE.RepeatWrapping })
    assert.notEqual(beforeAnisotropy, t.anisotropy)
    expected[299] = t.anisotropy
    expected[300] = t.flipY ? 1 : 0
    expected[301] = t.rotation
    expected[302] = t.wrapS
    compare('Texture', mine, expected, [51])
  }

  // ---------- transformUv ----------
  {
    const uvs = [[0, 0, 0.3, 0.7], [1, 0.5, 0.8, 0.2], [2, 1, 0.1, 0.9]]
    for (const [wrap, flip, ux, uy] of uvs) {
      const t = new THREE.Texture()
      t.offset.set(0.1, 0.2)
      t.repeat.set(2, 3)
      t.rotation = 0.4
      t.center.set(0.5, 0.25)
      const wraps = [THREE.RepeatWrapping, THREE.ClampToEdgeWrapping, THREE.MirroredRepeatWrapping]
      t.wrapS = t.wrapT = wraps[wrap]
      t.flipY = flip
      t.updateMatrix()
      const uv = new THREE.Vector2(ux, uy)
      const moved = t.transformUv(uv)
      const other = new THREE.Texture()
      other.mapping = THREE.CubeReflectionMapping
      other.updateMatrix()
      const keepUv = new THREE.Vector2(ux, uy)
      const keep = other.transformUv(keepUv)
      const expected = [moved.x, moved.y, uv.x, uv.y, keep.x, keep.y, t.matrix.elements[3], t.matrix.elements[4], t.matrix.elements[5]]
      const mine = call('uv', [wrap, flip ? 1 : 0, ux, uy], 9)
      compare(`transformUv(${wrap},${flip},${ux},${uy})`, mine, expected)
    }
  }

  // ---------- TextureSource and Source ----------
  {
    const data = new Uint8Array([1, 2, 3, 4])
    const s = new THREE.TextureSource({ data, width: 4, height: 3, depth: 2 })
    s.uuid = 'source-1'
    const expected = new Array(37).fill(0)
    expected[0] = s.isTextureSource ? 1 : 0
    expected[1] = s.isSource ? 1 : 0
    expected[2] = s.id >= 0 ? 1 : 0
    expected[3] = s.version
    expected[4] = s.dataReady ? 1 : 0
    s.needsUpdate = true
    s.needsUpdate = true
    expected[5] = s.version
    s.dataReady = false
    expected[6] = s.dataReady ? 1 : 0
    const target = new THREE.Vector3()
    const size = s.getSize(target)
    expected.splice(7, 8, size.x, size.y, size.z, s.data.width, s.data.height, s.data.depth, s.data.data.byteLength, s.uuid === 'source-1' ? 1 : 0)
    const none = new THREE.TextureSource()
    expected[15] = none.isTextureSource ? 1 : 0
    expected[16] = none.isSource ? 1 : 0
    const noneTarget = new THREE.Vector3(9, 9, 9)
    const empty = none.getSize(noneTarget)
    expected.splice(17, 5, empty.x, empty.y, empty.z, none.dataReady ? 1 : 0, none.version)
    const shaped = new THREE.TextureSource({ width: 5, height: 6 })
    const shapedSize = shaped.getSize(new THREE.Vector3())
    expected.splice(24, 3, shapedSize.x, shapedSize.y, shapedSize.z)
    const src = new THREE.Source({ width: 4, height: 3, depth: 2 })
    expected[27] = src.isTextureSource ? 1 : 0
    expected[28] = src.isSource ? 1 : 0
    const a = new THREE.Texture()
    a.source = s
    expected[29] = a.source === s ? 1 : 0
    expected.splice(30, 3, a.width ?? 0, a.height ?? 0, a.depth ?? 0)
    s.data = { width: 7, height: 8 }
    expected.splice(33, 3, a.width ?? 0, a.height ?? 0, a.depth ?? 0)
    expected[36] = s.dataReady ? 1 : 0
    compare('TextureSource', call('source', [], 37), expected, [22, 23])
  }

  // ---------- subclasses ----------
  {
    const bytes = new Uint8Array(64)
    for (let i = 0; i < 64; i++) bytes[i] = (i * 3 + 1) & 255
    const image4 = { data: bytes, width: 4, height: 4 }
    const cases = []
    { const t = new THREE.DataTexture(); cases.push([0, snap64(t)]) }
    { const t = new THREE.DataTexture(bytes, 4, 4, THREE.RedFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.RepeatWrapping, THREE.MirroredRepeatWrapping, THREE.NearestFilter, THREE.NearestFilter, 4, 'srgb'); cases.push([1, snap64(t)]) }
    { const t = new THREE.Data3DTexture(bytes, 4, 4, 2); cases.push([2, snap64(t, [t.wrapR, 1])]) }
    { const t = new THREE.DataArrayTexture(bytes, 4, 4, 2); cases.push([3, snap64(t, [t.wrapR, 1])]) }
    {
      const faces = [{ width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }]
      const t = new THREE.CubeTexture(faces, THREE.CubeReflectionMapping, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter, THREE.RGBAFormat, THREE.UnsignedByteType, 2, 'srgb')
      cases.push([4, snap64(t, [t.images === faces ? 1 : 0, 1])])
    }
    { const t = new THREE.CanvasTexture(image4); cases.push([5, snap64(t)]) }
    {
      const t = new THREE.DepthTexture(8, 4)
      const cf = t.compareFunction === null ? 1 : 0
      t.compareFunction = THREE.LessEqualCompare
      let bad = 0
      try { new THREE.DepthTexture(4, 4, THREE.UnsignedIntType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter, 1, THREE.RGBAFormat) } catch { bad = 1 }
      const stencil = new THREE.DepthTexture(4, 4, THREE.UnsignedInt248Type, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter, 1, THREE.DepthStencilFormat)
      cases.push([6, snap64(t, [cf, t.compareFunction, bad, stencil.format])])
    }
    {
      const t = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter, 1, THREE.DepthFormat, 3)
      cases.push([7, snap64(t, [t.depth ?? 0, t.isArrayTexture ? 1 : 0])])
    }
    {
      const t = new THREE.CubeDepthTexture(4)
      const faces = t.images
      cases.push([8, snap64(t, [faces.length, faces[0].width, 1, 1])])
    }
    {
      const mips = [{ data: bytes, width: 4, height: 4 }, { data: bytes, width: 2, height: 2 }]
      const t = new THREE.CompressedTexture(mips, 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType)
      cases.push([9, snap64(t)])
    }
    {
      const mips = [{ data: bytes, width: 4, height: 4 }]
      const t = new THREE.CompressedArrayTexture(mips, 4, 4, 2, THREE.RGBAFormat, THREE.UnsignedByteType)
      const extras = [t.wrapR]
      t.addLayerUpdate(1); t.addLayerUpdate(0); t.addLayerUpdate(1)
      const layers = [...t.layerUpdates]
      extras.push(t.layerUpdates.size, layers[0], layers[1])
      t.clearLayerUpdates()
      extras.push(t.layerUpdates.size)
      cases.push([10, snap64(t, extras)])
    }
    {
      const faces = [{ width: 4, height: 4 }, { width: 4, height: 4 }, { width: 4, height: 4 }, { width: 4, height: 4 }, { width: 4, height: 4 }, { width: 4, height: 4 }]
      const t = new THREE.CompressedCubeTexture(faces, THREE.RGBAFormat, THREE.UnsignedByteType)
      cases.push([11, snap64(t, [1, 1])])
    }
    {
      const source = { id: 7 }
      const t = new THREE.ExternalTexture(source)
      cases.push([12, snap64(t, [t.sourceTexture === source ? 7 : -1, 1])])
    }
    { const t = new THREE.FramebufferTexture(6, 5); cases.push([13, snap64(t, [1])]) }
    {
      const t = new THREE.DataArrayTexture(bytes, 4, 4, 2)
      t.addLayerUpdate(1); t.addLayerUpdate(0); t.addLayerUpdate(1)
      const layers = [...t.layerUpdates]
      const size = t.layerUpdates.size
      t.clearLayerUpdates()
      const expected = new Array(64).fill(0)
      ;[size, layers[0], layers[1], t.layerUpdates.size, t.wrapR].forEach((v, i) => { expected[i] = v })
      cases.push([14, expected])
    }
    {
      const t = new THREE.VideoTexture({ readyState: 2, HAVE_CURRENT_DATA: 2, width: 4, height: 4 })
      const before = t.version
      const initial = snapshot(t)
      t.update()
      const want = new Array(64).fill(0)
      initial.forEach((v, i) => { want[i] = v })
      ;[t.isVideoTexture ? 1 : 0, before, t.version, t.source.version].forEach((v, i) => { want[56 + i] = v })
      cases.push([15, want])
    }
    {
      const t = new THREE.VideoFrameTexture()
      const initial = snap64(t, [t.isVideoFrameTexture ? 1 : 0, t.isVideoTexture ? 1 : 0, t.width ?? 0, t.version])
      // the second image arrives after setFrame; checked below through a second call
      t.setFrame({ data: bytes, width: 2, height: 2 })
      const after = [t.width, t.height, t.version, t.image.data.byteLength]
      cases.push([16, initial, after])
    }
    {
      const t = new THREE.HTMLTexture({ width: 4, height: 4, parentNode: null })
      cases.push([17, snap64(t, [t.isHTMLTexture ? 1 : 0, t.version])])
    }
    for (const [which, expected, tail] of cases) {
      const mine = call('subclass', [which], 64)
      if (tail) tail.forEach((v, i) => { expected[60 + i] = v })
      compare(`subclass ${which}`, mine, expected, [51])
    }
  }

  // ---------- Loader, FileLoader, ImageBitmapLoader, Cache ----------
  {
    const l = new THREE.Loader()
    const mine = call('static', [0], 24)
    const expected = new Array(24).fill(0)
    expected[0] = l.manager === THREE.DefaultLoadingManager ? 1 : 0
    expected[1] = l.crossOrigin === 'anonymous' ? 1 : 0
    expected[2] = l.withCredentials ? 1 : 0
    expected[3] = l.path.length
    expected[4] = l.resourcePath.length
    expected[5] = l.priority === 'auto' ? 1 : 0
    expected[6] = l.cache === 'default' ? 1 : 0
    expected[7] = l.requestHeader && typeof l.requestHeader === 'object' ? 1 : 0
    expected[8] = l.setCrossOrigin('use-credentials') === l ? 1 : 0
    expected[9] = l.crossOrigin === 'use-credentials' ? 1 : 0
    expected[10] = l.setWithCredentials(true) === l ? 1 : 0
    expected[11] = l.withCredentials ? 1 : 0
    expected[12] = l.setPath('p/') === l ? 1 : 0
    expected[13] = l.path === 'p/' ? 1 : 0
    expected[14] = l.setResourcePath('r/') === l ? 1 : 0
    expected[15] = l.resourcePath === 'r/' ? 1 : 0
    l.setRequestHeader({ 'X-Test': '1' })
    expected[16] = 1
    expected[17] = 1
    expected[18] = l.setPriority('high') === l ? 1 : 0
    expected[19] = l.priority === 'high' ? 1 : 0
    expected[20] = l.setCache('reload') === l ? 1 : 0
    expected[21] = l.cache === 'reload' ? 1 : 0
    expected[22] = l.abort() === l ? 1 : 0
    expected[23] = 1
    compare('Loader', mine, expected)

    const f = new THREE.FileLoader()
    const fexpected = new Array(7).fill(0)
    fexpected[0] = f.mimeType === '' ? 1 : 0
    fexpected[1] = f.responseType === '' ? 1 : 0
    fexpected[2] = f.setMimeType('text/plain') === f ? 1 : 0
    fexpected[3] = f.mimeType === 'text/plain' ? 1 : 0
    fexpected[4] = f.setResponseType('arraybuffer') === f ? 1 : 0
    fexpected[5] = f.responseType === 'arraybuffer' ? 1 : 0
    fexpected[6] = f.manager === THREE.DefaultLoadingManager ? 1 : 0
    compare('FileLoader', call('static', [1], 7), fexpected)

    const b = new THREE.ImageBitmapLoader()
    const bexpected = new Array(11).fill(0)
    bexpected[0] = b.isImageBitmapLoader === true ? 1 : 0
    bexpected[1] = new THREE.ImageLoader().isImageBitmapLoader === true ? 1 : 0
    bexpected[2] = new THREE.Loader().isImageBitmapLoader === true ? 1 : 0
    const options = b.options
    bexpected[3] = options.premultiplyAlpha === 'none' ? 1 : 0
    bexpected[4] = options.colorSpaceConversion === undefined ? 1 : 0
    bexpected[5] = options.imageOrientation === undefined ? 1 : 0
    bexpected[6] = b.setOptions({ premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none', imageOrientation: 'flipY' }) === b ? 1 : 0
    bexpected[7] = b.options.premultiplyAlpha === 'premultiply' ? 1 : 0
    bexpected[8] = b.options.colorSpaceConversion === 'none' ? 1 : 0
    bexpected[9] = b.options.imageOrientation === 'flipY' ? 1 : 0
    bexpected[10] = b.manager === THREE.DefaultLoadingManager ? 1 : 0
    compare('ImageBitmapLoader', call('static', [2], 11), bexpected)

    // Cache. r188 warns on a second add of a stored key, so the mirror adds each key once.
    const c = THREE.Cache
    c.clear()
    c.enabled = false
    const bytes2 = new Uint8Array([9, 8])
    c.add('k', bytes2)
    const cexpected = new Array(10).fill(0)
    cexpected[0] = c.enabled ? 1 : 0
    cexpected[1] = c.get('k') === undefined ? 1 : 0
    c.enabled = true
    cexpected[2] = c.enabled ? 1 : 0
    c.add('k', bytes2)
    const got = c.get('k')
    cexpected[3] = got ? got.length : -1
    cexpected[4] = got ? got[0] : -1
    c.add('blob:http://x/1', bytes2)
    cexpected[5] = c.get('blob:http://x/1') === undefined ? 1 : 0
    c.add('k2', bytes2)
    cexpected[6] = c.get('k2') !== undefined ? 1 : 0
    c.remove('k')
    cexpected[7] = c.get('k') === undefined ? 1 : 0
    c.clear()
    cexpected[8] = c.get('k2') === undefined ? 1 : 0
    c.enabled = false
    cexpected[9] = c.enabled ? 1 : 0
    compare('Cache', call('static', [3], 10), cexpected)

    const tl = new THREE.TextureLoader()
    const cl = new THREE.CubeTextureLoader()
    const il = new THREE.ImageLoader()
    const bl = new THREE.ImageBitmapLoader()
    const fl = new THREE.FileLoader()
    const def = THREE.DefaultLoadingManager
    const dexpected = new Array(12).fill(0)
    dexpected[0] = tl.manager === def ? 1 : 0
    dexpected[1] = cl.manager === def ? 1 : 0
    dexpected[2] = il.manager === def ? 1 : 0
    dexpected[3] = bl.manager === def ? 1 : 0
    dexpected[4] = fl.manager === def ? 1 : 0
    dexpected[5] = bl.isImageBitmapLoader === true ? 1 : 0
    dexpected[6] = tl.isImageBitmapLoader === true ? 1 : 0
    dexpected[7] = new THREE.Loader().isImageBitmapLoader === true ? 1 : 0
    dexpected[8] = THREE.Loader.DEFAULT_MATERIAL_NAME === '__DEFAULT' ? 1 : 0
    dexpected[9] = 1
    const m = new THREE.LoadingManager()
    const own = new THREE.TextureLoader(m)
    dexpected[10] = own.manager === m ? 1 : 0
    dexpected[11] = own.manager !== def ? 1 : 0
    compare('loaders', call('static', [4], 12), dexpected)
  }

  // ---------- LoadingManager ----------
  {
    // Reset the counters through the app, then drive the same sequence on r188.
    const counts = { start: [], progress: [], load: 0, error: [] }
    const m = new THREE.LoadingManager()
    const def = THREE.DefaultLoadingManager
    const expected = new Array(42).fill(0)
    expected[0] = m.onStart === undefined ? 1 : 0
    expected[1] = m.onLoad === undefined ? 1 : 0
    expected[2] = m.onProgress === undefined ? 1 : 0
    expected[3] = m.onError === undefined ? 1 : 0
    expected[4] = m !== def ? 1 : 0
    expected[5] = def === THREE.DefaultLoadingManager ? 1 : 0
    expected[6] = new THREE.LoadingManager() !== m ? 1 : 0
    expected[7] = 1
    m.onStart = (url, loaded, total) => { counts.start.push(loaded, total) }
    m.onLoad = () => { counts.load++ }
    m.onProgress = (url, loaded, total) => { counts.progress.push(loaded, total) }
    m.onError = () => { counts.error.push(1) }
    expected[8] = m.onStart !== undefined ? 1 : 0
    expected[9] = m.onLoad !== undefined ? 1 : 0
    expected[10] = m.onProgress !== undefined ? 1 : 0
    expected[11] = m.onError !== undefined ? 1 : 0
    m.itemStart('a')
    m.itemStart('b')
    m.itemEnd('a')
    expected[12] = counts.start.length / 2
    expected[13] = counts.start[0] ?? -1
    expected[14] = counts.start[1] ?? -1
    expected[15] = counts.progress.length / 2
    expected[16] = counts.progress[0] ?? -1
    expected[17] = counts.progress[1] ?? -1
    expected[18] = counts.load
    m.itemEnd('b')
    expected[19] = counts.progress.length / 2
    expected[20] = counts.progress[2] ?? -1
    expected[21] = counts.progress[3] ?? -1
    expected[22] = counts.load
    m.itemStart('c')
    m.itemError('c')
    m.itemEnd('c')
    expected[23] = counts.error.length
    expected[24] = counts.start.length / 2
    expected[25] = counts.progress.length / 2
    expected[26] = counts.load
    // url modifier
    expected[27] = m.resolveURL('x.png') === 'x.png' ? 1 : 0
    let modifiedCalls = 0
    expected[28] = m.setURLModifier(url => { modifiedCalls++; return 'mod/' + url }) === m ? 1 : 0
    expected[29] = m.resolveURL('x.png') === 'mod/x.png' ? 1 : 0
    expected[30] = modifiedCalls
    expected[31] = m.setURLModifier(null) === m ? 1 : 0
    expected[32] = m.resolveURL('x.png') === 'x.png' ? 1 : 0
    // handlers
    const h1 = new THREE.TextureLoader()
    const h2 = new THREE.CubeTextureLoader()
    const tga = /\.tga$/i
    const png = /\.png$/i
    expected[33] = m.addHandler(tga, h1) === m ? 1 : 0
    expected[34] = m.getHandler('textures/a.TGA') === h1 ? 1 : 0
    expected[35] = m.getHandler('textures/a.png') === null ? 1 : 0
    m.addHandler(png, h2)
    expected[36] = m.getHandler('textures/a.png') === h2 ? 1 : 0
    expected[37] = m.removeHandler(tga) === m ? 1 : 0
    expected[38] = m.getHandler('textures/a.TGA') === null ? 1 : 0
    const before = m.abortController
    expected[39] = m.abort() === m ? 1 : 0
    expected[40] = m.abortController !== before ? 1 : 0
    expected[41] = def.onLoad === undefined ? 1 : 0
    compare('LoadingManager', call('mgr', [ptr], 42), expected)
  }


  const encode = new TextEncoder()
  const readBytes = n => new Uint8Array(wasm.memory.buffer, bytes, n).slice()
  function readText(which) {
    const n = wasm.text(which, bytes, 65536)
    return new TextDecoder().decode(readBytes(n))
  }
  function readJson(which) {
    const n = wasm.json(which, bytes, 65536)
    return new TextDecoder().decode(readBytes(n))
  }
  function textOf(n) { const k = wasm.text(n, bytes, 65536); return new TextDecoder().decode(readBytes(k)) }

  // ---------- text: uuids, names, LoaderUtils, ImageBitmap options ----------
  {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    const r0 = new THREE.Texture().uuid
    assert.match(r0, uuid)
    const t0 = readText(0), t1 = readText(1)
    assert.match(t0, uuid, 'Texture uuid format')
    assert.match(t1, uuid, 'Texture uuid format')
    assert.notEqual(t0, t1)
    const t = new THREE.Texture(); t.name = 'a name'
    assert.equal(readText(2), t.name)
    assert.equal(readText(3), new THREE.Texture().colorSpace)
    const ts = new THREE.Texture(); ts.colorSpace = 'srgb'
    assert.equal(readText(4), ts.colorSpace)
    const ts0 = new THREE.TextureSource().uuid
    assert.match(ts0, uuid)
    assert.match(readText(5), uuid, 'TextureSource uuid format')
    assert.equal(readText(6), 'my-source')
    assert.equal(readText(7), THREE.Loader.DEFAULT_MATERIAL_NAME)
    const bases = ['http://example.com/a/b.png', 'file.png', 'a/b/c', '/a', 'a/b/']
    bases.forEach((u, i) => assert.equal(readText(8 + i), THREE.LoaderUtils.extractUrlBase(u), `extractUrlBase(${u})`))
    const pairs = [
      ['', 'p/'], ['img.png', 'p/'], ['http://x/y.png', 'p/'], ['https://x/y.png', ''], ['//x/y.png', 'p/'],
      ['data:image/png;base64,AAAA', 'p/'], ['blob:http://x/1', 'p/'], ['/img.png', 'http://host/dir/'], ['/img.png', 'p/'],
      ['img.png', ''], ['sub/img.png', 'a/b/'], ['HTTPS://x/y.png', 'p/'], ['http://host/a/img.png', 'p/']
    ]
    pairs.forEach(([url, path], i) => {
      const expected = THREE.LoaderUtils.resolveURL(url, path)
      const mine = readText(18 + i)
      assert.equal(mine, expected, `resolveURL(${url}, ${path})`)
    })
    assert.match(readText(31), uuid, 'default TextureSource uuid format')
    assert.match(readText(32), uuid, 'setUuid("") makes a uuid')
    const clonedUuid = readText(33)
    assert.match(clonedUuid, uuid, 'clone uuid format')
    assert.notEqual(clonedUuid, 'custom')
    assert.equal(readText(34), new THREE.ImageBitmapLoader().options.premultiplyAlpha)
    assert.equal(readText(35), '')
    assert.equal(readText(36), '')
    assert.equal(readText(38), '')
    console.log('ok text')
  }

  // ---------- json: toJSON matches r188 ----------
  {
    const jsonCheck = (which, expected) => {
      const ours = JSON.parse(readJson(which))
      assert.deepEqual(ours, expected, `toJSON case ${which}`)
    }
    {
      const t = new THREE.Texture()
      t.uuid = 'tex-0'; t.source.uuid = 'src-0'
      t.name = 'json name'; t.mapping = THREE.CubeRefractionMapping; t.channel = 1
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.MirroredRepeatWrapping
      t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapNearestFilter
      t.anisotropy = 4; t.format = THREE.RedFormat; t.internalFormat = 'R8'; t.type = THREE.UnsignedShortType
      t.normalized = true; t.colorSpace = 'srgb'
      t.flipY = false; t.generateMipmaps = false; t.mipmapsAutoUpdate = false
      t.premultiplyAlpha = true; t.unpackAlignment = 1
      t.offset.set(0.1, 0.2); t.repeat.set(2, 3); t.center.set(0.5, 0.5); t.rotation = 0.25
      jsonCheck(0, t.toJSON())
    }
    {
      const t = new THREE.Texture(); t.uuid = 'tex-1'; t.source.uuid = 'src-1'
      jsonCheck(1, t.toJSON())
    }
    {
      const s = new THREE.TextureSource({ data: new Uint8Array([1, 2, 3]), width: 2, height: 2 }); s.uuid = 'src-2'
      jsonCheck(2, s.toJSON())
    }
    {
      const d = new THREE.DepthTexture(4, 4); d.uuid = 'tex-3'; d.source.uuid = 'src-3'
      jsonCheck(3, d.toJSON())
    }
    {
      const s = new THREE.TextureSource({ width: 2, height: 2 }); s.uuid = 'src-4'
      jsonCheck(4, s.toJSON())
    }
    {
      const t = new THREE.Texture(); t.uuid = 'tex-5'; t.source.uuid = 'src-5'; t.userData = { k: 7 }
      jsonCheck(5, t.toJSON())
    }
    {
      const faces = [{ width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }]
      const t = new THREE.CubeTexture(faces); t.uuid = 'tex-6'; t.source.uuid = 'src-6'
      jsonCheck(6, t.toJSON())
    }
    console.log('ok json')
  }

  // ---------- loading flow: r188 fake image elements ----------
  const created = []
  function fakeImage() {
    const listeners = {}
    return {
      width: 0, height: 0, data: null,
      addEventListener(type, fn) { listeners[type] = fn },
      removeEventListener(type, fn) { if (listeners[type] === fn) delete listeners[type] },
      fire(type) { const fn = listeners[type]; if (fn) fn.call(this, { type, target: this }) }
    }
  }
  globalThis.document = { createElementNS(ns, tag) { const img = fakeImage(); created.push(img); return img } }
  function managerCounts() {
    const counts = { start: [], progress: [], load: 0, error: 0, order: [] }
    const manager = new THREE.LoadingManager(
      () => { counts.load++; counts.order.push('load') },
      (url, loaded, total) => { counts.progress.push([loaded, total]); counts.order.push('progress') },
      () => { counts.error++; counts.order.push('error') }
    )
    manager.onStart = (url, loaded, total) => { counts.start.push([loaded, total]); counts.order.push('start') }
    return { manager, counts }
  }
  function flowReport() { out(512).fill(0); wasm.report(ptr, floats, 37); return Array.from(out(37)) }
  function feed(records) {
    const flat = [0x4e494254, 0]
    for (const [kind, payload] of records) flat.push(kind, payload.length + 2, ...payload)
    flat[1] = flat.length
    new Uint32Array(wasm.memory.buffer, words, flat.length).set(flat)
    wasm.input(ptr, words, flat.length)
  }
  function pack(head, payloadBytes) {
    const dataWords = Math.ceil(payloadBytes.length / 4)
    const buffer = new ArrayBuffer((head.length + dataWords) * 4)
    new Uint32Array(buffer).set(head)
    new Uint8Array(buffer, head.length * 4).set(payloadBytes)
    return Array.from(new Uint32Array(buffer))
  }
  function imageRecord(ticket, w, h, rgba) { return [32, pack([ticket, w, h, rgba.length, 0], rgba)] }
  function imageErrorRecord(ticket, text) { const b = encode.encode(text); return [33, pack([ticket, b.length], b)] }
  function fileRecord(ticket, data) { return [34, pack([ticket, data.length, 0], data)] }
  function fileErrorRecord(ticket, text) { const b = encode.encode(text); return [35, pack([ticket, b.length], b)] }
  const pixel = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])

  // 1. TextureLoader.load: before and after the image arrives.
  {
    wasm.setup(ptr, 1)
    const before = flowReport()
    const { manager, counts } = managerCounts()
    const tex = new THREE.TextureLoader(manager).load('tex/a.png', t => { counts.loaded = t }, undefined, undefined)
    assert.equal(before[0], 0); assert.equal(before[1], 1); assert.equal(before[2], 0); assert.equal(before[3], 1)
    assert.equal(before[4], 0); assert.equal(before[7], 0); assert.equal(before[18], 0); assert.equal(before[22], 0)
    assert.equal(before[23], tex.width); assert.equal(before[24], tex.height); assert.equal(before[26], 0)
    assert.equal(counts.start.length, 1); assert.equal(counts.progress.length, 0); assert.equal(counts.load, 0)
    const img = created.at(-1)
    assert.equal(img.src, 'tex/a.png')
    img.width = 2; img.height = 2; img.data = pixel
    img.fire('load')
    feed([imageRecord(1, 2, 2, pixel)])
    const after = flowReport()
    const textureLoaded = counts.loaded === tex
    const expected = [
      counts.error, counts.start.length, counts.start[0][0], counts.start[0][1],
      counts.progress.length, counts.progress[0][0], counts.progress[0][1], counts.load,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      textureLoaded ? 1 : 0, tex.width, tex.image.data.byteLength,
      0, tex.version, tex.width, tex.height, tex.depth ?? 0, tex.image.data.byteLength,
      tex.image.width, tex.image.height, 0, tex.mipmaps.length, tex.source.version,
      0, tex.flipY ? 1 : 0, tex.generateMipmaps ? 1 : 0, tex.source.dataReady ? 1 : 0, 0
    ]
    compare('TextureLoader.load', after, expected, [36])
  }

  // 2. TextureLoader.load failure.
  {
    wasm.setup(ptr, 2)
    const { manager, counts } = managerCounts()
    let errorsSeen = 0
    const tex = new THREE.TextureLoader(manager).load('tex/missing.png', () => { counts.loaded = true }, undefined, () => { errorsSeen++ })
    const img = created.at(-1)
    assert.equal(img.src, 'tex/missing.png')
    img.fire('error')
    feed([imageErrorRecord(2, 'boom')])
    const after = flowReport()
    const expected = new Array(37).fill(0)
    expected[0] = 1 // our app's onError count
    expected[1] = counts.start.length; expected[2] = counts.start[0][0]; expected[3] = counts.start[0][1]
    expected[4] = counts.progress.length; expected[5] = counts.progress[0][0]; expected[6] = counts.progress[0][1]
    expected[7] = counts.load; expected[8] = counts.error
    expected[18] = 0; expected[19] = tex.width; expected[20] = 0
    expected[22] = tex.version; expected[23] = tex.width; expected[24] = tex.height; expected[25] = tex.depth ?? 0
    expected[26] = 0; expected[27] = 0; expected[28] = 0; expected[29] = 0; expected[30] = tex.mipmaps.length
    expected[31] = tex.source.version
    expected[32] = 0; expected[33] = tex.flipY ? 1 : 0; expected[34] = tex.generateMipmaps ? 1 : 0; expected[35] = tex.source.dataReady ? 1 : 0
    assert.equal(errorsSeen, 1)
    assert.equal(textOf(37), 'boom')
    compare('TextureLoader failure', after, expected, [36])
  }

  // 3. CubeTextureLoader.load: six faces, then an error on one face.
  {
    wasm.setup(ptr, 4)
    const urls = ['tex/c/px.png', 'tex/c/nx.png', 'tex/c/py.png', 'tex/c/ny.png', 'tex/c/pz.png', 'tex/c/nz.png']
    const { manager, counts } = managerCounts()
    const tex = new THREE.CubeTextureLoader(manager).load(urls, t => { counts.loaded = t }, undefined, undefined)
    const faces = created.slice(-6)
    assert.deepEqual(faces.map(f => f.src), urls)
    feed(urls.map((_, i) => imageRecord(3 + i, 2, 2, pixel)))
    for (const face of faces) { face.width = 2; face.height = 2; face.data = pixel; face.fire('load') }
    const after = flowReport()
    const faceBytes = faces.reduce((sum, f) => sum + f.data.byteLength, 0)
    const expected = new Array(37).fill(0)
    expected[0] = counts.error
    expected[1] = counts.start.length; expected[2] = counts.start[0][0]; expected[3] = counts.start[0][1]
    expected[4] = counts.progress.length; expected[5] = counts.progress.at(-1)[0]; expected[6] = counts.progress.at(-1)[1]
    expected[7] = counts.load; expected[8] = 0
    expected[18] = counts.loaded === tex ? 1 : 0
    expected[19] = tex.width; expected[20] = faceBytes
    expected[22] = tex.version; expected[23] = tex.width; expected[24] = tex.height; expected[25] = tex.depth ?? 0
    expected[26] = faceBytes; expected[27] = faces[0].width; expected[28] = faces[0].height; expected[29] = faces.length
    expected[30] = tex.mipmaps.length; expected[31] = tex.source.version
    expected[32] = 1; expected[33] = tex.flipY ? 1 : 0; expected[34] = tex.generateMipmaps ? 1 : 0; expected[35] = tex.source.dataReady ? 1 : 0
    compare('CubeTextureLoader.load', after, expected, [36])

    // one face fails: the others arrive, the cube never loads
    wasm.setup(ptr, 4)
    const again = managerCounts()
    let cubeErrors = 0
    const cube = new THREE.CubeTextureLoader(again.manager).load(urls, () => { again.counts.loaded = true }, undefined, () => { cubeErrors++ })
    const second = created.slice(-6)
    second[0].fire('error')
    feed([imageErrorRecord(9, 'missing face')])
    globalThis.document = { createElementNS(ns, tag) { const img = fakeImage(); created.push(img); return img } }
    for (let i = 1; i < 6; i++) { const face = second[i]; face.width = 2; face.height = 2; face.data = pixel; face.fire('load') }
    feed([imageRecord(10, 2, 2, pixel), imageRecord(11, 2, 2, pixel), imageRecord(12, 2, 2, pixel), imageRecord(13, 2, 2, pixel), imageRecord(14, 2, 2, pixel)])
    const failed = flowReport()
    assert.equal(cubeErrors, 1)
    assert.equal(again.counts.loaded, undefined)
    assert.equal(failed[0], 1) // our onError count
    assert.equal(failed[7], again.counts.load, 'manager onLoad after every item ended')
    assert.equal(failed[8], again.counts.error)
    assert.equal(failed[18], 0, 'cube onLoad must not fire with a missing face')
    assert.equal(failed[22], 0, 'a failed cube stays unversioned')
  }

  // 4. FileLoader.load, the cache, and a cached second load.
  {
    wasm.setup(ptr, 3)
    const data = new Uint8Array([1, 2, 3, 4, 5])
    // The host gives the address of the file, and two render calls of a frame read the same record.
    const place = wasm.blood_alloc(data.length, 16)
    new Uint8Array(wasm.memory.buffer).set(data, place)
    const given = [34, [15, data.length, place, 0]]
    feed([given, given])
    wasm.blood_free(place, data.length)
    const after = flowReport()
    const expected = new Array(37).fill(0)
    expected[0] = 0
    expected[1] = 1; expected[2] = 0; expected[3] = 1
    expected[4] = 1; expected[5] = 1; expected[6] = 1; expected[7] = 1; expected[8] = 0
    expected[9] = 1; expected[10] = 1; expected[11] = 5; expected[12] = 1; expected[13] = 5
    expected[14] = 1; expected[15] = 1
    expected[18] = 0
    compare('FileLoader.load', after, expected, [16, 17, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36])
    wasm.cacheLoad(ptr)
    // r188 gives a cached file to onLoad in a later task, then ends the item, and calls no onProgress.
    const early = flowReport()
    assert.deepEqual([early[1], early[7], early[9]], [2, 1, 1], 'a cached file starts its manager item and waits')
    feed([])
    const cached = flowReport()
    assert.equal(cached[19], 1, 'the manager ends after onLoad of a cached file')
    assert.equal(cached[10], after[10], 'no onProgress for a cached file')
    assert.equal(cached[9], 2, 'cached load called onLoad')
    assert.equal(cached[11], 5)
    assert.equal(cached[7], 2, 'cached load ends its manager item')
    out(512).fill(0); wasm.cache(floats, 4)
    const cache = Array.from(out(4))
    assert.deepEqual(cache, [5, 1, 1, 1])
    // a failed file reports the error text
    wasm.setup(ptr, 3)
    feed([fileErrorRecord(17, 'no file')])
    const failed = flowReport()
    assert.equal(failed[0], 1); assert.equal(failed[8], 1); assert.equal(failed[9], 0)
    assert.equal(textOf(37), 'no file')
    globalThis.document = { createElementNS() { return null } } // r188 mirror done
  }

  // 5. Disposed, aborted and invalid loads never change the texture.
  {
    const expectBlank = (which, ticket, record) => {
      wasm.setup(ptr, which)
      if (record) feed([record])
      const r = flowReport()
      assert.equal(r[18], 0, `case ${which} must not call onLoad`)
      assert.equal(r[22], 0, `case ${which} must not bump the texture version`)
      assert.equal(r[23], 0, `case ${which} must not set the width`)
      assert.equal(r[26], 0, `case ${which} must not set image bytes`)
      return r
    }
    const late = expectBlank(5, 18, imageRecord(18, 2, 2, pixel))
    assert.equal(late[7], 1, 'manager still ends the late item')
    const lateFail = expectBlank(6, 19, imageErrorRecord(19, 'gone'))
    assert.equal(lateFail[7], 1)
    const aborted = expectBlank(7, 20, imageRecord(20, 2, 2, pixel))
    assert.equal(aborted[7], 1)
    const invalid = expectBlank(8, 0, null)
    assert.equal(invalid[0], 1)
    assert.equal(invalid[8], 1)
    assert.equal(invalid[7], 1)
    assert.equal(textOf(37), 'Cannot load tex/a.txt')
    console.log('ok loading special cases')
  }

  // 6. ImageBitmapLoader and path resolution.
  {
    wasm.setup(ptr, 10)
    feed([imageRecord(21, 2, 2, pixel)])
    const bitmap = flowReport()
    assert.equal(bitmap[18], 1); assert.equal(bitmap[22], 1); assert.equal(bitmap[23], 2); assert.equal(bitmap[26], 16)
    assert.equal(bitmap[7], 1); assert.equal(bitmap[19], 2); assert.equal(bitmap[20], 16)
    wasm.setup(ptr, 11)
    feed([imageRecord(22, 2, 2, pixel)])
    const patted = flowReport()
    assert.equal(patted[18], 1); assert.equal(patted[22], 1); assert.equal(patted[23], 2); assert.equal(patted[26], 16)
    console.log('ok ImageBitmapLoader and path')
  }

  // ---------- Object3D.toJSON and InstancedMesh morph textures ----------
  {
    const root = new THREE.Object3D()
    root.uuid = 'node-root'; root.name = 'root'
    root.castShadow = true; root.receiveShadow = true; root.frustumCulled = false
    root.renderOrder = 5; root.static = true
    root.matrixAutoUpdate = true; root.matrixWorldAutoUpdate = false
    root.position.set(1, 2, 3); root.updateMatrix()
    root.layers.mask = 6; root.userData = { k: 5 }
    root.pivot = new THREE.Vector3(0, -1, 0)
    const child = new THREE.Group()
    child.uuid = 'node-child'; child.name = 'child'
    child.position.set(4, 5, 6); child.updateMatrix()
    root.add(child)
    const grand = new THREE.Object3D()
    grand.uuid = 'node-grand'; grand.position.set(0, 0, 9); grand.updateMatrix()
    child.add(grand)
    const ours = JSON.parse((() => { const n = wasm.scene(bytes, 65536); return new TextDecoder().decode(readBytes(n)) })())
    assert.deepEqual(ours, JSON.parse(JSON.stringify(root.toJSON())), 'Object3D.toJSON')
    console.log('ok Object3D.toJSON')

    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 2)
    const t = new THREE.Texture(); const p = new THREE.Texture()
    const r2expected = [
      mesh.morphTexture === null ? 1 : 0,
      mesh.previousMorphTexture === null ? 1 : 0
    ]
    mesh.morphTexture = t; mesh.previousMorphTexture = p
    r2expected.push(mesh.morphTexture === t ? 1 : 0, mesh.previousMorphTexture === p ? 1 : 0)
    mesh.morphTexture = null
    r2expected.push(mesh.morphTexture === null ? 1 : 0, mesh.previousMorphTexture === p ? 1 : 0)
    const r2mine = call('morph', [], 6)
    compare('InstancedMesh morph textures', r2mine, r2expected)
  }

  // 7. Cube cleanup: a failed face releases the group, late faces only settle their manager items,
  // and the next cube load gets a clean group.
  {
    wasm.setup(ptr, 4)
    const big = new Uint8Array(64).fill(200)
    feed([imageErrorRecord(23, 'bad face')])
    feed([imageRecord(24, 4, 4, big), imageRecord(25, 4, 4, big), imageRecord(26, 4, 4, big),
      imageRecord(27, 4, 4, big), imageRecord(28, 4, 4, big)])
    const failed = flowReport()
    assert.equal(failed[0], 1, 'one cube error reported')
    assert.equal(failed[7], 1, 'all six items end after the failed face')
    assert.equal(failed[18], 0)
    assert.equal(failed[22], 0, 'failed cube stays unversioned')
    assert.equal(failed[26], 0, 'late face pixels were not stored')
    wasm.setup(ptr, 4)
    feed([imageRecord(29, 2, 2, pixel), imageRecord(30, 2, 2, pixel), imageRecord(31, 2, 2, pixel),
      imageRecord(32, 2, 2, pixel), imageRecord(33, 2, 2, pixel), imageRecord(34, 2, 2, pixel)])
    const next = flowReport()
    assert.equal(next[0], 0)
    assert.equal(next[7], 1)
    assert.equal(next[18], 1)
    assert.equal(next[22], 1)
    assert.equal(next[26], 96)
    assert.equal(next[19], 0)
    // faces of different sizes fail and release the group; the manager still finishes all items
    wasm.setup(ptr, 4)
    feed([imageRecord(35, 2, 2, pixel), imageRecord(36, 2, 2, pixel), imageRecord(37, 2, 2, pixel),
      imageRecord(38, 2, 2, pixel), imageRecord(39, 2, 2, pixel), imageRecord(40, 4, 4, big)])
    const mismatch = flowReport()
    assert.equal(mismatch[0], 1)
    assert.equal(textOf(37), 'Cube texture faces differ in size')
    assert.equal(mismatch[7], 1)
    assert.equal(mismatch[18], 0)
    assert.equal(mismatch[22], 0)
    console.log('ok cube cleanup')
  }

  // 7b. A late reply from the first cube cannot touch the cube that reuses its slot.
  {
    wasm.setup(ptr, 4)
    feed([imageErrorRecord(41, 'first cube failed')])
    wasm.setup(ptr, 4)
    feed([imageRecord(47, 2, 2, pixel), imageRecord(48, 2, 2, pixel)])
    const big = new Uint8Array(64).fill(192)
    feed([imageErrorRecord(42, 'late first error')])
    feed([imageRecord(43, 4, 4, big)])
    feed([imageRecord(49, 2, 2, pixel), imageRecord(50, 2, 2, pixel), imageRecord(51, 2, 2, pixel), imageRecord(52, 2, 2, pixel)])
    const r = flowReport()
    assert.equal(r[18], 1, 'second cube onLoad fired')
    assert.equal(r[22], 1, 'second cube version')
    assert.equal(r[26], 96, 'second cube image bytes')
    console.log('ok cube slot ownership')
  }

  // 8. Failed cube loads release their face buffers and reuse the group slot.
  {
    const before = wasm.memory.buffer.byteLength
    const big = new Uint8Array(128 * 128 * 4).fill(9)
    let ticket = 53
    for (let round = 0; round < 20; round++) {
      wasm.setup(ptr, 4)
      const base = ticket
      ticket += 6
      feed([imageErrorRecord(base, 'bad face')])
      for (let i = 1; i < 6; i++) feed([imageRecord(base + i, 128, 128, big)])
    }
    const grew = wasm.memory.buffer.byteLength - before
    assert(grew < 2 * 1024 * 1024, `failed cube loads kept ${grew} bytes of face memory`)
    console.log('ok cube memory released')
  }

  // 9. Many load/dispose rounds keep a plateau: loader-made pixels are freed with the last source.
  {
    const big = new Uint8Array(64 * 64 * 4).fill(17)
    let ticket = 173
    const round = () => {
      wasm.setup(ptr, 1)
      feed([imageRecord(ticket++, 64, 64, big)])
      assert.equal(wasm.release(ptr), 0, 'disposed loader texture freed its image')
    }
    round(); round()
    const base = wasm.memory.buffer.byteLength
    for (let i = 0; i < 60; i++) round()
    const grew = wasm.memory.buffer.byteLength - base
    assert(grew < 256 * 1024, `load/dispose rounds grew ${grew} bytes`)
    wasm.dataChurn(20)
    const flat = wasm.memory.buffer.byteLength
    wasm.dataChurn(400)
    // The 1,200 textures have 19 MB of pixels. A disposed texture keeps its settings, about 650 bytes.
    assert(wasm.memory.buffer.byteLength - flat < 1024 * 1024, 'disposed data textures keep their pixels')
    {
      const { instance: { exports: fresh } } = await WebAssembly.instantiate(readFileSync(join(folder, 'check.wasm')))
      fresh.__wasm_call_ctors?.()
      assert.equal(fresh.requestEarly(), 'data/early.bin'.length, 'a request from start() lost its bytes')
      assert.equal(fresh.requestChurn(2, 200), 200, 'loaded files')
      const start = fresh.memory.buffer.byteLength
      assert.equal(fresh.requestChurn(202, 5000), 5200, 'loaded files')
      // Each request has a block of 1.6 KB.
      assert(fresh.memory.buffer.byteLength - start < 256 * 1024, 'settled loads keep their request blocks')
    }
    console.log('ok texture memory plateau')
  }

  // 9b. An image got from ImageLoader lives until Image.dispose, while a TextureLoader image frees with its texture.
  {
    wasm.setup(ptr, 12)
    feed([imageRecord(235, 4, 4, new Uint8Array(64).fill(21))])
    assert.deepEqual(call('own', [ptr], 1), [64], 'ImageLoader image lived until Image.dispose')
    console.log('ok ImageLoader image ownership')
  }

  // 9c. GPU IDs after a resize, images with an upload on the way, and sources that the app keeps.
  {
    const same = (name, count, want) => {
      let got
      try { got = Array.from(call(name, [], count)) } catch (error) { got = error.message }
      if (JSON.stringify(got) !== JSON.stringify(want)) { failures++; console.error(`${name}: ${got}, wanted ${want}`) }
    }
    const given = call('ids', [], 6)
    if (new Set(given).size !== 6) { failures++; console.error(`ids: one GPU ID was given out twice: ${given}`) }
    same('hold', 3, [4, 0, 1])
    same('sources', 6, [11, 12, 11, 12, 13, 12])
    for (const which of [0, 1, 2, 3]) {
      let stopped = false
      try { wasm.stale(which) } catch { stopped = true }
      if (!stopped) { failures++; console.error(`stale ${which}: a disposed handle still worked`) }
    }
    console.log('ok GPU IDs, upload pins and source ownership')
  }

  // 10. abort() of a FileLoader, of an ImageBitmapLoader and of a manager. r188 runs with a fetch that only an abort ends.
  // In Blood the bytes are on the way already, so the late answer must not call onLoad. The next load works.
  {
    const { instance: { exports: fresh } } = await WebAssembly.instantiate(readFileSync(join(folder, 'check.wasm')))
    fresh.__wasm_call_ctors()
    assert.throws(() => fresh.badDepthFormat(), WebAssembly.RuntimeError)
  }
  {
    const realFetch = globalThis.fetch, realRequest = globalThis.Request
    globalThis.Request = class { constructor(url, init) { Object.assign(this, init, { url }) } }
    globalThis.fetch = (request, init = request) => new Promise((_, stop) => init.signal.addEventListener('abort', () => stop(init.signal.reason)))
    const { instance: { exports: fresh } } = await WebAssembly.instantiate(readFileSync(join(folder, 'check.wasm')))
    fresh.__wasm_call_ctors()
    const at = fresh.init(), numbers = fresh.blood_alloc(512 * 8, 16), input = fresh.blood_alloc(65536, 16)
    const send = ([kind, payload]) => {
      const record = [0x4e494254, payload.length + 4, kind, payload.length + 2, ...payload]
      new Uint32Array(fresh.memory.buffer, input, record.length).set(record)
      fresh.input(at, input, record.length)
    }
    const report = () => { fresh.report(at, numbers, 37); return Array.from(new Float64Array(fresh.memory.buffer, numbers, 37)) }
    let ticket = 1
    try {
      for (const which of [14, 13, 15]) {
        const { manager, counts } = managerCounts()
        const loader = which === 14 ? new THREE.ImageBitmapLoader(manager) : new THREE.FileLoader(manager)
        const seen = { loads: 0, errors: 0 }
        loader.load(which === 14 ? 'tex/a.png' : 'data/x.bin', () => seen.loads++, undefined, () => seen.errors++)
        ;(which === 15 ? manager : loader).abort()
        await new Promise(done => setTimeout(done, 10))
        fresh.setup(at, which)
        assert.equal(report()[7], 0, `abort ${which}: the item ends before the answer`)
        const late = which === 14 ? imageRecord(ticket, 2, 2, pixel) : fileRecord(ticket, new Uint8Array([1, 2, 3]))
        send(late)
        send(late)
        const after = report()
        assert.deepEqual([after[18] + after[9], after[0], after[4], after[7], after[8]],
          [seen.loads, seen.errors, counts.progress.length, counts.load, counts.error], `abort ${which}: loads, errors, manager progress, load and error`)
        assert.deepEqual([after[0], after[7]], [1, 1], `abort ${which}: one error and one end`)
        ticket++
        if (which === 14) continue
        fresh.cacheLoad(at)
        send(fileRecord(ticket++, new Uint8Array([4, 5])))
        assert.deepEqual([report()[9], report()[11]], [1, 2], `abort ${which}: the next load`)
      }
    } finally { globalThis.fetch = realFetch; globalThis.Request = realRequest }
    console.log('ok abort of loaders and managers')
  }

  // The host gives up the pixels of a picture. A record that no load waits for must free them, one time for the two
  // walks of a frame.
  {
    const { instance: { exports: fresh } } = await WebAssembly.instantiate(readFileSync(join(folder, 'check.wasm')))
    fresh.__wasm_call_ctors()
    const at = fresh.init(), input = fresh.blood_alloc(65536, 16), side = 512, size = side * side * 4
    const give = ticket => {
      const pixels = fresh.blood_alloc(size, 16) >>> 0
      const record = [0x4e494254, 10, 32, 8, ticket, side, side, size, pixels, 0]
      new Uint32Array(fresh.memory.buffer, input, record.length).set(record)
      fresh.input(at, input, record.length)
      fresh.inputAgain()
    }
    give(999)
    const before = fresh.memory.buffer.byteLength
    for (let i = 0; i < 100; i++) give(999)
    const grown = fresh.memory.buffer.byteLength - before
    assert(grown < 4 * size, `100 pictures that nobody waits for keep ${grown} bytes`)
    // Memory that is free two times goes to two owners.
    const blocks = Array.from({ length: 4 }, () => fresh.blood_alloc(size, 16) >>> 0)
    assert.equal(new Set(blocks).size, 4, 'the pixels of a record were free two times')
    console.log('ok pixels of a picture that nobody waits for')
  }

  // ---------- host assets module ----------
  {
    const { assets } = await import('../../host/web/assets/index.js')
    const realFetch = globalThis.fetch
    try {
      globalThis.fetch = async () => ({ ok: true, status: 200, statusText: 'OK', arrayBuffer: async () => new ArrayBuffer(0) })
      const requests = []
      const push = (kind, payload, bytes) => requests.push([kind, Array.from(payload), bytes.length])
      const block = new ArrayBuffer(64)
      new Uint32Array(block).set([2, 77, 0, 0, 1, 0, 120])
      assets(push, { buffer: block }).request(0, 7)
      await new Promise(done => setTimeout(done, 10))
      assert.deepEqual(requests, [[34, [77, 0], 0]], 'empty file must send one record')
      globalThis.fetch = async () => ({ ok: true, status: 200, statusText: 'OK', arrayBuffer: async () => new Uint8Array(9000).fill(7).buffer })
      assets(push, { buffer: block }).request(0, 7)
      await new Promise(done => setTimeout(done, 10))
      assert.deepEqual(requests[1], [34, [77, 9000], 9000], 'a file is one record')
    } finally { globalThis.fetch = realFetch }
    console.log('ok host assets records')
  }

  if (failures) { console.error(`${failures} check group(s) differ`); process.exitCode = 1 }
  else console.log('texture API values match r188')
} finally {
  rmSync(folder, { recursive: true, force: true })
}
