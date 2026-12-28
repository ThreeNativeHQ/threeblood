// Replays the command words documented in src/render/renderer.blood. Command 5 evicts a geometry upload.
import { lit } from './lit.js'
const stride = 80

// The canvas compositor expects alpha premultiplication after encoding.
function premultiplied(c, alpha) {
  const encoded = alpha*(c <= 0.0031308 ? c*12.92 : 1.055*Math.pow(c,1/2.4)-0.055)
  return encoded <= 0.04045 ? encoded/12.92 : Math.pow((encoded+0.055)/1.055,2.4)
}

export async function replay(device, canvas) {
  const context = canvas.getContext('webgpu')
  const format = navigator.gpu.getPreferredCanvasFormat()
  // Use the hardware sRGB view so overlapping fragments blend in linear space.
  const srgb = format + '-srgb'
  context.configure({ device, format, viewFormats: [srgb], alphaMode: 'premultiplied' })
  const module = device.createShaderModule({ code: `
    struct Draw { clip: mat4x4f, color: vec4f }
    @group(0) @binding(0) var<storage, read> draws: array<Draw>;
    struct Out { @builtin(position) position: vec4f, @location(0) @interpolate(flat) color: vec4f }
    @vertex fn vertex(@location(0) position: vec3f, @builtin(instance_index) i: u32) -> Out {
      return Out(draws[i].clip * vec4f(position, 1), draws[i].color);
    }
    struct Batch { draw: Draw, matrices: array<mat4x4f> }
    @group(0) @binding(1) var<storage, read> batch: Batch;
    @vertex fn instanced(@location(0) position: vec3f, @builtin(instance_index) i: u32) -> Out {
      return Out(batch.draw.clip * (batch.matrices[i] * vec4f(position, 1)), batch.draw.color);
    }
    @fragment fn fragment(in: Out) -> @location(0) vec4f {
      return in.color;
    }
  ` })
  const layouts = [0,1].map(binding=>device.createBindGroupLayout({entries:[
    {binding, visibility: GPUShaderStage.VERTEX, buffer: {type:'read-only-storage'}}
  ]}))
  const blend = {
    color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
  }
  // Canvas encoding, alpha blending and instancing are independent pipeline choices.
  async function pipelines(target) {
    return Promise.all(layouts.map((layout,i)=>{
      const common = {
        layout: device.createPipelineLayout({bindGroupLayouts:[layout]}),
        vertex: { module, entryPoint: i ? 'instanced' : 'vertex',
          buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' }
      }
      return Promise.all([undefined,blend].map(mode=>device.createRenderPipelineAsync({
        ...common, fragment: {module, targets:[{format:target,blend:mode}]}
      })))
    }))
  }
  const [encoded,linear] = await Promise.all([pipelines(srgb),pipelines(format)])
  const geometries = new Map(), batches = new Map()
  let depth, draws, group, litDraw, litReady

  function drawLit(words, floats, end) {
    const next = draw => {
      if (draw(words, floats, 7, end, words.buffer) !== end) throw Error('Invalid lit frame')
    }
    if (litDraw) { next(litDraw); return }
    litReady ??= lit(device, context, format).then(draw => { litDraw = draw })
    return litReady.then(() => next(litDraw))
  }

  // One storage buffer holds every pass of a frame. Each pass draws from its own first instance.
  function reserve(bytes) {
    if (draws?.size >= bytes) return
    draws?.destroy()
    draws = device.createBuffer({ size: Math.max(bytes, 64 * stride), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
    group = device.createBindGroup({ layout: layouts[0], entries: [{ binding: 0, resource: { buffer: draws } }] })
  }

  function upload(words, at, count, usage) {
    const buffer = device.createBuffer({ size: count * 4, usage: usage | GPUBufferUsage.COPY_DST })
    device.queue.writeBuffer(buffer, 0, words, at, count)
    return buffer
  }

  function draw(words, floats, count) {
    if (!count) throw Error('Frame exceeds the command buffer')
    const end = words[6]
    if (words[0] !== 3 || words[1] !== count || count > words.length || end < 7 || end > count) throw Error('Invalid frame')
    const [, , width, height, cssWidth, cssHeight] = words
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      canvas.style.width = cssWidth + 'px'
      canvas.style.height = cssHeight + 'px'
    }
    if (words[7] >= 10) return drawLit(words, floats, end)
    // A zero-size canvas has no texture, but its uploads must still land.
    const visible = width && height
    if (visible && (depth?.width !== width || depth?.height !== height)) {
      depth?.destroy()
      depth = device.createTexture({ size: [width, height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT })
    }

    // Size the buffer before the first write, because a resize drops its contents.
    let total = 0, matrix = end
    for (let at = 7; at < end;) {
      if (words[at] === 1) at += 4 + words[at + 2] + words[at + 3]
      else if (words[at] === 2 || words[at] === 4) { total += words[at + 1]; at += 6 + words[at + 1] * 23 }
      else if (words[at] === 3) { matrix += words[at + 2]; at += 3 }
      else if (words[at] === 5) at += 2
      else throw Error('Invalid command')
      if (!Number.isInteger(at) || at > end) throw Error('Invalid command')
    }
    if (matrix !== count) throw Error('Invalid instance data')
    matrix = end
    reserve(total * stride)

    let encoder = device.createCommandEncoder()
    const texture = visible && context.getCurrentTexture()
    const evicted = []
    let first = 0
    for (let at = 7; at < end;) {
      if (words[at] === 1) {
        const vertices = words[at + 2], indices = words[at + 3]
        geometries.set(words[at + 1], {
          vertices: upload(words, at + 4, vertices, GPUBufferUsage.VERTEX),
          indices: upload(words, at + 4 + vertices, indices, GPUBufferUsage.INDEX), count: indices
        })
        at += 4 + vertices + indices
        continue
      }
      if (words[at] === 5) {
        const id = words[at + 1], old = geometries.get(id)
        if (old) {
          geometries.delete(id)
          evicted.push(old)
        }
        at += 2
        continue
      }
      if (words[at] === 3) {
        const id = words[at + 1], length = words[at + 2]
        let batch = batches.get(id)
        if (length % 16) throw Error('Incomplete instance matrix')
        if (!batch || batch.capacity !== length / 16) {
          batch?.buffer.destroy()
          const buffer = device.createBuffer({ size: stride + Math.max(16, length) * 4,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
          const group = device.createBindGroup({ layout: layouts[1],
            entries: [{ binding: 1, resource: { buffer } }] })
          batch = { buffer, group, capacity: length / 16 }
          batches.set(id, batch)
        }
        if (length) device.queue.writeBuffer(batch.buffer, stride, words, matrix, length)
        matrix += length
        at += 3
        continue
      }
      const isLinear = words[at] === 4
      const size = words[at + 1], ids = at + 6, data = ids + size * 3, a = floats[at + 5], clear = [...floats.subarray(at + 2, at + 5)]
      at = data + size * 20
      if (!visible) continue
      let regular = false, usesBatch = false
      for (let i = 0; i < size; i++) {
        const id = words[ids + i * 3 + 1]
        if (!id) { regular = true; continue }
        usesBatch = true
        const batch = batches.get(id)
        if (!batch || words[ids + i * 3 + 2] > batch.capacity) throw Error('Invalid instance range')
        device.queue.writeBuffer(batch.buffer, 0, words, data + i * 20, 20)
      }
      if (regular) device.queue.writeBuffer(draws, first * stride, words, data, size * 20)
      const variants = isLinear ? linear : encoded
      const view = texture.createView({format: isLinear ? format : srgb})
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store',
          clearValue: [...clear.map(c => isLinear || a===1 ? c*a : premultiplied(c,a)), a] }],
        depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 }
      })
      let active, previous
      for (let i = 0; i < size; i++) {
        const atDraw = ids + i * 3
        const geometry = geometries.get(words[atDraw])
        const batch = batches.get(words[atDraw + 1])
        const binding = batch ? batch.group : group
        const pipeline = variants[batch ? 1 : 0][floats[data+i*20+19] < 1 ? 1 : 0]
        if (pipeline !== previous) {
          pass.setPipeline(pipeline)
          previous = pipeline
        }
        if (active !== binding) {
          pass.setBindGroup(0, binding)
          active = binding
        }
        pass.setVertexBuffer(0, geometry.vertices)
        pass.setIndexBuffer(geometry.indices, 'uint32')
        pass.drawIndexed(geometry.count, words[atDraw + 2], 0, 0, batch ? 0 : first + i)
      }
      pass.end()
      first += size
      // Submit before a later pass can overwrite the same batch matrices or camera.
      if (usesBatch && at < end) {
        device.queue.submit([encoder.finish()])
        encoder = device.createCommandEncoder()
      }
    }
    device.queue.submit([encoder.finish()])
    for (const old of evicted) {
      old.vertices.destroy()
      old.indices.destroy()
    }
  }

  draw.dispose = () => {
    for (const {vertices, indices} of geometries.values()) {
      vertices.destroy()
      indices.destroy()
    }
    geometries.clear()
    for (const {buffer} of batches.values()) buffer.destroy()
    batches.clear()
    depth?.destroy()
    draws?.destroy()
    litDraw?.dispose()
    context.unconfigure()
  }
  return draw
}
