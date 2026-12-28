// Draws the lit frame commands (10 geometry, 11 buffer writes, 12 passes).
// Commands carry 64-bit addresses (low word then high word) into Wasm memory.

const usage = [GPUBufferUsage.UNIFORM, GPUBufferUsage.STORAGE, GPUBufferUsage.STORAGE, GPUBufferUsage.STORAGE, GPUBufferUsage.VERTEX]
  .map(u => u | GPUBufferUsage.COPY_DST)
const minimum = [196 * 4, 64, 32, 48, 4]
const shadowLayers = 4

// The canvas compositor expects alpha premultiplication after encoding.
function premultiplied(c, alpha) {
  const encoded = alpha * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)
  return encoded <= 0.04045 ? encoded / 12.92 : Math.pow((encoded + 0.055) / 1.055, 2.4)
}

export async function lit(device, context, format) {
  const srgb = format + '-srgb'
  const [code, dfg] = await Promise.all([
    fetch(new URL('./lit.wgsl', import.meta.url)).then(r => {
      if (!r.ok) throw Error('lit.wgsl ' + r.status)
      return r.text()
    }),
    fetch(new URL('./dfg.bin', import.meta.url)).then(r => {
      if (!r.ok) throw Error('dfg.bin ' + r.status)
      return r.arrayBuffer()
    })
  ])
  const module = device.createShaderModule({ code, label: 'lit' })
  const problems = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error')
  if (problems.length) throw Error(problems.map(m => m.lineNum + ' ' + m.message).join('\n'))

  const dfgTexture = device.createTexture({
    size: [16, 16], format: 'rg16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  })
  device.queue.writeTexture({ texture: dfgTexture }, dfg, { bytesPerRow: 16 * 4, rowsPerImage: 16 }, [16, 16])
  const dfgView = dfgTexture.createView()
  const dfgSampler = device.createSampler({
    addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'nearest'
  })
  const shadowSampler = device.createSampler({
    addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'nearest',
    compare: 'less-equal'
  })

  const visible = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const shadowLayout0 = device.createBindGroupLayout({ entries: [
    { binding: 6, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
  ] })
  const layout0 = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: visible, buffer: { type: 'uniform' } },
    { binding: 1, visibility: visible, buffer: { type: 'read-only-storage' } },
    { binding: 2, visibility: visible, texture: { sampleType: 'float', viewDimension: '2d' } },
    { binding: 3, visibility: visible, sampler: { type: 'filtering' } },
    { binding: 4, visibility: visible, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
    { binding: 5, visibility: visible, sampler: { type: 'comparison' } },
    { binding: 6, visibility: visible, buffer: { type: 'read-only-storage' } }
  ] })
  const layout1 = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: visible, buffer: { type: 'read-only-storage' } }
  ] })
  const layout2 = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }
  ] })
  const mainLayout = device.createPipelineLayout({ bindGroupLayouts: [layout0, layout1] })
  const shadowLayout = device.createPipelineLayout({ bindGroupLayouts: [shadowLayout0, layout1, layout2] })

  const instanceBuffer = {
    arrayStride: 4, stepMode: 'instance',
    attributes: [{ shaderLocation: 4, offset: 0, format: 'uint32' }]
  }
  const staticBuffers = [
    { arrayStride: 24, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' }
    ] },
    instanceBuffer
  ]
  const skinnedBuffers = [
    { arrayStride: 44, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'uint8x4' },
      { shaderLocation: 3, offset: 28, format: 'float32x4' }
    ] },
    instanceBuffer
  ]

  function pipeline(kind, samples, reversed = false) {
    const shadow = kind.startsWith('shadow')
    const skinned = kind.endsWith('skinned')
    return device.createRenderPipelineAsync({
      label: kind + ' ' + samples,
      layout: shadow ? shadowLayout : mainLayout,
      vertex: {
        module,
        entryPoint: shadow
          ? (skinned ? 'shadow_vertex_skinned_main' : 'shadow_vertex_main')
          : (skinned ? 'vertex_skinned_main' : 'vertex_main'),
        buffers: skinned ? skinnedBuffers : staticBuffers
      },
      fragment: shadow ? undefined : {
        module, entryPoint: 'fragment_main', targets: [{ format: srgb }]
      },
      primitive: {
        frontFace: 'ccw',
        cullMode: shadow ? 'front' : 'back'
      },
      depthStencil: {
        format: shadow ? 'depth32float' : 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: shadow ? 'less-equal' : (reversed ? 'greater-equal' : 'less-equal')
      },
      multisample: { count: shadow ? 1 : samples }
    })
  }

  const planned = []
  for (const reversed of [false, true])
    for (const samples of [4, 1])
      for (const kind of ['main', 'skinned'])
        planned.push(pipeline(kind, samples, reversed))
  for (const kind of ['shadow', 'shadow_skinned'])
    planned.push(pipeline(kind, 4))
  const created = await Promise.all(planned)
  const shadowPipelines = { static: created[8], skinned: created[9] }
  const mainPipelines = {
    '4:0': { static: created[0], skinned: created[1] },
    '1:0': { static: created[2], skinned: created[3] },
    '4:1': { static: created[4], skinned: created[5] },
    '1:1': { static: created[6], skinned: created[7] }
  }

  function mainPipelinesFor(samples, reversed) {
    const key = samples + ':' + (reversed ? 1 : 0)
    if (!mainPipelines[key]) {
      // Covers rare sample counts after startup. Shader errors were already reported above.
      const depthCompare = reversed ? 'greater-equal' : 'less-equal'
      mainPipelines[key] = {
        static: device.createRenderPipeline({
          label: 'main ' + samples + (reversed ? ' reversed' : ''), layout: mainLayout,
          vertex: { module, entryPoint: 'vertex_main', buffers: staticBuffers },
          fragment: { module, entryPoint: 'fragment_main', targets: [{ format: srgb }] },
          primitive: { frontFace: 'ccw', cullMode: 'back' },
          depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare },
          multisample: { count: samples }
        }),
        skinned: device.createRenderPipeline({
          label: 'skinned ' + samples + (reversed ? ' reversed' : ''), layout: mainLayout,
          vertex: { module, entryPoint: 'vertex_skinned_main', buffers: skinnedBuffers },
          fragment: { module, entryPoint: 'fragment_main', targets: [{ format: srgb }] },
          primitive: { frontFace: 'ccw', cullMode: 'back' },
          depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare },
          multisample: { count: samples }
        })
      }
    }
    return mainPipelines[key]
  }

  const geometries = new Map()
  const buffers = [null, null, null, null, null]
  let frameAddress = 0
  let group0, shadowGroup0, group1, group0Dirty = true, group1Dirty = true
  let shadowTexture, shadowView, shadowLayerViews = [], shadowSize = 0, shadowCount = 0
  let targets, msaaView, depthView
  let targetSize = [0, 0], targetSamples = 0

  const shadowClipBuffers = []
  const shadowClipGroups = []
  for (let i = 0; i < shadowLayers; i++) {
    const buffer = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    shadowClipBuffers.push(buffer)
    shadowClipGroups.push(device.createBindGroup({
      layout: layout2, entries: [{ binding: 0, resource: { buffer } }]
    }))
  }

  function ensureGroup0() {
    if (!group0Dirty && group0) return
    if (!buffers[0] || !buffers[2] || !buffers[3] || !shadowView) throw Error('Missing lit buffer')
    group0 = device.createBindGroup({ layout: layout0, entries: [
      { binding: 0, resource: { buffer: buffers[0].buffer } },
      { binding: 1, resource: { buffer: buffers[2].buffer } },
      { binding: 2, resource: dfgView },
      { binding: 3, resource: dfgSampler },
      { binding: 4, resource: shadowView },
      { binding: 5, resource: shadowSampler },
      { binding: 6, resource: { buffer: buffers[3].buffer } }
    ] })
    shadowGroup0 = device.createBindGroup({
      layout: shadowLayout0, entries: [{ binding: 6, resource: { buffer: buffers[3].buffer } }]
    })
    group0Dirty = false
  }

  function ensureGroup1() {
    if (!group1Dirty && group1) return
    if (!buffers[1]) throw Error('Missing objects buffer')
    group1 = device.createBindGroup({
      layout: layout1, entries: [{ binding: 0, resource: { buffer: buffers[1].buffer } }]
    })
    group1Dirty = false
  }

  function ensureShadow(size, count) {
    size = Math.max(1, size)
    const layers = Math.max(1, Math.min(count || 1, shadowLayers))
    if (shadowTexture && shadowSize === size && shadowCount === layers) return
    shadowTexture?.destroy()
    shadowTexture = device.createTexture({
      size: [size, size, layers], format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    })
    shadowView = shadowTexture.createView({ dimension: '2d-array' })
    shadowLayerViews = []
    for (let i = 0; i < layers; i++)
      shadowLayerViews.push(shadowTexture.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }))
    shadowSize = size
    shadowCount = layers
    group0Dirty = true
  }

  function ensureTargets(width, height, samples) {
    if (targets && targetSize[0] === width && targetSize[1] === height && targetSamples === samples) return
    targets?.msaa?.destroy()
    targets?.depth?.destroy()
    const msaa = samples > 1 ? device.createTexture({
      size: [width, height], format: srgb, sampleCount: samples,
      usage: GPUTextureUsage.RENDER_ATTACHMENT
    }) : null
    const depth = device.createTexture({
      size: [width, height], format: 'depth24plus', sampleCount: samples,
      usage: GPUTextureUsage.RENDER_ATTACHMENT
    })
    msaaView = msaa?.createView() || null
    depthView = depth.createView()
    targets = { msaa, depth }
    targetSize = [width, height]
    targetSamples = samples
  }

  function draw(words, floats, at, end, memory) {
    while (at < end) {
      const command = words[at]
      if (command === 10) {
        const id = words[at + 1]
        const vertexAddress = words[at + 2] + words[at + 3] * 2 ** 32
        const vertexBytes = words[at + 4]
        const indexAddress = words[at + 5] + words[at + 6] * 2 ** 32
        const indexCount = words[at + 7]
        const skinned = words[at + 8] !== 0
        geometries.get(id)?.vertices.destroy()
        geometries.get(id)?.indices.destroy()
        const vertices = device.createBuffer({
          size: vertexBytes, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
        })
        const indices = device.createBuffer({
          size: indexCount * 4, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST
        })
        if (vertexBytes) device.queue.writeBuffer(vertices, 0, memory, vertexAddress, vertexBytes)
        if (indexCount) device.queue.writeBuffer(indices, 0, memory, indexAddress, indexCount * 4)
        geometries.set(id, { vertices, indices, count: indexCount, skinned })
        at += 9
        continue
      }
      if (command === 11) {
        const which = words[at + 1]
        const address = words[at + 2] + words[at + 3] * 2 ** 32
        const bytes = words[at + 4]
        const offset = words[at + 5]
        const capacity = words[at + 6]
        if (which > 4) throw Error('Invalid lit buffer')
        if (which === 0) frameAddress = address
        if (!buffers[which] || buffers[which].capacity !== capacity) {
          buffers[which]?.buffer.destroy()
          const size = Math.max(capacity, minimum[which])
          buffers[which] = {
            buffer: device.createBuffer({ size, usage: usage[which] }),
            capacity
          }
          if (which === 0 || which === 2 || which === 3) group0Dirty = true
          if (which === 1) group1Dirty = true
        }
        if (bytes) device.queue.writeBuffer(buffers[which].buffer, offset, memory, address, bytes)
        at += 7
        continue
      }
      if (command === 12) {
        const samples = words[at + 1]
        const size = words[at + 2]
        const cascades = words[at + 3]
        const reversed = words[at + 8] !== 0
        const alpha = floats[at + 7]
        const clear = {
          r: alpha === 1 ? floats[at + 4] : premultiplied(floats[at + 4], alpha),
          g: alpha === 1 ? floats[at + 5] : premultiplied(floats[at + 5], alpha),
          b: alpha === 1 ? floats[at + 6] : premultiplied(floats[at + 6], alpha),
          a: alpha
        }
        at += 9
        ensureShadow(size, cascades)
        const canvas = context.canvas
        const width = canvas.width, height = canvas.height
        const visibleTarget = width && height
        if (visibleTarget) ensureTargets(width, height, samples)
        ensureGroup0()
        ensureGroup1()
        if (visibleTarget) {
          for (let i = 0; i < cascades && i < shadowLayers; i++)
            device.queue.writeBuffer(shadowClipBuffers[i], 0, memory, frameAddress + (132 + i * 16) * 4, 64)
        }
        let encoder = cascades > 0 && visibleTarget ? device.createCommandEncoder() : null
        const pipelines = mainPipelinesFor(samples, reversed)
        const instanceBuffer = buffers[4]?.buffer
        for (let passIndex = 0; passIndex < cascades; passIndex++) {
          const count = words[at++]
          if (!visibleTarget || passIndex >= shadowLayers) {
            at += count * 3
            continue
          }
          const pass = encoder.beginRenderPass({
            colorAttachments: [],
            depthStencilAttachment: {
              view: shadowLayerViews[passIndex],
              depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store'
            }
          })
          pass.setBindGroup(0, shadowGroup0)
          pass.setBindGroup(1, group1)
          pass.setBindGroup(2, shadowClipGroups[passIndex])
          let active
          for (let i = 0; i < count; i++, at += 3) {
            const geometry = geometries.get(words[at])
            if (!geometry) throw Error('Unknown geometry ' + words[at])
            const p = geometry.skinned ? shadowPipelines.skinned : shadowPipelines.static
            if (p !== active) { pass.setPipeline(p); active = p }
            pass.setVertexBuffer(0, geometry.vertices)
            if (instanceBuffer) pass.setVertexBuffer(1, instanceBuffer)
            pass.setIndexBuffer(geometry.indices, 'uint32')
            pass.drawIndexed(geometry.count, words[at + 1], 0, 0, words[at + 2])
          }
          pass.end()
        }
        if (encoder) { device.queue.submit([encoder.finish()]); encoder = null }
        const drawCount = words[at++]
        if (!visibleTarget) {
          at += drawCount * 3
          continue
        }
        encoder = device.createCommandEncoder()
        const texture = context.getCurrentTexture()
        const canvasView = texture.createView({ format: srgb })
        const pass = encoder.beginRenderPass({
          colorAttachments: [{
            view: samples > 1 ? msaaView : canvasView,
            resolveTarget: samples > 1 ? canvasView : undefined,
            loadOp: 'clear', storeOp: samples > 1 ? 'discard' : 'store', clearValue: clear
          }],
          depthStencilAttachment: {
            view: depthView, depthClearValue: reversed ? 0 : 1, depthLoadOp: 'clear', depthStoreOp: 'discard'
          }
        })
        pass.setBindGroup(0, group0)
        pass.setBindGroup(1, group1)
        let active
        for (let i = 0; i < drawCount; i++, at += 3) {
          const geometry = geometries.get(words[at])
          if (!geometry) throw Error('Unknown geometry ' + words[at])
          const p = geometry.skinned ? pipelines.skinned : pipelines.static
          if (p !== active) { pass.setPipeline(p); active = p }
          pass.setVertexBuffer(0, geometry.vertices)
          if (instanceBuffer) pass.setVertexBuffer(1, instanceBuffer)
          pass.setIndexBuffer(geometry.indices, 'uint32')
          pass.drawIndexed(geometry.count, words[at + 1], 0, 0, words[at + 2])
        }
        pass.end()
        device.queue.submit([encoder.finish()])
        continue
      }
      throw Error('Invalid lit command')
    }
    return at
  }

  draw.dispose = () => {
    for (const geometry of geometries.values()) {
      geometry.vertices.destroy()
      geometry.indices.destroy()
    }
    geometries.clear()
    for (const item of buffers) item?.buffer.destroy()
    for (let i = 0; i < buffers.length; i++) buffers[i] = null
    shadowTexture?.destroy()
    shadowTexture = null
    for (const buffer of shadowClipBuffers) buffer.destroy()
    targets?.msaa?.destroy()
    targets?.depth?.destroy()
    targets = null
    dfgTexture.destroy()
  }
  return draw
}
