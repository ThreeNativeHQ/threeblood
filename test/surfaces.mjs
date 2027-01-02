// PRD-018: the maps, the state and the nodes of the materials, against r188 on one adapter.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const NAMES = ['basic map', 'map, alphaMap, opacity', 'map, roughnessMap, metalnessMap', 'emissiveMap', 'normalMap', 'normalMap, flat, two sides', 'bumpMap', 'aoMap, lightMap', 'basic aoMap, lightMap', 'alphaTest',
  'alphaHash', 'displacementMap', 'back side', 'two sides, transparent', 'flatShading', 'additive', 'multiply, premultiplied', 'custom blending', 'no depthTest', 'depthFunc greater', 'stencil', 'no colorWrite',
  'lambert', 'lambert with maps', 'phong', 'phong with maps', 'toon', 'toon gradientMap', 'normal', 'matcap', 'matcap without map', 'colorNode, uniform', 'positionNode', 'normal, roughness, metalness, emissive nodes',
  'fragmentNode', 'outputNode', 'texture nodes', 'vertex colors with alpha', 'sprite map', '', 'instanced map', 'phong values change', 'uv1 and texture matrix', 'texture matrix', 'shadow with alphaTest', 'maskNode', 'map and fog',
  'vertexNode', 'object space normalMap', 'tangents', 'another map', 'map goes away', 'mirrored', 'mirrored back side with shadow',
  'physical ior, specular', 'clearcoat', 'sheen', 'iridescence', 'anisotropy', 'retroreflectivity', 'diffuseRoughness', 'all physical layers', 'physical nodes',
  'sprite nodes', 'points material on a sprite', 'dash nodes', 'ShadowMaterial', 'depthNode', 'receivedShadowPositionNode', 'backdropNode', 'lights off', 'aoNode, lightMapNode, opacityNode, alphaTestNode', 'geometryNode', 'Line2 nodes', 'castShadowPositionNode, maskShadowNode', 'geometryNode as compute, storage in both stages', 'phong nodes', 'castShadowNode',
  'transmission', 'attenuation, transmissionMap, thicknessMap', 'dispersion', 'transmission with two sides', 'transmission of the back', 'transmission nodes', 'transmission, transparent, sheen', 'maps with one and two channels', 'MeshSSSNodeMaterial', 'MeshSSSNodeMaterial with a texture', 'volume', 'volume nodes, spot map, rectangle light', 'volume with shadows', 'volume with depthNode', 'fogNode', 'fogNode, transparent, fog off on a wall', 'instanceColor', 'NodeMaterialInstance',
  'LightingModel on a MeshBasicNodeMaterial', 'PhysicalLightingModel with more light', 'LightingModel of an app', 'lights() without lights', 'glTF model: colors, morph target, edited vertex',
  'wgslFn with a texture, Loop as a color', 'parallaxUV with a normalMap']
const root = mkdtempSync(join(tmpdir(), 'surfaces-'))
try {
  execFileSync('tools/runtime/build', ['test/surfaces', 'surfaces_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  if (!process.env.WEB) {
    const app = join(root, 'app'), source = readFileSync('test/surfaces/main.blood', 'utf8')
    mkdirSync(app)
    writeFileSync(join(app, 'package.blood'), 'Package {\n    name: "pictures"\n    src: "."\n    entry: "pictures.start"\n    deps: [Dep { name: "threeblood", caps: [] }]\n    caps: []\n}\n')
    // The window encodes its colors, so the shader decodes the values of the target first.
    writeFileSync(join(app, 'main.blood'), source.slice(0, source.indexOf('@export(')).replace('namespace surfaces_test', 'namespace pictures') + `
fn openWindow(kind: u32) -> App {
    let app = openSurface(kind)
    let shown = three.MeshBasicNodeMaterial.new()
    shown.fragmentNode = tsl.vec4(tsl.sRGBTransferEOTF(tsl.texture(app.target.texture).rgb), 1f64)
    app.screen = .Some(three.QuadMesh.new(shown))
    app
}
pub fn start(width: f64, height: f64) -> App { let _ = width+height; openWindow(0) }
pub fn resize(mut app: App, width: f64, height: f64) { let _ = width+height; app.renderer.setSize(96.0, 64.0) }
pub fn animate(mut app: App, time: f64) {
    let kind = (time/1000.0).to_u32()
    if app.frames == 0 && kind != app.kind { app = openWindow(kind) }
    picture(mut app)
    if app.screen is .Some(quad) { quad.render(mut app.renderer) }
}
`)
    execFileSync('tools/native/build', [app, join(root, 'native')], { stdio: 'inherit', timeout: 600000 })
  }
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  await browser(root, async page => {
    const build = '/node_modules/three/build/three.webgpu.js'
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
    await page.evaluate(model => { window.MODEL = model }, readFileSync('test/surfaces/main.blood', 'utf8').match(/MODEL: str = r#"(.*)"#/)[1])
    const failures = [], only = process.env.KIND?.split(',').map(Number)
    for (const [kind, name] of NAMES.entries()) {
      if (!name || only && !only.includes(kind)) continue
      const { share, live, colors, errors, png, pixels, changes } = await page.evaluate(compare, kind).catch(error => ({ share: 0, live: 0, colors: 9, errors: [error.message], png: ',' }))
      let native = ''
      if (!process.env.WEB && pixels) {
        const out = join(root, 'native', 'out.png')
        const run = spawnSync(join(root, 'native', 'threeblood-host'), [], { encoding: 'utf8', timeout: 60000,
          env: { ...process.env, STRESS_MODE: 'capture', STRESS_FREEZE: String(kind), STRESS_FRAMES: '3', STRESS_OUT: out } })
        if (run.status !== 0 || /error/i.test(run.stderr)) failures.push(`${name}: native ${run.stderr.slice(0, 1500) || run.signal}`)
        else {
          const same = await page.evaluate(match, [readFileSync(out).toString('base64'), pixels])
          native = `  native ${(same * 100).toFixed(2)}%`
          if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, `${kind}-native.png`), readFileSync(out)) }
          if (same < 0.995) failures.push(`${name}: native ${same}`)
        }
      }
      console.log(`${String(kind).padStart(2)} ${name.padEnd(44)} ${(share * 100).toFixed(2)}%${native}`)
      if (changes) {
        const [still, color, number] = changes
        console.log(`   a new color uploads ${color.bytes - still.bytes} bytes, a new roughness ${number.bytes - still.bytes}, new pipelines ${color.made + number.made}`)
        if (color.made + number.made !== 0) failures.push(`${name}: a changed value makes ${color.made + number.made} pipelines or shaders`)
        for (const step of [color, number]) if (step.bytes <= still.bytes || step.bytes - still.bytes > 256) failures.push(`${name}: a changed value uploads ${step.bytes - still.bytes} bytes`)
      }
      if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, `${kind}.png`), Buffer.from(png.split(',')[1], 'base64')) }
      if (errors.length) failures.push(`${name}: ${errors.slice(0, 2).join('\n').slice(0, 1500)}`)
      if (share < 0.995) failures.push(`${name}: ${share}`)
      if (colors < (kind === 21 ? 1 : 2)) failures.push(`${name}: the picture has ${colors} colors`)
      if (live !== 0) failures.push(`${name}: ${live} GPU objects after dispose()`)
    }
    assert.deepEqual(failures, [])
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// Runs in the page. The share of the pixels of the native picture that are within two levels of the values of the browser.
async function match([png, pixels]) {
  const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob()), context = new OffscreenCanvas(96, 64).getContext('2d')
  context.drawImage(bitmap, 0, 0)
  const a = context.getImageData(0, 0, 96, 64).data
  let same = 0
  for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].every(k => Math.abs(a[i + k] - pixels[i + k]) <= 2)) same++
  return same * 4 / a.length
}

// Runs in the page. The share of the values that are the same within two levels of 255 after three pictures.
async function compare(kind) {
  const THREE = await import('/node_modules/three/build/three.webgpu.js'), T = THREE.TSL
  const { Line2 } = await import('/node_modules/three/examples/jsm/lines/webgpu/Line2.js'), { LineGeometry } = await import('/node_modules/three/examples/jsm/lines/LineGeometry.js')
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const LIMIT = 262144, out = e.blood_alloc(LIMIT * 4, 16), errors = []
  const device = await (await navigator.gpu.requestAdapter()).requestDevice()
  device.onuncapturederror = event => errors.push(event.error.message)

  async function ours() {
    let records = []
    const exec = executor(device, document.createElement('canvas'), e.memory, (code, payload) => records.push([code, payload.length + 2, ...payload]), text => errors.push(text))
    const app = e.make(kind)
    async function draw(...read) {
      const input = records.flat()
      records = []
      if (input.length) new Uint32Array(e.memory.buffer, out).set([0x4e494254, input.length + 2, ...input])
      if (e.draw(app, ...read, out, LIMIT) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    }
    await draw(0, 0, 0, 0, 0)
    await draw(0, 0, 0, 0, 0)
    await draw(1, 0, 0, 96, 64)
    let count = 0
    for (let n = 0; n < 200 && !count; n++) {
      await device.queue.onSubmittedWorkDone()
      await new Promise(done => setTimeout(done, 5))
      await draw(0xffff, 0, 0, 0, 0)
      count = e.words(app, out, LIMIT)
    }
    if (!count) throw Error('No pixels: ' + errors.slice(0, 2).join('\n'))
    const pixels = new Uint8Array(e.memory.buffer.slice(out, out + count * 4))
    let changes = null
    if (kind === 2) {
      let bytes = 0, made = 0
      const { writeBuffer } = device.queue
      device.queue.writeBuffer = function (...args) { bytes += args[4] ?? args[2].byteLength; return writeBuffer.apply(this, args) }
      for (const name of ['createShaderModule', 'createRenderPipeline', 'createRenderPipelineAsync']) {
        const make = device[name]
        device[name] = function (...args) { made++; return make.apply(this, args) }
      }
      changes = []
      // The first two repeats leave the pictures before behind.
      for (const change of [0, 0, 0, 1, 2]) {
        bytes = made = 0
        if (e.again(app, change, out, LIMIT) !== 16) throw Error('The frame does not fit')
        await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
        changes.push({ bytes, made })
      }
      changes = changes.slice(2)
    }
    e.finish(app, out, LIMIT)
    await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    const live = exec.live()
    exec.dispose()
    return { pixels, live, changes }
  }
  function texture(kind) {
    const bytes = [], width = kind === 20 ? 1 : kind === 21 ? 2 : 4
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const odd = (x + y) % 2
      bytes.push(...kind === 0 ? [x * 32, y * 32, odd * 200, odd ? 255 : 90] : kind === 9 ? [x * 29 % 120 + 68, y * 41 % 120 + 68, 220, 255]
        : [(x * 37 + y * 91 + kind * 53) % 256, (x * 71 + y * 13 + kind * 29) % 256, (x * 17 + y * 57 + kind * 83) % 256, 255].slice(0, width))
    }
    const t = new THREE.DataTexture(new Uint8Array(bytes), 8, 8, width === 1 ? THREE.RedFormat : width === 2 ? THREE.RGFormat : THREE.RGBAFormat)
    t.magFilter = t.minFilter = THREE.LinearFilter
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    if (kind === 0) t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return t
  }
  const uniform = T.uniform(0.5)
  function transformed() {
    const map = texture(0)
    if (kind === 42) map.channel = 1
    map.repeat.set(2, 1.5)
    map.offset.set(0.1, 0.2)
    map.rotation = 0.4
    return map
  }
  function nodes(material, values) { return Object.assign(new THREE[material](), values()) }
  const { Mesh, DoubleSide } = THREE
  const basic = p => new THREE.MeshBasicMaterial(p), standard = p => new THREE.MeshStandardMaterial(p), physical = p => new THREE.MeshPhysicalMaterial(p), t = texture
  const materials = {
    0: () => basic({ map: t(0) }), 1: () => basic({ map: t(0), alphaMap: t(1), transparent: true, opacity: 0.8, color: 0xffcc88 }),
    2: () => standard({ map: t(0), roughnessMap: t(1), metalnessMap: t(2), metalness: 0.8, roughness: 0.9 }), 3: () => standard({ color: 0x804020, emissive: 0x4080ff, emissiveIntensity: 0.7, emissiveMap: t(0) }),
    4: () => standard({ normalMap: t(9), normalScale: new THREE.Vector2(0.8, 1.2), roughness: 0.4 }), 5: () => standard({ normalMap: t(9), flatShading: true, side: DoubleSide }),
    6: () => standard({ bumpMap: t(3), bumpScale: 2, color: 0xc0a080 }), 7: () => standard({ aoMap: t(1), aoMapIntensity: 0.7, lightMap: t(2), lightMapIntensity: 1.5 }),
    8: () => basic({ aoMap: t(1), aoMapIntensity: 0.7, lightMap: t(2), lightMapIntensity: 2, color: 0x88ccff }), 9: () => standard({ map: t(0), alphaTest: 0.6, side: DoubleSide }),
    10: () => basic({ color: 0xff8040, opacity: 0.5, alphaHash: true }), 11: () => standard({ displacementMap: t(4), displacementScale: 0.4, displacementBias: -0.1 }),
    12: () => standard({ color: 0x60ff60, side: THREE.BackSide }), 13: () => standard({ color: 0x60a0ff, side: DoubleSide, transparent: true, opacity: 0.5 }), 14: () => standard({ color: 0x60a0ff, flatShading: true }),
    15: () => basic({ color: 0x604020, blending: THREE.AdditiveBlending, depthWrite: false }), 16: () => basic({ color: 0x80a0c0, blending: THREE.MultiplyBlending, premultipliedAlpha: true }),
    17: () => basic({ color: 0x80a0c0, blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, transparent: true, opacity: 0.6 }),
    18: () => standard({ color: 0xffff00, depthTest: false }), 19: () => standard({ color: 0xffff00, depthFunc: THREE.GreaterDepth }),
    20: () => basic({ color: 0xff00ff, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp }), 21: () => basic({ colorWrite: false }),
    22: () => new THREE.MeshLambertMaterial({ color: 0x60a0ff, emissive: 0x201000 }), 23: () => new THREE.MeshLambertMaterial({ map: t(0), normalMap: t(9), aoMap: t(1), lightMap: t(2) }),
    24: () => new THREE.MeshPhongMaterial({ color: 0x60a0ff, specular: 0x888888, shininess: 40 }), 25: () => new THREE.MeshPhongMaterial({ map: t(0), specularMap: t(3), bumpMap: t(3), specular: 0xffffff }),
    26: () => new THREE.MeshToonMaterial({ color: 0x60a0ff }), 27: () => new THREE.MeshToonMaterial({ color: 0x60a0ff, gradientMap: t(5) }), 28: () => new THREE.MeshNormalMaterial(),
    29: () => new THREE.MeshMatcapMaterial({ matcap: t(0), color: 0xffe0c0 }), 30: () => new THREE.MeshMatcapMaterial({ color: 0xffe0c0 }),
    31: () => nodes('MeshBasicNodeMaterial', () => ({ colorNode: T.vec4(T.uv(), 0.5, 1).mul(uniform) })),
    32: () => nodes('MeshStandardNodeMaterial', () => ({ positionNode: T.positionLocal.add(T.normalLocal.mul(T.sin(T.positionLocal.y.mul(9)).mul(0.1))) })),
    33: () => nodes('MeshStandardNodeMaterial', () => ({ normalNode: T.normalView.add(T.vec3(0.3, 0, 0)).normalize(), roughnessNode: T.uv().x, metalnessNode: T.uv().y, emissiveNode: T.vec3(T.uv().y, 0, 0.2).mul(0.4) })),
    34: () => nodes('MeshBasicNodeMaterial', () => ({ fragmentNode: T.vec4(T.normalView.mul(0.5).add(0.5), 1) })),
    35: () => nodes('MeshStandardNodeMaterial', () => ({ outputNode: T.vec4(T.output.xyz.mul(0.5).add(T.vec3(T.uv(), 0).mul(0.5)), 1) })),
    36: () => nodes('MeshBasicNodeMaterial', () => ({ colorNode: T.texture(t(0)).mul(T.texture(t(1), T.uv().mul(3))) })),
    37: () => basic({ vertexColors: true, transparent: true, map: t(1) }), 38: () => new THREE.MeshStandardNodeMaterial(), 40: () => standard({ map: t(0) }), 41: () => new THREE.MeshPhongMaterial({ map: t(0) }),
    42: () => basic({ map: transformed() }), 43: () => basic({ map: transformed() }), 44: () => standard({ map: t(0), alphaTest: 0.6, side: DoubleSide }),
    45: () => nodes('MeshBasicNodeMaterial', () => ({ maskNode: T.uv().x.greaterThan(0.4) })), 46: () => standard({ map: t(0) }),
    47: () => nodes('MeshStandardNodeMaterial', () => ({ vertexNode: T.cameraProjectionMatrix.mul(T.modelViewMatrix).mul(T.vec4(T.positionLocal.mul(0.7), 1)) })),
    48: () => standard({ normalMap: t(9), normalMapType: THREE.ObjectSpaceNormalMap }), 49: () => standard({ normalMap: t(9), roughness: 0.4 }), 50: () => basic({ map: t(0) }), 51: () => basic({ map: t(0) }),
    52: () => standard({ color: 0x60a0ff }), 53: () => standard({ color: 0x60a0ff, side: THREE.BackSide }),
    54: () => physical({ color: 0x60a0ff, ior: 1.8, specularIntensity: 0.6, specularColor: 0xff8040, metalness: 0.3, roughness: 0.4 }), 55: () => physical({ color: 0x802010, clearcoat: 0.8, clearcoatRoughness: 0.2, clearcoatNormalMap: t(9), roughness: 0.7 }),
    56: () => physical({ color: 0x203060, sheen: 1, sheenColor: 0xffa060, sheenRoughness: 0.4 }), 57: () => physical({ color: 0xa0a0a0, iridescence: 1, iridescenceIOR: 1.4, iridescenceThicknessRange: [100, 380], metalness: 0.5, roughness: 0.3 }),
    58: () => physical({ color: 0xffc080, anisotropy: 0.7, anisotropyRotation: 0.5, metalness: 1, roughness: 0.3 }), 59: () => physical({ color: 0x60a0ff, retroreflectivity: 0.8, roughness: 0.4, metalness: 0.4 }),
    60: () => physical({ color: 0xc08040, diffuseRoughness: 0.9 }),
    61: () => physical({ color: 0xc0a080, normalMap: t(9), aoMap: t(1), clearcoat: 0.6, clearcoatRoughness: 0.3, sheen: 0.7, sheenColor: 0x80ff80, iridescence: 0.6, anisotropy: 0.4, retroreflectivity: 0.3, diffuseRoughness: 0.5, metalness: 0.4, roughness: 0.4 }),
    62: () => nodes('MeshPhysicalNodeMaterial', () => ({ clearcoatNode: T.uv().x, clearcoatRoughnessNode: T.float(0.3), clearcoatNormalNode: T.normalView, sheenNode: T.vec3(0.2, T.uv().y, 0.4), sheenRoughnessNode: T.uv().x.mul(0.5).add(0.3), iridescenceNode: T.uv().y, iridescenceIORNode: T.float(1.5),
      iridescenceThicknessNode: T.uv().x.mul(300).add(100), iorNode: T.float(1.7), specularIntensityNode: T.float(0.8), specularColorNode: T.vec3(1, 0.7, 0.5), anisotropyNode: T.vec2(0.5, 0.2), diffuseRoughnessNode: T.uv().x, retroreflectivityNode: T.float(0.3), roughnessNode: T.float(0.4) })),
    63: () => standard({ color: 0x808080 }), 64: () => standard({ color: 0x808080 }), 65: () => standard({ color: 0x808080 }), 66: () => standard({ color: 0x808080 }), 73: () => standard({ color: 0x808080 }),
    67: () => nodes('MeshStandardNodeMaterial', () => ({ depthNode: T.uv().x.mul(0.2).add(0.8) })),
    68: () => nodes('MeshStandardNodeMaterial', () => ({ receivedShadowPositionNode: T.positionWorld.add(T.vec3(0.3, 0.2, 0)) })),
    69: () => nodes('MeshStandardNodeMaterial', () => ({ backdropNode: T.vec3(T.uv(), 0.3), backdropAlphaNode: T.uv().x, roughnessNode: T.float(0.4) })),
    70: () => nodes('MeshStandardNodeMaterial', () => ({ lights: false, colorNode: T.vec3(T.uv(), 0.3), emissiveNode: T.vec3(0.1, 0, 0.1) })),
    71: () => nodes('MeshStandardNodeMaterial', () => ({ aoNode: T.uv().x, lightMapNode: T.vec3(T.uv(), 0.3), opacityNode: T.uv().y, alphaTestNode: T.float(0.3) })),
    72: () => nodes('MeshStandardNodeMaterial', () => ({ geometryNode: T.Fn(() => { T.positionLocal.addAssign(T.vec3(0.3, 0.2, 0)) })() })),
    78: () => physical({ transmission: 1, roughness: 0.25, thickness: 0.6 }), 79: () => physical({ transmission: 0.9, roughness: 0.1, ior: 1.3, thickness: 1.5, attenuationColor: 0xff8040, attenuationDistance: 0.8, transmissionMap: t(1), thicknessMap: t(3) }),
    80: () => physical({ transmission: 1, roughness: 0, thickness: 1, dispersion: 6, ior: 1.7 }), 81: () => physical({ color: 0xc0ffd0, transmission: 0.8, roughness: 0.2, thickness: 0.4, side: DoubleSide }),
    85: () => standard({ map: t(20), roughnessMap: t(20), metalnessMap: t(21), aoMap: t(20), emissive: 0x203040, emissiveMap: t(20), metalness: 0.8, roughness: 0.9 }),
    86: () => nodes('MeshSSSNodeMaterial', () => ({ color: new THREE.Color(0x885544), roughness: 0.4, clearcoat: 0.6, thicknessColorNode: T.vec3(1, 0.4, 0.2) })),
    87: () => nodes('MeshSSSNodeMaterial', () => ({ map: t(0), roughness: 0.6, thicknessColorNode: T.texture(t(1), T.uv()).rgb, thicknessDistortionNode: T.float(0.3), thicknessAmbientNode: T.float(0.2), thicknessAttenuationNode: T.uv().x, thicknessPowerNode: T.float(3), thicknessScaleNode: T.float(4) })),
    88: () => nodes('VolumeNodeMaterial', () => ({ scatteringNode: T.Fn(({ positionRay }) => positionRay.x.mul(12).sin().mul(60).add(90)) })),
    89: () => nodes('VolumeNodeMaterial', () => ({
      steps: 12, color: new THREE.Color(0xff0000), offsetNode: T.uv().x, scatteringAnisotropyNode: T.float(0.4),
      scatteringNode: ({ positionRay }) => T.vec3(80, 40, positionRay.y.abs().mul(100)), scatteringEmissiveNode: ({ positionRay }) => T.vec3(8, 2, positionRay.z.mul(9).fract().mul(20))
    })),
    90: () => nodes('VolumeNodeMaterial', () => ({ steps: 40, scatteringNode: () => T.float(100) })),
    91: () => nodes('VolumeNodeMaterial', () => ({ opacity: 0.6, scatteringNode: () => T.float(150), depthNode: T.float(0.982) })),
    92: () => standard({ map: t(0) }), 93: () => standard({ color: 0xffcc88, transparent: true, opacity: 0.7 }),
    95: () => new THREE.NodeMaterialInstance(nodes('MeshStandardNodeMaterial', () => ({ emissiveNode: T.uv().x.mul(0.5).mul(T.vec3(0, 1, 0)), roughness: 0.4 }))),
    96: (sun, lamp) => {
      class Custom extends THREE.LightingModel { direct({ lightColor, reflectedLight }) { reflectedLight.directDiffuse.addAssign(lightColor.mul(0.2)) } }
      return nodes('MeshBasicNodeMaterial', () => ({ color: new THREE.Color(0xff0000), lightsNode: T.lights([sun, lamp]).context({ lightingModel: new Custom() }) }))
    },
    97: () => {
      class Leaf extends THREE.PhysicalLightingModel {
        direct(light, builder) {
          const behind = T.normalView.dot(light.lightDirection).negate().max(0)
          light.reflectedLight.directDiffuse.addAssign(behind.mul(light.lightColor).mul(T.vec3(0.2, 0.8, 0.1)).div(Math.PI))
          super.direct(light, builder)
        }
        finish(builder) { super.finish(builder); builder.context.outgoingLight.mulAssign(T.vec3(1, 0.8, 0.6)) }
      }
      const m = nodes('MeshPhysicalNodeMaterial', () => ({ color: new THREE.Color(0x60a0ff), roughness: 0.4, clearcoat: 1 }))
      m.setupLightingModel = () => new Leaf()
      return m
    },
    98: (sun, lamp, scene) => {
      const area = new THREE.RectAreaLight(0x40ff80, 3, 2, 1)
      area.position.set(0.5, 1, 2)
      scene.add(area)
      class Own extends THREE.LightingModel {
        direct({ lightDirection, lightColor, reflectedLight }) {
          reflectedLight.directDiffuse.addAssign(T.normalView.dot(lightDirection).mul(0.5).add(0.5).mul(lightColor).mul(T.diffuseColor.rgb).div(Math.PI))
          reflectedLight.directSpecular.addAssign(lightColor.mul(T.normalView.dot(lightDirection).max(0).pow(T.roughness.mul(40))).mul(0.2))
        }
        directRectArea({ lightColor, reflectedLight, lightPosition, halfWidth, halfHeight }) {
          reflectedLight.directSpecular.addAssign(lightColor.mul(lightPosition.sub(T.positionView).length()).mul(halfWidth.length().add(halfHeight.length())).mul(0.01))
        }
        indirect({ context }) { context.reflectedLight.indirectDiffuse.addAssign(context.irradiance.mul(T.diffuseColor.rgb).mul(context.ambientOcclusion).div(Math.PI)) }
      }
      const m = nodes('MeshStandardNodeMaterial', () => ({ color: new THREE.Color(0xff8040), roughness: 0.5, emissiveNode: T.vec3(0, 0.05, 0.1), lights: true }))
      m.setupLightingModel = () => new Own()
      return m
    },
    102: () => nodes('MeshStandardNodeMaterial', () => ({ normalNode: T.normalMap(T.texture(t(9))), colorNode: T.texture(t(0), T.parallaxUV(T.uv(), T.texture(t(1)).mul(0.4))) })),
    101: () => nodes('MeshStandardNodeMaterial', () => {
      const sample = T.wgslFn('fn sampled( tex: texture_2d<f32>, tex_sampler: sampler, uv:vec2<f32> ) -> vec4<f32> { return textureSample( tex, tex_sampler, uv ) * vec4<f32>( 0.2, 1.0, 0.5, 1.0 ); }')
      const map = T.texture(t(0))
      return { emissiveNode: sample({ tex: map, tex_sampler: T.sampler(map), uv: T.uv() }).rgb, colorNode: T.Loop(3, ({ i }) => T.vec4(1).toVar().addAssign(T.float(i))) }
    }),
    99: () => nodes('MeshStandardNodeMaterial', () => ({ color: new THREE.Color(0xff8040), lightsNode: T.lights([]) })),
    94: () => nodes('MeshStandardNodeMaterial', () => ({ colorNode: T.instanceColor.mul(0.5).add(0.4) })),
    82: () => physical({ color: 0xc0ffd0, transmission: 0.8, roughness: 0.2, thickness: 0.4, side: THREE.BackSide }), 84: () => physical({ color: 0xc0d0ff, transmission: 0.7, roughness: 0.3, thickness: 0.5, metalness: 0.3, transparent: true, opacity: 0.6, sheen: 0.5, sheenColor: 0xff8080 }),
    83: () => nodes('MeshPhysicalNodeMaterial', () => ({ transmissionNode: T.uv().x, thicknessNode: T.uv().y, attenuationDistanceNode: T.float(0.5), attenuationColorNode: T.vec3(0.4, 0.9, 0.6), dispersionNode: T.float(4), roughnessNode: T.float(0.15) })),
    76: () => nodes('MeshPhongNodeMaterial', () => ({ specularNode: T.vec3(T.uv(), 0.8), shininessNode: T.uv().x.mul(60).add(5), emissiveNode: T.vec3(0, 0.1, 0) })),
    77: () => nodes('MeshStandardNodeMaterial', () => ({ alphaTest: 0.5, castShadowNode: T.vec4(0, 0, 0, T.uv().x) })),
    75: () => nodes('MeshStandardNodeMaterial', () => {
      const list = T.instancedArray(4, 'vec4')
      return {
        geometryNode: T.Fn(() => { list.element(T.instanceIndex).assign(T.vec4(T.instanceIndex.toFloat().div(4), 0.4, 0.2, 1)) })().compute(4),
        positionNode: T.positionLocal.add(list.element(1).xyz.mul(0.5)), colorNode: list.element(3).xyz
      }
    }),
    74: () => nodes('MeshStandardNodeMaterial', () => ({ castShadowPositionNode: T.positionLocal.mul(0.6), maskShadowNode: T.uv().x.greaterThan(0.3), side: DoubleSide }))
  }
  async function theirs() {
    const renderer = new THREE.WebGPURenderer({ canvas: document.createElement('canvas') })
    await renderer.init()
    renderer.setSize(96, 64)
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 20)
    camera.position.z = 4.5
    const sun = new THREE.DirectionalLight(0xffffff, 2), lamp = new THREE.PointLight(0xffc080, 12)
    sun.position.set(2, 3, 4)
    lamp.position.set(-2, 1, 2)
    scene.add(sun, lamp, new THREE.AmbientLight(0x8090a0, 0.6))
    if (kind >= 54) { const sky = new THREE.HemisphereLight(0x80a0ff, 0x604020, 1.5); sky.position.set(0.3, 1, 0.2); scene.add(sky) }
    if (kind === 89 || kind === 98) {
      const { RectAreaLightTexturesLib } = await import('/node_modules/three/examples/jsm/lights/RectAreaLightTexturesLib.js')
      THREE.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init())
    }
    const material = (materials[kind] ?? (() => new THREE.MeshStandardNodeMaterial({ color: 0xff8040 })))(sun, lamp, scene)
    const list = [new THREE.SphereGeometry(0.8, 24, 16), new THREE.BoxGeometry(1, 1, 1), new THREE.PlaneGeometry(1.6, 1.6)].map((geometry, i) => {
      const { position: p, uv } = geometry.attributes, each = f => Array.from({ length: p.count }, (_, k) => f(k)).flat()
      if (kind === 42) geometry.setAttribute('uv1', new THREE.Float32BufferAttribute(each(k => [uv.getY(k), uv.getX(k)]), 2))
      if (kind === 37) geometry.setAttribute('color', new THREE.Float32BufferAttribute(each(k => [p.getX(k) + 0.5, p.getY(k) + 0.5, 0.5, p.getY(k) * 0.5 + 0.5]), 4))
      if (kind === 49) geometry.computeTangents()
      const node = (kind === 40 || kind === 94) ? new THREE.InstancedMesh(geometry, material, 2) : new Mesh(geometry, material)
      if ((kind === 40 || kind === 94)) {
        for (let k = 0; k < 2; k++) node.setMatrixAt(k, new THREE.Matrix4().makeTranslation(0, k * 0.8 - 0.4, 0))
        if (kind === 94) for (let k = 0; k < 2; k++) node.setColorAt(k, new THREE.Color().setRGB(k, 0.5, 1 - k))
        node.scale.setScalar(0.6)
      }
      node.position.set(i * 1.3 - 1.3, i * 0.2 - 0.2, i * -0.5)
      if (kind === 95 && i) { node.material = material.clone(); node.material.color = new THREE.Color([0, 0xff4020, 0x2040ff][i]); node.material.roughness = 0.2 * i }
      scene.add(node)
      return node
    })
    if (kind === 38) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t(0), color: 0xffe0c0, rotation: 0.3 }))
      sprite.position.set(0, 0, 1.5)
      sprite.scale.set(1.5, 1, 1)
      scene.add(sprite)
    }
    if (kind === 52 || kind === 53) for (const node of list) node.scale.x = -1
    if (kind === 63 || kind === 64) {
      const m = kind === 63 ? new THREE.SpriteNodeMaterial() : new THREE.PointsNodeMaterial({ size: 0.8, color: 0xffaa40 })
      m.rotationNode = T.float(0.4)
      m.scaleNode = T.vec2(1.2, 0.8)
      if (kind === 63) { m.positionNode = T.vec3(0.2, 0.1, 0); m.colorNode = T.vec4(T.uv(), 0.2, 1) } else m.sizeNode = T.float(0.9)
      const sprite = new THREE.Sprite(m)
      sprite.position.set(0, 0, 1.5)
      scene.add(sprite)
    }
    if (kind === 65) {
      const m = Object.assign(new THREE.LineDashedNodeMaterial({ color: 0xff8040 }), { dashScaleNode: T.float(2), dashSizeNode: T.float(0.3), gapSizeNode: T.float(0.2), offsetNode: T.float(0.1) })
      const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-2, -1, 1, 2, 1, 1, 0, 1.2, 1], 3)), m)
      line.computeLineDistances()
      scene.add(line)
    }
    if (kind === 73) {
      const m = Object.assign(new THREE.Line2NodeMaterial({ linewidth: 5, dashed: true }), { lineColorNode: T.vec3(1, 0.5, 0.2), dashScaleNode: T.float(2), dashSizeNode: T.float(0.5), gapSizeNode: T.float(0.3), offsetNode: T.float(0.1) })
      const line = new Line2(new LineGeometry().setPositions([-2, -1, 1, 2, 1, 1, 0, 1.2, 1]), m)
      line.computeLineDistances()
      scene.add(line)
    }
    if (kind === 44 || kind === 53 || kind === 66 || kind === 68 || kind === 74 || kind === 77) {
      renderer.shadowMap.enabled = sun.castShadow = true
      for (const node of list) node.castShadow = node.receiveShadow = true
      const floor = new Mesh(new THREE.PlaneGeometry(6, 6), kind === 66 ? new THREE.ShadowMaterial({ color: 0xff2040, opacity: 0.7 }) : standard({ color: 0xcccccc }))
      floor.position.z = -1.6
      floor.receiveShadow = true
      scene.add(floor)
    }
    if (kind >= 88 && kind < 92) {
      const spot = new THREE.SpotLight(0x80ffc0, 60, 0, 0.5, 0.4), rect = new THREE.RectAreaLight(0xffffff, 6, 2, 1)
      spot.position.set(1, 3, 3)
      rect.position.set(1.5, 1, 2)
      rect.lookAt(0.6, 0, 0)
      if (kind === 89) {
        spot.map = t(2)
        scene.add(rect)
      }
      scene.add(spot, spot.target)
      if (kind === 90) {
        renderer.shadowMap.enabled = spot.castShadow = lamp.castShadow = true
        spot.shadow.bias = lamp.shadow.bias = -0.002
        for (const node of list) node.receiveShadow = true
        const blocks = [[0.7, 1.4, 1.5], [-1.5, 0.6, 1.2]].map(place => { const block = new Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), basic({ color: 0x404040 })); block.position.set(...place); block.castShadow = true; return block })
        scene.add(...blocks)
      }
    }
    if (kind >= 78) {
      const wall = new Mesh(new THREE.PlaneGeometry(7, 5), basic({ map: t(5) }))
      wall.position.z = -2
      scene.add(wall)
    }
    if (kind === 81) for (const node of list) node.position.x *= 0.5
    if (kind === 19) { const front = new Mesh(new THREE.PlaneGeometry(2, 1), basic({ color: 0x404040 })); front.position.z = 1.5; scene.add(front) }
    if (kind === 92 || kind === 93) { scene.fogNode = T.fog(T.vec3(0.2, 0.5, T.uv().x), T.rangeFogFactor(3, 6)); if (kind === 93) scene.children.at(-1).material.fog = false }
    if (kind === 100) {
      const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js')
      scene.add((await new GLTFLoader().parseAsync(window.MODEL, '')).scene)
    }
    if (kind === 46) scene.fog = new THREE.Fog(0x4080c0, 3, 7)
    renderer.setClearColor(0x204060, 1)
    const target = new THREE.RenderTarget(96, 64, { stencilBuffer: kind === 20 })
    for (let frame = 1; frame <= 3; frame++) {
      list.forEach((node, i) => node.rotation.set(0.3 + 0.05 * frame, 0.6 * i - 0.3, 0.1))
      if (frame === 2) {
        if (kind === 31) uniform.value = 1
        if (kind === 100) {
          const model = scene.getObjectByName('Model'), place = model.geometry.attributes.position
          model.morphTargetInfluences[0] = 1
          place.setXYZ(0, -0.9, -0.2, 0.1)
          place.needsUpdate = true
        }
        if (kind === 50) { material.map = t(3); material.color.set(0x80ff80) }
        if (kind === 51) { material.map = null; material.side = THREE.BackSide; material.needsUpdate = true }
        if (kind === 41) { material.shininess = 90; material.specular.set(0xffffff); material.emissive.set(0x200020) }
      }
      // r188 draws a shadow map once for each animation frame.
      await new Promise(requestAnimationFrame)
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
    }
    const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 96, 64)
    target.dispose()
    await renderer.dispose()
    return new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength)
  }
  const mine = await ours(), other = await theirs()
  device.destroy()
  // Ours, r188 and the difference, side by side.
  const canvas = Object.assign(document.createElement('canvas'), { width: 288, height: 64 }), context = canvas.getContext('2d'), opaque = f => { const list = new Uint8ClampedArray(96 * 64 * 4).map((_, i) => i % 4 === 3 ? 255 : f(i)); return new ImageData(list, 96, 64) }
  context.putImageData(opaque(i => mine.pixels[i]), 0, 0)
  context.putImageData(opaque(i => other[i]), 96, 0)
  context.putImageData(opaque(i => Math.abs(mine.pixels[i] - other[i]) * 8), 192, 0)
  const seen = new Set()
  for (let n = 0; n < other.length; n += 4) seen.add(other.slice(n, n + 3).join())
  return { share: other.length === mine.pixels.length ? other.filter((v, n) => Math.abs(v - mine.pixels[n]) <= 2).length / other.length : 0, live: mine.live, changes: mine.changes, pixels: Array.from(mine.pixels), errors, colors: seen.size, png: canvas.toDataURL() }
}
