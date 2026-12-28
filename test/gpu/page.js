// The picture of test/gpu/app/main.blood, written by hand with the WebGPU API. Runs in the browser.
export async function handWritten({ shaders, time, cells }) {
  const device = await (await navigator.gpu.requestAdapter()).requestDevice()
  device.onuncapturederror = event => { throw event.error }
  document.body.style.margin = 0
  const canvas = document.body.appendChild(document.createElement('canvas'))
  canvas.style.display = 'block'
  const width = canvas.width = innerWidth, height = canvas.height = innerHeight
  const context = canvas.getContext('webgpu'), format = navigator.gpu.getPreferredCanvasFormat(), srgb = format + '-srgb'
  context.configure({ device, format, viewFormats: [srgb], alphaMode: 'premultiplied' })
  const B = GPUBufferUsage, T = GPUTextureUsage
  const buffer = (data, usage) => {
    const b = device.createBuffer({ size: data.byteLength, usage: usage | B.COPY_DST })
    device.queue.writeBuffer(b, 0, data)
    return b
  }
  const quad = buffer(new Float32Array([-1, -1, 0, 1, 1, -1, 1, 1, -1, 1, 0, 0, 1, 1, 1, 0]), B.VERTEX)
  const indices = buffer(new Uint16Array([0, 1, 2, 2, 1, 3]), B.INDEX)
  const aspect = buffer(new Float32Array([width / height, 0, 0, 0]), B.UNIFORM)
  const storage = buffer(new Uint32Array(cells), B.STORAGE)
  const places = new Float32Array(96)
  for (let i = 0; i < 24; i++)
    places.set([i % 6 * 0.3 - 0.75, Math.floor(i / 6) * 0.35 - 0.3, 0.9 - i * 0.03, time / 1000 + i * 0.2], i * 4)
  const instances = buffer(places, B.VERTEX)

  const checker = device.createTexture({ size: [8, 8], mipLevelCount: 2, format: 'rgba8unorm-srgb', usage: T.COPY_DST | T.TEXTURE_BINDING })
  for (let level = 0; level < 2; level++) {
    const size = 8 >> level, data = []
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.push((x + y) % 2 ? 30 : 250, x * 30, y * 30 + level * 90, 255)
    device.queue.writeTexture({ texture: checker, mipLevel: level }, new Uint8Array(data), { bytesPerRow: size * 4 }, [size, size])
  }
  const texels = device.createTexture({ size: [16, 4], format: 'rgba8unorm', usage: T.COPY_DST | T.TEXTURE_BINDING })
  device.queue.writeTexture({ texture: texels }, new Uint32Array(cells), { bytesPerRow: 64 }, [16, 4])
  const target = f => device.createTexture({ size: [width, height], sampleCount: 4, format: f, usage: T.RENDER_ATTACHMENT }).createView()
  const color = target(srgb), depth = target('depth24plus-stencil8')
  const sampler = device.createSampler({ addressModeU: 'repeat', addressModeV: 'mirror-repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' })

  const corner = { arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] }
  const pipeline = (code, buffers, target, rest) => {
    const module = device.createShaderModule({ code })
    return device.createRenderPipeline({ layout: 'auto', vertex: { module, buffers }, fragment: { module, targets: [target] }, ...rest })
  }
  const depthStencil = { format: 'depth24plus-stencil8', depthWriteEnabled: true, depthCompare: 'less-equal' }
  const multisample = { count: 4 }
  const quads = pipeline(shaders.QUADS, [
    { arrayStride: 16, attributes: [...corner.attributes, { shaderLocation: 1, offset: 8, format: 'float32x2' }] },
    { arrayStride: 16, stepMode: 'instance', attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x4' }] }
  ], { format: srgb, blend: {
    color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
  } }, { primitive: { cullMode: 'back' }, depthStencil, multisample })
  const squares = pipeline(shaders.CELLS, [], { format: srgb }, { depthStencil, multisample })
  const face = { compare: 'always', passOp: 'replace' }, rest = { compare: 'not-equal' }
  const mask = pipeline(shaders.FLAT, [corner], { format: srgb, writeMask: 0 },
    { depthStencil: { ...depthStencil, depthWriteEnabled: false, stencilFront: face, stencilBack: face }, multisample })
  const frame = pipeline(shaders.FLAT, [corner], { format: srgb, blend: {
    color: { srcFactor: 'constant', dstFactor: 'one-minus-constant' }, alpha: { srcFactor: 'one', dstFactor: 'zero' }
  } }, { depthStencil: { ...depthStencil, depthWriteEnabled: false, stencilFront: rest, stencilBack: rest }, multisample })
  const read = pipeline(shaders.TEXELS, [], { format })
  const group = (pipeline, ...resources) => device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0), entries: resources.map((resource, binding) => ({ binding, resource }))
  })

  const encoder = device.createCommandEncoder(), texture = context.getCurrentTexture()
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: color, resolveTarget: texture.createView({ format: srgb }), loadOp: 'clear', storeOp: 'discard', clearValue: [0.02, 0.03, 0.05, 1] }],
    depthStencilAttachment: {
      view: depth, depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1, stencilLoadOp: 'clear', stencilStoreOp: 'discard', stencilClearValue: 0
    }
  })
  pass.setVertexBuffer(0, quad)
  pass.setVertexBuffer(1, instances)
  pass.setIndexBuffer(indices, 'uint16')
  pass.setPipeline(quads)
  pass.setBindGroup(0, group(quads, { buffer: aspect }, checker.createView(), sampler))
  pass.drawIndexed(6, 24)
  pass.setPipeline(squares)
  pass.setBindGroup(0, group(squares, { buffer: storage }))
  pass.draw(384)
  pass.setViewport(900, 20, 300, 200, 0, 1)
  pass.setScissorRect(920, 0, 240, 720)
  pass.setPipeline(mask)
  pass.setStencilReference(1)
  pass.drawIndexed(6, 1, 0, 0, 1)
  pass.setPipeline(frame)
  pass.setBlendConstant([0.75, 0.75, 0.75, 1])
  pass.drawIndexed(6, 2)
  pass.end()
  const second = encoder.beginRenderPass({ colorAttachments: [{ view: texture.createView(), loadOp: 'load', storeOp: 'store' }] })
  second.setScissorRect(0, 0, 128, 32)
  second.setPipeline(read)
  second.setBindGroup(0, group(read, texels.createView()))
  second.draw(3)
  second.end()
  device.queue.submit([encoder.finish()])
  await device.queue.onSubmittedWorkDone()
}
