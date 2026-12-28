// Files and images for the next frame input. This module owns input kinds 32 to 35, see src/gpu/stream.blood
// and src/loaders/image.blood for the request block that comes with command 65.
// An image is delivered in chunks so that a large picture never becomes one huge record:
//   32 [ticket, width, height, total bytes, offset, ...bytes]   34 [ticket, total bytes, offset, ...bytes]
//   33 [ticket, text length, ...text]                           35 [ticket, text length, ...text]
const CHUNK = 4096

export function assets(push, memory, device) {
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const premultiplyNames = ['none', 'premultiply', 'default']
  // The requests that wait for bytes, by ticket.
  const running = new Map()

  function fail(kind, ticket, message) {
    const bytes = encoder.encode(message).slice(0, 1000)
    const record = new Uint32Array(2 + Math.ceil(bytes.length / 4))
    record[0] = ticket
    record[1] = bytes.length
    new Uint8Array(record.buffer, 8).set(bytes)
    push(kind, record)
  }
  function pack(bytes, from, count) {
    const words = new Uint32Array(Math.ceil(count / 4))
    for (let i = 0; i < count; i++) words[i >> 2] |= bytes[from + i] << ((i & 3) << 3)
    return words
  }
  // Splits payload bytes into records. header(ticket, offset, count) names the fields before the bytes.
  function send(kind, ticket, bytes, header) {
    if (bytes.length === 0) {
      push(kind, new Uint32Array(header(0, 0)))
      return
    }
    for (let offset = 0; offset < bytes.length; offset += CHUNK) {
      const count = Math.min(CHUNK, bytes.length - offset)
      const fields = header(offset, count)
      const payload = new Uint32Array(fields.length + Math.ceil(count / 4))
      payload.set(fields)
      payload.set(pack(bytes, offset, count), fields.length)
      push(kind, payload)
    }
  }
  function premultiply(bytes) {
    for (let i = 0; i < bytes.length; i += 4) {
      const a = bytes[i + 3]
      if (a === 255) continue
      bytes[i] = Math.round(bytes[i] * a / 255)
      bytes[i + 1] = Math.round(bytes[i + 1] * a / 255)
      bytes[i + 2] = Math.round(bytes[i + 2] * a / 255)
    }
  }
  async function decodeStraight(bitmap) {
    const width = bitmap.width, height = bitmap.height
    if (!device) throw Error('Missing WebGPU device for image decode')
    const texture = device.createTexture({
      size: [width, height], format: 'rgba8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT
    })
    device.queue.copyExternalImageToTexture(
      { source: bitmap },
      { texture, premultipliedAlpha: false },
      [width, height]
    )
    bitmap.close()
    const bytesPerRow = Math.ceil(width * 4 / 256) * 256
    const buffer = device.createBuffer({
      size: bytesPerRow * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    })
    const encoder = device.createCommandEncoder()
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow, rowsPerImage: height }, [width, height])
    device.queue.submit([encoder.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const mapped = new Uint8Array(buffer.getMappedRange())
    const pixels = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) pixels.set(mapped.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4)
    buffer.unmap()
    buffer.destroy()
    texture.destroy()
    return { width, height, bytes: pixels }
  }
  // options: the fetch options of the loader, see src/loaders/image.blood.
  function get(ticket, url, options) {
    const controller = new AbortController()
    running.set(ticket, controller)
    return fetch('./assets/' + url, { ...options && JSON.parse(options), signal: controller.signal })
  }
  // file: the bytes of the picture, or nothing when the url has it. r188 applies the color profile of a picture inside a file.
  async function image(ticket, premultiplyCode, orientation, url, options, file) {
    try {
      const response = file ? new Response(file) : await get(ticket, url, options)
      if (!response.ok) throw Error(`${response.status} ${response.statusText}`)
      const blob = await response.blob()
      const bitmap = await createImageBitmap(blob, {
        premultiplyAlpha: 'none', colorSpaceConversion: file ? 'default' : 'none',
        imageOrientation: orientation === 1 ? 'flipY' : 'from-image'
      })
      const { width, height, bytes } = await decodeStraight(bitmap)
      if (premultiplyNames[premultiplyCode] === 'premultiply') premultiply(bytes)
      send(32, ticket, bytes, (offset, count) => [ticket, width, height, bytes.length, offset])
    } catch (error) {
      fail(33, ticket, error?.message ?? String(error))
    } finally { running.delete(ticket) }
  }
  async function file(ticket, url, options) {
    try {
      const response = await get(ticket, url, options)
      if (!response.ok) throw Error(`${response.status} ${response.statusText}`)
      const bytes = new Uint8Array(await response.arrayBuffer())
      send(34, ticket, bytes, (offset, count) => [ticket, bytes.length, offset])
    } catch (error) {
      fail(35, ticket, error?.message ?? String(error))
    } finally { running.delete(ticket) }
  }
  return {
    // Reads the request block of command 65 out of Wasm memory and starts each request.
    request(address, words) {
      if (!memory || words === 0) return
      const view = new Uint32Array(memory.buffer, address, words)
      let at = 0
      while (at + 6 <= words) {
        const kind = view[at], ticket = view[at + 1], premultiplyCode = view[at + 2], orientation = view[at + 3]
        const length = view[at + 4], rest = view[at + 5]
        at += 6
        if (at + length + rest > words) break
        const bytes = Uint8Array.from(view.subarray(at, at + length)), url = kind === 4 ? '' : decoder.decode(bytes)
        const options = decoder.decode(Uint8Array.from(view.subarray(at + length, at + length + rest)))
        at += length + rest
        if (kind === 1) image(ticket, premultiplyCode, orientation, url, options)
        else if (kind === 2) file(ticket, url, options)
        else if (kind === 4) image(ticket, premultiplyCode, orientation, url, options, bytes)
        else if (kind === 3) running.get(ticket)?.abort()
      }
    }
  }
}
