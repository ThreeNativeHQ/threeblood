// PRD-003 AC-6: the state of WebGPURenderer and what it does to the picture, against r188 in one page.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { browser } from './reference/browser.mjs'

const root = mkdtempSync(join(tmpdir(), 'renderer-'))
try {
  execFileSync('tools/runtime/build', ['test/renderer', 'renderer_test.root', join(root, 'app.wasm')], { stdio: 'inherit' })
  symlinkSync(resolve('host'), join(root, 'host'))
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
  await browser(root, async page => {
    const build = '/node_modules/three/build/three.webgpu.js'
    await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: build, 'three/webgpu': build, 'three/tsl': '/node_modules/three/build/three.tsl.js' } }) })
    const cases = await page.evaluate(compare)
    let pixels = 0, values = 0
    for (const { kind, ours, theirs } of cases) {
      const wrong = ours.pixels.filter((v, i) => Math.abs(v - theirs.pixels[i]) > 1).length
      assert.equal(ours.pixels.length, theirs.pixels.length, `case ${kind}: size`)
      assert.equal(wrong, 0, `case ${kind}: ${wrong} of ${ours.pixels.length} channels differ from r188`)
      assert(new Set(new Uint32Array(Uint8Array.from(ours.pixels).buffer)).size > 1, `case ${kind}: empty picture`)
      for (const name of Object.keys(theirs.values)) {
        assert(Math.abs(ours.values[name] - theirs.values[name]) < 1e-9, `case ${kind}: ${name} is ${ours.values[name]}, r188 has ${theirs.values[name]}`)
        values++
      }
      // compile() prepares the materials that the callbacks select, and r188 makes one more pipeline at the first draw.
      if (kind === 32) { assert.equal(ours.compiled[2], 0, 'case 32: new pipelines after compile()'); theirs.compiled[2] = 0 }
      assert.deepEqual(ours.compiled.map(v => +(+v).toFixed(9)), theirs.compiled.map(v => +(+v).toFixed(9)), `case ${kind}: pipelines of compile() and of the render() after it`)
      pixels += ours.pixels.length / 4
    }
    // Each group setting shows in the picture.
    assert.equal(new Set(cases.slice(18, 26).map(c => c.ours.pixels.join())).size, 8)
    console.log(`${cases.length} renderer cases match r188: ${pixels} pixels and ${values} values`)
  })
} finally { rmSync(root, { recursive: true, force: true }) }

// Runs in the page.
async function compare() {
  const THREE = await import('/node_modules/three/build/three.webgpu.js')
  const { CSMShadowNode } = await import('/node_modules/three/examples/jsm/csm/CSMShadowNode.js')
  const { executor } = await import('/host/web/gpu/exec.js')
  const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'))
  e.__wasm_call_ctors()
  const out = e.blood_alloc(1024, 16), errors = []
  const device = await (await navigator.gpu.requestAdapter()).requestDevice()
  device.onuncapturederror = event => errors.push(event.error.message)
  const read = canvas => {
    const context = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')
    context.drawImage(canvas, 0, 0)
    return [...context.getImageData(0, 0, canvas.width, canvas.height).data]
  }
  // Counts the new pipelines.
  let pipelines = 0
  for (const name of ['createRenderPipeline', 'createRenderPipelineAsync']) {
    const run = GPUDevice.prototype[name]
    GPUDevice.prototype[name] = function (...args) { pipelines++; return run.apply(this, args) }
  }
  const NAMES = ['isRenderer', 'isWebGPURenderer', 'alpha', 'depth', 'stencil', 'reversedDepthBuffer', 'autoClear', 'autoClearColor', 'autoClearDepth', 'autoClearStencil',
    'sortObjects', 'opaque', 'transparent', 'initialized', 'hasInitialized', 'getScissorTest', 'samples', 'coordinateSystem', 'getMaxAnisotropy', 'getClearStencil',
    'getPixelRatio', 'getClearAlpha', 'getClearDepth', 'width', 'height', 'bufferWidth', 'bufferHeight', 'viewX', 'viewY', 'viewW', 'viewH', 'cutX', 'cutY', 'cutW', 'cutH',
    'red', 'green', 'blue', 'calls', 'renderCalls', 'frameCalls', 'drawCalls', 'computeCalls', 'geometries', 'triangles', 'points', 'lines',
    'isClippingGroup', 'isBundleGroup', 'enabled', 'clipIntersection', 'clipShadows', 'planes', 'version']

  // After this the canvas has a new texture.
  const present = async canvas => {
    document.body.append(canvas)
    for (let n = 0; n < 3; n++) await new Promise(requestAnimationFrame)
  }
  // The cases that draw after compile().
  const COMPILED = [0, 28, 32]

  async function ours(kind) {
    const canvas = document.createElement('canvas')
    const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(`case ${kind}: ${text}`))
    const step = async (name, app) => {
      if (e[name](app, out, 16) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
    }
    const app = e.make(kind)
    await step('draw', app)
    if (kind >= 33) await present(canvas)
    // A second frame starts from the state of the first one.
    await step('draw', app)
    // Without a present between them the cascades of r188 do not advance.
    if (kind >= 36) { await present(canvas); await step('draw', app) }
    const draws = e.draws(app)
    const pixels = read(canvas)
    canvas.remove()
    await step('finish', app)
    const second = e.make(kind)
    pipelines = 0
    await step('compiled', second)
    const compiled = [pipelines > 0, e.trace(second)]
    pipelines = 0
    if (COMPILED.includes(kind)) { await step('draw', second); compiled.push(pipelines, e.trace(second)) }
    await step('finish', second)
    const third = e.make(kind), count = e.values(third, out, 128)
    const list = new Float64Array(e.memory.buffer, out, count)
    const values = Object.fromEntries(NAMES.map((name, i) => [name, list[i]]))
    // Case 67 changes no caster: Blood keeps its shadow map and r188 draws it again, so only the picture counts.
    if (kind >= 36 && kind !== 67) values.secondDraws = draws
    await step('finish', third)
    if (exec.live() !== 0) errors.push(`case ${kind}: ${exec.live()} objects after dispose()`)
    exec.dispose()
    return { pixels, values, compiled }
  }
  // compile() also makes the pipeline that copies the still shadow casters, which a frame needs when a moving caster comes later.
  async function lateCaster(kind) {
    const canvas = document.createElement('canvas')
    const exec = executor(device, canvas, e.memory, () => {}, text => errors.push(`case ${kind}: ${text}`))
    const app = e.make(kind), made = []
    for (const name of ['compiled', 'draw', 'draw', 'draw', 'draw', 'draw', 'finish']) {
      pipelines = 0
      if (e[name](app, out, 16) !== 16) throw Error('The frame does not fit')
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
      made.push(pipelines)
    }
    exec.dispose()
    if (made[0] === 0 || made[3] + made[4] + made[5] !== 0) errors.push(`case ${kind}: new pipelines in compile(), two frames, three frames with a late caster and dispose(): ${made}`)
  }
  async function theirs(kind) {
    const { Mesh, BoxGeometry, MeshBasicMaterial, Scene, PerspectiveCamera } = THREE
    const parameters = { 5: { antialias: true }, 6: { alpha: false }, 7: { depth: false }, 29: { depth: false }, 30: { depth: false }, 31: { samples: 8 }, 8: { stencil: true }, 26: { stencil: true }, 9: { reversedDepthBuffer: true } }[kind] ?? {}
    async function open() {
      const canvas = document.createElement('canvas')
      canvas.width = 300
      canvas.height = 150
      const renderer = new THREE.WebGPURenderer({ canvas, ...parameters })
      if (kind < 33 || kind >= 36) renderer.outputColorSpace = THREE.LinearSRGBColorSpace
      await renderer.init()
      renderer.setSize(64, 64)
      renderer.setClearColor(0x204060, kind === 6 ? 0.25 : 1)
      const scene = new Scene(), other = new Scene(), camera = new PerspectiveCamera(50, 1, 0.1, 100)
      camera.position.z = 4
      const mesh = (scene, size, color, x, y, z, opacity = 1) => {
        const node = new Mesh(new BoxGeometry(size, size, 0.1), new MeshBasicMaterial({ color, opacity, transparent: opacity < 1 }))
        node.position.set(x, y, z)
        scene.add(node)
      }
      if (kind === 23 || kind === 24 || kind === 46 || kind === 47 || kind >= 66 && kind < 70) {
        camera.position.set(0, 2, 4)
        camera.lookAt(0, -0.5, 0)
        return { canvas, renderer, scene, other, camera, group: shadows(scene, renderer, camera) }
      }
      if (kind >= 36) {
        mesh(scene, 0.7, 0xffcc00, -0.9, 0, 0)
        mesh(scene, 1, 0x33aa55, 0.5, 0, 0)
        const node = scene.children[1]
        if (kind === 45) {
          node.material = [node.material, new MeshBasicMaterial({ color: 0x3366ee })]
          node.geometry.clearGroups()
          node.geometry.addGroup(0, 36, 0)
        }
        if (kind >= 70 && kind < 73) {
          const many = new THREE.InstancedMesh(new BoxGeometry(0.4, 0.4, 0.1), new MeshBasicMaterial({ color: 0xffffff }), 2), m = new THREE.Matrix4()
          for (let k = 0; k < 2; k++) many.setMatrixAt(k, m.makeTranslation(k - 0.5, -0.9, 0))
          if (kind === 72) for (let k = 0; k < 2; k++) many.setColorAt(k, new THREE.Color(0x2222ff))
          scene.add(many)
        }
        return { canvas, renderer, scene, other, camera }
      }
      if (kind >= 18 && kind < 26 || kind === 27) {
        const group = groups(scene, mesh)
        if (kind === 27) for (const child of group.children) child.onBeforeRender = tint
        return { canvas, renderer, scene, other, camera, group }
      }
      if (kind === 29 || kind === 30) {
        mesh(scene, 1.4, 0xcc4422, -0.4, -0.3, -0.5)
        const many = new THREE.InstancedMesh(new BoxGeometry(1.5, 1.5, 0.1), new MeshBasicMaterial({ color: 0x2222ff }), 1)
        many.setMatrixAt(0, new THREE.Matrix4())
        scene.add(many)
        mesh(scene, 1.6, 0x22cc44, 0.4, 0.3, 0.5)
        return { canvas, renderer, scene, other, camera }
      }
      mesh(scene, 1.4, 0xcc4422, -0.4, -0.3, 0.5)
      mesh(scene, 1.6, 0x22cc44, 0.4, 0.3, -0.5)
      mesh(scene, 1.0, 0xffffff, 0.2, -0.4, 1.0, 0.5)
      mesh(scene, 1.0, 0x2222ff, 0.4, -0.2, 0.8, 0.5)
      mesh(other, 1.2, 0xffee00, 0.5, 0.5, 0.0)
      if (kind === 28) for (const child of scene.children) child.onBeforeRender = tint
      if (kind === 32) for (const child of scene.children) child.onBeforeRender = (_renderer, scene, _camera, _geometry, material) => {
        scene.renderOrder = scene.renderOrder * 2 + material.color.g
        if (material.color.r < 0.1 && !scene.overrideMaterial) scene.overrideMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff })
      }
      return { canvas, renderer, scene, other, camera }
    }
    const plane = (x, y, z, constant) => new THREE.Plane(new THREE.Vector3(x, y, z), constant)
    function groups(scene, mesh) {
      const group = kind === 25 ? new THREE.BundleGroup() : new THREE.ClippingGroup()
      scene.add(group)
      mesh(scene, 1.0, 0xffee00, -0.9, 0.9, -1.0)
      mesh(group, 1.4, 0xcc4422, -0.4, -0.3, 0.5)
      mesh(group, 1.6, 0x22cc44, 0.4, 0.3, -0.5)
      mesh(group, 1.0, 0xffffff, 0.2, -0.4, 1.0, 0.5)
      if (kind === 25) { group.needsUpdate = true; return group }
      group.clippingPlanes = [plane(1, 0, 0, 0.3), plane(0, -1, 0, 0.4)]
      if (kind === 19) group.clipIntersection = true
      if (kind === 20) {
        group.clippingPlanes = [plane(-1, 0, 0, 0.5)]
        const inner = new THREE.ClippingGroup(), last = new THREE.ClippingGroup()
        inner.clippingPlanes = [plane(1, 0, 0, 0.11), plane(0.6, 0.8, 0, 0.213)]
        inner.clipIntersection = true
        group.add(inner)
        mesh(inner, 2.0, 0x4488ff, 0, 0, 0.7)
        last.clippingPlanes = [plane(0, 1, 0, 0.7)]
        inner.add(last)
        mesh(last, 1.8, 0xff88ff, -0.2, -0.2, 0.9)
      }
      if (kind === 22) {
        const material = new MeshBasicMaterial({ color: 0x8844cc })
        for (let i = 0; i < 2; i++) {
          const own = new THREE.ClippingGroup(), node = new Mesh(new BoxGeometry(0.5, 1.6, 0.1), material)
          own.clippingPlanes = [plane(0, 1, 0, i === 0 ? 0.2 : -0.3)]
          node.position.set(i * 0.7 - 0.3, 0, 1.2)
          own.add(node)
          const many = new THREE.InstancedMesh(new BoxGeometry(0.2, 1.2, 0.1), material, 2), m = new THREE.Matrix4()
          for (let k = 0; k < 2; k++) many.setMatrixAt(k, m.makeTranslation(i * 0.7 - 1 + k * 0.25, 0.1, 1.3))
          own.add(many)
          scene.add(own)
        }
      }
      return group
    }
    function shadows(scene, renderer, camera) {
      renderer.shadowMap.enabled = true
      const sun = new THREE.DirectionalLight(0xffffff, 3)
      sun.position.set(3, 6, 5)
      sun.castShadow = true
      sun.shadow.mapSize.set(512, 512)
      sun.shadow.shadowNode = new CSMShadowNode(sun, { cascades: 2, maxFar: 20, mode: 'custom', lightMargin: 20, customSplitsCallback: (n, near, far, target) => target.push(0.4, 1) })
      scene.add(sun)
      const floor = new Mesh(new BoxGeometry(6, 0.2, 6), new THREE.MeshStandardMaterial({ color: 0xcccccc }))
      floor.position.y = -1.2
      floor.receiveShadow = true
      scene.add(floor)
      const group = kind >= 36 ? new THREE.Group() : new THREE.ClippingGroup()
      if (kind < 36) {
        group.clippingPlanes = [plane(1, 0, 0, 0)]
        group.clipShadows = kind === 23
      }
      const caster = new Mesh(new BoxGeometry(1.6, 1.2, 0.4), new THREE.MeshStandardMaterial({ color: 0xcc4422 }))
      caster.castShadow = true
      group.add(caster)
      scene.add(group)
      return group
    }
    const holes = () => { const map = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255, 0, 0, 0, 255]), 2, 2); map.needsUpdate = true; return map }
    const byId = (a, b) => b.id - a.id
    const tint = (_renderer, _scene, _camera, _geometry, material) => { material.color.b = 0.75 }
    function frame(app) {
      const { renderer, scene, other, camera, group } = app
      app.frames = (app.frames ?? 0) + 1
      if (kind === 75 && app.frames === 2) scene.children[1].geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(100, 0, 0), 0.1)
      if (kind === 80 && app.frames === 1) scene.children[1].layers.set(1)
      // From case 85 on both meshes have a callback in each frame, and the third frame changes a material once.
      // Case 90 changes the red in the second frame and restores it in the third one. The callback of case 91 changes nothing.
      const turn = (_r, _s, _c, _g, material) => { material.color.r = 1 - material.color.r }
      if (kind === 90 && app.frames === 2) scene.children[1].onBeforeRender = turn
      if (kind >= 85 && kind < 92 && kind !== 90 && app.frames === 1) {
        if (kind === 89) scene.children[1].material = scene.children[0].material
        if (kind === 86) scene.children[1].material.transparent = true
        for (const child of scene.children) child.onBeforeRender = kind === 89 ? turn : kind === 91 ? () => {} : tint
      }
      // From case 92 on an override takes the position node, the alpha test and the maps of the material that it covers.
      if (kind === 93 && app.frames === 1) { Object.assign(scene.children[1].material, { alphaMap: holes(), alphaTest: 0.7 }); scene.overrideMaterial = new MeshBasicMaterial({ color: 0x8844cc }) }
      // Each case edits a warmed scene once, before the second picture.
      if (kind >= 36 && app.frames === 3) {
        const node = scene.children[1]
        if (kind === 36) {
          const added = new Mesh(new BoxGeometry(0.5, 0.5, 0.1), new MeshBasicMaterial({ color: 0x3366ee }))
          added.position.y = 1
          scene.add(added)
        }
        if (kind === 37) scene.remove(node)
        if (kind === 38) node.visible = false
        if (kind === 39) node.layers.mask = 2
        if (kind === 40) node.material = new MeshBasicMaterial({ color: 0x3366ee })
        if (kind === 41) node.geometry = new BoxGeometry(0.5, 1.6, 0.1)
        if (kind === 42) node.material.needsUpdate = true
        if (kind === 43) node.geometry.setDrawRange(0, 0)
        if (kind === 44) node.onBeforeRender = (_r, _s, _c, _g, material) => { material.color.b = 0.75 }
        if (kind === 85) node.material.color.setHex(0xdd3311)
        if (kind === 86) node.material.opacity = 0.4
        if (kind === 87) node.material.side = THREE.BackSide
        if (kind === 88) node.material = new MeshBasicMaterial({ color: 0x3366ee })
        if (kind === 45) { node.geometry.clearGroups(); node.geometry.addGroup(0, 36, 1) }
        if (kind === 46) group.children[0].castShadow = false
        if (kind === 47) node.receiveShadow = false
        if (kind === 48) node.position.x = 10
        if (kind === 49) node.material.visible = false
        if (kind === 50) node.material.color.setHex(0xdd3311)
        if (kind === 51) { node.material.transparent = true; node.material.opacity = 0.4; node.material.needsUpdate = true }
        if (kind === 52) { node.matrixWorldAutoUpdate = false; node.matrixWorld.elements[13] = 0.8 }
        if (kind === 53) scene.overrideMaterial = new MeshBasicMaterial({ color: 0x8844cc })
        if (kind === 92) {
          node.material = new THREE.MeshBasicNodeMaterial({ color: 0x3366ee })
          node.material.positionNode = THREE.TSL.positionLocal.add(THREE.TSL.vec3(0, 0.6, 0))
          scene.overrideMaterial = new MeshBasicMaterial({ color: 0x8844cc })
        }
        if (kind === 93) node.material.alphaTest = 0.3
        if (kind === 94) scene.overrideMaterial = new MeshBasicMaterial({ color: 0x8844cc, alphaMap: holes(), alphaTest: 0.7 })
        if (kind === 95) { Object.assign(node.material, { displacementMap: holes(), displacementScale: 0.5 }); scene.overrideMaterial = new MeshBasicMaterial({ color: 0x8844cc }) }
        if (kind === 54) scene.fog = new THREE.Fog(0xff0000, 3, 6)
        if (kind === 55) { const p = node.geometry.attributes.position; for (let i = 0; i < 24; i++) p.setY(i, p.getY(i) * 2); p.needsUpdate = true }
        if (kind === 56) node.geometry.setAttribute('position', new BoxGeometry(0.4, 1.6, 0.1).attributes.position)
        if (kind === 57) node.copy(scene.children[0])
        if (kind === 58) { node.material.copy(new MeshBasicMaterial({ color: 0x3366ee, transparent: true, opacity: 0.5 })); node.material.needsUpdate = true }
        if (kind === 59) { scene.remove(node); node.geometry.dispose(); const added = new Mesh(new BoxGeometry(0.5, 0.5, 0.1), new MeshBasicMaterial({ color: 0x3366ee })); added.position.y = 1; scene.add(added) }
        if (kind === 60) { node.material.dispose(); node.position.y = 0.5 }
        if (kind === 61) node.scale.x = -2
        if (kind === 62) node.geometry.translate(0, 0.7, 0)
        if (kind === 63) node.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(100, 0, 0), 0.1)
        if (kind === 64) scene.background = new THREE.Color(0x664422)
        if (kind === 65) camera.position.x = 1.5
        if (kind === 66) group.children[0].position.x = 1
        if (kind === 67) scene.children[0].intensity = 1
        if (kind === 68) scene.children[0].position.set(-3, 6, 2)
        if (kind === 69) scene.children[0].visible = false
        if (kind === 70) { const many = scene.children[2]; many.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0.5, 0.9, 0)); many.instanceMatrix.needsUpdate = true }
        if (kind === 71) scene.children[2].count = 1
        if (kind === 73) { scene.clear(); const added = new Mesh(new BoxGeometry(0.5, 0.5, 0.1), new MeshBasicMaterial({ color: 0x3366ee })); added.position.y = 1; scene.add(added) }
        if (kind === 74) { const hidden = new THREE.Group(); hidden.visible = false; scene.add(hidden); hidden.attach(node) }
        if (kind === 75) node.frustumCulled = false
        if (kind === 76) node.material.side = THREE.BackSide
        if (kind === 77) node.material.colorWrite = false
        if (kind === 78) { node.material.depthWrite = false; node.material.color.setHex(0x22dd22) }
        if (kind === 79) { node.material.opacity = 0.5; node.material.alphaTest = 0.6 }
        if (kind === 80) camera.layers.enable(1)
        if (kind === 81) {
          const red = new MeshBasicMaterial({ color: 0xdd2222 })
          node.material = [red, red, red, red, new MeshBasicMaterial({ color: 0x22dd22 }), red]
        }
        if (kind === 82) {
          const eye = new PerspectiveCamera(50, 1, 0.1, 100)
          eye.position.set(1.5, 0, 4)
          app.renderer.render(scene, eye)
          node.position.y = 0.5
        }
        if (kind === 83) {
          const target = new THREE.RenderTarget(64, 64)
          app.renderer.setRenderTarget(target)
          app.renderer.render(scene, camera)
          node.position.y = 0.5
          app.renderer.setRenderTarget(null)
          target.dispose()
        }
        if (kind === 72) { const many = scene.children[2]; many.setColorAt(1, new THREE.Color(0xff2222)); many.instanceColor.needsUpdate = true }
      }
      if (kind === 21) { group.enabled = app.frames > 1; group.clippingPlanes = [plane(1, 0, 0, app.frames * 0.2 - 0.4)] }
      if (kind === 1) {
        renderer.setViewport(8, 4, 40, 50, 0.2, 0.9)
        renderer.setScissor(12, 10, 90, 30)
        renderer.setScissorTest(true)
      }
      if (kind === 2) {
        renderer.setPixelRatio(2)
        renderer.setSize(32, 32)
        renderer.setViewport(3, 5, 20, 24)
      }
      if (kind === 3 || kind === 5 || kind === 9) {
        renderer.autoClear = true
        renderer.render(scene, camera)
        renderer.autoClear = false
        renderer.render(other, camera)
        return
      }
      if (kind === 4) {
        renderer.autoClear = false
        renderer.setClearColor(0x664422, 1)
        renderer.clear()
        renderer.render(scene, camera)
        renderer.clearDepth()
        renderer.render(other, camera)
        return
      }
      if (kind >= 33 && kind < 36) {
        if (kind === 33) renderer.autoClearColor = app.frames < 2
        else renderer.autoClear = false
        if (kind === 34) renderer.transparent = false
        if (kind === 35 && app.frames === 1) renderer.clear()
        scene.position.x = app.frames * 1.2 - 1.8
      }
      if (kind === 10) renderer.opaque = false
      if (kind === 11) renderer.transparent = false
      if (kind === 12 || kind === 29) renderer.sortObjects = false
      if (kind === 13) renderer.setTransparentSort((a, b) => a.z - b.z)
      if (kind === 14 || kind === 28) {
        renderer.setOpaqueSort(byId)
        renderer.setTransparentSort(byId)
      }
      if (kind === 15) { renderer.clearDepth(); renderer.autoClearDepth = false; renderer.render(other, camera) }
      if (kind === 26) {
        renderer.setDrawingBufferSize(24, 30, 2)
        renderer.autoClear = false
        renderer.setClearColor(0x884422, 1)
        renderer.setClearAlpha(0.5)
        renderer.clearColor()
        renderer.clearDepth()
        renderer.clearStencil()
        renderer.setClearAlpha(0.75)
      }
      if (kind === 16) renderer.setClearColor(0x884422, 0.5)
      if (kind === 17) { renderer.setClearDepth(0.975); renderer.setClearStencil(3) }
      renderer.render(scene, camera)
    }
    const app = await open()
    frame(app)
    if (kind >= 33) await present(app.canvas)
    if (kind >= 36) { frame(app); await present(app.canvas); app.renderer.info.reset() }
    frame(app)
    const draws = app.renderer.info.render.drawCalls
    const pixels = read(app.canvas)
    app.canvas.remove()
    const second = await open()
    pipelines = 0
    await second.renderer.compile(second.scene, second.camera)
    await second.renderer.compileAsync(second.scene, second.camera)
    const compiled = [pipelines > 0, second.scene.renderOrder]
    pipelines = 0
    if (COMPILED.includes(kind)) { frame(second); compiled.push(pipelines, second.scene.renderOrder) }
    const third = await open(), r = third.renderer
    frame(third)
    const size = r.getSize(new THREE.Vector2()), buffer = r.getDrawingBufferSize(new THREE.Vector2())
    const view = r.getViewport(new THREE.Vector4()), cut = r.getScissor(new THREE.Vector4()), color = r.getClearColor(new THREE.Color())
    const { info } = r
    const list = [r.isRenderer, r.isWebGPURenderer, r.alpha, r.depth, r.stencil, r.reversedDepthBuffer, r.autoClear, r.autoClearColor, r.autoClearDepth, r.autoClearStencil,
      r.sortObjects, r.opaque, r.transparent, r.initialized, r.hasInitialized(), r.getScissorTest(), r.samples, r.coordinateSystem, r.getMaxAnisotropy(), r.getClearStencil(),
      r.getPixelRatio(), r.getClearAlpha(), r.getClearDepth(), size.x, size.y, buffer.x, buffer.y, view.x, view.y, view.z, view.w, cut.x, cut.y, cut.z, cut.w,
      color.r, color.g, color.b, info.calls, info.render.calls, info.render.frameCalls, info.render.drawCalls, info.compute.calls, info.memory.geometries,
      info.render.triangles, info.render.points, info.render.lines,
      ...['isClippingGroup', 'isBundleGroup', 'enabled', 'clipIntersection', 'clipShadows'].map(name => third.group?.[name] ?? false), third.group?.clippingPlanes?.length ?? 0, third.group?.version ?? 0]
    const values = Object.fromEntries(NAMES.map((name, i) => [name, Number(list[i])]))
    if (kind >= 36 && kind !== 67) values.secondDraws = draws
    for (const { renderer } of [app, second, third]) await renderer.dispose()
    return { pixels, values, compiled }
  }
  const cases = []
  for (let kind = 0; kind < 96; kind++) {
    if (kind === 84) continue
    try { cases.push({ kind, ours: await ours(kind), theirs: await theirs(kind) }) } catch (error) { throw Error(`case ${kind}: ${error.message.split("\n")[0]}`) }
  }
  await lateCaster(84)
  // hasFeature: the names of WebGPU, the two WebGL names that r188 knows, and an unknown one.
  const { FEATURES, featureBits } = await import('/host/web/gpu/app.js')
  const r = new THREE.WebGPURenderer()
  await r.init()
  e.features(featureBits(r.backend.device), out, 23)
  const flags = [...new Uint32Array(e.memory.buffer, Number(out), 23)].map(Boolean)
  const wanted = [...FEATURES, 'texture-compression-s3tc', 'texture-compression-etc1', 'no-such-feature'].map(name => r.hasFeature(name))
  if (!wanted.includes(true) || !wanted.includes(false) || flags.join() !== wanted.join()) errors.push(`hasFeature: ${flags}, r188 has ${wanted}`)
  await r.dispose()
  device.destroy()
  if (errors.length) throw Error(errors.join('\n'))
  return cases
}
