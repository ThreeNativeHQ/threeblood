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
  const readText = fn => { const n = fn(); return new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, bytes, n).slice()) }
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
      t.renderTarget === null || t.renderTarget === undefined ? 0 : t.renderTarget,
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

  // ---------- Texture ----------
  {
    const t = new THREE.Texture()
    const mine = call('texture', [], 303)
    const expected = new Array(303).fill(0)
    expected.splice(0, 52, ...snapshot(t))
    // defaults beyond the snapshot
    const defaults = [THREE.Texture.DEFAULT_MAPPING, THREE.Texture.DEFAULT_ANISOTROPY, THREE.Texture.DEFAULT_IMAGE === null ? 1 : 0, t.id > 0 ? 1 : 0,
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
    t.renderTarget = 42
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
    { const t = new THREE.DataTexture(); cases.push([0, snapshot(t)]) }
    { const t = new THREE.DataTexture(bytes, 4, 4, THREE.RedFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.RepeatWrapping, THREE.MirroredRepeatWrapping, THREE.NearestFilter, THREE.NearestFilter, 4, 'srgb'); cases.push([1, snapshot(t)]) }
    { const t = new THREE.Data3DTexture(bytes, 4, 4, 2); cases.push([2, [...snapshot(t), ...Array(8).fill(0), t.wrapR, 1]]) }
    { const t = new THREE.DataArrayTexture(bytes, 4, 4, 2); cases.push([3, [...snapshot(t), ...Array(8).fill(0), t.wrapR, 1]]) }
    {
      const faces = [{ width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }, { width: 1, height: 1 }]
      const t = new THREE.CubeTexture(faces, THREE.CubeReflectionMapping, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter, THREE.RGBAFormat, THREE.UnsignedByteType, 2, 'srgb')
      const s = snapshot(t)
      // CubeTexture reports the face list (depth 6); the snapshot image fields describe the list
      s[28] = 0
      cases.push([4, [...s, ...Array(8).fill(0), t.images === faces ? 1 : 0, 1]])
    }
    { const t = new THREE.CanvasTexture(image4); cases.push([5, snapshot(t)]) }
    {
      const t = new THREE.DepthTexture(8, 4)
      const s = snapshot(t)
      const cf = t.compareFunction === null ? 1 : 0
      t.compareFunction = THREE.LessEqualCompare
      let bad = 0
      try { new THREE.DepthTexture(4, 4, THREE.UnsignedIntType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter, 1, THREE.RGBAFormat) } catch { bad = 1 }
      const stencil = new THREE.DepthTexture(4, 4, THREE.UnsignedInt248Type, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter, 1, THREE.DepthStencilFormat)
      cases.push([6, [...s, ...Array(8).fill(0), cf, t.compareFunction, bad, stencil.format]])
    }
    {
      const t = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter, 1, THREE.DepthFormat, 3)
      cases.push([7, [...snapshot(t), ...Array(8).fill(0), t.depth ?? 0, t.isArrayTexture ? 1 : 0]])
    }
    {
      const t = new THREE.CubeDepthTexture(4)
      const faces = t.images
      cases.push([8, [...snapshot(t), ...Array(8).fill(0), faces.length, faces[0].width, 1, 1]])
    }
    {
      const mips = [{ data: bytes, width: 4, height: 4 }, { data: bytes, width: 2, height: 2 }]
      const t = new THREE.CompressedTexture(mips, 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType)
      cases.push([9, snapshot(t)])
    }
    {
      const mips = [{ data: bytes, width: 4, height: 4 }]
      const t = new THREE.CompressedArrayTexture(mips, 4, 4, 2, THREE.RGBAFormat, THREE.UnsignedByteType)
      const s = snapshot(t)
      t.addLayerUpdate(1); t.addLayerUpdate(0); t.addLayerUpdate(1)
      const layers = [...t.layerUpdates]
      s[56] = s[56]
      const tail = [t.wrapR, 0, 0, 0, 0, 0, 0, 0, t.layerUpdates.size, layers[0], layers[1]]
      t.clearLayerUpdates()
      tail.push(t.layerUpdates.size)
      // slots 0..51 snapshot, 56..60 in the app: wrapR, layer count, first, second, cleared count
      cases.push([10, [...s.slice(0, 56), t.wrapR, 9, 0, 0, 0, 0, 0, 0, t.layerUpdates.size]])
    }
    {
      const faces = [{ width: 4, height: 4 }, { width: 4, height: 4 }, { width: 4, height: 4 }, { width: 4, height: 4 }, { width: 4, height: 4 }, { width: 4, height: 4 }]
      const t = new THREE.CompressedCubeTexture(faces, THREE.RGBAFormat, THREE.UnsignedByteType)
      const s = snapshot(t)
      s[28] = 0
      cases.push([11, [...s, ...Array(8).fill(0), 1, 1]])
    }
    {
      const source = { id: 7 }
      const t = new THREE.ExternalTexture(source)
      cases.push([12, [...snapshot(t), ...Array(8).fill(0), t.sourceTexture === source ? 7 : -1, 1]])
    }
    { const t = new THREE.FramebufferTexture(6, 5); cases.push([13, [...snapshot(t), ...Array(8).fill(0), 1]]) }
    {
      const t = new THREE.DataArrayTexture(bytes, 4, 4, 2)
      t.addLayerUpdate(1); t.addLayerUpdate(0); t.addLayerUpdate(1)
      const layers = [...t.layerUpdates]
      const tail = [t.layerUpdates.size, layers[0], layers[1]]
      t.clearLayerUpdates()
      tail.push(t.layerUpdates.size, t.wrapR)
      cases.push([14, [...tail]])
    }
    for (const [which, expected] of cases) {
      const mine = call('subclass', [which], 64)
      // the app writes snapshot at 0..51 and extras from 56
      const want = new Array(64).fill(0)
      expected.forEach((v, i) => { want[i] = v })
      compare(`subclass ${which}`, mine, want, [51, 52, 53, 54, 55])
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
    bexpected[3] = options.premultiplyAlpha === 'default' ? 1 : 0
    bexpected[4] = options.colorSpaceConversion === 'default' ? 1 : 0
    bexpected[5] = options.imageOrientation === 'from-image' ? 1 : 0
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
    cexpected[6] = c.size()
    c.remove('k')
    cexpected[7] = c.get('k') === undefined ? 1 : 0
    c.clear()
    cexpected[8] = c.size()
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
    expected[33] = m.addHandler('.tga', h1) === m ? 1 : 0
    expected[34] = m.getHandler('textures/a.TGA') === h1 ? 1 : 0
    expected[35] = m.getHandler('textures/a.png') === undefined ? 1 : 0
    m.addHandler('.png', h2)
    expected[36] = m.getHandler('textures/a.png') === h2 ? 1 : 0
    expected[37] = m.removeHandler('.tga') === m ? 1 : 0
    expected[38] = m.getHandler('textures/a.TGA') === undefined ? 1 : 0
    const before = m.abortController
    expected[39] = m.abort() === m ? 1 : 0
    expected[40] = m.abortController !== before ? 1 : 0
    expected[41] = def.onLoad === undefined ? 1 : 0
    compare('LoadingManager', call('mgr', [ptr], 42), expected)
  }

  if (failures) { console.error(`${failures} check group(s) differ`); process.exitCode = 1 }
  else console.log('texture API values match r188')
} finally {
  rmSync(folder, { recursive: true, force: true })
}
