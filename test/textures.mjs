import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'
import { difference } from './reference/capture.mjs'

// One case: the texture and its state. The Blood app (test/textures/app) draws the same case from
// test/textures.mjs's table; keep the two sides in step.
//   source: png | pngNoColor | pngFlip | jpg | webp | data | dataMip | canvas | cube | d3d | array
//   state: wrapS, wrapT, mag, min, repeat, offset, rotation, center, anisotropy
//   kind: 2d (default) | cube | d3d | array, with info = the constant the shader passes (cube z, 3d w, array layer)
export const cases = [
  { source: 'png', colorSpace: 'srgb' },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [2.5, 1.5], offset: [0.25, 0.1] } },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'mirror', wrapT: 'mirror', repeat: [2, 2] } },
  { source: 'png', colorSpace: 'srgb', state: { repeat: [1.5, 1.5], offset: [-0.25, -0.25] } },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', mag: 'nearest', min: 'nearest', repeat: [2, 2] } },
  { source: 'png', colorSpace: 'srgb', state: { min: 'nearest', repeat: [3, 3] } },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', min: 'nearest-mipmap-linear', repeat: [3, 3] } },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', min: 'linear-mipmap-nearest', repeat: [3, 3] } },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [4, 4] } },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [1.5, 1.5], rotation: 0.6, center: [0.5, 0.5] } },
  { source: 'pngFlip', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [2, 2] } },
  { source: 'pngNoColor', colorSpace: 'none', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [2, 2] } },
  { source: 'jpg', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [2, 2] } },
  { source: 'webp', colorSpace: 'srgb', state: { offset: [0.3, 0.2], repeat: [1.5, 1.5] } },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [8, 1], anisotropy: 4 } },
  { source: 'png', colorSpace: 'srgb', state: { repeat: [2, 2], offset: [0.1, 0.2], rotation: 1.1, center: [0.25, 0.75] } },
  { source: 'data', colorSpace: 'srgb', state: { mag: 'nearest', min: 'nearest' } },
  { source: 'dataMip', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [3, 3] } },
  { source: 'canvas', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', mag: 'linear', min: 'linear', repeat: [2, 2] } },
  { source: 'cube', colorSpace: 'srgb', kind: 'cube', info: 0.7, state: { mag: 'linear', min: 'linear' } },
  { source: 'd3d', kind: 'd3d', info: 0.375, state: { mag: 'nearest', min: 'nearest' } },
  { source: 'd3d', kind: 'd3d', info: 1.375, state: { mag: 'linear', min: 'linear' } },
  { source: 'array', kind: 'array', info: 1, state: { mag: 'nearest', min: 'nearest' } },
  { source: 'array', kind: 'array', info: 0, state: { mag: 'linear', min: 'linear' } },
  { source: 'cube', colorSpace: 'srgb', kind: 'cube', info: 0, state: {} },
  { source: 'png', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', min: 'nearest-mipmap-nearest', repeat: [3, 3] } },
  { source: 'dataMips', colorSpace: 'srgb', state: { wrapS: 'repeat', wrapT: 'repeat', repeat: [3, 3] } },
  { source: 'translucent', colorSpace: 'srgb', hostOnly: true },
  { source: 'cubeMips', colorSpace: 'srgb', kind: 'cube', info: 0.05, state: { mag: 'linear' } },
  // Two texels for each pixel: with two nearest filters r188 still reads level 0.
  { source: 'cubeMips', colorSpace: 'srgb', kind: 'cube', info: 0.5, state: { mag: 'nearest', min: 'nearest' } },
  { source: 'levels', sides: [256, 128, 64], seed: 1, flipY: true, colorSpace: 'srgb', state: { mag: 'linear' } },
  { source: 'levels', sides: [4, 2], seed: 2, data: true, flipY: true, colorSpace: 'srgb', state: { mag: 'nearest', min: 'nearest' } },
  { source: 'levels', sides: [4], seed: 2, data: true, flipY: true, colorSpace: 'srgb', state: { mag: 'nearest', min: 'nearest' } },
  { source: 'levels', sides: [256, 128], seed: 3, glass: true, flipY: true, colorSpace: 'srgb', state: { mag: 'linear' } },
  { source: 'glassCube', colorSpace: 'srgb', kind: 'cube', info: 0.2, state: { mag: 'nearest', min: 'nearest' } },
  { source: 'integer', channels: 1, kind: 'uint', state: { mag: 'nearest', min: 'nearest' } },
  { source: 'integer', channels: 2, kind: 'uint', state: { mag: 'nearest', min: 'nearest' } },
  { source: 'layers', colorSpace: 'srgb', kind: 'array', info: 0, state: { mag: 'linear', min: 'linear-mipmap-linear' } },
  { source: 'layers', colorSpace: 'srgb', kind: 'array', info: 1, state: { mag: 'linear', min: 'linear-mipmap-linear' } },
  { source: 'waiting', colorSpace: 'srgb', state: { mag: 'nearest', min: 'nearest' } },
  { source: 'waiting', later: true, colorSpace: 'srgb', state: { mag: 'nearest', min: 'nearest' } },
  { source: 'copied', colorSpace: 'srgb', state: { mag: 'linear', min: 'linear-mipmap-linear' } },
  // A disposed texture keeps its image and its levels: drawn again as it is, and after needsUpdate.
  { source: 'levels', sides: [256, 128, 64], seed: 11, disposed: true, colorSpace: 'srgb', state: { mag: 'linear' } },
  { source: 'levels', sides: [256, 128, 64], seed: 12, disposed: true, again: true, colorSpace: 'srgb', state: { mag: 'linear' } },
  // A depth pass into a depth texture, then a comparison with it, and its plain values.
  { source: 'slope', kind: 'compare', state: { mag: 'linear' } },
  { source: 'slope', kind: 'compare', stencil: true, state: { mag: 'linear' } },
  { source: 'slope', kind: 'depth', state: { mag: 'linear' } },
  { source: 'levels', sides: [4], seed: 2, data: true, internalFormat: 'rgba8unorm-srgb', state: { mag: 'linear' } },
]

const size = { width: 128, height: 128 }

function build(folder) {
  mkdirSync(folder, { recursive: true })
  execFileSync(resolve('tools/web/build'), [resolve('test/textures/app')], { cwd: folder, stdio: 'inherit' })
}

// hooks the app page: captures the frame callback and counts the bytes written to textures.
function hook(page) {
  return page.addInitScript(() => {
    window.stats = { textureBytes: 0, bufferBytes: 0, createdTextures: 0 }
    const raf = window.requestAnimationFrame
    window.requestAnimationFrame = callback => {
      if (callback.name === 'tick') { window.tick = callback; return 1 }
      return raf.call(window, callback)
    }
    const instantiate = WebAssembly.instantiate
    WebAssembly.instantiate = async (module, ...rest) => {
      const instance = await instantiate(module, ...rest)
      window.wasm = instance.exports
      return instance
    }
    const request = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (...args) { return window.device = await request.apply(this, args) }
    const writeTexture = GPUQueue.prototype.writeTexture
    GPUQueue.prototype.writeTexture = function (destination, data, ...rest) {
      window.stats.textureBytes += data.byteLength
      return writeTexture.call(this, destination, data, ...rest)
    }
    const writeBuffer = GPUQueue.prototype.writeBuffer
    GPUQueue.prototype.writeBuffer = function (destination, offset, data, ...rest) {
      window.stats.bufferBytes += data.byteLength
      return writeBuffer.call(this, destination, offset, data, ...rest)
    }
    const createTexture = GPUDevice.prototype.createTexture
    GPUDevice.prototype.createTexture = function (...args) { window.stats.createdTextures++; return createTexture.apply(this, args) }
  })
}

async function openApp(page) {
  await page.setViewportSize(size)
  await page.waitForFunction(() => !!window.tick || document.querySelector('p').textContent, null, { polling: 50, timeout: 10000 })
  assert.equal(await page.locator('p').textContent(), '')
}

async function tick(page, time) {
  await page.evaluate(async time => {
    await window.tick(time)
    await window.device.queue.onSubmittedWorkDone()
    await new Promise(done => setTimeout(done, 20))
  }, time)
}

// Waits until the picture of the case is no longer the black clear color, then returns its PNG.
async function waitPicture(page, time) {
  let shot
  for (let attempt = 0; attempt < 40; attempt++) {
    await tick(page, time)
    shot = (await page.locator('canvas').screenshot()).toString('base64')
    const lit = await page.evaluate(async base64 => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + base64)).blob())
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      ctx.drawImage(bitmap, 0, 0)
      const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
      let lit = 0
      for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 12) lit++
      return lit / (data.length / 4)
    }, shot)
    if (lit > 0.5) return shot
    await new Promise(done => setTimeout(done, 150))
  }
  return shot
}

function reference(page) {
  return page.evaluate(() => {
    window.pattern = (width, height, seed) => {
      const out = new Uint8Array(width * height * 4)
      let at = 0
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        out[at++] = (x * 53 + seed * 17 + 16) & 255
        out[at++] = (y * 61 + seed * 9 + 32) & 255
        out[at++] = ((x + y + seed) % 2 === 0) ? 210 : 40
        out[at++] = 255
      }
      return out
    }
    window.glass = (width, height, seed) => {
      const out = window.pattern(width, height, seed)
      for (let i = 0; i < out.length / 4; i++) out[i * 4 + 3] = (i * 37 + 40) & 255
      return out
    }
    window.setupReference = async width => {
      const THREE = await import('/node_modules/three/build/three.webgpu.js')
      const TSL = await import('/node_modules/three/build/three.tsl.js')
      const canvas = document.createElement('canvas')
      canvas.width = innerWidth; canvas.height = innerHeight
      document.body.style.margin = '0'
      document.body.append(canvas)
      const renderer = new THREE.WebGPURenderer({ canvas })
      await renderer.init()
      if (!renderer.backend.isWebGPUBackend) throw Error('Reference fell back from WebGPU')
      renderer.setPixelRatio(1)
      renderer.setClearColor(0x000000, 1)
      const scene = new THREE.Scene()
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
      camera.position.z = 1
      window.ref = { THREE, TSL, renderer, scene, camera, mesh: null, textures: [] }
    }
    const filters = {
      linear: 'LinearFilter', nearest: 'NearestFilter', 'nearest-mipmap-linear': 'NearestMipmapLinearFilter',
      'linear-mipmap-linear': 'LinearMipmapLinearFilter', 'linear-mipmap-nearest': 'LinearMipmapNearestFilter', 'nearest-mipmap-nearest': 'NearestMipmapNearestFilter'
    }
    const wraps = { repeat: 'RepeatWrapping', mirror: 'MirroredRepeatWrapping', clamp: 'ClampToEdgeWrapping' }
    window.showReference = async (spec, base) => {
      const { THREE, TSL, renderer, scene, camera } = window.ref
      const state = spec.state ?? {}
      const loader = new THREE.TextureLoader()
      let texture
      const url = name => base + '/' + name
      const apply = t => {
        if (state.wrapS) t.wrapS = THREE[wraps[state.wrapS]]
        if (state.wrapT) t.wrapT = THREE[wraps[state.wrapT]]
        if (state.mag) t.magFilter = THREE[filters[state.mag]]
        if (state.min) t.minFilter = THREE[filters[state.min]]
        if (state.repeat) t.repeat.set(...state.repeat)
        if (state.offset) t.offset.set(...state.offset)
        if (state.rotation !== undefined) t.rotation = state.rotation
        if (state.center) t.center.set(...state.center)
        if (state.anisotropy) t.anisotropy = state.anisotropy
        t.colorSpace = spec.colorSpace === 'srgb' ? THREE.SRGBColorSpace : THREE.NoColorSpace
        t.needsUpdate = true
        return t
      }
      if (spec.source === 'png' || spec.source === 'pngNoColor') texture = apply(await loader.loadAsync(url('checker.png')))
      else if (spec.source === 'pngFlip') { texture = await loader.loadAsync(url('checker.png')); texture.flipY = false; apply(texture) }
      else if (spec.source === 'jpg') texture = apply(await loader.loadAsync(url('photo.jpg')))
      else if (spec.source === 'webp') texture = apply(await loader.loadAsync(url('tiles.webp')))
      else if (spec.source === 'data') {
        texture = apply(new THREE.DataTexture(window.pattern(4, 4, 1), 4, 4)); texture.needsUpdate = true
      } else if (spec.source === 'dataMip') {
        texture = apply(new THREE.DataTexture(window.pattern(8, 8, 2), 8, 8))
        texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter
        texture.generateMipmaps = true; texture.needsUpdate = true
      } else if (spec.source === 'dataMips') {
        const level0 = window.pattern(4, 4, 4)
        const level1 = window.pattern(2, 2, 5)
        texture = apply(new THREE.DataTexture(level0, 4, 4))
        texture.mipmaps = [
          { data: level0, width: 4, height: 4 },
          { data: level1, width: 2, height: 2 }
        ]
        texture.magFilter = THREE.LinearFilter
        texture.minFilter = THREE.LinearMipmapLinearFilter
        texture.needsUpdate = true
      } else if (spec.source === 'canvas') {
        const image = new ImageData(new Uint8ClampedArray(window.pattern(8, 8, 3)), 8, 8)
        texture = apply(new THREE.CanvasTexture(image)); texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearFilter
      } else if (spec.source === 'cube') {
        const faces = ['px', 'nx', 'py', 'ny', 'pz', 'nz']
        const images = await Promise.all(faces.map(face => new Promise((resolve, reject) => {
          const image = new Image()
          image.onload = () => resolve(image); image.onerror = reject
          image.src = url('cube/' + face + '.png')
        })))
        texture = apply(new THREE.CubeTexture(images))
        texture.needsUpdate = true
      } else if (spec.source === 'cubeMips') {
        // Six faces of 128 pixels, and two smaller levels in other colors.
        const level = (side, seed) => Array.from({ length: 6 }, (_, face) => {
          const face0 = window.pattern(side, side * 6, seed).slice(face * side * side * 4, (face + 1) * side * side * 4)
          const image = new THREE.DataTexture(face0, side, side)
          image.colorSpace = THREE.SRGBColorSpace
          return image
        })
        texture = apply(new THREE.CubeTexture(level(128, 6)))
        texture.mipmaps = [7, 8].map((seed, i) => ({ images: level(64 >> i, seed) }))
        texture.generateMipmaps = false
        if (!state.min) texture.minFilter = THREE.LinearMipmapLinearFilter
        texture.needsUpdate = true
      } else if (spec.source === 'levels') {
        const images = spec.sides.map((side, i) => {
          const bytes = (spec.glass ? window.glass : window.pattern)(side, side, spec.seed + i)
          return spec.data ? { data: bytes, width: side, height: side } : new ImageData(new Uint8ClampedArray(bytes), side, side)
        })
        const { data, width, height } = images[0]
        texture = apply(spec.data ? new THREE.DataTexture(data, width, height) : new THREE.Texture(images[0]))
        texture.mipmaps = images
        texture.flipY = !!spec.flipY
        texture.premultiplyAlpha = !!spec.glass
        if (spec.internalFormat) texture.internalFormat = spec.internalFormat
        texture.needsUpdate = true
      } else if (spec.source === 'glassCube') {
        const all = window.glass(16, 96, 5)
        texture = apply(new THREE.CubeTexture(Array.from({ length: 6 }, (_, face) =>
          new ImageData(new Uint8ClampedArray(all.slice(face * 1024, face * 1024 + 1024)), 16, 16))))
        texture.generateMipmaps = false
        texture.premultiplyAlpha = texture.flipY = true
        texture.needsUpdate = true
      } else if (spec.source === 'layers') {
        texture = apply(new THREE.DataArrayTexture(window.pattern(256, 512, 1), 256, 256, 2))
        texture.generateMipmaps = true
        renderer.initTexture(texture)
        texture.image = { data: window.pattern(256, 512, 8), width: 256, height: 256, depth: 2 }
        texture.addLayerUpdate(1)
        texture.needsUpdate = true
      } else if (spec.source === 'waiting') {
        texture = apply(new THREE.DataTexture(window.pattern(4, 4, 3), 4, 4))
        renderer.initTexture(texture)
        texture.image = { data: window.pattern(4, 4, 9), width: 4, height: 4 }
        texture.source.dataReady = false
        texture.needsUpdate = true
        renderer.initTexture(texture)
        if (spec.later) { texture.source.dataReady = true; texture.needsUpdate = true }
      } else if (spec.source === 'copied') {
        texture = apply(new THREE.DataTexture(window.pattern(256, 256, 1), 256, 256))
        texture.generateMipmaps = true
        const small = apply(new THREE.DataTexture(window.pattern(64, 64, 4), 64, 64))
        renderer.copyTextureToTexture(small, texture)
        renderer.copyTextureToTexture(small, texture, new THREE.Box3(new THREE.Vector3(8, 16, 0), new THREE.Vector3(56, 40, 1)), new THREE.Vector3(100, 150, 0))
        renderer.copyTextureToTexture(small, texture, new THREE.Box2(new THREE.Vector2(4, 6), new THREE.Vector2(36, 30)), new THREE.Vector2(180, 40))
      } else if (spec.source === 'integer') {
        const data = Uint32Array.from({ length: 15 * spec.channels }, (_, i) => (i * 47 + 30) & 255)
        texture = apply(new THREE.DataTexture(data, 3, 5, spec.channels === 1 ? THREE.RedIntegerFormat : THREE.RGIntegerFormat, THREE.UnsignedIntType))
        texture.needsUpdate = true
      } else if (spec.source === 'd3d') {
        const data = new Uint8Array(4 * 4 * 4 * 4)
        let at = 0
        for (let z = 0; z < 4; z++) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
          data[at++] = x * 70 + z * 10 + 20
          data[at++] = y * 70 + z * 10 + 20
          data[at++] = ((x + y + z) % 2 === 0) ? 220 : 30
          data[at++] = 255
        }
        texture = apply(new THREE.Data3DTexture(data, 4, 4, 4)); texture.needsUpdate = true
      } else if (spec.source === 'array') {
        const data = new Uint8Array(4 * 4 * 2 * 4)
        let at = 0
        for (let layer = 0; layer < 2; layer++) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
          data[at++] = x * 80 + layer * 20 + 10
          data[at++] = y * 80 + layer * 30 + 10
          data[at++] = layer === 0 ? 200 : 60
          data[at++] = 255
        }
        texture = apply(new THREE.DataArrayTexture(data, 4, 4, 2)); texture.needsUpdate = true
      } else if (spec.source === 'slope') {
        texture = apply(new THREE.DepthTexture(16, 16, spec.stencil ? THREE.UnsignedInt248Type : THREE.UnsignedIntType))
        if (spec.stencil) texture.format = THREE.DepthStencilFormat
        texture.compareFunction = spec.stencil ? THREE.GreaterCompare : THREE.LessCompare
        const target = new THREE.RenderTarget(16, 16, { depthTexture: texture, stencilBuffer: !!spec.stencil })
        const slope = new THREE.MeshBasicNodeMaterial()
        slope.depthNode = TSL.uv().x
        const pass = new THREE.Scene()
        pass.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), slope))
        renderer.setRenderTarget(target)
        renderer.render(pass, camera)
        renderer.setRenderTarget(null)
      } else throw Error('Unknown source ' + spec.source)
      if (spec.disposed) {
        renderer.initTexture(texture)
        texture.dispose()
        if (spec.again) texture.needsUpdate = true
      }
      window.ref.textures.push(texture)
      if (window.ref.mesh) { scene.remove(window.ref.mesh); window.ref.mesh.geometry.dispose(); window.ref.mesh.material.dispose() }
      const geometry = new THREE.PlaneGeometry(2, 2)
      let material
      if (!spec.kind || spec.kind === '2d') {
        material = new THREE.MeshBasicMaterial({ map: texture })
      } else {
        material = new THREE.MeshBasicNodeMaterial()
        // r188 CubeTextureNode.setupUV negates x on WebGPU; negate it here so r188 samples the same direction as the app.
        if (spec.kind === 'cube') material.colorNode = TSL.cubeTexture(texture, TSL.vec3(TSL.uv().x.sub(0.5).mul(2.0).negate(), TSL.uv().y.sub(0.5).mul(2.0), spec.info))
        else if (spec.kind === 'uint') {
          const texel = TSL.textureLoad(texture, TSL.ivec2(TSL.uv().mul(TSL.vec2(3, 5))))
          material.colorNode = TSL.vec3(texel.x.toFloat(), spec.channels === 2 ? texel.y.toFloat() : 0, 0).div(255)
        }
        else if (spec.kind === 'compare') material.colorNode = TSL.vec3(TSL.texture(texture, TSL.uv()).compare(TSL.uv().y))
        else if (spec.kind === 'depth') material.colorNode = TSL.vec3(TSL.texture(texture, TSL.uv()).x)
        else if (spec.kind === 'd3d') material.colorNode = TSL.texture3D(texture, TSL.vec3(TSL.uv(), spec.info)).level(0)
        else if (spec.kind === 'array') material.colorNode = TSL.texture(texture, TSL.uv()).depth(spec.info)
      }
      const mesh = new THREE.Mesh(geometry, material)
      scene.add(mesh)
      window.ref.mesh = mesh
      renderer.setSize(innerWidth, innerHeight)
      renderer.render(scene, camera)
      await renderer.backend.device.queue.onSubmittedWorkDone()
    }
  })
}

const dist = mkdtempSync(join(tmpdir(), 'textures-'))
const shots = []
try {
  build(dist)
  await browser(dist + '/dist', async page => {
    await openApp(page)
    // Frame 0 builds the app and starts the loads.
    await tick(page, 0)
    await new Promise(done => setTimeout(done, 300))
    // A steady case first: the upload happens, the next frame of the same case uploads nothing.
    await tick(page, 8000)
    for (let attempt = 0; attempt < 30; attempt++) {
      await tick(page, 8000)
      const stats = await page.evaluate(() => window.stats.textureBytes)
      if (stats > 0) break
      await new Promise(done => setTimeout(done, 100))
    }
    await page.evaluate(() => { window.stats.textureBytes = 0 })
    await tick(page, 8000)
    assert.equal(await page.evaluate(() => window.stats.textureBytes), 0, 'An unchanged texture uploaded bytes')
    for (let i = 0; i < cases.length; i++) {
      shots.push(await waitPicture(page, i * 1000))
      await page.evaluate(() => { window.stats.textureBytes = 0 })
      await tick(page, i * 1000)
      assert.equal(await page.evaluate(() => window.stats.textureBytes), 0, 'Case ' + i + ' uploaded on its second frame')
    }
    // AC-5: a late, failed or superseded (aborted) load does not touch a disposed texture. Their answers
    // arrived during the frames above; each case draws its texture and must match the never-loaded one.
    const specials = {}
    for (const time of [60000, 61000, 62000, 63000, 64000, 65000, 66000, 67000]) {
      await page.evaluate(() => { window.stats.textureBytes = 0 })
      await tick(page, time)
      specials[time] = (await page.locator('canvas').screenshot()).toString('base64')
      assert.equal(await page.evaluate(() => window.stats.textureBytes), 0, 'Case ' + time + ' uploaded bytes')
    }
    for (const time of [60000, 61000, 62000]) {
      const result = await page.evaluate(difference, [specials[time], specials[63000]])
      assert.equal(result.differing, 0, 'Case ' + time + ' is not the blank default texture: ' + JSON.stringify(result))
    }
    console.log('late, failed and superseded loads left the disposed textures blank')
    // An integer, an array and a 3D texture before their first upload have a default texture that fits their binding.
    // The app stops when the GPU refused something in a frame before.
    const like = { 64: 67, 65: 63, 66: 63, 67: 67 }
    await page.evaluate(() => new Promise(done => setTimeout(done, 100)))
    await tick(page, 67000)
    for (const i in like) {
      const result = await page.evaluate(difference, [specials[i * 1000], specials[like[i] * 1000]])
      assert.equal(result.differing, 0, 'Case ' + i + ' is not the blank default texture: ' + JSON.stringify(result))
    }
    const external = { 68: 16, 69: 18 }
    for (const i in external) {
      await tick(page, i * 1000)
      await tick(page, i * 1000)
      const shot = (await page.locator('canvas').screenshot()).toString('base64')
      const result = await page.evaluate(difference, [shot, shots[external[i]]])
      assert.equal(result.differing, 0, 'Case ' + i + ': the external texture differs from its source: ' + JSON.stringify(result))
    }
    // The app checks the errors of the GPU at the start of a frame.
    await page.evaluate(() => new Promise(done => setTimeout(done, 100)))
    await tick(page, 16000)
    // AC-3: the native host gives the same pixels as the browser for every case.
    execFileSync('tools/native/build', ['test/textures/app', dist + '/native'], { stdio: 'inherit', timeout: 600000 })
    const captureNative = i => {
      const out = dist + '/native-' + i + '.png'
      const run = spawnSync(dist + '/native/threeblood-host', [dist + '/native/app.so', dist + '/native/assets'], {
        env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(i), STRESS_FRAMES: '3', STRESS_OUT: out },
        encoding: 'utf8', timeout: 60000 })
      assert.equal(run.status, 0, run.stderr || run.signal)
      return readFileSync(out).toString('base64')
    }
    for (let i = 0; i < cases.length; i++) {
      const result = await page.evaluate(difference, [shots[i], captureNative(i)])
      assert(result.within >= 0.999, 'native case ' + i + ' differs from the browser: ' + JSON.stringify(result))
    }
    const blankNative = captureNative(63)
    for (const i of [60, 61, 62]) {
      const result = await page.evaluate(difference, [captureNative(i), blankNative])
      assert.equal(result.differing, 0, 'native case ' + i + ' is not the blank default texture: ' + JSON.stringify(result))
    }
    for (const i in like) {
      const result = await page.evaluate(difference, [captureNative(i), captureNative(like[i])])
      assert.equal(result.differing, 0, 'native case ' + i + ' is not the blank default texture: ' + JSON.stringify(result))
    }
    for (const i in external) {
      const result = await page.evaluate(difference, [captureNative(i), captureNative(external[i])])
      assert.equal(result.differing, 0, 'native case ' + i + ': the external texture differs from its source: ' + JSON.stringify(result))
    }
    console.log('native host matched the browser for all cases, and external textures show their source')
  }, hook)
  await browser('.', async page => {
    await page.setViewportSize(size)
    await reference(page)
    await page.evaluate(() => window.setupReference())
    let compared = 0
    for (let i = 0; i < cases.length; i++) {
      if (cases[i].hostOnly) continue
      await page.evaluate(async ({ spec, base }) => window.showReference(spec, base), { spec: cases[i], base: 'test/textures/app/assets/textures' })
      const shot = (await page.locator('canvas').screenshot()).toString('base64')
      const result = await page.evaluate(difference, [shots[i], shot])
      console.log('case', i, cases[i].source, cases[i].kind ?? '2d', JSON.stringify(result), result.worst)
      assert(result.covered > 0.5, 'case ' + i + ': reference frame is blank')
      assert(result.within >= 0.999, 'case ' + i + ' differs from r188: ' + JSON.stringify(result))
      compared++
    }
    console.log('textured quads matched r188 for', compared, 'cases')
  })
} finally { rmSync(dist, { recursive: true, force: true }) }

// Finding 1: a standard WebGPURenderer app gets its texture request through the version 4 frame and its onLoad
// callback fires in both hosts. The callback marks the texture, and the next frame turns the clear color green.
{
  const folder = mkdtempSync(join(tmpdir(), 'textures-standard-'))
  try {
    // Both builds take the assets folder of the app with them.
    cpSync('test/textures/standard', folder + '/app', { recursive: true })
    mkdirSync(folder + '/app/assets')
    cpSync('test/textures/app/assets/textures/translucent.png', folder + '/app/assets/translucent.png')
    writeFileSync(folder + '/app/assets/secret.bin', 'key')
    writeFileSync(folder + '/app/assets/slow.bin', 'slow')
    writeFileSync(folder + '/app/assets/early.bin', 'early')
    execFileSync(resolve('tools/web/build'), [folder + '/app'], { cwd: folder, stdio: 'inherit' })
    execFileSync('tools/native/build', [folder + '/app', folder + '/native'], { stdio: 'inherit', timeout: 600000 })
    const out = folder + '/native.png'
    const run = spawnSync(folder + '/native/threeblood-host', [folder + '/native/app.so', folder + '/native/assets'], {
      env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: '0', STRESS_FRAMES: '8', STRESS_OUT: out },
      encoding: 'utf8', timeout: 60000 })
    assert.equal(run.status, 0, run.stderr || run.signal)
    const native = readFileSync(out).toString('base64')
    const asked = [], stopped = []
    await browser(folder + '/dist', async page => {
      await page.setViewportSize({ width: 64, height: 64 })
      const corner = base64 => page.evaluate(async base64 => {
        const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + base64)).blob())
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
        ctx.drawImage(bitmap, 0, 0)
        return Array.from(ctx.getImageData(0, 0, 1, 1).data)
      }, base64)
      const green = pixel => pixel[0] < 40 && pixel[1] > 200 && pixel[2] < 40
      let shot
      for (let attempt = 0; attempt < 40; attempt++) {
        await new Promise(done => setTimeout(done, 100))
        shot = (await page.locator('canvas').screenshot()).toString('base64')
        if (green(await corner(shot))) break
      }
      assert.equal(await page.locator('p').textContent(), '')
      assert(green(await corner(shot)), 'standard WebGPURenderer app did not fire TextureLoader onLoad in the browser')
      assert(green(await corner(native)), 'standard WebGPURenderer app did not fire TextureLoader onLoad in the native host')
      assert.deepEqual(asked, ['key 1'], 'secret.bin was not asked for one time with its header')
      assert.deepEqual(stopped, ['early.bin net::ERR_ABORTED', 'slow.bin net::ERR_ABORTED'], 'abort() did not stop the two requests')
      console.log('standard WebGPURenderer app fired TextureLoader onLoad in browser and native, sent its header and stopped a load')

      // The worker sends a 2048x2048 texture, 16 MiB in one frame, to the page.
      const large = Buffer.from(await page.evaluate(async () => {
        const canvas = new OffscreenCanvas(2048, 2048)
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#ff8000'
        ctx.fillRect(0, 0, 2048, 2048)
        return Array.from(new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()))
      }))
      await page.route('**/translucent.png', route => route.fulfill({ body: large, contentType: 'image/png' }))
      await page.addInitScript(() => {
        window.textureBytes = 0
        const write = GPUQueue.prototype.writeTexture
        GPUQueue.prototype.writeTexture = function (destination, data, ...rest) {
          window.textureBytes += data.byteLength
          return write.call(this, destination, data, ...rest)
        }
      })
      await page.goto(page.url() + '?threads=2')
      await page.waitForFunction(() => window.textureBytes >= 2048 * 2048 * 4 || document.querySelector('p').textContent, null, { timeout: 60000 })
      assert.equal(await page.locator('p').textContent(), '')
      await page.waitForTimeout(300)
      assert(green(await corner((await page.locator('canvas').screenshot()).toString('base64'))), 'no frame after the large texture')
      assert.equal(await page.locator('p').textContent(), '')
      console.log('the worker sent a 2048x2048 texture')
    }, async page => {
      // The server gives secret.bin only with its header, and does not answer for slow.bin and early.bin.
      page.on('requestfailed', request => { const name = request.url().split('/').pop(); if (/^(slow|early)\.bin$/.test(name)) stopped.push(name + ' ' + request.failure().errorText) })
      await page.route(/\/(slow|early)\.bin$/, () => {})
      await page.route('**/secret.bin', route => {
        const key = route.request().headers()['x-key']
        asked.push(key)
        return key === 'key 1' ? route.continue() : route.fulfill({ status: 401 })
      })
    })
  } finally { rmSync(folder, { recursive: true, force: true }) }
}
