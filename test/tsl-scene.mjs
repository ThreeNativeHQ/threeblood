// test/tsl-scene.mjs: the scene rows of test/tsl-scene/cases.mjs in r188 and in Blood on one GPU device,
// 64 invocations each as compute or as the pixels of one mesh. A row passes within 1e-5 relative error.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { browser } from './reference/browser.mjs'

const work = mkdtempSync(join(tmpdir(), 'threeblood-tsl-scene-'))
try {
  execFileSync('tools/runtime/build', ['test/tsl-scene', 'tsl_scene_test.root', join(work, 'scene.wasm')], { stdio: 'inherit' })
  const wasm = readFileSync(join(work, 'scene.wasm'))
  await browser('.', async page => {
    const { failures, lines } = await page.evaluate(compare, [...wasm])
    for (const line of lines) console.log(line)
    assert(!failures.length, '\n' + failures.join('\n'))
  })
} finally {
  rmSync(work, { recursive: true })
}

// Runs in the page. r188 and the Blood program use one GPU device.
async function compare(bytes) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { cases, movedVertex } = await import('/test/tsl-scene/cases.mjs')
  const T = THREE.TSL
  const { instance: { exports: e } } = await WebAssembly.instantiate(new Uint8Array(bytes))
  e.__wasm_call_ctors()
  const failures = [], lines = []
  const LIMIT = 1e-5, COUNT = 64, SIZE = 32
  // Before any row: an app uniform between two scene inputs stays separate from them.
  if (Number(e.uniformIsolation()) !== 1) failures.push('uniformIsolation: the app uniform shares storage with a scene input')
  else lines.push('uniformIsolation: the app uniform and the scene inputs keep their own values')
  const text = (call, ...args) => {
    const at = e.blood_alloc(1 << 16, 16)
    const n = Number(call(...args, at, 1 << 16))
    return new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, n).slice())
  }
  const names = text(e.names).trim().split('\n').map(line => line.split(' '))

  const renderer = new THREE.WebGPURenderer({ canvas: new OffscreenCanvas(SIZE, SIZE) })
  await renderer.init()
  const device = renderer.backend.device
  const problems = []
  device.onuncapturederror = event => problems.push(event.error.message)

  // The fields of the material that the material rows read. Extra fields are the ones of other
  // material classes. Every r188 row gets a new material, because a node material keeps its shader.
  const fields = {
    color: new THREE.Color(0.3, 0.6, 0.9), opacity: 0.7, alphaTest: 0.25, roughness: 0.35, metalness: 0.4,
    emissive: new THREE.Color(0.02, 0.01, 0.05), emissiveIntensity: 1, shininess: 77,
    specular: new THREE.Color(0.1, 0.2, 0.3), specularIntensity: 0.8, specularColor: new THREE.Color(0.9, 0.8, 0.7),
    diffuseRoughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.2, rotation: 0.7,
    sheen: 0.6, sheenColor: new THREE.Color(0.5, 0.4, 0.3), sheenRoughness: 0.45,
    anisotropy: 0.7, anisotropyRotation: 0.4, iridescence: 0.5, iridescenceIOR: 1.8, iridescenceThicknessMaximum: 300,
    transmission: 0.25, thickness: 0.7, attenuationDistance: 2.5, attenuationColor: new THREE.Color(0.8, 0.7, 0.6),
    dispersion: 0.3, retroreflectivity: 0.2, refractionRatio: 0.85, envMapIntensity: 0.9,
    envMapRotation: new THREE.Euler(0.3, 0.5, 0.2), scale: 2, dashSize: 5, gapSize: 2, linewidth: 3, dashOffset: 1, size: 4
  }
  const material = Object.assign(new THREE.MeshPhysicalNodeMaterial(), fields)
  material.reflectivity = 0.6
  fields.reflectivity = 0.6
  fields.ior = material.ior

  const geometry = new THREE.PlaneGeometry(2, 2, 3, 3)
  const vertices = geometry.attributes.position.count
  geometry.setAttribute('tangent', new THREE.BufferAttribute(new Float32Array(vertices * 4).map((_, i) => [1, 0, 0, 1][i % 4]), 4))
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertices * 3).map((_, i) => (i * 7 % 11) / 11), 3))
  geometry.setAttribute('color1', new THREE.BufferAttribute(new Float32Array(vertices * 4).map((_, i) => (i * 5 % 13) / 13), 4))
  const mesh = new THREE.Mesh(geometry)
  mesh.position.set(0.1, -0.2, 0.3)
  mesh.rotation.set(-0.5, 0.4, 0.2)
  mesh.scale.set(1, 1.3, 0.8)
  const scene = new THREE.Scene().add(mesh)
  scene.environmentIntensity = 0.65
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 20)
  camera.position.set(0.5, 0.4, 3)
  camera.lookAt(0, 0, 0)
  const target = new THREE.RenderTarget(SIZE, SIZE, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  renderer.setClearColor(0, 0)
  // Normals of a round surface, so that light changes over the mesh.
  const { position, normal } = geometry.attributes
  for (let i = 0; i < vertices; i++) normal.setXYZ(i, ...new THREE.Vector3(position.getX(i), position.getY(i), 1.5).normalize())
  const vertex = new Map(['position', 'normal', 'uv', 'tangent', 'color', 'color1'].map(name => {
    const { array, itemSize } = geometry.attributes[name]
    const buffer = device.createBuffer({ size: array.byteLength, usage: 0x20 | 8 })
    device.queue.writeBuffer(buffer, 0, array)
    return [name, { buffer, itemSize }]
  }))
  const indexBuffer = device.createBuffer({ size: geometry.index.array.byteLength + 3 & ~3, usage: 0x10 | 8 })
  device.queue.writeBuffer(indexBuffer, 0, new Uint8Array(new Uint8Array(geometry.index.array.buffer)), 0, geometry.index.array.byteLength)
  // The same mesh with no tangent attribute, and one turned to show its back faces.
  const geometryNoTangent = geometry.clone()
  geometryNoTangent.deleteAttribute('tangent')
  const placed = (object, source) => { object.position.copy(source.position); object.rotation.copy(source.rotation); object.scale.copy(source.scale); return object }
  const meshNoTangent = placed(new THREE.Mesh(geometryNoTangent), mesh)
  const geometryNoNormal = geometry.clone()
  geometryNoNormal.deleteAttribute('normal')
  geometryNoNormal.deleteAttribute('tangent')
  const meshNoNormal = placed(new THREE.Mesh(geometryNoNormal), mesh)
  const turn = mesh.rotation.y
  const sceneNoTangent = new THREE.Scene().add(meshNoTangent)
  const sceneNoNormal = new THREE.Scene().add(meshNoNormal)
  sceneNoTangent.environmentIntensity = scene.environmentIntensity
  sceneNoNormal.environmentIntensity = scene.environmentIntensity
  const ortho = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 20)
  ortho.position.copy(camera.position)
  ortho.lookAt(0, 0, 0)
  // An 8x8 texture with 3 mip levels of rgba8, the same bytes in r188 and in the Blood program.
  const levels = [new Uint8Array(4 * 8 * 8).map((_, i) => i * 73 % 256), new Uint8Array(4 * 4 * 4).map((_, i) => (i * 97 + 13) % 256), new Uint8Array(4 * 2 * 2).map((_, i) => (i * 41 + 200) % 256)]
  const map = new THREE.DataTexture(levels[0], 8, 8)
  map.mipmaps = [{ data: levels[0], width: 8, height: 8 }, { data: levels[1], width: 4, height: 4 }, { data: levels[2], width: 2, height: 2 }]
  map.minFilter = THREE.NearestMipmapNearestFilter
  map.magFilter = THREE.NearestFilter
  map.generateMipmaps = false
  map.needsUpdate = true
  const bloodTexture = device.createTexture({ size: [8, 8], format: 'rgba8unorm', mipLevelCount: 3, usage: 6 })
  for (let level = 0; level < 3; level++) {
    const size = 8 >> level
    device.queue.writeTexture({ texture: bloodTexture, mipLevel: level }, levels[level], { bytesPerRow: size * 4 }, [size, size])
  }
  const textureView = bloodTexture.createView()
  const sampler = device.createSampler({ minFilter: 'nearest', magFilter: 'nearest', mipmapFilter: 'nearest' })
  const euler = new THREE.Matrix4().makeRotationFromEuler(material.envMapRotation).transpose()

  function setInputs(useMesh = mesh, useCamera = camera) {
    useCamera.updateMatrixWorld()
    useMesh.updateMatrixWorld()
    const modelNormalMatrix = new THREE.Matrix3().getNormalMatrix(useMesh.matrixWorld)
    const modelView = new THREE.Matrix4().multiplyMatrices(useCamera.matrixWorldInverse, useMesh.matrixWorld)
    const modelNormalView = new THREE.Matrix3().getNormalMatrix(modelView)
    const modelInverse = new THREE.Matrix4().copy(useMesh.matrixWorld).invert()
    const sphere = new THREE.Sphere().copy(geometry.boundingSphere ?? new THREE.Sphere()).applyMatrix4(useMesh.matrixWorld)
    const numbers = [
      T.time.value, ...useCamera.projectionMatrix.elements, ...useCamera.matrixWorldInverse.elements,
      ...new THREE.Vector3().setFromMatrixPosition(useCamera.matrixWorld), ...useMesh.matrixWorld.elements, ...modelNormalMatrix.elements,
      renderer.getPixelRatio(), SIZE, SIZE, ...target.viewport.toArray(), 0,
      useCamera.near, useCamera.far, ...useCamera.matrixWorld.elements, ...useCamera.normalMatrix.elements,
      ...useCamera.projectionMatrixInverse.elements,
      ...new THREE.Vector3().setFromMatrixPosition(useMesh.matrixWorld),
      ...new THREE.Vector3().setFromMatrixScale(useMesh.matrixWorld),
      ...useMesh.getWorldDirection(new THREE.Vector3()),
      sphere.radius,
      ...new THREE.Vector3().setFromMatrixPosition(useMesh.matrixWorld).applyMatrix4(useCamera.matrixWorldInverse),
      ...modelInverse.elements, ...modelNormalView.elements,
      material.refractionRatio, scene.environmentIntensity, ...euler.elements,
      material.alphaTest, material.color.r, material.color.g, material.color.b, material.shininess,
      material.emissive.r, material.emissive.g, material.emissive.b, material.opacity,
      material.specular.r, material.specular.g, material.specular.b, material.specularIntensity,
      material.specularColor.r, material.specularColor.g, material.specularColor.b, material.reflectivity,
      material.roughness, material.diffuseRoughness, material.metalness, material.clearcoat, material.clearcoatRoughness,
      material.rotation,
      material.sheenColor.r * material.sheen, material.sheenColor.g * material.sheen, material.sheenColor.b * material.sheen,
      material.sheenRoughness,
      material.anisotropy * Math.cos(material.anisotropyRotation), material.anisotropy * Math.sin(material.anisotropyRotation),
      material.iridescence, material.iridescenceIOR, material.iridescenceThicknessMaximum,
      material.transmission, material.thickness, material.ior, material.attenuationDistance,
      material.attenuationColor.r, material.attenuationColor.g, material.attenuationColor.b,
      material.scale, material.dashSize, material.gapSize, material.linewidth, material.dashOffset,
      material.size, material.dispersion, material.retroreflectivity
    ]
    const at = e.blood_alloc(numbers.length * 8, 16)
    new Float64Array(e.memory.buffer, at, numbers.length).set(numbers)
    e.inputs(at, numbers.length)
  }
  function graph(index) {
    const all = text(e.graph, index)
    const [head, error] = all.split('\n', 2)
    return { ...JSON.parse(head), error, code: all.slice(head.length + error.length + 2) }
  }
  async function module(program) {
    const shader = device.createShaderModule({ code: program.code })
    const { messages } = await shader.getCompilationInfo()
    if (messages.length) throw Error(messages.map(m => `${m.type} ${m.lineNum}: ${m.message}`).join('\n'))
    return shader
  }
  // The bind groups of a program from its layout.
  function bind(program, result) {
    const groups = [[], [], [], []], layouts = [[], [], [], []]
    const types = [{ buffer: { type: 'uniform' } }, { texture: {} }, { sampler: {} }, { buffer: { type: 'storage' } }]
    for (const [group, binding, kind, visibility, slot, size] of program.bindings) {
      let resource
      if (kind === 0) {
        const slots = e.blood_alloc(program.slots.length * 4, 16), out = e.blood_alloc(size, 16)
        new Uint32Array(e.memory.buffer, slots, program.slots.length).set(program.slots)
        new Uint8Array(e.memory.buffer, out, size).fill(0)
        e.uniforms(program.key, group, slots, program.slots.length, out, size / 4)
        const buffer = device.createBuffer({ size, usage: 0x40 | 8 })
        device.queue.writeBuffer(buffer, 0, new Uint8Array(e.memory.buffer, out, size).slice())
        resource = { buffer }
      } else resource = [, textureView, sampler, { buffer: result }][kind]
      groups[group].push({ binding, resource })
      layouts[group].push({ binding, visibility, ...types[kind] })
    }
    const made = layouts.map(entries => device.createBindGroupLayout({ entries }))
    return { layout: device.createPipelineLayout({ bindGroupLayouts: made }), groups: made.map((layout, i) => device.createBindGroup({ layout, entries: groups[i] })) }
  }
  async function read(copy, size) {
    const buffer = device.createBuffer({ size, usage: 1 | 8 })
    const encoder = device.createCommandEncoder()
    copy(encoder, buffer)
    device.queue.submit([encoder.finish()])
    await buffer.mapAsync(1)
    return new Float32Array(buffer.getMappedRange().slice())
  }
  // `scale` is the size of the terms. A sum near 0 of larger terms keeps their rounding.
  function check(name, actual, expected, scale = 0) {
    let worst = 0, where = 0, visible = 0
    for (let i = 0; i < expected.length; i++) {
      if (expected[i] !== 0) visible++
      const same = Object.is(actual[i], expected[i]) || actual[i] === expected[i]
      const error = same ? 0 : Math.abs(actual[i] - expected[i]) / Math.max(scale, Math.abs(expected[i]))
      if (!(error <= worst)) { worst = error; where = i }
    }
    if (!visible) failures.push(`${name}: the reference is empty`)
    if (!(worst <= LIMIT)) failures.push(`${name}: ${actual[where]} instead of ${expected[where]} at ${where}`)
    lines.push(`${name}: worst relative error ${worst.toExponential(1)}`)
  }

  const reference = cases(T, { three: THREE, texture: map })
  // The build-time choices of the vertex stage and of a double-sided material: valid WGSL with the r188 branch.
  const keys = []
  const build = async (index, name, check) => {
    const all = text(e.contexts, index)
    const [head, error] = all.split('\n', 2)
    const program = { ...JSON.parse(head), error, code: all.slice(head.length + error.length + 2) }
    keys[index] = program.key
    try {
      if (program.error) throw Error(program.error)
      await module(program)
      check(program)
      lines.push(`${name}: built`)
    } catch (error) { failures.push(`${name}: ${error.message}`) }
  }
  for (const [index, name, want, deny] of [[0, 'vertexFrontFacing', 'true', 'front_facing'], [1, 'vertexTangentView', 'in0', 'dpdx'],
    [2, 'vertexNegateOnBackSide', 'in0', 'dpdx'], [7, 'vertexClipSpace', 'vec4<f32>()', '']]) {
    await build(index, name, program => {
      if (!program.code.includes(want) || (deny && program.code.includes(deny))) throw Error(`wants ${want} and no ${deny}`)
    })
  }
  // The same tangent graph with the geometry attribute list that has tangent and with no list at all. The
  // answer is part of the pipeline key, so both orders build their own program.
  for (const [index, name, tangent, derivatives] of [[3, 'tangentWithAttributes', true, false], [4, 'tangentWithoutAttributeList', false, true],
    [5, 'tangentWithoutAttributeListB', false, true], [6, 'tangentWithAttributesB', true, false]]) {
    await build(index, name, program => {
      if (program.attributes.some(([n]) => n === 'tangent') !== tangent) throw Error(`tangent input should be ${tangent}`)
      if (program.code.includes('dpdx') !== derivatives) throw Error(`derivative frame should be ${derivatives}`)
    })
  }
  await build(8, 'vertexFnTangentBitangent', program => {
    if (!program.attributes.some(([n]) => n === 'tangent')) throw Error('wants the tangent input')
    if (program.code.includes('dpdx') || program.code.includes('dpdy')) throw Error('a derivative in a vertex shader')
  })
  if (keys[3] === keys[4]) failures.push('tangent attribute list: the graph with and without the list share a pipeline key')
  if (keys[5] === keys[6]) failures.push('tangent attribute list: the graph built without the list first shares a pipeline key')
  for (const [index, [kind, name]] of names.entries()) {
    try {
      if (kind === 'compute') {
        const values = T.instancedArray(COUNT, 'vec4')
        const node = T.Fn(() => { values.element(T.instanceIndex).assign(T.vec4(reference.compute[name]())) })().compute(COUNT)
        await renderer.computeAsync(node)
        const expected = new Float32Array(await renderer.getArrayBufferAsync(values.value))
        setInputs()
        const program = graph(index)
        if (program.error) throw Error(program.error)
        const shader = await module(program)
        const result = device.createBuffer({ size: COUNT * 16, usage: 0x80 | 4 })
        const { layout, groups } = bind(program, result)
        const pipeline = device.createComputePipeline({ layout, compute: { module: shader, entryPoint: 'computeMain' } })
        const actual = await read((encoder, buffer) => {
          const pass = encoder.beginComputePass()
          pass.setPipeline(pipeline)
          groups.forEach((group, i) => pass.setBindGroup(i, group))
          pass.dispatchWorkgroups(1)
          pass.end()
          encoder.copyBufferToBuffer(result, 0, buffer, 0, COUNT * 16)
        }, COUNT * 16)
        check(name, actual, expected)
      } else {
        const options = Number(e.options(index))
        const noNormal = options & 32
        const noTangent = options & 1
        const orthoRow = options & 2
        const side = options & 8 ? THREE.DoubleSide : options & 4 ? THREE.BackSide : THREE.FrontSide
        const backFace = options & 12
        const activeMesh = noNormal ? meshNoNormal : noTangent ? meshNoTangent : mesh
        // Each mesh can show its back faces, with or without attributes.
        activeMesh.rotation.y = turn + (backFace ? Math.PI : 0)
        const activeScene = noNormal ? sceneNoNormal : noTangent ? sceneNoTangent : scene
        const activeCamera = orthoRow ? ortho : camera
        const material = Object.assign(new THREE.MeshPhysicalNodeMaterial(), fields)
        material.side = side
        if (options & 16) material.vertexNode = movedVertex(T)
        material.fragmentNode = reference.render[name]()
        activeMesh.material = material
        renderer.setRenderTarget(target)
        await renderer.renderAsync(activeScene, activeCamera)
        const expected = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE)
        setInputs(activeMesh, activeCamera)
        const program = graph(index)
        if (program.error) throw Error(program.error)
        const shader = await module(program)
        const { layout, groups } = bind(program)
        const formats = [, 'float32', 'float32x2', 'float32x3', 'float32x4']
        const pipeline = device.createRenderPipeline({ layout,
          vertex: { module: shader, entryPoint: 'vertexMain', buffers: program.attributes.map(([name], i) => {
            const { itemSize } = vertex.get(name)
            return { arrayStride: itemSize * 4, attributes: [{ shaderLocation: i, offset: 0, format: formats[itemSize] }] }
          }) },
          fragment: { module: shader, entryPoint: 'fragmentMain', targets: [{ format: 'rgba32float' }] },
          primitive: { cullMode: side === THREE.DoubleSide ? 'none' : 'back', frontFace: side === THREE.BackSide ? 'cw' : 'ccw' } })
        const color = device.createTexture({ size: [SIZE, SIZE], format: 'rgba32float', usage: 0x10 | 1 })
        const actual = await read((encoder, buffer) => {
          const pass = encoder.beginRenderPass({ colorAttachments: [{ view: color.createView(), loadOp: 'clear', storeOp: 'store' }] })
          pass.setPipeline(pipeline)
          groups.forEach((group, i) => pass.setBindGroup(i, group))
          program.attributes.forEach(([name], i) => pass.setVertexBuffer(i, vertex.get(name).buffer))
          pass.setIndexBuffer(indexBuffer, 'uint16')
          pass.drawIndexed(geometry.index.count)
          pass.end()
          encoder.copyTextureToBuffer({ texture: color }, { buffer, bytesPerRow: SIZE * 16 }, [SIZE, SIZE])
        }, SIZE * SIZE * 16)
        check(name, actual, expected, 1)
      }
    } catch (error) { failures.push(`${name}: ${error.message}`) }
    for (const problem of problems.splice(0)) failures.push(`${name}: ${problem}`)
  }
  return { failures, lines }
}
