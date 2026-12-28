// The DFG lookup texture and sampler of r188, shared by the lit host and the command executor.
export async function dfg(device) {
  const bytes = await fetch(new URL('./dfg.bin', import.meta.url)).then(r => {
    if (!r.ok) throw Error('dfg.bin ' + r.status)
    return r.arrayBuffer()
  })
  const texture = device.createTexture({
    size: [16, 16], format: 'rg16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  })
  device.queue.writeTexture({ texture }, bytes, { bytesPerRow: 16 * 4, rowsPerImage: 16 }, [16, 16])
  const view = texture.createView()
  const sampler = device.createSampler({
    addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'nearest'
  })
  return { texture, view, sampler }
}
