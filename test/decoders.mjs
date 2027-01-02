// PRD-004 part b: DRACOLoader, KTX2Loader and CompressedTextureLoader against r188.
// The decoders run in Blood (dist/decoders.wasm) and their textures, blocks and geometry are compared
// with the r188 loaders of node_modules/three.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import * as ktxParse from 'three/examples/jsm/libs/ktx-parse.module.js'
import { KTX2Loader as ReferenceKTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { DRACOLoader as ReferenceDRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { CompressedTextureLoader as ReferenceCompressedTextureLoader } from 'three/src/loaders/CompressedTextureLoader.js'
import {
  Color, ColorManagement, SRGBColorSpace, CompressedTexture as ReferenceCompressedTexture,
  RGBAFormat, RGBA_ASTC_4x4_Format, RGBA_BPTC_Format, RGB_ETC2_Format, RGBA_ETC2_EAC_Format, RGB_ETC1_Format,
  RGBA_S3TC_DXT1_Format, RGBA_S3TC_DXT5_Format, RGB_PVRTC_4BPPV1_Format, RGBA_PVRTC_4BPPV1_Format,
  UnsignedByteType, LinearFilter, LinearMipmapLinearFilter,
} from 'three'
import { createRequire } from 'node:module'
import vm from 'node:vm'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/decoders', 'decoders_test.root', 'dist/decoders.wasm'], { stdio: 'inherit' })
const { instance: { exports: e } } = await WebAssembly.instantiate(readFileSync('dist/decoders.wasm'))
e.__wasm_call_ctors()

const IN = e.blood_alloc(2 << 20, 16)
const OUT = e.blood_alloc(2000000 * 8, 16)
const BYTES = e.blood_alloc(1 << 20, 16)
const OUT_WORDS = 2000000
const BYTES_LEN = 1 << 20
assert(IN && OUT && BYTES)

function call(name, file, ...extra) {
  new Uint8Array(e.memory.buffer, IN, file.length).set(file)
  const noInput = name === 'ktx2Config' || name === 'dracoConfig' || name === 'loaderErrors' || name === 'deflateMixed'
  const count = name === 'dracoGltf'
    ? e[name](IN, file.length, extra[0], extra[1], OUT, OUT_WORDS, BYTES, BYTES_LEN)
    : name === 'dracoGltfColor'
    ? e[name](IN, file.length, extra[0], extra[1], extra[2], OUT, OUT_WORDS, BYTES, BYTES_LEN)
    : noInput
    ? e[name](OUT, OUT_WORDS, BYTES, BYTES_LEN)
    : e[name](IN, file.length, OUT, OUT_WORDS, BYTES, BYTES_LEN)
  const f64 = new Float64Array(e.memory.buffer, OUT, OUT_WORDS)
  const out = Array.from(f64.subarray(0, Math.min(count, OUT_WORDS)))
  let used = 0
  if (name === 'ktx2' || name === 'draco' || name === 'dracoGltf' || name === 'dracoGltfColor') {
    if (out[0] === 1) {
      if (name === 'ktx2') {
        used = out[23]
        for (let i = 0; i < out[24]; i++) used += out[28 + i * 3]
      }
    } else if (out[0] === -1 || out[0] === 0) used = out[1]
  } else if (name === 'ktx2NoInit') used = out[0]
  else if (name === 'dracoConfig') used = out[3] + out[4] + out[5] + out[7]
  else if (name === 'loaderErrors') used = out[0] + out[1] + out[13] + out[14]
  const bytes = new Uint8Array(e.memory.buffer, BYTES, used).slice()
  if (name === 'ktx2Config') {
    const len = out[2], at = 3 + len
    const path = String.fromCharCode(...out.slice(3, 3 + len))
    return { out, path, rest: out.slice(at), count }
  }
  if (name === 'dracoConfig') {
    const lens = out.slice(3, 6)
    const names = lens.reduce((a, b) => a + b, 0) + out[7]
    return { out, text: Buffer.from(new Uint8Array(e.memory.buffer, BYTES, names)).toString('utf8') }
  }
  return { out, bytes, count }
}
const textOf = r => Buffer.from(r.bytes).toString('utf8')

const callKtx2 = file => call('ktx2', file)
const callDraco = file => call('draco', file)

// ---------- KTX2Loader configuration ----------
{
  const { out, path, rest, count } = call('ktx2Config', new Uint8Array(0))
  assert.equal(count, 3 + out[2] + 20)
  assert.equal(out[0], 1, 'isKTX2Loader')
  assert.equal(out[1], 1, 'setTranscoderPath chaining')
  assert.equal(path, 'libs/basis/')
  assert.equal(rest[0], 4, 'workerLimit default')
  assert.equal(rest[1], 2, 'workerLimit after setWorkerLimit')
  assert.equal(rest[2], 1, 'workerConfig is None before detectSupport')
  assert.equal(rest[3], 1, 'workerConfig is Some after detectSupport')
  for (let i = 0; i < 7; i++) assert.equal(rest[4 + i], 0, `feature flag ${i} without device features`)
  // r188: the same flags when the renderer reports no optional features.
  const reference = new ReferenceKTX2Loader()
  reference.detectSupport({ isWebGPURenderer: true, hasFeature: () => false })
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => rest[4 + i] === 1), [
    reference.workerConfig.astcSupported, reference.workerConfig.astcHDRSupported,
    reference.workerConfig.etc1Supported, reference.workerConfig.etc2Supported,
    reference.workerConfig.dxtSupported, reference.workerConfig.bptcSupported,
    reference.workerConfig.pvrtcSupported,
  ], 'feature flags match r188 detectSupport without features')
  const refPath = new ReferenceKTX2Loader()
  refPath.setTranscoderPath('libs/basis/')
  assert.equal(path, refPath.transcoderPath, 'transcoderPath after set')
  assert.equal(refPath.isKTX2Loader, true, 'r188 isKTX2Loader')
  assert.equal(rest[11], 1, 'workerConfig kept after detectSupportAsync')
  assert.equal(rest[12], 1, 'workerConfig kept after dispose (r188)')
  assert.equal(rest[13], 1, 'transcoderPath kept after dispose')
  assert.equal(rest[14], 1, 'transcoderBinary empty')
  assert.equal(rest[15], 1, 'transcoderPending false')
  assert.equal(rest[16], 1, 'workerPool empty')
  assert.equal(rest[17], 1, 'workerSourceURL empty')
  assert.equal(rest[18], 0, 'CompressedTextureLoader is not a KTX2Loader')
  assert.equal(rest[19], 0, 'DRACOLoader is not a KTX2Loader')
  console.log('ok KTX2Loader configuration')
}

// ---------- KTX2 container fixtures ----------
function ktx2Container({ vkFormat, width, height, depth = 0, layers = 0, faces = 1, levels, levelCount = levels.length, primaries = 1, transfer = 1, supercompression = 0, block = [0, 0, 0, 0], bytesPlane = [0, 0, 0, 0, 0, 0, 0, 0], typeSize = 1, keyValue = {}, colorModel = 1, flags = 0 }) {
  const c = ktxParse.createDefaultContainer()
  c.vkFormat = vkFormat
  c.typeSize = typeSize
  c.pixelWidth = width
  c.pixelHeight = height
  c.pixelDepth = depth
  c.layerCount = layers
  c.faceCount = faces
  c.levelCount = levelCount
  c.supercompressionScheme = supercompression
  const dfd = c.dataFormatDescriptor[0]
  dfd.colorModel = colorModel
  dfd.colorPrimaries = primaries
  dfd.transferFunction = transfer
  dfd.flags = flags
  dfd.texelBlockDimension = block
  dfd.bytesPlane = bytesPlane
  c.levels = levels.map(data => ({ levelData: new Uint8Array(data), uncompressedByteLength: data.length }))
  c.keyValue = keyValue
  return ktxParse.write(c)
}

function referenceRaw(buffer) {
  const loader = new ReferenceKTX2Loader()
  loader.detectSupport({ isWebGPURenderer: true, hasFeature: () => true })
  return new Promise((resolve, reject) => {
    loader.parse(buffer.slice().buffer, texture => resolve(texture), error => reject(error instanceof Error ? error : new Error(String(error))))
  })
}

const VK = ktxParse.VK_FORMAT_R8G8B8A8_UNORM
// The fields of a texture in the order of test/decoders/main.blood.
function textureFields(t) {
  const image = t.image
  const base = t.isDataTexture || t.isData3DTexture ? image.data : null
  return {
    isTexture: t.isTexture === true ? 1 : 0,
    isCompressedTexture: t.isCompressedTexture === true ? 1 : 0,
    isCompressedCubeTexture: t.isCompressedCubeTexture === true ? 1 : 0,
    isCompressedArrayTexture: t.isCompressedArrayTexture === true ? 1 : 0,
    isDataTexture: t.isDataTexture === true ? 1 : 0,
    isData3DTexture: t.isData3DTexture === true ? 1 : 0,
    isCubeTexture: t.isCubeTexture === true ? 1 : 0,
    format: t.format,
    type: t.type,
    minFilter: t.minFilter,
    magFilter: t.magFilter,
    mapping: t.mapping,
    wrapS: t.wrapS,
    wrapT: t.wrapT,
    generateMipmaps: t.generateMipmaps ? 1 : 0,
    flipY: t.flipY ? 1 : 0,
    normalized: t.normalized ? 1 : 0,
    premultiplyAlpha: t.premultiplyAlpha ? 1 : 0,
    colorSpace: t.colorSpace === 'srgb' ? 1 : t.colorSpace === 'srgb-linear' ? 2 : t.colorSpace === 'display-p3' ? 3 : t.colorSpace === 'display-p3-linear' ? 4 : 0,
    width: image.width ?? t.image[0]?.width ?? 0,
    height: image.height ?? t.image[0]?.height ?? 0,
    depth: image.depth ?? 0,
    baseBytes: base ? new Uint8Array(base.buffer, base.byteOffset, base.byteLength) : null,
    mipmaps: (t.mipmaps ?? []).map(m => ({ width: m.width, height: m.height, data: m.data ? new Uint8Array(m.data.buffer ?? m.data, m.data.byteOffset ?? 0, m.data.byteLength ?? m.data.length) : null })),
  }
}

// Compares a Blood decode with the r188 loader on the same file.
async function compareKtx2(name, file) {
  const reference = textureFields(await referenceRaw(file))
  const got = callKtx2(file)
  assert.equal(got.out[0], 1, `${name}: decoded (${textOf(got)})`)
  const blood = {
    isTexture: got.out[1], isCompressedTexture: got.out[2], isCompressedCubeTexture: got.out[3],
    isCompressedArrayTexture: got.out[4], isDataTexture: got.out[5], isData3DTexture: got.out[6], isCubeTexture: got.out[7],
    format: got.out[8], type: got.out[9], minFilter: got.out[10], magFilter: got.out[11], mapping: got.out[12],
    wrapS: got.out[13], wrapT: got.out[14], generateMipmaps: got.out[15], flipY: got.out[16], normalized: got.out[17],
    premultiplyAlpha: got.out[18], colorSpace: got.out[19], width: got.out[20], height: got.out[21], depth: got.out[22],
    baseBytes: got.bytes.subarray(0, got.out[23]),
  }
  for (const key of Object.keys(blood)) {
    if (key === 'baseBytes') continue
    assert.equal(blood[key], reference[key], `${name}: ${key}`)
  }
  let cursor = got.out[23]
  assert.equal(got.out[24], reference.mipmaps.length, `${name}: mip count`)
  for (let i = 0; i < reference.mipmaps.length; i++) {
    const m = reference.mipmaps[i]
    assert.equal(got.out[26 + i * 3], m.width, `${name}: mip ${i} width`)
    assert.equal(got.out[27 + i * 3], m.height, `${name}: mip ${i} height`)
    const len = got.out[28 + i * 3]
    if (m.data) {
      assert.equal(len, m.data.length, `${name}: mip ${i} bytes`)
      assert.deepEqual(got.bytes.subarray(cursor, cursor + len), m.data, `${name}: mip ${i} data`)
      cursor += len
    }
  }
  if (reference.baseBytes) {
    assert.equal(blood.baseBytes.length, reference.baseBytes.length, `${name}: image bytes`)
    assert.deepEqual(blood.baseBytes, reference.baseBytes, `${name}: image data`)
  } else {
    assert.equal(got.out[23], 0, `${name}: no image data of a compressed texture`)
  }
  assert.equal(got.out[25], 1, `${name}: version`)
  return blood
}

// The r188 Basis Universal transcoder (examples/jsm/libs/basis) in a vm sandbox without Node globals,
// so the wrapper takes its browser/memory path like it does in the r188 KTX2Loader worker.
const basisSandbox = { console, WebAssembly, setTimeout, clearTimeout }
basisSandbox.globalThis = basisSandbox
basisSandbox.self = basisSandbox
vm.createContext(basisSandbox)
vm.runInContext(readFileSync('node_modules/three/examples/jsm/libs/basis/basis_transcoder.js', 'utf8'), basisSandbox, { filename: 'basis_transcoder.js' })
const basisRef = await basisSandbox.BASIS({ wasmBinary: readFileSync('node_modules/three/examples/jsm/libs/basis/basis_transcoder.wasm') })
basisRef.initializeBasis()

// The RGBA32 (TranscoderFormat.RGBA32 = 13) levels r188 KTX2Loader's worker gets from BasisModule.KTX2File.
function referenceBasis(file) {
  const f = new basisRef.KTX2File(new Uint8Array(file))
  if (!f.isValid()) throw new Error('invalid Basis KTX2 file')
  const width = f.getWidth()
  const height = f.getHeight()
  const levels = f.getLevels()
  const faces = f.getFaces()
  const layers = f.getLayers() || 1
  if (faces !== 1 || layers !== 1) throw new Error('fixture is not a 2D texture')
  if (!f.startTranscoding()) throw new Error('Basis startTranscoding failed')
  const mipmaps = []
  for (let mip = 0; mip < levels; mip++) {
    const info = f.getImageLevelInfo(mip, 0, 0)
    const size = f.getImageTranscodedSizeInBytes(mip, 0, 0, 13)
    const dst = new Uint8Array(size)
    const ok = f.transcodeImage(dst, mip, 0, 0, 13, 0, -1, -1)
    if (!ok) throw new Error(`Basis transcodeImage failed at mip ${mip}`)
    mipmaps.push({ width: levels > 1 ? info.origWidth : info.width, height: levels > 1 ? info.origHeight : info.height, data: dst })
  }
  f.close()
  f.delete()
  return { width, height, levels, mipmaps }
}

// Compares a Blood Basis decode (RGBA32 for a renderer without compressed formats) with the r188 transcoder.
function compareKtx2Basis(name, file) {
  const container = ktxParse.read(new Uint8Array(file))
  const dfd = container.dataFormatDescriptor[0]
  const reference = referenceBasis(file)
  const got = callKtx2(file)
  assert.equal(got.out[0], 1, `${name}: decoded (${textOf(got)})`)
  const colorSpace = dfd.colorPrimaries === 1 ? (dfd.transferFunction === 2 ? 1 : 2)
    : dfd.colorPrimaries === 10 ? (dfd.transferFunction === 2 ? 3 : 4) : 0
  const expected = {
    isTexture: 1, isCompressedTexture: 1, isCompressedCubeTexture: 0, isCompressedArrayTexture: 0,
    isDataTexture: 0, isData3DTexture: 0, isCubeTexture: 0,
    format: 1023, type: 1009, minFilter: reference.levels === 1 ? 1006 : 1008, magFilter: 1006,
    mapping: 300, wrapS: 1001, wrapT: 1001, generateMipmaps: 0, flipY: 0, normalized: 0,
    premultiplyAlpha: (dfd.flags & 1) ? 1 : 0, colorSpace,
    width: reference.width, height: reference.height, depth: 0,
  }
  const fields = {
    isTexture: 1, isCompressedTexture: 2, isCompressedCubeTexture: 3, isCompressedArrayTexture: 4,
    isDataTexture: 5, isData3DTexture: 6, isCubeTexture: 7,
    format: 8, type: 9, minFilter: 10, magFilter: 11, mapping: 12, wrapS: 13, wrapT: 14,
    generateMipmaps: 15, flipY: 16, normalized: 17, premultiplyAlpha: 18, colorSpace: 19,
    width: 20, height: 21, depth: 22,
  }
  for (const key of Object.keys(expected)) assert.equal(got.out[fields[key]], expected[key], `${name}: ${key}`)
  assert.equal(got.out[23], 0, `${name}: no image data of a compressed texture`)
  assert.equal(got.out[24], reference.mipmaps.length, `${name}: mip count`)
  let cursor = 0
  for (let i = 0; i < reference.mipmaps.length; i++) {
    const m = reference.mipmaps[i]
    assert.equal(got.out[26 + i * 3], m.width, `${name}: mip ${i} width`)
    assert.equal(got.out[27 + i * 3], m.height, `${name}: mip ${i} height`)
    const len = got.out[28 + i * 3]
    assert.equal(len, m.data.length, `${name}: mip ${i} bytes`)
    assert.deepEqual(got.bytes.subarray(cursor, cursor + len), m.data, `${name}: mip ${i} data`)
    cursor += len
  }
  assert.equal(got.out[25], 1, `${name}: version`)
}

function makeMips(width, height, seed = 1) {
  const levels = []
  let x = seed
  const rand = () => (x = (x * 1103515245 + 12345) & 0x7fffffff)
  for (let w = width, h = height; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) {
    levels.push(Uint8Array.from({ length: w * h * 4 }, () => rand() & 255))
    if (w === 1 && h === 1) break
  }
  return levels
}

// Uncompressed RGBA8, linear, with mipmaps.
{
  const mips = makeMips(4, 4)
  const file = ktx2Container({ vkFormat: VK, width: 4, height: 4, levels: mips, bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0], typeSize: 1 })
  const blood = await compareKtx2('rgba8 mips', file)
  assert.equal(blood.isDataTexture, 1)
  assert.equal(blood.minFilter, 1004, 'NearestMipmapNearestFilter')
  assert.equal(blood.magFilter, 1003, 'NearestFilter')
  assert.equal(blood.colorSpace, 2, 'linear-srgb')
  // sRGB transfer with BT.709 primaries is Texture.SRGBColorSpace.
  const srgb = await compareKtx2('rgba8 srgb', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_R8G8B8A8_SRGB, width: 2, height: 1, levels: [Uint8Array.from({ length: 8 }, (_, i) => i * 3)], primaries: 1, transfer: 2, bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0] }))
  assert.equal(srgb.colorSpace, 1, 'srgb')
  assert.equal(srgb.generateMipmaps, 0)
  // No levelCount (0): one level given, mipmaps generated at runtime in r188.
  const auto = ktx2Container({ vkFormat: VK, width: 1, height: 1, levels: [Uint8Array.from([1, 2, 3, 4])], levelCount: 0, bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0] })
  const autoFields = await compareKtx2('rgba8 levelCount 0', auto)
  assert.equal(autoFields.generateMipmaps, 1)
  assert.equal(autoFields.minFilter, 1004, 'NearestMipmapNearestFilter (r188 levelCount 0 keeps mipmapped filter)')
  // Display P3 and unspecified primaries.
  await compareKtx2('display p3', ktx2Container({ vkFormat: VK, width: 1, height: 1, levels: [Uint8Array.from([9, 8, 7, 6])], primaries: 10, transfer: 2, bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('unspecified primaries', ktx2Container({ vkFormat: VK, width: 1, height: 1, levels: [Uint8Array.from([9, 8, 7, 6])], primaries: 0, transfer: 1, bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0] }))
  console.log('ok KTX2 uncompressed RGBA8 against r188')
}

// Float, half float, 16-bit unorm, RG and R formats, 3D textures.
{
  const float4 = new Float32Array([1.5, -2, 0.25, 100])
  await compareKtx2('rgba32f', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_R32G32B32A32_SFLOAT, width: 1, height: 1, levels: [new Uint8Array(float4.buffer)], bytesPlane: [16, 0, 0, 0, 0, 0, 0, 0], typeSize: 4 }))
  const float1 = new Float32Array([3.5, -1, 0, 0])
  await compareKtx2('r32f', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_R32_SFLOAT, width: 2, height: 2, levels: [new Uint8Array(float1.buffer)], bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0], typeSize: 4 }))
  const half = Uint16Array.from([0x3c00, 0x4000, 0x0000, 0xbc00, 0x3800, 0x7bff, 0x0001, 0x03ff])
  const hf = await compareKtx2('r16g16_sfloat', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_R16G16_SFLOAT, width: 2, height: 2, levels: [new Uint8Array(half.buffer)], bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0], typeSize: 2 }))
  assert.equal(hf.type, 1016, 'HalfFloatType')
  const u16 = new Uint16Array([0, 65535, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000, 13000, 14000])
  const un = await compareKtx2('rgba16_unorm', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_R16G16B16A16_UNORM, width: 2, height: 2, levels: [new Uint8Array(u16.buffer)], bytesPlane: [8, 0, 0, 0, 0, 0, 0, 0], typeSize: 2 }))
  assert.equal(un.normalized, 1, 'r16g16b16a16 unorm is normalized')
  await compareKtx2('rg8 unorm', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_R8G8_UNORM, width: 2, height: 2, levels: [Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])], bytesPlane: [2, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('r8 srgb', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_R8_SRGB, width: 2, height: 1, levels: [Uint8Array.from([10, 20])], bytesPlane: [1, 0, 0, 0, 0, 0, 0, 0] }))
  const bytes3d = Uint8Array.from({ length: 2 * 2 * 2 }, (_, i) => i * 17)
  const tex3d = await compareKtx2('r8 3d', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_R8_UNORM, width: 2, height: 2, depth: 2, levels: [bytes3d], bytesPlane: [1, 0, 0, 0, 0, 0, 0, 0] }))
  assert.equal(tex3d.isData3DTexture, 1)
  assert.equal(tex3d.depth, 2)
  console.log('ok KTX2 float, half, 16 bit, RG, R and 3D against r188')
}

// Block compressed raw formats: BC7, BC1, ETC2, EAC, ASTC. Blocks stay packed in both decoders.
{
  const block = (w, h, b, rnd = 1) => { const out = new Uint8Array(w * h * b); let x = rnd; for (let i = 0; i < out.length; i++) out[i] = (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255; return out }
  const bc7 = await compareKtx2('bc7 srgb', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_BC7_SRGB_BLOCK, width: 4, height: 4, levels: [block(4, 4, 16)], primaries: 1, transfer: 2, block: [3, 3, 0, 0], bytesPlane: [16, 0, 0, 0, 0, 0, 0, 0] }))
  assert.equal(bc7.isCompressedTexture, 1)
  assert.equal(bc7.minFilter, 1006, 'LinearFilter with one mip')
  assert.equal(bc7.magFilter, 1006, 'LinearFilter')
  assert.equal(bc7.colorSpace, 1)
  await compareKtx2('bc7 linear', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_BC7_UNORM_BLOCK, width: 8, height: 4, levels: [block(8, 4, 16, 3), block(4, 2, 16, 7)], block: [3, 3, 0, 0], bytesPlane: [16, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('bc1 rg', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_BC1_RGB_UNORM_BLOCK, width: 4, height: 4, levels: [block(4, 4, 8, 5)], block: [3, 3, 0, 0], bytesPlane: [8, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('bc3', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_BC3_UNORM_BLOCK, width: 4, height: 4, levels: [block(4, 4, 16, 9)], block: [3, 3, 0, 0], bytesPlane: [16, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('bc4', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_BC4_UNORM_BLOCK, width: 4, height: 4, levels: [block(4, 4, 8, 11)], block: [3, 3, 0, 0], bytesPlane: [8, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('etc2 rgb', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_ETC2_R8G8B8_SRGB_BLOCK, width: 4, height: 4, levels: [block(4, 4, 8, 13)], transfer: 2, block: [3, 3, 0, 0], bytesPlane: [8, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('etc2 rgba', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_ETC2_R8G8B8A8_SRGB_BLOCK, width: 4, height: 4, levels: [block(4, 4, 16, 15)], block: [3, 3, 0, 0], bytesPlane: [16, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('eac r11', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_EAC_R11_UNORM_BLOCK, width: 4, height: 4, levels: [block(4, 4, 8, 17)], block: [3, 3, 0, 0], bytesPlane: [8, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('astc 4x4', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_ASTC_4x4_UNORM_BLOCK, width: 4, height: 4, levels: [block(4, 4, 16, 19)], block: [3, 3, 0, 0], bytesPlane: [16, 0, 0, 0, 0, 0, 0, 0] }))
  await compareKtx2('astc 6x6', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_ASTC_6x6_UNORM_BLOCK, width: 6, height: 6, levels: [block(6, 6, 16, 21)], block: [5, 5, 0, 0], bytesPlane: [16, 0, 0, 0, 0, 0, 0, 0] }))
  // Compressed array texture: three layers, one level.
  // r188's raw path ignores layerCount and makes a CompressedTexture.
  const array = await compareKtx2('bc7 layers', ktx2Container({ vkFormat: ktxParse.VK_FORMAT_BC7_UNORM_BLOCK, width: 4, height: 4, layers: 3, levels: [block(4, 4, 16 * 3, 23)], block: [3, 3, 0, 0], bytesPlane: [16, 0, 0, 0, 0, 0, 0, 0] }))
  assert.equal(array.isCompressedArrayTexture, 0)
  console.log('ok KTX2 block compressed formats against r188')
}

// ---------- KTX2 Basis Universal (ETC1S/BasisLZ, UASTC) and Zstandard supercompression ----------
{
  const dir = 'test/decoders/fixtures/ktx2/'
  const names = readdirSync(dir).sort()
  assert(names.includes('compressed_upload.ktx2') && names.includes('red_etc1s.ktx2'), 'existing r188-era KTX2 fixtures')
  for (const name of names) {
    const file = new Uint8Array(readFileSync(dir + name))
    if (name.startsWith('raw_')) await compareKtx2('ktx2 ' + name, file)
    else compareKtx2Basis(name, file)
  }
  // The r188 transcoder rejects HDR and ETC1S without BasisLZ; Blood does too, with a message.
  console.log('ok KTX2 Basis Universal ETC1S and UASTC and Zstandard against r188')
}

// ---------- KTX2 Basis compressed formats chosen from the device features, as r188 getTranscoderFormat ----------
{
  // r188 KTX2Loader.js FORMAT_OPTIONS, in the order its OPTIONS map gives each Basis format.
  const R188_FORMAT_OPTIONS = [
    { if: 'astcSupported', basis: ['UASTC'], transcoder: [10, 10], engine: [RGBA_ASTC_4x4_Format, RGBA_ASTC_4x4_Format], etc1s: Infinity, uastc: 1, needsPowerOfTwo: false },
    { if: 'bptcSupported', basis: ['ETC1S', 'UASTC'], transcoder: [7, 7], engine: [RGBA_BPTC_Format, RGBA_BPTC_Format], etc1s: 3, uastc: 2, needsPowerOfTwo: false },
    { if: 'dxtSupported', basis: ['ETC1S', 'UASTC'], transcoder: [2, 3], engine: [RGBA_S3TC_DXT1_Format, RGBA_S3TC_DXT5_Format], etc1s: 4, uastc: 5, needsPowerOfTwo: false },
    { if: 'etc2Supported', basis: ['ETC1S', 'UASTC'], transcoder: [0, 1], engine: [RGB_ETC2_Format, RGBA_ETC2_EAC_Format], etc1s: 1, uastc: 3, needsPowerOfTwo: false },
    { if: 'etc1Supported', basis: ['ETC1S', 'UASTC'], transcoder: [0], engine: [RGB_ETC1_Format], etc1s: 2, uastc: 4, needsPowerOfTwo: false },
    { if: 'pvrtcSupported', basis: ['ETC1S', 'UASTC'], transcoder: [8, 9], engine: [RGB_PVRTC_4BPPV1_Format, RGBA_PVRTC_4BPPV1_Format], etc1s: 5, uastc: 6, needsPowerOfTwo: true },
    { basis: ['ETC1S', 'UASTC'], transcoder: [13, 13], engine: [RGBAFormat, RGBAFormat], etc1s: 100, uastc: 100, needsPowerOfTwo: false },
  ]
  function r188TranscoderFormat(basisFormat, width, height, hasAlpha, config) {
    const power = v => v <= 2 || ((v & (v - 1)) === 0 && v !== 0)
    const options = R188_FORMAT_OPTIONS
      .filter(opt => opt.basis.includes(basisFormat))
      .sort((a, b) => (basisFormat === 'ETC1S' ? a.etc1s - b.etc1s : a.uastc - b.uastc))
    for (const opt of options) {
      if (opt.if && !config[opt.if]) continue
      if (hasAlpha && opt.transcoder.length < 2) continue
      if (opt.needsPowerOfTwo && !(power(width) && power(height))) continue
      return { transcoderFormat: opt.transcoder[hasAlpha ? 1 : 0], engineFormat: opt.engine[hasAlpha ? 1 : 0] }
    }
    throw new Error('THREE.KTX2Loader: Failed to identify transcoding target.')
  }
  // The seven flags detectSupport gives from the WebGPU feature bits: s3tc is the bc feature and etc1 the etc2 one.
  function configOfBits(bits) {
    return {
      astcSupported: (bits & 32) !== 0, astcHDRSupported: false,
      etc1Supported: (bits & 16) !== 0, etc2Supported: (bits & 16) !== 0,
      dxtSupported: (bits & 4) !== 0, bptcSupported: (bits & 4) !== 0, pvrtcSupported: false,
    }
  }
  // UASTC on a device with only ETC2 is the one difference from r188: the library cannot write ETC2 from UASTC.
  const transcoderOfFormat = new Map([
    [RGBAFormat, 13], [RGBA_ASTC_4x4_Format, 10], [RGBA_BPTC_Format, 7],
    [RGB_ETC2_Format, 0], [RGBA_ETC2_EAC_Format, 1], [RGB_ETC1_Format, 0],
    [RGBA_S3TC_DXT1_Format, 2], [RGBA_S3TC_DXT5_Format, 3],
  ])
  function basisFileInfo(file) {
    const f = new basisRef.KTX2File(new Uint8Array(file))
    assert(f.isValid(), 'valid Basis fixture')
    const info = {
      basisFormat: f.isUASTC() ? 'UASTC' : f.isETC1S() ? 'ETC1S' : null,
      width: f.getWidth(), height: f.getHeight(), hasAlpha: f.getHasAlpha(), levels: f.getLevels(), mips: [],
    }
    assert(info.basisFormat, 'known Basis encoding')
    assert(f.getFaces() === 1 && f.getLayers() === 0, 'fixture is not a 2D texture')
    assert(f.startTranscoding(), 'startTranscoding')
    for (let mip = 0; mip < info.levels; mip++) {
      const li = f.getImageLevelInfo(mip, 0, 0)
      const sizes = {}
      for (const fmt of [0, 1, 2, 3, 7, 10, 13]) sizes[fmt] = f.getImageTranscodedSizeInBytes(mip, 0, 0, fmt)
      info.mips.push({ width: info.levels > 1 ? li.origWidth : li.width, height: info.levels > 1 ? li.origHeight : li.height, sizes })
    }
    f.close()
    f.delete()
    return info
  }
  const dir = 'test/decoders/fixtures/ktx2/'
  const names = readdirSync(dir).sort().filter(name => !name.startsWith('raw_'))
  const configs = [['none', 0], ['astc', 1 << 5], ['bc', 1 << 2], ['etc2', 1 << 4], ['astc+bc+etc2', (1 << 5) | (1 << 2) | (1 << 4)]]
  let checked = 0
  try {
    for (const name of names) {
      const file = new Uint8Array(readFileSync(dir + name))
      const info = basisFileInfo(file)
      const container = ktxParse.read(new Uint8Array(file))
      const dfd = container.dataFormatDescriptor[0]
      const colorSpace = dfd.colorPrimaries === 1 ? (dfd.transferFunction === 2 ? 1 : 2)
        : dfd.colorPrimaries === 10 ? (dfd.transferFunction === 2 ? 3 : 4) : 0
      for (const [label, bits] of configs) {
        const config = configOfBits(bits)
        const r188 = r188TranscoderFormat(info.basisFormat, info.width, info.height, info.hasAlpha, config)
        const etc2Only = config.etc2Supported && !config.astcSupported && !config.bptcSupported
        const expectedFormat = info.basisFormat === 'UASTC' && etc2Only ? RGBAFormat : r188.engineFormat
        e.setFeatures(bits)
        const got = callKtx2(file)
        e.setFeatures(0)
        const tag = `${name} [${label}]`
        assert.equal(got.out[0], 1, `${tag}: decoded (${textOf(got)})`)
        assert.equal(got.out[1], 1, `${tag}: isTexture`)
        assert.equal(got.out[2], 1, `${tag}: isCompressedTexture`)
        assert.equal(got.out[8], expectedFormat, `${tag}: format`)
        assert.equal(got.out[9], UnsignedByteType, `${tag}: type`)
        assert.equal(got.out[10], info.levels === 1 ? LinearFilter : LinearMipmapLinearFilter, `${tag}: minFilter`)
        assert.equal(got.out[11], LinearFilter, `${tag}: magFilter`)
        assert.equal(got.out[18], (dfd.flags & 1) ? 1 : 0, `${tag}: premultiplyAlpha`)
        assert.equal(got.out[19], colorSpace, `${tag}: colorSpace`)
        assert.equal(got.out[20], info.width, `${tag}: width`)
        assert.equal(got.out[21], info.height, `${tag}: height`)
        assert.equal(got.out[24], info.levels, `${tag}: mip count`)
        const fmt = transcoderOfFormat.get(expectedFormat)
        for (let i = 0; i < info.levels; i++) {
          const m = info.mips[i]
          assert.equal(got.out[26 + i * 3], m.width, `${tag}: mip ${i} width`)
          assert.equal(got.out[27 + i * 3], m.height, `${tag}: mip ${i} height`)
          assert.equal(got.out[28 + i * 3], m.sizes[fmt], `${tag}: mip ${i} bytes`)
        }
        checked++
      }
    }
  } finally {
    e.setFeatures(0)
  }
  console.log(`ok KTX2 Basis format, type, filters and color space with ASTC, BC, ETC2 and none (${checked} cases)`)
}

// ---------- AC-1: coffeemat.glb on a device with BC only ----------
{
  const glbPath = '.tools/official-r188/models/gltf/coffeemat.glb'
  if (!existsSync(glbPath)) {
    const answer = await fetch('https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/models/gltf/coffeemat.glb')
    assert(answer.ok, `coffeemat.glb: ${answer.status}`)
    mkdirSync('.tools/official-r188/models/gltf', { recursive: true })
    writeFileSync(glbPath, Buffer.from(await answer.arrayBuffer()))
  }
  const glb = readFileSync(glbPath)
  const jsonLength = glb.readUInt32LE(12)
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString())
  const binStart = 20 + jsonLength + 8
  const images = json.images.filter(image => image.mimeType === 'image/ktx2')
  assert.equal(images.length, 5, 'coffeemat.glb has five KTX2 images')
  e.setFeatures(1 << 2)
  try {
    images.forEach((image, i) => {
      const view = json.bufferViews[image.bufferView]
      const at = binStart + (view.byteOffset ?? 0)
      const file = new Uint8Array(glb.subarray(at, at + view.byteLength))
      const container = ktxParse.read(new Uint8Array(file))
      const out = call('ktx2Info', file).out
      const tag = `coffeemat image ${i}`
      assert.equal(out[0], 1, `${tag}: decoded`)
      assert.equal(out[1], RGBA_BPTC_Format, `${tag}: format`)
      assert.equal(out[2], UnsignedByteType, `${tag}: type`)
      assert.equal(out[3], 1, `${tag}: isCompressedTexture`)
      assert.equal(out[4], container.pixelWidth, `${tag}: width`)
      assert.equal(out[5], container.pixelHeight, `${tag}: height`)
      assert.equal(out[6], container.levelCount, `${tag}: mip count`)
      for (let m = 0; m < container.levelCount; m++) {
        const w = Math.max(1, container.pixelWidth >> m), h = Math.max(1, container.pixelHeight >> m)
        assert.equal(out[7 + m * 3], w, `${tag}: mip ${m} width`)
        assert.equal(out[8 + m * 3], h, `${tag}: mip ${m} height`)
        assert.equal(out[9 + m * 3], Math.ceil(w / 4) * Math.ceil(h / 4) * 16, `${tag}: mip ${m} bytes`)
      }
      // BC7 takes 16 bytes for 16 pixels: one byte for each pixel of the first level.
      assert.equal(out[9], container.pixelWidth * container.pixelHeight, `${tag}: one byte for each pixel`)
    })
  } finally {
    e.setFeatures(0)
  }
  console.log('ok KTX2 coffeemat.glb textures are BC7 with one byte for each pixel on a BC-only device (5 images)')
}

// ---------- Mipmapped Basis textures whose level 0 size is not a multiple of 4 stay RGBA ----------
{
  const dir = 'test/decoders/fixtures/ktx2/'
  const base = ktxParse.read(new Uint8Array(readFileSync(dir + 'uastc_none8.ktx2')))
  const blocks = base.levels[0].levelData
  const c = ktxParse.createDefaultContainer()
  c.vkFormat = 0
  c.typeSize = 1
  c.pixelWidth = 10
  c.pixelHeight = 10
  c.layerCount = 0
  c.faceCount = 1
  c.levelCount = 4
  c.supercompressionScheme = 0
  c.dataFormatDescriptor = [base.dataFormatDescriptor[0]]
  c.levels = [9, 4, 1, 1].map(n => {
    const data = new Uint8Array(n * 16)
    for (let i = 0; i < n; i++) data.set(blocks.subarray((i % 4) * 16, (i % 4 + 1) * 16), i * 16)
    return { levelData: data, uncompressedByteLength: data.length }
  })
  const file = ktxParse.write(c)
  const reference = referenceBasis(file)
  assert.deepEqual(reference.mipmaps.map(m => [m.width, m.height, m.data.length]), [[10, 10, 400], [5, 5, 100], [2, 2, 16], [1, 1, 4]], '10x10 r188 mips')
  const configs = [['astc', 1 << 5], ['bc', 1 << 2], ['etc2', 1 << 4], ['astc+bc+etc2', (1 << 5) | (1 << 2) | (1 << 4)]]
  try {
    for (const [label, bits] of configs) {
      e.setFeatures(bits)
      const got = callKtx2(file)
      const tag = `10x10 mips [${label}]`
      assert.equal(got.out[0], 1, `${tag}: decoded (${textOf(got)})`)
      assert.equal(got.out[2], 1, `${tag}: isCompressedTexture`)
      assert.equal(got.out[8], RGBAFormat, `${tag}: format`)
      assert.equal(got.out[9], UnsignedByteType, `${tag}: type`)
      assert.equal(got.out[20], 10, `${tag}: width`)
      assert.equal(got.out[21], 10, `${tag}: height`)
      assert.equal(got.out[24], reference.mipmaps.length, `${tag}: mip count`)
      let cursor = 0
      for (let i = 0; i < reference.mipmaps.length; i++) {
        const m = reference.mipmaps[i]
        assert.equal(got.out[26 + i * 3], m.width, `${tag}: mip ${i} width`)
        assert.equal(got.out[27 + i * 3], m.height, `${tag}: mip ${i} height`)
        const len = got.out[28 + i * 3]
        assert.equal(len, m.data.length, `${tag}: mip ${i} bytes`)
        assert.deepEqual(got.bytes.subarray(cursor, cursor + len), m.data, `${tag}: mip ${i} data`)
        cursor += len
      }
    }
  } finally {
    e.setFeatures(0)
  }
  console.log('ok KTX2 10x10 UASTC with mipmaps stays RGBA with ASTC, BC and ETC2 features')
}

// ---------- KTX2 failures and untrusted input ----------
{
  const good = ktx2Container({ vkFormat: VK, width: 2, height: 2, levels: [Uint8Array.from({ length: 16 }, (_, i) => i)], bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0] })
  assert.equal(callKtx2(good).out[0], 1)
  // A parse before detectSupport() is an error of the call.
  const noInit = call('ktx2NoInit', good)
  assert.equal(textOf(noInit), 'THREE.KTX2Loader: Missing initialization with `.detectSupport( renderer )`.')
  // Every prefix of a file fails cleanly: no trap, status 0 or -1.
  for (const size of [0, 1, 11, 12, 47, 48, 79, 80, 81, 100, good.length - 1]) {
    const r = callKtx2(good.subarray(0, size))
    assert(r.out[0] === -1 || r.out[0] === 0, `prefix ${size} status ${r.out[0]}`)
    assert(textOf(r).length > 0, `prefix ${size} has a message`)
  }
  // A file with a wrong magic.
  const badMagic = Uint8Array.from(good); badMagic[0] ^= 1
  assert.equal(callKtx2(badMagic).out[0], -1)
  // Every byte of the first 120 bytes corrupted: a clean answer or a decode, never a trap.
  for (let i = 0; i < Math.min(120, good.length); i++) {
    const bad = Uint8Array.from(good); bad[i] ^= 0xff
    const r = callKtx2(bad)
    assert([-1, 0, 1].includes(r.out[0]), `byte ${i}: ${r.out[0]}`)
    if (r.out[0] !== 1) assert.equal(r.out[0] === -1, textOf(r).length > 0, `byte ${i} message`)
  }
  // Header fields out of range.
  const fields = [
    [12, 0x7fffffff, 4], // vkFormat unsupported
    [36, 8, 4], // faceCount > 6
    [40, 0x7fffffff, 4], // levelCount huge
    [44, 1, 4], // supercompression zlib
    [44, 2, 4], // supercompression zstd
    [44, 3, 4], // supercompression basislz
    [48, 0xffffffff, 4], // dfd offset
    [52, 0xffffffff, 4], // dfd length
  ]
  for (const [offset, value, width] of fields) {
    const bad = Uint8Array.from(good)
    const dv = new DataView(bad.buffer)
    if (width === 4) dv.setUint32(offset, value, true)
    else dv.setBigUint64(offset, value, true)
    const r = callKtx2(bad)
    assert(r.out[0] !== 1, `field at ${offset} should fail`)
    assert(textOf(r).length > 0, `field at ${offset} message`)
  }
  // Supercompression global data past the end.
  {
    const bad = Uint8Array.from(good)
    const dv = new DataView(bad.buffer)
    dv.setBigUint64(64, 0xffffffffffffffffn, true)
    dv.setBigUint64(72, 1n, true)
    const r = callKtx2(bad)
    assert.equal(r.out[0], -1)
  }
  // Key/value data past the end.
  {
    const bad = Uint8Array.from(good)
    const dv = new DataView(bad.buffer)
    dv.setUint32(56, 0xffffffff, true)
    dv.setUint32(60, 8, true)
    const r = callKtx2(bad)
    assert.equal(r.out[0], -1)
  }
  // A level offset past the end.
  {
    const bad = Uint8Array.from(good)
    new DataView(bad.buffer).setBigUint64(80, 0xffffffffffffff00n, true)
    const r = callKtx2(bad)
    assert.equal(r.out[0], -1)
    assert.match(textOf(r), /mip level/)
    // Level length past the end.
    const bad2 = Uint8Array.from(good)
    new DataView(bad2.buffer).setBigUint64(88, BigInt(bad2.length), true)
    const r2 = callKtx2(bad2)
    assert.equal(r2.out[0], -1)
  }
  // Basis Universal (vkFormat 0) with an unknown color model fails with a Basis message.
  const basis = ktx2Container({ vkFormat: 0, width: 4, height: 4, levels: [Uint8Array.from([1, 2, 3, 4])], colorModel: 0 })
  const basisResult = callKtx2(basis)
  assert.equal(basisResult.out[0], -1)
  assert.match(textOf(basisResult), /Basis/)
  // Unsupported vkFormat with a valid header.
  const unknown = ktx2Container({ vkFormat: 12345, width: 1, height: 1, levels: [Uint8Array.from([1, 2, 3, 4])] })
  const unknownResult = callKtx2(unknown)
  assert.equal(unknownResult.out[0], -1)
  assert.match(textOf(unknownResult), /vkFormat/)
  // A DFD whose block size is malformed.
  {
    const bad = Uint8Array.from(good)
    const dfdOffset = new DataView(bad.buffer).getUint32(48, true)
    new DataView(bad.buffer).setUint16(dfdOffset + 10, 7, true)
    const r = callKtx2(bad)
    assert.equal(r.out[0], -1)
  }
  // Big-endian-like shuffled header bytes: no crash.
  let x = 99
  for (let round = 0; round < 200; round++) {
    const bad = Uint8Array.from(good)
    for (let k = 0; k < 6; k++) { x = (x * 1103515245 + 12345) & 0x7fffffff; bad[(x >> 8) % bad.length] = x & 255 }
    const r = callKtx2(bad)
    assert([-1, 0, 1].includes(r.out[0]))
  }
  // Every truncation and byte flip of the Basis and Zstd fixtures is a clean answer or a message.
  const ktx2Dir = 'test/decoders/fixtures/ktx2/'
  for (const name of readdirSync(ktx2Dir).sort()) {
    const file = new Uint8Array(readFileSync(ktx2Dir + name))
    for (let size = 0; size < file.length; size++) {
      const r = callKtx2(file.subarray(0, size))
      assert.notEqual(r.out[0], 1, `${name} prefix ${size} should fail`)
      assert(textOf(r).length > 0, `${name} prefix ${size} has a message`)
    }
    for (let i = 0; i < file.length; i++) {
      const bad = Uint8Array.from(file); bad[i] ^= 0xff
      const r = callKtx2(bad)
      assert([-1, 0, 1].includes(r.out[0]), `${name} byte ${i}: ${r.out[0]}`)
      if (r.out[0] !== 1) assert(textOf(r).length > 0, `${name} byte ${i} message`)
    }
  }
  // A Zstd level's uncompressed length is untrusted: zero, huge and mismatched values fail cleanly.
  {
    const raw = new Uint8Array(readFileSync(ktx2Dir + 'raw_rgba8_zstd4.ktx2'))
    for (const value of [0n, 0xffffffffffffffffn, 12345n]) {
      const bad = Uint8Array.from(raw)
      new DataView(bad.buffer).setBigUint64(80 + 16, value, true)
      const r = callKtx2(bad)
      assert.equal(r.out[0], -1, `zstd uncompressed length ${value}`)
      assert(textOf(r).length > 0)
    }
    // A truncated Zstd payload fails with a message.
    const bad = Uint8Array.from(raw)
    new DataView(bad.buffer).setBigUint64(80 + 8, 3n, true)
    const r = callKtx2(bad)
    assert.equal(r.out[0], -1)
    assert(textOf(r).length > 0)
  }
  // Huge Basis dimensions and layer counts fail with a message, not a trap, endless loop or big allocation.
  {
    const baseFile = new Uint8Array(readFileSync(ktx2Dir + 'etc1s_alpha8.ktx2'))
    const memoryBefore = e.memory.buffer.byteLength
    for (const [offset, value] of [[20, 0xffffffff], [24, 0xffffffff], [32, 0xffffffff], [36, 0xffffffff], [40, 0xffffffff], [44, 3], [16, 0xffffffff]]) {
      const bad = Uint8Array.from(baseFile)
      new DataView(bad.buffer).setUint32(offset, value, true)
      const r = callKtx2(bad)
      assert.equal(r.out[0], -1, `Basis header ${offset}=${value}`)
      assert(textOf(r).length > 0, `Basis header ${offset} message`)
    }
    // 4096x4096 and 65535x255 dimensions with the 3-byte slice must not allocate their full pixel buffers.
    for (const [width, height] of [[4096, 4096], [65535, 255], [1024, 1024]]) {
      const bad = Uint8Array.from(baseFile)
      const dv = new DataView(bad.buffer)
      dv.setUint32(20, width, true)
      dv.setUint32(24, height, true)
      const r = callKtx2(bad)
      assert.equal(r.out[0], -1, `Basis dimensions ${width}x${height}`)
      assert(textOf(r).length > 0, `Basis dimensions ${width}x${height} message`)
    }
    assert(e.memory.buffer.byteLength - memoryBefore < 8 * 1024 * 1024, 'hostile Basis headers do not allocate large pixel buffers')
  }
  console.log('ok KTX2 failures and untrusted input')
}

// ---------- CompressedTextureLoader and loader errors ----------
{
  const r = call('loaderErrors', new Uint8Array(0))
  const o = r.out, b = r.bytes
  const parseText = Buffer.from(b.subarray(0, o[0])).toString()
  assert.equal(parseText, 'THREE.CompressedTextureLoader: parse() is not implemented')
  const loadText = Buffer.from(b.subarray(o[0], o[0] + o[1])).toString()
  assert.match(loadText, /^Cannot load /)
  assert.equal(loadText.includes('bad.ktx'), true)
  const dracoLoadText = Buffer.from(b.subarray(o[0] + o[1], o[0] + o[1] + o[13])).toString()
  assert.match(dracoLoadText, /^Cannot load /)
  assert.equal(dracoLoadText.includes('bad.drc'), true)
  const ktx2LoadText = Buffer.from(b.subarray(o[0] + o[1] + o[13], o[0] + o[1] + o[13] + o[14])).toString()
  assert.match(ktx2LoadText, /^Cannot load /)
  assert.equal(ktx2LoadText.includes('bad.ktx2'), true)
  assert.equal(o[2], 1, 'CompressedTextureLoader.load returns a CompressedTexture')
  const reference = new ReferenceCompressedTexture()
  const fields = { format: 3, type: 4, minFilter: 5, magFilter: 6, mapping: 7, wrapS: 8, wrapT: 9 }
  for (const [key, at] of Object.entries(fields)) assert.equal(o[at], reference[key], `compressed texture ${key}`)
  assert.equal(o[10], reference.generateMipmaps ? 1 : 0)
  assert.equal(o[11], reference.flipY ? 1 : 0)
  assert.equal(o[12], 0, 'CompressedTextureLoader is not a KTX2Loader')
  console.log('ok CompressedTextureLoader and loader errors')
}

// ---------- A good file through loaders with their own decoder ----------
{
  const exr = new Uint8Array(readFileSync('test/exr/assets/linear-none.exr'))
  const r = call('goodLoadExr', exr)
  assert.equal(r.out[0], 1, 'EXRLoader.load good file calls onLoad one time')
  assert.equal(r.out[1], 0, 'EXRLoader.load good file calls no onError')
  assert.equal(r.out[2], 0, 'EXRLoader.load good file calls no manager itemError')
  assert.equal(r.out[3], 1, 'EXRLoader.load good file calls manager onLoad one time')
  assert.equal(r.out[4], 21, 'EXRLoader.load good file decoded the picture width')
  const ktx2 = new Uint8Array(readFileSync('test/decoders/fixtures/ktx2/raw_rgba8_zstd4.ktx2'))
  const k = call('goodLoadKtx2', ktx2)
  assert.equal(k.out[0], 1, 'KTX2Loader.load good file calls onLoad one time')
  assert.equal(k.out[1], 0, 'KTX2Loader.load good file calls no onError')
  assert.equal(k.out[2], 0, 'KTX2Loader.load good file calls no manager itemError')
  assert.equal(k.out[3], 1, 'KTX2Loader.load good file calls manager onLoad one time')
  console.log('ok good file through EXRLoader and KTX2Loader')
}

// ---------- DRACOLoader configuration ----------
{
  const r = call('dracoConfig', new Uint8Array(0))
  const o = r.out, text = r.text
  assert.equal(o[0], 1, 'DRACOLoader.new')
  assert.equal(o[1], 1, 'not a KTX2Loader')
  assert.equal(o[2], 1, 'setDecoderPath chaining')
  assert.equal(o[3], 'libs/draco/draco_wasm_wrapper.js'.length)
  assert.equal(o[4], 'libs/draco/draco_decoder.wasm'.length)
  assert.equal(o[5], 'libs/draco/draco_decoder.js'.length)
  assert.equal(text, 'libs/draco/draco_wasm_wrapper.js' + 'libs/draco/draco_decoder.wasm' + 'libs/draco/draco_decoder.js' + 'wasm')
  assert.equal(o[6], 1, 'setDecoderConfig chaining')
  assert.equal(o[7], 4)
  assert.equal(o[8], 4, 'workerLimit default')
  assert.equal(o[9], 1, 'setWorkerLimit chaining')
  assert.equal(o[10], 2, 'workerLimit set')
  assert.equal(o[11], 1, 'preload chaining')
  assert.equal(o[12], 1, 'dispose chaining')
  assert.equal(o[13], 1, 'decoderPaths kept after dispose')
  assert.equal(o[14], 1, 'workerLimit kept after dispose')
  assert.equal(o[15], 1, 'DRACO_GLTF_CONFIG.js')
  assert.equal(o[16], 1, 'DRACO_GLTF_CONFIG.wasm')
  assert.equal(o[17], 1, 'DRACO_GLTF_CONFIG.dep_js empty')
  console.log('ok DRACOLoader configuration')
}

// ---------- DRACOLoader decoder against the r188 Draco decoder library ----------
const dracoDir = 'node_modules/three/examples/jsm/libs/draco/gltf/'
const wrapperRequire = createRequire(import.meta.url)
const wrapperSandbox = {
  module: { exports: {} }, exports: {}, require: wrapperRequire, console, WebAssembly, TextDecoder, TextEncoder, URL,
  setTimeout, clearTimeout, atob, Uint8Array, Int8Array, Float32Array, Float64Array, Int32Array, Uint16Array, Uint32Array,
  ArrayBuffer, DataView, Promise, Error, Math, Number, String, JSON, Object, Array, Map, Set, Symbol,
}
wrapperSandbox.globalThis = wrapperSandbox
wrapperSandbox.self = wrapperSandbox
vm.createContext(wrapperSandbox)
vm.runInContext(readFileSync(dracoDir + 'draco_wasm_wrapper.js', 'utf8'), wrapperSandbox, { filename: 'draco_wasm_wrapper.js' })
const dracoRef = await wrapperSandbox.module.exports({ wasmBinary: readFileSync(dracoDir + 'draco_decoder.wasm') })

// The decodeGeometry/decodeAttribute of r188 DRACOLoader's worker for the default attributes.
function referenceDraco(file) {
  const d = dracoRef
  const decoder = new d.Decoder()
  const arr = new Int8Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
  const db = new d.DecoderBuffer()
  db.Init(arr, arr.byteLength)
  const geometryType = decoder.GetEncodedGeometryType(db)
  let geom, status
  if (geometryType === d.TRIANGULAR_MESH) {
    geom = new d.Mesh()
    status = decoder.DecodeBufferToMesh(db, geom)
  } else if (geometryType === d.POINT_CLOUD) {
    geom = new d.PointCloud()
    status = decoder.DecodeBufferToPointCloud(db, geom)
  } else throw new Error('Unexpected geometry type')
  if (!geom || geom.ptr === 0 || !status.ok()) throw new Error('Decoding failed: ' + status.error_msg())
  const numPoints = geom.num_points()
  let index = null
  if (geometryType === d.TRIANGULAR_MESH) {
    const numFaces = geom.num_faces()
    index = new Uint32Array(numFaces * 3)
    const face = new d.DracoInt32Array()
    for (let i = 0; i < numFaces; i++) {
      decoder.GetFaceFromMesh(geom, i, face)
      index[i * 3] = face.GetValue(0)
      index[i * 3 + 1] = face.GetValue(1)
      index[i * 3 + 2] = face.GetValue(2)
    }
    d.destroy(face)
  }
  const attrs = {}
  for (const [name, semantic] of [['position', d.POSITION], ['normal', d.NORMAL], ['color', d.COLOR], ['uv', d.TEX_COORD]]) {
    const id = decoder.GetAttributeId(geom, semantic)
    if (id < 0) continue
    const attr = decoder.GetAttribute(geom, id)
    const itemSize = attr.num_components()
    const values = new d.DracoFloat32Array()
    if (!decoder.GetAttributeFloatForAllPoints(geom, attr, values)) throw new Error('attribute decode failed')
    const array = new Float64Array(numPoints * itemSize)
    for (let i = 0; i < array.length; i++) array[i] = values.GetValue(i)
    attrs[name] = { itemSize, count: numPoints, normalized: 0, arrayKind: 0, values: array }
    d.destroy(values)
  }
  const uniqueIds = []
  for (let i = 0; i < geom.num_attributes(); i++) uniqueIds.push(decoder.GetAttribute(geom, i).unique_id())
  d.destroy(geom)
  d.destroy(db)
  d.destroy(decoder)
  return { index, attrs, uniqueIds, numPoints, isMesh: geometryType === d.TRIANGULAR_MESH }
}

// What the r188 DRACOLoader worker reads with GetAttributeDataArrayForAllPoints for one attribute:
// the conversion success flag and the values as the chosen TypedArray sees them.
function referenceDracoData(file, semantic, dataType, Kind, bytesPer) {
  const d = dracoRef
  const decoder = new d.Decoder()
  const arr = new Int8Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
  const db = new d.DecoderBuffer()
  db.Init(arr, arr.byteLength)
  const geom = new d.Mesh()
  const status = decoder.DecodeBufferToMesh(db, geom)
  if (!geom || geom.ptr === 0 || !status.ok()) throw new Error('Decoding failed: ' + status.error_msg())
  const attrId = decoder.GetAttributeId(geom, semantic)
  const attr = decoder.GetAttribute(geom, attrId)
  const count = geom.num_points(), itemSize = attr.num_components()
  const bytes = count * itemSize * bytesPer
  const ptr = d._malloc(bytes)
  const ok = decoder.GetAttributeDataArrayForAllPoints(geom, attr, dataType, bytes, ptr)
  const values = Array.from(new Kind(d.HEAPF32.buffer, ptr, count * itemSize))
  d._free(ptr)
  d.destroy(geom)
  d.destroy(db)
  d.destroy(decoder)
  return { ok, itemSize, count, values }
}

function parseBloodGeometry(r) {
  const o = r.out
  if (o[0] !== 1) return { status: o[0], error: textOf(r) }
  let at = 1
  const indexCount = o[at], indexKind = o[at + 1]
  at += 2
  const attrCount = o[at]
  at += 1
  const attrs = {}
  for (let i = 0; i < attrCount; i++) {
    const len = o[at++]
    let name = ''
    for (let j = 0; j < len; j++) name += String.fromCharCode(o[at++])
    const itemSize = o[at], count = o[at + 1], normalized = o[at + 2], arrayKind = o[at + 3]
    at += 4
    const n = o[at++]
    const values = Float64Array.from(o.slice(at, at + n))
    at += n
    attrs[name] = { itemSize, count, normalized, arrayKind, values }
  }
  const index = indexCount > 0 ? Float64Array.from(o.slice(at, at + indexCount)) : null
  return { status: 1, indexCount, indexKind, attrs, index }
}

function compareGeometry(name, blood, reference) {
  assert.equal(blood.indexCount, reference.index ? reference.index.length : 0, `${name}: index count`)
  if (reference.index) {
    assert.equal(blood.indexKind, 3, `${name}: index array kind (Uint32Array)`)
    for (let i = 0; i < reference.index.length; i++) {
      assert.equal(blood.index[i], reference.index[i], `${name}: index ${i}`)
    }
  }
  const refNames = Object.keys(reference.attrs).sort()
  const bloodNames = Object.keys(blood.attrs).sort()
  assert.deepEqual(bloodNames, refNames, `${name}: attribute names`)
  for (const attrName of refNames) {
    const a = blood.attrs[attrName], b = reference.attrs[attrName]
    assert.equal(a.itemSize, b.itemSize, `${name}: ${attrName} itemSize`)
    assert.equal(a.count, b.count, `${name}: ${attrName} count`)
    assert.equal(a.arrayKind, b.arrayKind, `${name}: ${attrName} array kind`)
    assert.equal(a.normalized, b.normalized, `${name}: ${attrName} normalized`)
    assert.equal(a.values.length, b.values.length, `${name}: ${attrName} values length`)
    // r188 DRACOLoader.parse() reads vertex colors as sRGB and converts them to the working space.
    let expected = b.values
    if (attrName === 'color') {
      expected = Float64Array.from(b.values)
      const c = new Color()
      for (let i = 0; i < b.count; i++) {
        const at = i * b.itemSize
        c.setRGB(expected[at], expected[at + 1], expected[at + 2])
        ColorManagement.colorSpaceToWorking(c, SRGBColorSpace)
        expected[at] = c.r
        expected[at + 1] = c.g
        expected[at + 2] = c.b
      }
    }
    for (let i = 0; i < a.values.length; i++) {
      const diff = Math.abs(a.values[i] - expected[i])
      const scale = Math.max(1, Math.abs(expected[i]))
      if (!(diff <= 1e-6 * scale)) assert.fail(`${name}: ${attrName} value ${i}: ${a.values[i]} vs ${expected[i]}`)
    }
  }
}

const dracoFixtures = {
  color_normalized: readFileSync('test/decoders/fixtures/color_normalized.drc'),
  color_edgebreaker: readFileSync('test/decoders/fixtures/color_edgebreaker.drc'),
  cube_sequential: readFileSync('test/decoders/fixtures/cube_sequential.drc'),
  cube_sequential_balanced: readFileSync('test/decoders/fixtures/cube_sequential_balanced.drc'),
  points_sequential: readFileSync('test/decoders/fixtures/points_sequential.drc'),
  grid_sequential_quantized_no_normal: readFileSync('test/decoders/fixtures/grid_sequential_quantized_no_normal.drc'),
  grid_sequential_quantized: readFileSync('test/decoders/fixtures/grid_sequential_quantized.drc'),
  grid_sequential_normals: readFileSync('test/decoders/fixtures/grid_sequential_normals.drc'),
}
for (const [name, file] of Object.entries(dracoFixtures)) {
  if (name === 'points_sequential') continue // the r188 decoder library is built without point cloud decoding
  const reference = referenceDraco(file)
  const r = callDraco(file)
  const blood = parseBloodGeometry(r)
  assert.equal(blood.status, 1, `${name}: decoded (${blood.error})`)
  compareGeometry(name, blood, reference)
}
// The point cloud file: the r188 decoder library returns "Unsupported geometry type" for point
// clouds, so the decoded points and colors are compared with the input of the Draco encoder.
// The fixture is a 4x4 grid with positions quantized to 10 bits and uint8 RGBA colors.
{
  const r = callDraco(dracoFixtures.points_sequential)
  const blood = parseBloodGeometry(r)
  assert.equal(blood.status, 1, `points_sequential: decoded (${blood.error})`)
  assert.equal(blood.indexCount, 0, 'point cloud has no index')
  assert.deepEqual(Object.keys(blood.attrs).sort(), ['color', 'position'])
  const position = blood.attrs.position, color = blood.attrs.color
  assert.equal(position.itemSize, 3)
  assert.equal(position.count, 16)
  assert.equal(color.itemSize, 4)
  assert.equal(color.count, 16)
  for (let i = 0; i < 16; i++) {
    const x = i % 4, y = Math.floor(i / 4)
    const fx = x / 3, fy = y / 3
    const expected = [(fx - 0.5), (fy - 0.5), Math.sin(fx * 3) * 0.2]
    for (let c = 0; c < 3; c++) {
      assert(Math.abs(position.values[i * 3 + c] - expected[c]) <= 0.001, `point ${i} component ${c}: ${position.values[i * 3 + c]} vs ${expected[c]}`)
    }
    const rawColor = [Math.round(fx * 255), Math.round(fy * 255), 40]
    const cc = new Color()
    cc.setRGB(rawColor[0], rawColor[1], rawColor[2])
    ColorManagement.colorSpaceToWorking(cc, SRGBColorSpace)
    const expectedColor = [cc.r, cc.g, cc.b, 255]
    for (let c = 0; c < 4; c++) {
      const diff = Math.abs(color.values[i * 4 + c] - expectedColor[c])
      assert(diff <= 1e-6 * Math.max(1, Math.abs(expectedColor[c])), `point ${i} color ${c}: ${color.values[i * 4 + c]} vs ${expectedColor[c]}`)
    }
  }
}
console.log('ok DRACOLoader decodes sequential files like the r188 decoder library')

// Edgebreaker files: standard and valence traversal, attribute seams, open meshes, holes, handles,
// quantized prediction schemes (parallelogram, constrained multi-parallelogram, portable texture
// coordinates, geometric normal) and metadata, compared with the r188 decoder library.
{
  const files = { cube_edgebreaker: readFileSync('test/decoders/fixtures/cube_edgebreaker.drc') }
  for (const name of readdirSync('test/decoders/fixtures/edge').sort()) {
    files['edge/' + name] = readFileSync('test/decoders/fixtures/edge/' + name)
  }
  for (const [name, file] of Object.entries(files)) {
    const reference = referenceDraco(file)
    const blood = parseBloodGeometry(callDraco(file))
    assert.equal(blood.status, 1, `${name}: decoded (${blood.error})`)
    compareGeometry(name, blood, reference)
  }
  console.log('ok DRACOLoader decodes Edgebreaker files like the r188 decoder library')
}

// The glTF hook: unique ids, chosen output component types and the vertex color space.
{
  const file = dracoFixtures.cube_sequential
  const reference = referenceDraco(file)
  // Position, normal and uv as float arrays, color as float, linear color space, missing tangent skipped.
  const linear = parseBloodGeometry(call('dracoGltf', file, 5126, 2))
  assert.equal(linear.status, 1, linear.error)
  assert.deepEqual(Object.keys(linear.attrs).sort(), ['color', 'normal', 'position', 'uv'])
  assert.equal(linear.attrs.tangent, undefined)
  for (const name of ['position', 'normal', 'uv', 'color']) {
    const a = linear.attrs[name], b = reference.attrs[name]
    assert.equal(a.itemSize, b.itemSize, `${name}: glTF itemSize`)
    assert.equal(a.arrayKind, 0, `${name}: Float32Array`)
    assert.equal(a.normalized, 0, `${name}: normalized false for float`)
    for (let i = 0; i < a.values.length; i++) assert(Math.abs(a.values[i] - b.values[i]) <= 1e-5, `${name} value ${i}`)
  }
  // Color as the glTF accessor type Uint8Array (5121): the stored bytes, marked normalized.
  const u8 = parseBloodGeometry(call('dracoGltf', file, 5121, 2))
  assert.equal(u8.status, 1, u8.error)
  const color = u8.attrs.color
  assert.equal(color.arrayKind, 1, 'Uint8Array color')
  assert.equal(color.normalized, 1, 'normalized uint8 color')
  for (let i = 0; i < color.values.length; i++) assert.equal(color.values[i], reference.attrs.color.values[i], `color byte ${i}`)
  // Color as float in sRGB: the same values r188 _assignVertexColorSpace gives.
  const srgb = parseBloodGeometry(call('dracoGltf', file, 5126, 1))
  assert.equal(srgb.status, 1, srgb.error)
  const c = new Color()
  const ref = reference.attrs.color.values
  const got = srgb.attrs.color.values
  for (let i = 0; i < reference.attrs.color.count; i++) {
    const at = i * 4
    c.setRGB(ref[at], ref[at + 1], ref[at + 2])
    ColorManagement.colorSpaceToWorking(c, SRGBColorSpace)
    assert(Math.abs(got[at] - c.r) <= 1e-6 * Math.max(1, Math.abs(c.r)), `srgb r ${i}: ${got[at]} vs ${c.r}`)
    assert(Math.abs(got[at + 1] - c.g) <= 1e-6 * Math.max(1, Math.abs(c.g)), `srgb g ${i}`)
    assert(Math.abs(got[at + 2] - c.b) <= 1e-6 * Math.max(1, Math.abs(c.b)), `srgb b ${i}`)
    assert.equal(got[at + 3], 255, `srgb alpha ${i}`)
  }
  // A normalized UINT8 color attribute: Float32Array colors are scaled as Google does, Uint8Array colors stay raw.
  {
    const file = dracoFixtures.color_normalized
    const reference = referenceDraco(file)
    const linear = parseBloodGeometry(call('dracoGltfColor', file, 5126, 2, 1))
    assert.equal(linear.status, 1, linear.error)
    const color = linear.attrs.color
    assert.equal(color.itemSize, 3, 'normalized color itemSize')
    assert.equal(color.arrayKind, 0, 'normalized color Float32Array')
    assert.equal(color.normalized, 0, 'normalized color Float32Array flag')
    for (let i = 0; i < color.values.length; i++) {
      assert(Math.abs(color.values[i] - reference.attrs.color.values[i]) <= 1e-6, `normalized color float ${i}: ${color.values[i]} vs ${reference.attrs.color.values[i]}`)
    }
    const bytes = parseBloodGeometry(call('dracoGltfColor', file, 5121, 2, 1))
    assert.equal(bytes.status, 1, bytes.error)
    const expected = referenceDracoData(file, dracoRef.COLOR, dracoRef.DT_UINT8, Uint8Array, 1)
    assert.equal(expected.ok, true, 'r188 converts the normalized color to Uint8Array')
    assert.equal(bytes.attrs.color.arrayKind, 1, 'normalized color Uint8Array')
    assert.equal(bytes.attrs.color.normalized, 1, 'normalized color Uint8Array flag')
    assert.deepEqual(Array.from(bytes.attrs.color.values), expected.values, 'normalized color bytes')
  }
  console.log('ok DRACOLoader glTF hook: unique ids, component types and color space')
}

// Integer attributes without the flag that go to a smaller integer type: r188's decoder reports a
// failed conversion (GetAttributeDataArrayForAllPoints returns false) and Blood fails the decode
// with a message instead of writing truncated bytes; values that fit convert the same as r188.
{
  const build = values => {
    const d = [68, 82, 65, 67, 79, 2, 2, 1, 0, 0, 0, 1, 3, 1, 0, 1, 2, 1, 1, 2, 4, 1, 0, 3, 0]
    for (const v of values) { d.push(v & 255, (v >> 8) & 255) }
    return Uint8Array.from(d)
  }
  const overflowFile = build([300, 40, 1000])
  const reference = referenceDraco(overflowFile)
  assert.deepEqual(Array.from(reference.attrs.color.values), [300, 40, 1000], 'the fixture holds the UINT16 values')
  const overflow = referenceDracoData(overflowFile, dracoRef.COLOR, dracoRef.DT_UINT8, Uint8Array, 1)
  assert.equal(overflow.ok, false, 'r188 refuses UINT16 300 in a Uint8Array')
  const blood = parseBloodGeometry(call('dracoGltfColor', overflowFile, 5121, 2, 3))
  assert.equal(blood.status, -1, `Blood refuses the same conversion: ${blood.status}`)
  assert.match(blood.error, /out of range/)
  const fitsFile = build([200, 40, 100])
  const fitsReference = referenceDracoData(fitsFile, dracoRef.COLOR, dracoRef.DT_UINT8, Uint8Array, 1)
  assert.equal(fitsReference.ok, true, 'r188 converts UINT16 values that fit')
  const fits = parseBloodGeometry(call('dracoGltfColor', fitsFile, 5121, 2, 3))
  assert.equal(fits.status, 1, fits.error)
  assert.deepEqual(Array.from(fits.attrs.color.values), fitsReference.values, 'UINT16 values in range match r188')
  // Edgebreaker gives the vertices another order than the stored values: each vertex keeps its own integers.
  const edge = dracoFixtures.color_edgebreaker
  for (const [type, dataType, Kind, size] of [[5121, dracoRef.DT_UINT8, Uint8Array, 1], [5123, dracoRef.DT_UINT16, Uint16Array, 2], [5125, dracoRef.DT_UINT32, Uint32Array, 4]]) {
    const wanted = referenceDracoData(edge, dracoRef.COLOR, dataType, Kind, size)
    const got = parseBloodGeometry(call('dracoGltfColor', edge, type, 2, 1))
    assert.equal(got.status, 1, got.error)
    assert.deepEqual(Array.from(got.attrs.color.values), wanted.values, `Edgebreaker integers as ${Kind.name}`)
  }
  console.log('ok DRACOLoader integer conversions to smaller arrays match r188')
}

// ---------- DRACOLoader untrusted input ----------
{
  const good = dracoFixtures.cube_sequential
  assert.equal(parseBloodGeometry(callDraco(good)).status, 1)
  // Every prefix fails cleanly.
  for (const size of [0, 1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 32, 64, 128, good.length - 1]) {
    const r = callDraco(good.subarray(0, size))
    assert(r.out[0] === -1 || r.out[0] === -2, `draco prefix ${size}: ${r.out[0]}`)
    if (r.out[0] === -1) assert(textOf(r).length > 0, `draco prefix ${size} message`)
  }
  // Corrupt header fields cleanly: version, type, method, metadata flag, point counts.
  const mutate = (at, value, width = 1) => {
    const b = Uint8Array.from(good)
    const dv = new DataView(b.buffer)
    if (width === 1) dv.setUint8(at, value)
    else if (width === 2) dv.setUint16(at, value, true)
    else if (width === 4) dv.setUint32(at, value, true)
    return b
  }
  const headerCases = [
    mutate(0, 0), // bad magic
    mutate(5, 3), // version major 3
    mutate(5, 1), // version major 1
    mutate(6, 9), // version minor too new for a mesh
    mutate(7, 5), // unknown geometry type
    mutate(8, 1), // edgebreaker method
    mutate(9, 0x8000, 2), // metadata flag
    mutate(10, 0xff), // metadata flag in the high byte
    mutate(11, 0xff), // huge face count varint
    mutate(12, 0), // zero points with faces
  ]
  for (const [i, bad] of headerCases.entries()) {
    const r = callDraco(bad)
    assert.equal(r.out[0], -1, `header case ${i}`)
    assert(textOf(r).length > 0)
  }
  // Random byte changes anywhere: a clean decode or a clean error, never a trap.
  let seed = 7
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff)
  for (const file of [good, dracoFixtures.points_sequential, dracoFixtures.grid_sequential_normals]) {
    for (let round = 0; round < 60; round++) {
      const bad = Uint8Array.from(file)
      for (let k = 0; k < 3; k++) bad[next() % bad.length] ^= 1 << (next() % 8)
      const r = callDraco(bad)
      assert([-1, -2, 1].includes(r.out[0]), `bit flip round ${round}: ${r.out[0]}`)
      if (r.out[0] === -1) assert(textOf(r).length > 0)
    }
  }
  // Truncating the quantized grid never traps.
  const grid = dracoFixtures.grid_sequential_quantized
  for (const size of [100, 300, 500, 1000, 2000, 4000, 5000, grid.length - 10]) {
    const r = callDraco(grid.subarray(0, size))
    assert(r.out[0] === -1 || r.out[0] === -2 || r.out[0] === 1, `grid prefix ${size}: ${r.out[0]}`)
  }
  console.log('ok DRACOLoader untrusted input')
}

// ---------- DRACOLoader damaged files (blood-3d-formats pull 3 and pull 4) ----------
{
  const varintInto = (o, x) => { let rest = x; while (rest > 127) { o.push((rest & 127) | 128); rest = Math.floor(rest / 128) } o.push(rest) }
  const packedBits = bits => {
    const packed = new Uint8Array(Math.ceil(bits.length / 8))
    for (let i = 0; i < bits.length; i++) packed[i >> 3] |= bits[i] << (i & 7)
    return packed
  }
  // pull 3: normals predicted along a fan whose positions use all 32 bits, so that sums of 64 bits wrap to -1.
  const farFan = Uint8Array.from([68, 82, 65, 67, 79, 2, 2, 1, 1, 0, 0, 0, 15, 13, 0, 13, 0, 0, 5, 111, 219, 182, 109, 91, 255, 1, 5, 1, 255, 0, 0, 2, 0, 9, 3, 0, 0, 1, 9, 3, 0, 1, 1, 3, 254, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 254, 255, 255, 255, 6, 3, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 127, 0, 0, 0, 255, 1, 5, 8])
  {
    const r = callDraco(farFan)
    assert.equal(r.out[0], 1, `normals whose sums wrap decode (${textOf(r)})`)
  }
  // pull 3: one vertex is merged n times and has two more faces each time.
  const growingFan = n => {
    const bits = []
    for (let i = 0; i < n + 2; i++) bits.push(1, 1, 1)
    for (let i = 0; i < n; i++) bits.push(0, 0, 1, 0, 0)
    const packed = packedBits(bits)
    const d = [68, 82, 65, 67, 79, 2, 2, 1, 1, 0, 0, 0]
    for (const x of [(n + 2) * 3, n * 4 + 2, 0, n * 4 + 2, n, 0, packed.length]) varintInto(d, x)
    for (const b of packed) d.push(b)
    for (const b of [255, 1, 5, 0]) d.push(b)
    return Uint8Array.from(d)
  }
  {
    assert.equal(parseBloodGeometry(callDraco(growingFan(10))).status, 1, 'merging a vertex 10 times decodes')
    // 0.3.1 renames the shorter side of a merge, so the time grows with the file and a refusal is not needed.
    const file = growingFan(20000)
    const start = performance.now()
    const r = callDraco(file)
    const ms = performance.now() - start
    const got = parseBloodGeometry(r)
    assert.equal(got.status, 1, 'merging one vertex 20000 times decodes')
    assert(ms < 1000, `merging one vertex 20000 times takes ${ms} ms`)
    assert.deepEqual(Array.from(got.index), Array.from(referenceDraco(file).index), 'the merged vertex has the indices of r188')
  }
  // pull 3: 12,500 attributes with a symbol table each decode as in r188, without room for all tables at once.
  {
    const d = [68, 82, 65, 67, 79, 2, 2, 1, 0, 0, 0]
    for (const b of [1, 3, 1, 0, 1, 2, 1]) d.push(b)
    varintInto(d, 12500)
    for (let i = 0; i < 12500; i++) for (const b of [4, 5, 1, 0, 0]) d.push(b)
    for (let i = 0; i < 12500; i++) d.push(1)
    for (let i = 0; i < 12500; i++) {
      for (const b of [254, 1, 1, 1, 0x80, 0x20]) d.push(b)
      for (let k = 0; k < 63; k++) d.push(255)
      for (const b of [0xfb, 0x01, 0x40, 1, 0]) d.push(b)
    }
    const memoryBefore = e.memory.buffer.byteLength
    const r = callDraco(Uint8Array.from(d))
    assert.equal(r.out[0], 1, 'a mesh with 12,500 attributes decodes, as in r188')
    assert(e.memory.buffer.byteLength - memoryBefore < 8 * 1024 * 1024, 'a file with 12,500 attributes does not allocate their tables')
  }
  // pull 3: holes that aren't closed by their last face are refused.
  {
    const openHoles = n => {
      const bits = [1, 1, 1]
      for (let i = 0; i < n; i++) bits.push(1, 1, 1, 1, 0, 0, 1, 1, 0, 1, 1, 0)
      const packed = packedBits(bits)
      const d = [68, 82, 65, 67, 79, 2, 2, 1, 1, 0, 0, 0]
      for (const x of [n * 5 + 3, n * 5 + 2, 1, n * 4 + 1, n, n]) varintInto(d, x)
      for (let i = 0; i < n; i++) { varintInto(d, 4); varintInto(d, 2) }
      for (let i = 0; i < Math.ceil(n / 8); i++) d.push(0)
      varintInto(d, packed.length)
      for (const b of packed) d.push(b)
      for (const b of [0, 1, 5, 0, 1, 5, 0]) d.push(b)
      return Uint8Array.from(d)
    }
    const r = callDraco(openHoles(1000))
    assert.equal(r.out[0], -1, `holes that aren't closed are refused: ${r.out[0]}`)
    assert(textOf(r).length > 0)
  }
  // pull 4: metadata is skipped; a truncated or oversized metadata block fails.
  const walked = Uint8Array.from([68, 82, 65, 67, 79, 2, 2, 1, 1, 0, 0, 0, 4, 2, 0, 2, 0, 0, 1, 31, 255, 1, 17, 1, 255, 0, 0, 1, 0, 9, 3, 0, 0, 2, 1, 1, 1, 0, 9, 3, 1, 48, 23, 1, 16, 3, 0, 36, 130, 250, 23, 0, 16, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 64, 8])
  const listed = Uint8Array.from([68, 82, 65, 67, 79, 2, 2, 1, 0, 0, 0, 2, 4, 1, 0, 1, 2, 2, 1, 3, 1, 1, 0, 9, 3, 0, 0, 2, 0, 1, 1, 1, 1, 128, 2, 173, 42, 85, 5, 255, 255, 255, 243, 1, 16, 4, 96, 103, 6, 146, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 64, 8])
  const notes = [1, 0, 1, 1, 97, 1, 120, 0, 0, 1, 1, 98, 1, 1, 99, 2, 121, 122, 1, 1, 100, 0, 0]
  const withNotes = (mesh, extra) => {
    const file = []
    for (let i = 0; i < 11; i++) file.push(i === 10 ? 128 : mesh[i])
    for (const b of extra) file.push(b)
    for (let i = 11; i < mesh.length; i++) file.push(mesh[i])
    return Uint8Array.from(file)
  }
  {
    for (const mesh of [walked, listed]) {
      const plain = parseBloodGeometry(callDraco(mesh))
      assert.equal(plain.status, 1, 'plain mesh decodes')
      const withMeta = parseBloodGeometry(callDraco(withNotes(mesh, notes)))
      assert.equal(withMeta.status, 1, `mesh with metadata decodes (${withMeta.error})`)
      assert.deepEqual(withMeta, plain, 'metadata does not change the geometry')
      const file = withNotes(mesh, notes)
      for (let n = 11; n < 34; n++) {
        const r = callDraco(file.subarray(0, n))
        assert.equal(r.out[0], -1, `metadata cut at ${n}: ${r.out[0]}`)
        assert(textOf(r).length > 0, `metadata cut at ${n} has a message`)
      }
    }
    for (const start of [0, 1, 4, 5]) {
      const extra = []
      if (start === 5) extra.push(0, 0)
      else { const base = [0, 1, 1, 97]; for (let i = 0; i < start; i++) extra.push(base[i]) }
      for (let i = 0; i < 9; i++) extra.push(255)
      extra.push(1)
      const r = callDraco(withNotes(walked, extra))
      assert.equal(r.out[0], -1, `oversized metadata from ${start}: ${r.out[0]}`)
      assert(textOf(r).length > 0)
    }
    const noBytes = callDraco(withNotes(walked, [0, 1, 1, 97, 0, 0]))
    assert.equal(noBytes.out[0], -1, 'a metadata value without bytes is refused')
    assert(textOf(noBytes).length > 0)
  }
  console.log('ok DRACOLoader damaged files from blood-3d-formats pull 3 and pull 4')
}

// ---------- Every Draco fixture cut at each length ----------
{
  const names = []
  for (const name of readdirSync('test/decoders/fixtures').filter(n => n.endsWith('.drc')).sort()) names.push(name)
  for (const name of readdirSync('test/decoders/fixtures/edge').filter(n => n.endsWith('.drc')).sort()) names.push('edge/' + name)
  assert.equal(names.length, 55, 'all 55 Draco fixtures are cut')
  for (const name of names) {
    const file = new Uint8Array(readFileSync('test/decoders/fixtures/' + name))
    for (let size = 0; size < file.length; size++) {
      const r = callDraco(file.subarray(0, size))
      assert([-1, -2, 1].includes(r.out[0]), `${name} cut at ${size}: ${r.out[0]}`)
      if (r.out[0] !== 1) assert(textOf(r).length > 0, `${name} cut at ${size} has a message`)
    }
  }
  console.log('ok DRACOLoader cuts at every length of all 55 fixtures')
}

// ---------- blood-3d-formats pull 3: deflate fixed Huffman tables ----------
{
  assert.equal(call('deflateMixed', new Uint8Array(0)).out[0], 1, 'fixed tables are built once for fixed blocks before and after a dynamic block')
  console.log('ok deflate mixed fixed and dynamic blocks')
}

console.log('All decoder tests passed')
