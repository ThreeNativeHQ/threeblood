// Every constant of the PRD-012 work list, and its WebGPU value, against the r188 sources.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import * as THREE from '../../node_modules/three/src/constants.js'
import PipelineUtils from '../../node_modules/three/src/renderers/webgpu/utils/WebGPUPipelineUtils.js'
import TextureUtils, { getFormat } from '../../node_modules/three/src/renderers/webgpu/utils/WebGPUTextureUtils.js'

export function constants(folder) {
  execFileSync('tools/runtime/build', ['test/gpu/constants', 'gpu_constants.root', folder + '/constants.wasm'], { stdio: 'inherit' })
  const e = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(folder + '/constants.wasm'))).exports
  e.__wasm_call_ctors()
  const at = e.blood_alloc(4096, 16) >>> 0
  const text = count => new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, count))

  const source = readFileSync('test/gpu/constants/main.blood', 'utf8')
  const names = name => source.split(`@export("${name}")`)[1].split('\n}\n')[0].match(/three\.[\w.]+/g).map(s => s.slice(6))
  const expected = id => id.split('.').reduce((o, key) => o[key], THREE)
  const ids = names('numbers'), numbers = new Uint32Array(e.memory.buffer, at, e.numbers(at, 1024))
  assert.deepEqual([...numbers], ids.map(expected))
  const texts = names('strings')
  assert.deepEqual(text(e.strings(at, 4096)).split('\0').slice(0, -1), texts.map(expected))
  const all = Object.entries(THREE).filter(([name]) => !/^GLSL|^WebGLCoord/.test(name))
    .flatMap(([name, v]) => typeof v === 'object' ? Object.keys(v).map(key => name + '.' + key) : [name])
  assert.deepEqual([...ids, ...texts].sort(), all.sort(), 'A constant is missing from the Blood lists')

  // r188 logs an error for a value that WebGPU does not support. Blood returns an empty text.
  const log = console.error
  console.error = () => {}
  const backend = { parameters: {}, utils: { getPrimitiveTopology() {}, getStripIndexFormat() {} } }
  const pipeline = new PipelineUtils(backend), texture = new TextureUtils({ device: { features: new Set() } })
  const device = { features: new Set(['depth32float-stencil8']) }
  const map = (kind, a, b = 0, c = 0) => text(e.map(kind, a, b, c, at, 4096))
  let compared = 0
  const same = (mine, theirs, what) => { assert.equal(mine, theirs ?? '', what); compared++ }
  const component = c => `${c.srcFactor} ${c.dstFactor} ${c.operation}`
  const state = (side, mirrored) => pipeline._getPrimitiveState({ isMesh: true, matrixWorld: { determinantAffine: () => mirrored ? -1 : 1 } }, {}, { side })
  try {
    const values = [...new Set(numbers)]
    for (const v of values) {
      same(map(0, v), pipeline._getBlendFactor(v), 'factor ' + v)
      same(map(1, v), pipeline._getBlendOperation(v), 'equation ' + v)
      same(map(2, v), pipeline._getDepthCompare({ depthFunc: v }), 'depth ' + v)
      same(map(3, v), pipeline._getStencilCompare({ stencilFunc: v }), 'compare ' + v)
      same(map(4, v), pipeline._getStencilOperation(v), 'stencil ' + v)
      same(map(7, v), texture._convertAddressMode(v), 'wrap ' + v)
      same(map(8, v), texture._convertFilterMode(v), 'filter ' + v)
      same(map(9, v), texture._convertMipmapFilterMode(v), 'mipmap filter ' + v)
    }
    for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) for (const mirrored of [0, 1]) {
      same(map(5, side), state(side, mirrored).cullMode, 'cull')
      same(map(6, side, mirrored), state(side, mirrored).frontFace, 'front')
    }
    for (const blending of [1, 2, 3, 4]) for (const premultipliedAlpha of [0, 1]) {
      const r = pipeline._getBlending({ blending, premultipliedAlpha: !!premultipliedAlpha })
      same(map(11, blending, premultipliedAlpha), r && component(r.color) + ' ' + component(r.alpha), 'blending ' + blending)
    }
    for (let src = 200; src < 215; src++) for (let dst = 200; dst < 215; dst++) for (let equation = 100; equation < 105; equation++)
      same(map(12, src, dst, equation), component(pipeline._getBlendComponent(src, dst, equation)), 'component')
    const formats = ids.filter(id => id.endsWith('Format')), types = ids.filter(id => id.endsWith('Type'))
    for (const f of formats) for (const t of types) for (const srgb of [0, 1]) {
      const format = THREE[f], type = THREE[t]
      const isCompressedTexture = /_Format$/.test(f)
      const theirs = getFormat({ format, type, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, isCompressedTexture }, device)
      same(map(10, format, type, srgb), theirs, `${f} ${t} ${srgb}`)
    }
  } finally { console.error = log }
  // The last check: it enlarges the memory, which ends the views above.
  const count = e.born(at, 1024), born = [...new Uint32Array(e.memory.buffer, at, count)]
  assert.deepEqual(born, [0, 0, 1, 2, 3, 0xfffffffe, 0xffffffff, 4, 99999, 0, 0, 0, 0, 0, 0, 0, 0], 'the counts of IDs without an earlier object')
  console.log(`${ids.length + texts.length} constants and ${compared} WebGPU values equal r188`)
}
