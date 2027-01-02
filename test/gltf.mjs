import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { browser } from './reference/browser.mjs'

// node test/gltf.mjs picture: the pictures of a model in assets/models/ and refused escapes, on both hosts.
if (process.argv[2] === 'picture') {
  const { run } = await import('./gltf-picture.mjs')
  await run(process.argv[3])
  await new Promise(done => process.stdout.write('', done))
  process.exit(0)
}

const models = readdirSync('test/gltf/models').filter(name => /\.(glb|gltf)$/.test(name)).sort()
assert(models.length >= 8, `expected the sample models, found ${models.length}`)

// Compressed models of the r188 examples: meshopt with KTX2 pictures, and DRACO.
const CACHE = '.tools/official-r188/models/gltf'
for (const name of ['facecap.glb', 'coffeemat.glb', 'IridescentDishWithOlives.glb']) {
  if (!existsSync(`${CACHE}/${name}`)) {
    const answer = await fetch(`https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/models/gltf/${name}`)
    assert(answer.ok, `${name}: ${answer.status}`)
    mkdirSync(CACHE, { recursive: true })
    writeFileSync(`${CACHE}/${name}`, Buffer.from(await answer.arrayBuffer()))
  }
  models.push(name)
}
const modelBytes = name => readFileSync(`${existsSync(`${CACHE}/${name}`) ? CACHE : 'test/gltf/models'}/${name}`)

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/gltf', 'gltf_test.root', 'dist/gltf.wasm'], { stdio: 'inherit' })
const wasmBytes = readFileSync('dist/gltf.wasm')
const { instance: { exports: e } } = await WebAssembly.instantiate(wasmBytes)
e.__wasm_call_ctors()
const inputPtr = e.blood_alloc(1 << 23, 16)
const outCap = 1 << 23
const outPtr = e.blood_alloc(outCap * 8, 16)
assert(inputPtr && outPtr)

function wasmCall(fn, bytes, ...args) {
  new Uint8Array(e.memory.buffer, inputPtr, bytes.length).set(bytes)
  const n = e[fn](inputPtr, bytes.length, ...args, outPtr, outCap)
  assert(n > 0 && n <= outCap, `${fn} returned ${n}`)
  const values = Array.from(new Float64Array(e.memory.buffer, outPtr, n))
  assert(fn !== 'dump' || values[0] !== -1, `${fn}: ${String.fromCharCode(...values.slice(2, 300))}`)
  return values
}

// Streams of the meshoptimizer 1.3.0 encoder (test/gltf/meshopt.json), decoded by Blood and by the decoder of r188.
await MeshoptDecoder.ready
{
  const cases = JSON.parse(readFileSync('test/gltf/meshopt.json', 'utf8'))
  const MODES = ['ATTRIBUTES', 'TRIANGLES', 'INDICES'], FILTERS = ['NONE', 'OCTAHEDRAL', 'QUATERNION', 'EXPONENTIAL', 'COLOR']
  for (const { name, mode, filter, count, size, data } of cases) {
    const bytes = Buffer.from(data, 'base64'), expected = new Uint8Array(count * size)
    MeshoptDecoder.decodeGltfBuffer(expected, count, size, bytes, mode, filter)
    assert.deepEqual(Uint8Array.from(wasmCall('meshopt', bytes, count, size, MODES.indexOf(mode), FILTERS.indexOf(filter))), expected, name)
    // A stream that ends early must fail, not read outside.
    new Uint8Array(e.memory.buffer, inputPtr, bytes.length).set(bytes)
    for (const length of [0, 1, bytes.length >> 1, bytes.length - 1]) assert.equal(e.meshopt(inputPtr, length, count, size, MODES.indexOf(mode), FILTERS.indexOf(filter), outPtr, outCap), 0, `${name} cut at ${length}`)
  }
  console.log(`${cases.length} meshopt streams matched r188`)
}

// ---------- r188 mirror of test/gltf/main.blood ----------

const mirrorHelpers = `  const encoder = new TextEncoder()
  const out = []
  const put = v => out.push(v)
  const putBool = v => out.push(v ? 1 : 0)
  const putStr = s => { out.push(s.length); for (const b of encoder.encode(s)) out.push(b) }
  const putMatrix = m => { for (let i = 0; i < 16; i++) put(m.elements[i]) }
  const putAttribute = a => {
    put(a.itemSize); putBool(a.normalized); put(a.count)
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) put(a.getComponent(i, k))
  }
  const putGeometry = g => {
    putBool(g.morphTargetsRelative)
    const names = Object.keys(g.attributes).sort()
    put(names.length)
    for (const name of names) { putStr(name); putAttribute(g.attributes[name]) }
    if (g.index) { put(1); putAttribute(g.index) } else put(0)
    const morphNames = Object.keys(g.morphAttributes).sort()
    put(morphNames.length)
    for (const name of morphNames) {
      putStr(name)
      const targets = g.morphAttributes[name]
      put(targets.length)
      for (const target of targets) putAttribute(target)
    }
    const { boundingBox: box, boundingSphere: sphere } = g
    if (box) { put(1); for (const v of [...box.min, ...box.max]) put(v) } else put(0)
    if (sphere) { put(1); for (const v of [...sphere.center, sphere.radius]) put(v) } else put(0)
  }
  const color = c => { put(c.r); put(c.g); put(c.b) }
  const putTexture = t => {
    putStr(t.name); put(t.wrapS); put(t.wrapT); put(t.magFilter); put(t.minFilter); put(t.anisotropy)
    put(t.mapping); put(t.channel); putBool(t.flipY); putBool(t.generateMipmaps); putStr(t.colorSpace)
    put(t.rotation); put(t.offset.x); put(t.offset.y); put(t.repeat.x); put(t.repeat.y); put(t.center.x); put(t.center.y)
    for (let i = 0; i < 9; i++) put(t.matrix.elements[i])
  }
  const putMap = m => { if (m) { put(1); putTexture(m) } else put(0) }
  const putMaterial = m => {
    putStr(m.type); putStr(m.name); color(m.color); put(m.opacity); putBool(m.transparent); put(m.alphaTest)
    putBool(m.depthWrite); put(m.side); putBool(m.vertexColors)
    const standard = !!m.isMeshStandardMaterial
    const physical = !!m.isMeshPhysicalMaterial
    putMap(m.map)
    if (standard || !!m.isMeshBasicMaterial) { putMap(m.alphaMap); putMap(m.aoMap); put(m.aoMapIntensity) }
    putBool(standard); putBool(physical)
    if (standard) {
      put(m.metalness); putMap(m.metalnessMap); put(m.roughness); putMap(m.roughnessMap)
      color(m.emissive); put(m.emissiveIntensity); putMap(m.emissiveMap); putBool(m.flatShading)
      putMap(m.normalMap); put(m.normalScale.x); put(m.normalScale.y); putMap(m.bumpMap); put(m.bumpScale)
    }
    if (physical) {
      put(m.clearcoat); putMap(m.clearcoatMap); put(m.clearcoatRoughness); putMap(m.clearcoatRoughnessMap)
      putMap(m.clearcoatNormalMap); put(m.clearcoatNormalScale.x); put(m.clearcoatNormalScale.y)
      put(m.sheen); color(m.sheenColor); putMap(m.sheenColorMap); put(m.sheenRoughness); putMap(m.sheenRoughnessMap)
      put(m.transmission); putMap(m.transmissionMap); put(m.thickness); putMap(m.thicknessMap)
      put(m.attenuationDistance); color(m.attenuationColor); put(m.ior)
      put(m.specularIntensity); putMap(m.specularIntensityMap); color(m.specularColor); putMap(m.specularColorMap)
      put(m.iridescence); put(m.iridescenceIOR); put(m.iridescenceThicknessMinimum); put(m.iridescenceThicknessMaximum)
      putMap(m.iridescenceMap); putMap(m.iridescenceThicknessMap)
      put(m.anisotropy); put(m.anisotropyRotation); putMap(m.anisotropyMap); put(m.dispersion)
      put(m.diffuseRoughness); putMap(m.diffuseRoughnessMap)
    }
  }
  const putSkeleton = mesh => {
    const sk = mesh.skeleton
    put(sk.bones.length)
    for (const bone of sk.bones) putStr(bone.name)
    put(sk.boneInverses.length)
    for (const inv of sk.boneInverses) putMatrix(inv)
    putMatrix(mesh.bindMatrix); putStr(mesh.bindMode)
    sk.update()
    put(sk.boneMatrices.length)
    for (const v of sk.boneMatrices) put(v)
  }
  const putNode = node => {
    putStr(node.type); putStr(node.name); putMatrix(node.matrixWorld)
    put(node.children.length)
    for (const child of node.children) putNode(child)
    if (node.isMesh || node.isPoints || node.isLine) {
      putGeometry(node.geometry); putMaterial(node.material)
      if (node.morphTargetInfluences) { put(1); put(node.morphTargetInfluences.length); for (const v of node.morphTargetInfluences) put(v) } else put(0)
      if (node.morphTargetDictionary) {
        const keys = Object.keys(node.morphTargetDictionary).sort()
        put(1); put(keys.length)
        for (const k of keys) { putStr(k); put(node.morphTargetDictionary[k]) }
      } else put(0)
      if (node.isSkinnedMesh && node.skeleton) { put(1); putSkeleton(node) } else put(0)
    } else put(0)
    if (node.isInstancedMesh) {
      put(1); put(node.count)
      const m = new THREE.Matrix4()
      for (let i = 0; i < node.count; i++) { node.getMatrixAt(i, m); putMatrix(m) }
    } else put(0)
    if (node.isCamera) {
      put(1)
      if (node.isPerspectiveCamera) { put(1); put(node.fov); put(node.aspect); put(node.near); put(node.far) }
      else if (node.isOrthographicCamera) { put(2); put(node.left); put(node.right); put(node.top); put(node.bottom); put(node.near); put(node.far) }
      else put(0)
    } else put(0)
    if (node.isLight) {
      put(1); color(node.color); put(node.intensity)
      if (node.isPointLight || node.isSpotLight) { put(node.distance); put(node.decay) }
      if (node.isSpotLight) { put(node.angle); put(node.penumbra) }
      if (node.target) putMatrix(node.target.matrixWorld)
    } else put(0)
  }`

const mirror = `
async (bytes, clipIndex, seconds) => {
  const { GLTFLoader } = await import('/examples/jsm/loaders/GLTFLoader.js')
  const THREE = await import('three')
  const gltf = await (await fullLoader()).parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
${mirrorHelpers}
    if (clipIndex === undefined) {
    const scenes = gltf.scenes
    gltf.scene.updateMatrixWorld(true)
    putStr(gltf.asset.version)
    put(scenes.length)
    for (const scene of scenes) { scene.updateMatrixWorld(true); putNode(scene) }
    put(gltf.cameras.length)
    for (const camera of gltf.cameras) { putStr(camera.name); putMatrix(camera.matrixWorld) }
    put(gltf.animations.length)
    for (const clip of gltf.animations) {
      putStr(clip.name); put(clip.duration)
      const tracks = Array.from(clip.tracks)
      put(tracks.length)
      for (const track of tracks) {
        putStr(track.name.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>'))
        const cubic = track.createInterpolant && track.createInterpolant.name === 'InterpolantFactoryMethodGLTFCubicSpline'
        const interpolation = cubic ? 2303 : track.getInterpolation()
        put(interpolation)
        if (interpolation !== 2303) {
          put(track.getValueSize())
          put(track.times.length); for (const v of track.times) put(v)
          put(track.values.length); for (const v of track.values) put(v)
        } else { put(0); put(0) }
      }
    }
    return out
  }
  const root = gltf.scene
  if (clipIndex < gltf.animations.length) {
    const mixer = new THREE.AnimationMixer(root)
    mixer.clipAction(gltf.animations[clipIndex]).play()
    mixer.setTime(seconds)
  }
  root.updateMatrixWorld(true)
  const nodes = []
  root.traverse(node => nodes.push(node))
  put(nodes.length)
  for (const node of nodes) {
    putStr(node.name); putMatrix(node.matrixWorld)
    if (node.isMesh) {
      if (node.morphTargetInfluences) { put(1); put(node.morphTargetInfluences.length); for (const v of node.morphTargetInfluences) put(v) } else put(0)
      if (node.isSkinnedMesh && node.skeleton) {
        node.skeleton.update()
        put(node.skeleton.boneMatrices.length)
        for (const v of node.skeleton.boneMatrices) put(v)
      } else put(0)
    } else { put(0); put(0) }
  }
  return out
}`

const probeHelpers = `
  const putBytesSummary = bytes => {
    put(bytes.length)
    let sum = 0
    for (let i = 0; i < bytes.length; i++) sum += bytes[i]
    put(sum)
    if (bytes.length) { put(bytes[0]); put(bytes[bytes.length - 1]) } else { put(-1); put(-1) }
  }
  const putObjectTree = node => { node.updateMatrixWorld(true); putNode(node) }
  const putSkeletonOnly = sk => {
    put(sk.bones.length)
    for (const bone of sk.bones) putStr(bone.name)
    put(sk.boneInverses.length)
    for (const inv of sk.boneInverses) putMatrix(inv)
    for (const bone of sk.bones) bone.updateMatrixWorld(true)
    sk.update()
    put(sk.boneMatrices.length)
    for (const v of sk.boneMatrices) put(v)
  }
  const putClip = clip => {
    putStr(clip.name); put(clip.duration)
    const tracks = Array.from(clip.tracks)
    put(tracks.length)
    for (const track of tracks) {
      putStr(track.name.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>'))
      const cubic = track.createInterpolant && track.createInterpolant.name === 'InterpolantFactoryMethodGLTFCubicSpline'
      const interpolation = cubic ? 2303 : track.getInterpolation()
      put(interpolation)
      if (interpolation !== 2303) {
        put(track.getValueSize())
        put(track.times.length); for (const v of track.times) put(v)
        put(track.values.length); for (const v of track.values) put(v)
      } else { put(0); put(0) }
    }
  }
  const putDep = (type, dep) => {
    if (type === 'scene') { put(1); putObjectTree(dep) }
    else if (type === 'node') { put(2); putObjectTree(dep) }
    else if (type === 'mesh') { put(3); putObjectTree(dep) }
    else if (type === 'material') { put(4); putMaterial(dep) }
    else if (type === 'texture') { put(5); putTexture(dep) }
    else if (type === 'animation') { put(6); putClip(dep) }
    else if (type === 'camera') { put(7); putObjectTree(dep) }
    else if (type === 'skin') { put(8); putSkeletonOnly(dep) }
    else if (type === 'accessor') { put(9); putAttribute(dep) }
    else if (type === 'buffer') { put(10); putBytesSummary(new Uint8Array(dep)) }
    else if (type === 'bufferView') { put(11); putBytesSummary(new Uint8Array(dep)) }
    else if (type === 'light') { put(12); putObjectTree(dep) }
  }
`

const probeMirror = `
async (bytes, kind) => {
  const { GLTFLoader } = await import('/examples/jsm/loaders/GLTFLoader.js')
  const THREE = await import('three')
${mirrorHelpers}
${probeHelpers}
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  if (kind === 'new') {
    const ParserCtor = (await new GLTFLoader().parseAsync(ab, '')).parser.constructor
    const parser = new ParserCtor({asset:{version:'2.0'}}, {path:'base/', crossOrigin:'use-credentials', priority:'low', cache:'no-store', withCredentials:true})
    const o = parser.options
    putStr(o.path); putStr(o.crossOrigin); putStr(o.priority); putStr(o.cache); putBool(o.withCredentials)
    putStr(parser.json.asset.version)
    const fl = parser.fileLoader
    putStr(fl.responseType); putStr(fl.priority); putStr(fl.cache); putBool(fl.withCredentials); putStr(fl.crossOrigin)
    putBool(fl.manager === THREE.DefaultLoadingManager)
    const tl = parser.textureLoader
    putBool(!!tl.isImageBitmapLoader); putStr(tl.priority); putStr(tl.cache); putStr(tl.crossOrigin); putBool(tl.withCredentials)
    putBool(tl.manager === THREE.DefaultLoadingManager)
    return out
  }
  if (kind === 'errors') {
    let errMsg = null
    await new Promise(resolve => new GLTFLoader().parse(ab, '', () => resolve(), e => { errMsg = e.message; resolve() }))
    if (errMsg === null) put(-1); else putStr(errMsg)
    try { await new GLTFLoader().parseAsync(ab, ''); putStr('OK') } catch (e) { putStr(e.message) }
    return out
  }
  if (kind === 'loaderapi') {
    const BUILTIN = new Set(['KHR_materials_clearcoat','KHR_materials_diffuse_roughness','KHR_materials_dispersion','KHR_texture_basisu','EXT_texture_webp','EXT_texture_avif','KHR_materials_sheen','KHR_materials_transmission','KHR_materials_volume','KHR_materials_ior','KHR_materials_emissive_strength','KHR_materials_specular','KHR_materials_iridescence','KHR_materials_anisotropy','EXT_materials_bump','KHR_lights_punctual','EXT_meshopt_compression','KHR_meshopt_compression','EXT_mesh_gpu_instancing'])
    const loader = new GLTFLoader()
    putBool(loader.manager === THREE.DefaultLoadingManager)
    const manager = new THREE.LoadingManager()
    putBool(new GLTFLoader(manager).manager === manager)
    const l = new GLTFLoader()
    putBool(l.dracoLoader == null); putBool(l.ktx2Loader == null); putBool(l.meshoptDecoder == null)
    const draco = {}, ktx2 = {}, meshopt = {}
    const afterDraco = l.setDRACOLoader(draco)
    putBool(l.dracoLoader != null); putBool(l.dracoLoader === draco); putBool(afterDraco.dracoLoader === draco)
    const afterKtx2 = l.setKTX2Loader(ktx2)
    putBool(afterKtx2.ktx2Loader === ktx2)
    const afterMeshopt = l.setMeshoptDecoder(meshopt)
    putBool(afterMeshopt.meshoptDecoder === meshopt)
    l.setDRACOLoader(null); putBool(l.dracoLoader == null)
    l.setKTX2Loader(null); putBool(l.ktx2Loader == null)
    l.setMeshoptDecoder(null); putBool(l.meshoptDecoder == null)
    const callback = parser => ({ name: 'TestPlugin', afterRoot(gltf) { gltf.scene.name += '!' } })
    const registered = new GLTFLoader()
    registered.register(callback)
    const gltf = await registered.parseAsync(ab, '')
    putStr(gltf.scene.name)
    put(Object.keys(gltf.parser.extensions).length)
    putBool('TestPlugin' in gltf.parser.extensions)
    const customPlugins = Object.keys(gltf.parser.plugins).filter(n => !BUILTIN.has(n)).sort()
    put(customPlugins.length)
    putStr(customPlugins[0] || '')
    const p = gltf.parser
    p.setExtensions({Foo: true, Bar: true})
    const setExts = Object.keys(p.extensions).sort()
    put(setExts.length); for (const e of setExts) putStr(e)
    p.setPlugins({SetPlugin: {name: 'SetPlugin'}})
    const setPlugins = Object.keys(p.plugins).sort()
    put(setPlugins.length); putStr(setPlugins[0] || '')
    let captured = ''
    const ret = await new Promise((resolve, reject) => p.parse(g => { captured = g.scene.name; resolve(g) }, reject))
    putStr(captured); putStr(ret.scene.name); put(ret.scenes.length); put(ret.animations.length); put(ret.cameras.length); putStr(ret.asset.version)
    registered.unregister(callback)
    const gltf2 = await registered.parseAsync(ab, '')
    putStr(gltf2.scene.name)
    put(Object.keys(gltf2.parser.extensions).length)
    putBool('TestPlugin' in gltf2.parser.extensions)
    const custom2 = Object.keys(gltf2.parser.plugins).filter(n => !BUILTIN.has(n))
    put(custom2.length)
    let onloadName = null, onerrorMsg = null
    await new Promise(resolve => new GLTFLoader().parse(ab, 'glb/', g => { onloadName = g.scene.name; resolve() }, e => { onerrorMsg = e.message; resolve() }))
    if (onloadName === null) put(-1); else putStr(onloadName)
    if (onerrorMsg === null) put(-1); else putStr(onerrorMsg)
    const gltf3 = await new GLTFLoader().parseAsync(ab, 'glb/')
    putStr(gltf3.scene.name)
    return out
  }
  const parsePath = kind === 'parser' ? 'glb/base/' : ''
  const gltf = await new GLTFLoader().parseAsync(ab, parsePath)
  const parser = gltf.parser
  const doc = parser.json
  if (kind === 'parser') {
    const options = parser.options
    putStr(options.path); putStr(options.crossOrigin); putStr(options.priority); putStr(options.cache); putBool(options.withCredentials)
    putStr(doc.asset.version)
    for (const k of ['scenes','nodes','meshes','materials','accessors','buffers','bufferViews','images','textures','samplers','skins','cameras','animations'])
      put((doc[k] || []).length)
    const ext = Object.keys(parser.extensions).sort()
    put(ext.length); for (const e of ext) putStr(e)
    const fl = parser.fileLoader
    putStr(fl.responseType); putStr(fl.priority); putStr(fl.cache); putBool(fl.withCredentials); putStr(fl.crossOrigin)
    const tl = parser.textureLoader
    putBool(!!tl.isImageBitmapLoader); putStr(tl.priority); putStr(tl.cache); putStr(tl.crossOrigin); putBool(tl.withCredentials)
    const refText = v => v === undefined ? '-' : String(v)
    const keys = []
    for (const [obj, ref] of parser.associations) {
      const kind = obj.isObject3D ? 'node' : obj.isMaterial ? 'material' : 'texture'
      const r = ref || {}
      keys.push([kind, obj.name || '', refText(r.materials), refText(r.nodes), refText(r.textures), refText(r.meshes), refText(r.primitives)].join('|'))
    }
    keys.sort()
    put(parser.associations.size); put(keys.length)
    for (const key of keys) putStr(key)
    const types = ['scene','node','mesh','material','texture','accessor','buffer','bufferView','skin','animation','camera']
    for (const t of types) put((await parser.getDependencies(t)).length)
    return out
  }
  if (kind === 'deps') {
    const types = ['scene','node','mesh','material','texture','accessor','buffer','bufferView','skin','animation','camera']
    for (const type of types) {
      const list = await parser.getDependencies(type)
      put(list.length)
      const again = await parser.getDependencies(type)
      if (again.length) putDep(type, await parser.getDependency(type, 0))
    }
    const lights = doc.extensions?.KHR_lights_punctual?.lights
    if (lights && lights.length) putDep('light', await parser.getDependency('light', 0))
    put((await parser.getDependencies('bogus')).length)
    try { await parser.getDependency('bogus', 0); put(0) } catch (e) { put(1) }
    return out
  }
  putBytesSummary(new Uint8Array(await parser.loadBuffer(0)))
  putBytesSummary(new Uint8Array(await parser.loadBufferView(0)))
  putAttribute(await parser.loadAccessor(0))
  putMaterial(await parser.loadMaterial(0))
  putObjectTree(await parser.loadMesh(0))
  const nodeMesh = await parser.createNodeMesh(0)
  if (nodeMesh) { put(1); putObjectTree(nodeMesh) } else put(0)
  putObjectTree(await parser.loadNode(0))
  putObjectTree(await parser.loadScene(0))
  if (doc.cameras && doc.cameras.length) putObjectTree(await parser.loadCamera(0)); else put(0)
  if (doc.skins && doc.skins.length) putSkeletonOnly(await parser.loadSkin(0)); else put(0)
  if (doc.animations && doc.animations.length) putClip(await parser.loadAnimation(0)); else put(0)
  if (doc.meshes && doc.meshes.length) {
    const geoms = await parser.loadGeometries(doc.meshes[0].primitives)
    put(geoms.length); for (const g of geoms) putGeometry(g)
  } else put(0)
  for (const name of ['dup','dup','a.b c','a.b c','unique']) putStr(parser.createUniqueName(name))
  const materials = doc.materials || []
  put(materials.length)
  for (let i = 0; i < materials.length; i++) putStr(parser.getMaterialType(i).name)
  if (doc.textures && doc.textures.length) {
    putTexture(await parser.loadTexture(0))
    const sourceIndex = doc.textures[0].source ?? 0
    const tl = parser.textureLoader
    putTexture(await parser.loadTextureImage(0, sourceIndex, tl))
    putTexture(await parser.loadImageSource(sourceIndex, tl))
    const mapParams = {}
    const assigned = await parser.assignTexture(mapParams, 'map', { index: 0 }, THREE.SRGBColorSpace)
    if (assigned) { put(1); putTexture(assigned) } else put(0)
    putMaterial(new THREE.MeshStandardMaterial(mapParams))
  } else put(0)
  if (doc.meshes && doc.meshes.length && doc.materials && doc.materials.length) {
    const geoms = await parser.loadGeometries(doc.meshes[0].primitives)
    const m = await parser.loadMaterial(0)
    const mesh = new THREE.Mesh(geoms[0], m)
    parser.assignFinalMaterial(mesh)
    putMaterial(mesh.material)
  } else put(0)
  return out
}
`

function compare(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: length ${actual.length} expected ${expected.length}`)
  for (let i = 0; i < expected.length; i++) {
    const x = expected[i]
    const a = actual[i]
    const ok = x === 0 || !Number.isFinite(x) ? Object.is(x, a) : Math.abs(x - a) <= 1e-5 * (1 + Math.abs(x))
    if (!ok) assert.fail(`${label}: slot ${i} got ${a} expected ${x}\n  actual:   ${actual.slice(Math.max(0,i-12),i+12).join(',')}\n  expected: ${expected.slice(Math.max(0,i-12),i+12).join(',')}`)
  }
}

// Synthetic glTF exercising the r188 extensions: unlit, physical material fields,
// texture transform, normalized and interleaved accessors, quantized positions,
// cameras and KHR_lights_punctual.
function makeExtensionGlb() {
  const chunks = []
  let offset = 0
  const views = []
  function align() { while (offset % 4) { chunks.push(Buffer.alloc(1)); offset++ } }
  function addView(bytes, stride) {
    align()
    const view = { buffer: 0, byteOffset: offset, byteLength: bytes.length }
    if (stride !== undefined) view.byteStride = stride
    views.push(view)
    chunks.push(bytes)
    offset += bytes.length
    return views.length - 1
  }
  const f32 = values => Buffer.from(new Float32Array(values).buffer)
  const u16 = values => Buffer.from(new Uint16Array(values).buffer)
  const i16 = values => Buffer.from(new Int16Array(values).buffer)
  const pos = [0,0,0, 1,0,0, 1,1,0, 0,1,0]
  const normal = [0,0,1, 0,0,1, 0,0,1, 0,0,1]
  const uv0 = [0,0, 1,0, 1,1, 0,1]
  const uv1 = [0,0, 0.5,0, 0.5,0.5, 0,0.5]
  const idx = [0,1,2, 0,2,3]
  const color = [255,128,0,255, 255,128,0,255, 255,128,0,255, 255,128,0,255]
  const quantPos = [-16384,0,0, 16384,0,0, 16384,16384,0, -16384,16384,0]
  const quantUv = [0,0, 65535,0, 65535,65535, 0,65535]
  const inter = []
  for (let i = 0; i < 4; i++) inter.push(...pos.slice(i*3, i*3+3), ...normal.slice(i*3, i*3+3))
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  const vPos = addView(f32(pos))
  const vNormal = addView(f32(normal))
  const vUv0 = addView(f32(uv0))
  const vUv1 = addView(f32(uv1))
  const vIdx = addView(u16(idx))
  const vColor = addView(Buffer.from(color))
  const vQuantPos = addView(i16(quantPos))
  const vQuantUv = addView(u16(quantUv))
  const vInter = addView(f32(inter), 24)
  const vPng = addView(png)
  const extensionsUsed = ['KHR_lights_punctual', 'KHR_texture_transform', 'KHR_materials_unlit', 'KHR_mesh_quantization',
    'KHR_materials_clearcoat', 'KHR_materials_diffuse_roughness', 'KHR_materials_dispersion', 'KHR_materials_emissive_strength',
    'KHR_materials_ior', 'KHR_materials_sheen', 'KHR_materials_specular', 'KHR_materials_transmission',
    'KHR_materials_iridescence', 'KHR_materials_anisotropy', 'KHR_materials_volume', 'EXT_materials_bump']
  const json = {
    asset: { version: '2.0', generator: 'threeblood-test' },
    scene: 0,
    extensionsUsed,
    extensions: { KHR_lights_punctual: { lights: [
      { type: 'directional', color: [1, 0.9, 0.8], intensity: 3, name: 'Sun' },
      { type: 'point', color: [0.2, 0.5, 1], intensity: 2, range: 7, name: 'Bulb' },
      { type: 'spot', color: [1, 0.3, 0.1], intensity: 4, range: 12, spot: { innerConeAngle: 0.2, outerConeAngle: 0.7 }, name: 'Spot' }
    ] } },
    scenes: [{ name: 'ExtensionScene', nodes: [0,1,2,3,4,5,6,7,8] }],
    nodes: [
      { name: 'LitMesh', mesh: 0, translation: [1,2,3], scale: [2,2,2] },
      { name: 'UnlitMesh', mesh: 1 },
      { name: 'InterleavedMesh', mesh: 2 },
      { name: 'QuantMesh', mesh: 3 },
      { name: 'CameraPersp', camera: 0, translation: [0,1,5] },
      { name: 'CameraOrtho', camera: 1 },
      { name: 'DirLight', translation: [0,5,0], extensions: { KHR_lights_punctual: { light: 0 } } },
      { name: 'PointLight', translation: [2,0,0], extensions: { KHR_lights_punctual: { light: 1 } } },
      { name: 'SpotLight', translation: [0,0,2], extensions: { KHR_lights_punctual: { light: 2 } } }
    ],
    cameras: [
      { type: 'perspective', perspective: { aspectRatio: 1.5, yfov: 0.8, znear: 0.1, zfar: 50 } },
      { type: 'orthographic', orthographic: { xmag: 2, ymag: 1.5, znear: 0.1, zfar: 20 } }
    ],
    meshes: [
      { name: 'LitMesh', primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, TEXCOORD_1: 3, COLOR_0: 5 }, indices: 4, material: 0 }] },
      { name: 'UnlitMesh', primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 4, material: 1 }] },
      { name: 'InterleavedMesh', primitives: [{ attributes: { POSITION: 7, NORMAL: 8, TEXCOORD_0: 2 }, indices: 4, material: 2 }] },
      { name: 'QuantMesh', primitives: [{ attributes: { POSITION: 6, TEXCOORD_0: 9 }, indices: 4, material: 2 }] }
    ],
    accessors: [
      { bufferView: vPos, componentType: 5126, count: 4, type: 'VEC3', min: [0,0,0], max: [1,1,0] },
      { bufferView: vNormal, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: vUv0, componentType: 5126, count: 4, type: 'VEC2' },
      { bufferView: vUv1, componentType: 5126, count: 4, type: 'VEC2' },
      { bufferView: vIdx, componentType: 5123, count: 6, type: 'SCALAR' },
      { bufferView: vColor, componentType: 5121, count: 4, type: 'VEC4', normalized: true },
      { bufferView: vQuantPos, componentType: 5122, count: 4, type: 'VEC3', normalized: true },
      { bufferView: vInter, byteOffset: 0, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: vInter, byteOffset: 12, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: vQuantUv, componentType: 5123, count: 4, type: 'VEC2', normalized: true }
    ],
    bufferViews: views,
    buffers: [{ byteLength: offset }],
    images: [{ bufferView: vPng, mimeType: 'image/png', name: 'Img' }],
    samplers: [{ magFilter: 9728, minFilter: 9987, wrapS: 33071, wrapT: 33648 }],
    textures: [{ source: 0, sampler: 0, name: 'BaseTex' }],
    materials: [
      {
        name: 'Lit',
        pbrMetallicRoughness: {
          baseColorFactor: [0.2, 0.4, 0.6, 0.8],
          baseColorTexture: { index: 0, texCoord: 1, extensions: { KHR_texture_transform: { offset: [0.25, 0.5], rotation: 0.35, scale: [2, 3] } } },
          metallicFactor: 0.3,
          roughnessFactor: 0.7,
          metallicRoughnessTexture: { index: 0 }
        },
        normalTexture: { index: 0, scale: 0.5 },
        occlusionTexture: { index: 0, strength: 0.6 },
        emissiveFactor: [0.1, 0.2, 0.3],
        alphaMode: 'MASK',
        alphaCutoff: 0.35,
        doubleSided: true,
        extensions: {
          KHR_materials_emissive_strength: { emissiveStrength: 4.5 },
          KHR_materials_clearcoat: { clearcoatFactor: 0.4, clearcoatRoughnessFactor: 0.2, clearcoatNormalTexture: { index: 0, scale: 0.8 } },
          KHR_materials_sheen: { sheenColorFactor: [0.5, 0.6, 0.7], sheenRoughnessFactor: 0.35 },
          KHR_materials_transmission: { transmissionFactor: 0.6 },
          KHR_materials_volume: { thicknessFactor: 2, attenuationDistance: 3, attenuationColor: [0.8, 0.9, 1] },
          KHR_materials_ior: { ior: 1.7 },
          KHR_materials_specular: { specularFactor: 0.8, specularColorFactor: [0.9, 0.8, 0.7] },
          KHR_materials_iridescence: { iridescenceFactor: 0.9, iridescenceIor: 1.5, iridescenceThicknessMinimum: 100, iridescenceThicknessMaximum: 400 },
          KHR_materials_anisotropy: { anisotropyStrength: 0.7, anisotropyRotation: 0.4 },
          KHR_materials_dispersion: { dispersion: 0.5 },
          KHR_materials_diffuse_roughness: { diffuseRoughnessFactor: 0.6 },
          EXT_materials_bump: { bumpFactor: 0.8, bumpTexture: { index: 0 } }
        }
      },
      {
        name: 'Unlit',
        pbrMetallicRoughness: { baseColorFactor: [0.8, 0.2, 0.1, 0.5], baseColorTexture: { index: 0 } },
        alphaMode: 'BLEND',
        extensions: { KHR_materials_unlit: {} }
      },
      {
        name: 'Plain',
        pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.9 }
      }
    ]
  }
  const jsonRaw = Buffer.from(JSON.stringify(json), 'utf8')
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4
  const jsonBytes = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)])
  const binRaw = Buffer.concat(chunks)
  const binBytes = Buffer.concat([binRaw, Buffer.alloc((4 - (binRaw.length % 4)) % 4)])
  const total = 12 + 8 + jsonBytes.length + 8 + binBytes.length
  const out = Buffer.alloc(total)
  out.writeUInt32LE(0x46546c67, 0)
  out.writeUInt32LE(2, 4)
  out.writeUInt32LE(total, 8)
  out.writeUInt32LE(jsonBytes.length, 12)
  out.writeUInt32LE(0x4e4f534a, 16)
  jsonBytes.copy(out, 20)
  const binHeader = 20 + jsonBytes.length
  out.writeUInt32LE(binBytes.length, binHeader)
  out.writeUInt32LE(0x004e4942, binHeader + 4)
  binBytes.copy(out, binHeader + 8)
  return out
}

// Synthetic glTF for core loader paths not in the Khronos samples: STEP and
// CUBICSPLINE animation, points and line primitive modes, shared meshes and two scenes.
function makeCoreGlb() {
  const chunks = []
  let offset = 0
  const views = []
  function addView(bytes, stride) {
    while (offset % 4) { chunks.push(Buffer.alloc(1)); offset++ }
    const view = { buffer: 0, byteOffset: offset, byteLength: bytes.length }
    if (stride !== undefined) view.byteStride = stride
    views.push(view); chunks.push(bytes); offset += bytes.length
    return views.length - 1
  }
  const f32 = values => Buffer.from(new Float32Array(values).buffer)
  const u16 = values => Buffer.from(new Uint16Array(values).buffer)
  const positions = [0,0,0, 1,0,0, 1,1,0, 0,1,0]
  const indices = [0,1,2,3]
  const times = [0,1]
  const stepValues = [0,0,0, 2,0,0]
  const cubicValues = [
    0,0,0,  0,0,0,  2,1,0,
    1,-1,0, 3,0,0,  0,0,0
  ]
  const vPos = addView(f32(positions))
  const vIdx = addView(u16(indices))
  const vTimes = addView(f32(times))
  const vStep = addView(f32(stepValues))
  const vCubic = addView(f32(cubicValues))
  const json = {
    asset: { version: '2.0' },
    scenes: [
      { name: 'CoreScene', nodes: [0,1,2,3,4,5,6,7,8,9] },
      { name: 'SecondScene', nodes: [10] }
    ],
    scene: 0,
    nodes: [
      { name: 'StepNode' },
      { name: 'CubicNode' },
      { name: 'ShareA', mesh: 0 },
      { name: 'ShareB', mesh: 0 },
      { name: 'PointsNode', mesh: 1 },
      { name: 'LinesNode', mesh: 2 },
      { name: 'LineLoopNode', mesh: 3 },
      { name: 'LineStripNode', mesh: 4 },
      { name: 'TriStripNode', mesh: 5 },
      { name: 'TriFanNode', mesh: 6 },
      { name: 'SceneTwoMesh', mesh: 0 }
    ],
    meshes: [
      { name: 'SharedMesh', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] },
      { name: 'PointsMesh', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 0 }] },
      { name: 'LinesMesh', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 1 }] },
      { name: 'LineLoopMesh', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 2 }] },
      { name: 'LineStripMesh', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 3 }] },
      { name: 'TriStripMesh', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 5 }] },
      { name: 'TriFanMesh', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 6 }] }
    ],
    materials: [{ name: 'CoreMat', pbrMetallicRoughness: { baseColorFactor: [0.7, 0.5, 0.3, 1], metallicFactor: 0.2, roughnessFactor: 0.8 } }],
    accessors: [
      { bufferView: vPos, componentType: 5126, count: 4, type: 'VEC3', min: [0,0,0], max: [1,1,0] },
      { bufferView: vIdx, componentType: 5123, count: 4, type: 'SCALAR' },
      { bufferView: vTimes, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: vStep, componentType: 5126, count: 2, type: 'VEC3' },
      { bufferView: vCubic, componentType: 5126, count: 6, type: 'VEC3' }
    ],
    bufferViews: views,
    buffers: [{ byteLength: offset }],
    animations: [{
      name: 'InterpClip',
      samplers: [
        { input: 2, output: 3, interpolation: 'STEP' },
        { input: 2, output: 4, interpolation: 'CUBICSPLINE' }
      ],
      channels: [
        { sampler: 0, target: { node: 0, path: 'translation' } },
        { sampler: 1, target: { node: 1, path: 'translation' } }
      ]
    }]
  }
  const jsonRaw = Buffer.from(JSON.stringify(json), 'utf8')
  const jsonBytes = Buffer.concat([jsonRaw, Buffer.alloc((4 - jsonRaw.length % 4) % 4, 0x20)])
  const binRaw = Buffer.concat(chunks)
  const binBytes = Buffer.concat([binRaw, Buffer.alloc((4 - binRaw.length % 4) % 4)])
  const total = 12 + 8 + jsonBytes.length + 8 + binBytes.length
  const out = Buffer.alloc(total)
  out.writeUInt32LE(0x46546c67, 0)
  out.writeUInt32LE(2, 4)
  out.writeUInt32LE(total, 8)
  out.writeUInt32LE(jsonBytes.length, 12)
  out.writeUInt32LE(0x4e4f534a, 16)
  jsonBytes.copy(out, 20)
  const binHeader = 20 + jsonBytes.length
  out.writeUInt32LE(binBytes.length, binHeader)
  out.writeUInt32LE(0x004e4942, binHeader + 4)
  binBytes.copy(out, binHeader + 8)
  return out
}

// Synthetic glTF with an unsupported version, for the parse and parseAsync error paths.
function makeBadVersionGlb() {
  const raw = Buffer.from(JSON.stringify({ asset: { version: '1.0' } }), 'utf8')
  const json = Buffer.concat([raw, Buffer.alloc((4 - raw.length % 4) % 4, 0x20)])
  const out = Buffer.alloc(12 + 8 + json.length)
  out.writeUInt32LE(0x46546c67, 0)
  out.writeUInt32LE(2, 4)
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(json.length, 12)
  out.writeUInt32LE(0x4e4f534a, 16)
  json.copy(out, 20)
  return out
}

// A GLB with one triangle and two morph targets. edit changes the document, and add gives the index of a new accessor.
function makeMorphGlb(edit = () => {}, padding = 0) {
  const chunks = [], bufferViews = [], accessors = []
  let offset = 0
  const add = (values, type, size, range = {}) => {
    const bytes = Buffer.from(new Float32Array(values).buffer)
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length })
    chunks.push(bytes); offset += bytes.length
    return accessors.push({ bufferView: bufferViews.length - 1, componentType: 5126, count: values.length / size, type, ...range }) - 1
  }
  const position = add([0,0,0, 1,0,0, 0,1,0], 'VEC3', 3, { min: [0,0,0], max: [1,1,0] })
  const left = add([-5,0,0, 0,0,0, 0,0,0], 'VEC3', 3, { min: [-5,0,0], max: [0,0,0] })
  const up = add([0,2,0, 0,0,0, 0,0,0], 'VEC3', 3, { min: [0,0,0], max: [0,2,0] })
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Morph', mesh: 0 }, { name: 'Loose' }],
    meshes: [{ name: 'MorphMesh', primitives: [{ attributes: { POSITION: position }, targets: [{ POSITION: left }, { POSITION: up }] }] }],
    accessors, bufferViews
  }
  edit(json, add)
  json.buffers = [{ byteLength: offset + padding }]
  const text = Buffer.from(JSON.stringify(json))
  const jsonBytes = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)])
  const head = Buffer.alloc(20), binHead = Buffer.alloc(8)
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + jsonBytes.length + offset + padding, 8)
  head.writeUInt32LE(jsonBytes.length, 12); head.writeUInt32LE(0x4e4f534a, 16)
  binHead.writeUInt32LE(offset + padding, 0); binHead.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([head, jsonBytes, binHead, ...chunks, Buffer.alloc(padding)])
}
// CUBICSPLINE keys with unequal times, two values for each key of the weights, and a rotation.
const splineBytes = makeMorphGlb((json, add) => {
  const input = add([0, 1, 3], 'SCALAR', 1, { min: [0], max: [3] })
  const weights = add([0,0, .1,.9, .5,-.5,  .2,.3, .8,.2, -.4,.6,  .1,.1, .3,.7, .2,.1], 'SCALAR', 1)
  const h = Math.SQRT1_2
  const rotation = add([0,0,0,0, 0,0,0,1, .6,0,.3,0,  0,.5,0,0, h,0,0,h, 0,.7,0,0,  .2,0,0,0, 0,h,0,h, 0,0,0,0], 'VEC4', 4)
  json.animations = [{ name: 'Spline',
    samplers: [{ input, output: weights, interpolation: 'CUBICSPLINE' }, { input, output: rotation, interpolation: 'CUBICSPLINE' }],
    channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }, { sampler: 1, target: { node: 0, path: 'rotation' } }] }]
})
// A material whose picture comes from an extension. fallback is the picture of the texture itself.
const withTexture = (json, extension, source, mimeType, fallback) => {
  json.images = [{ bufferView: 0, mimeType }]
  json.extensionsUsed = [extension]
  json.textures = [{ source: fallback, extensions: { [extension]: { source } } }]
  json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }]
  json.meshes[0].primitives[0].material = 0
}

const extensionBytes = makeExtensionGlb()
const coreBytes = makeCoreGlb()
const badVersionBytes = makeBadVersionGlb()

async function freshProbe(fn, bytes, ...extra) {
  const { instance: { exports: e } } = await WebAssembly.instantiate(wasmBytes)
  e.__wasm_call_ctors()
  const ip = bytes ? e.blood_alloc(bytes.length + 16, 16) : 0
  const cap = 1 << 20
  const op = e.blood_alloc(cap * 8, 16)
  if (bytes) new Uint8Array(e.memory.buffer, ip, bytes.length).set(bytes)
  const n = e[fn](...(bytes ? [ip, bytes.length] : []), ...extra, op, cap)
  assert(n > 0 && n <= cap, `${fn} returned ${n}`)
  return Array.from(new Float64Array(e.memory.buffer, op, n))
}

// PRD-066 case 5: addresses inside a model decode %XX first, allow a space and a parent folder, and refuse escapes.
{
  const withPicture = uri => makeMorphGlb(json => {
    json.images = [{ uri }]
    json.textures = [{ source: 0 }]
    json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }]
    json.meshes[0].primitives[0].material = 0
  })
  for (const uri of ['My%20Tex.png', '../tex.png', '%2e%2e/tex.png']) {
    const values = await freshProbe('modelFiles', withPicture(uri), 1)
    assert.equal(values[0], 1, `${uri} should load from models/: ${String.fromCharCode(...values.slice(2))}`)
  }
  for (const uri of ['../../x.png', '%2e%2e/%2e%2e/x.png', 'a%2fb.png', 'a%5cb.png', '%ZZ.png', 'a%25.png', '../x.png']) {
    const values = await freshProbe('modelFiles', withPicture(uri), uri === '../x.png' ? 0 : 1)
    assert.equal(values[0], -1, `${uri} should be refused`)
  }
  console.log('model file addresses passed')
}

await browser('node_modules/three', async page => {
  await page.addScriptTag({type:'importmap',content:JSON.stringify({imports:{three:'/build/three.webgpu.js'}})})
  const mirrorProbe = async (bytes, kind) => {
    const base64 = bytes.toString('base64')
    return page.evaluate(async ({ base64, probeMirror, kind }) => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const fn = (0, eval)(probeMirror)
      return fn(bytes, kind)
    }, { base64, probeMirror, kind })
  }
  await page.evaluate(() => {
    let made
    globalThis.fullLoader = async () => {
      const { GLTFLoader } = await import('/examples/jsm/loaders/GLTFLoader.js')
      if (!made) {
        const { DRACOLoader } = await import('/examples/jsm/loaders/DRACOLoader.js')
        const { KTX2Loader } = await import('/examples/jsm/loaders/KTX2Loader.js')
        const { MeshoptDecoder } = await import('/examples/jsm/libs/meshopt_decoder.module.js')
        const ktx2 = new KTX2Loader().setTranscoderPath('/examples/jsm/libs/basis/')
        ktx2.workerConfig = { astcSupported: false, etc1Supported: false, etc2Supported: false, dxtSupported: false, bptcSupported: false, pvrtcSupported: false }
        made = { draco: new DRACOLoader().setDecoderPath('/examples/jsm/libs/draco/gltf/'), ktx2, MeshoptDecoder }
      }
      return new GLTFLoader().setDRACOLoader(made.draco).setKTX2Loader(made.ktx2).setMeshoptDecoder(made.MeshoptDecoder)
    }
  })
  for (const name of models) {
    const bytes = modelBytes(name)
    const base64 = bytes.toString('base64')
    const actual = wasmCall('dump', bytes)
    const expected = await page.evaluate(async ({ base64, mirror }) => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const fn = (0, eval)(mirror)
      return fn(bytes)
    }, { base64, mirror })
    compare(actual, expected, name)
    // Sample every animation of the model at two times.
    const poses = await page.evaluate(async ({ base64, mirror }) => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const fn = (0, eval)(mirror)
      const { GLTFLoader } = await import('/examples/jsm/loaders/GLTFLoader.js')
      const gltf = await (await fullLoader()).parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
      const results = []
      for (let clip = 0; clip < gltf.animations.length; clip++) {
        for (const seconds of [0.17, 0.43]) results.push({ clip, seconds, values: await fn(bytes, clip, seconds) })
      }
      return results
    }, { base64, mirror })
    for (const p of poses) {
      compare(wasmCall('pose', bytes, p.clip, p.seconds), p.values, `${name} clip ${p.clip} at ${p.seconds}s`)
    }
    console.log(`ok ${name}: ${expected.length} values, ${poses.length} poses`)
  }
  // Synthetic extension fixture.
  {
    const actual = wasmCall('dump', extensionBytes)
    const expected = await page.evaluate(async ({ base64, mirror }) => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const fn = (0, eval)(mirror)
      return fn(bytes)
    }, { base64: extensionBytes.toString('base64'), mirror })
    compare(actual, expected, 'extensions fixture')
    console.log(`ok extensions fixture: ${expected.length} values`)
  }
  // Synthetic core fixture: animation interpolation, primitive modes, shared meshes and two scenes.
  {
    const actual = wasmCall('dump', coreBytes)
    const expected = await page.evaluate(async ({ base64, mirror }) => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const fn = (0, eval)(mirror)
      return fn(bytes)
    }, { base64: coreBytes.toString('base64'), mirror })
    compare(actual, expected, 'core fixture')
    const poses = await page.evaluate(async ({ base64, mirror }) => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const fn = (0, eval)(mirror)
      const results = []
      for (const seconds of [0.17, 0.43]) results.push({ clip: 0, seconds, values: await fn(bytes, 0, seconds) })
      return results
    }, { base64: coreBytes.toString('base64'), mirror })
    for (const p of poses) compare(wasmCall('pose', coreBytes, p.clip, p.seconds), p.values, `core fixture at ${p.seconds}s`)
    console.log(`ok core fixture: ${expected.length} values, ${poses.length} poses`)
  }
  // Two morph targets: bounds, and a cubic clip at the keys and between them.
  {
    const base64 = splineBytes.toString('base64')
    const run = args => page.evaluate(({ base64, mirror, args }) =>
      (0, eval)(mirror)(Uint8Array.from(atob(base64), c => c.charCodeAt(0)), ...args), { base64, mirror, args })
    compare(wasmCall('dump', splineBytes), await run([]), 'morph fixture')
    for (const seconds of [0, .5, 1.3, 2]) compare(wasmCall('pose', splineBytes, 0, seconds), await run([0, seconds]), `morph fixture at ${seconds}s`)
    console.log('ok morph fixture: bounds and 4 cubic poses')
  }
  // A picture that does not exist is an error in r188. Here it must be one too, and not a trap.
  for (const name of ['EXT_texture_webp', 'EXT_texture_avif']) {
    const bytes = makeMorphGlb(json => withTexture(json, name, 9, 'image/jpeg', 0))
    const refused = await page.evaluate(async base64 => {
      try { await (await fullLoader()).parseAsync(Uint8Array.from(atob(base64), c => c.charCodeAt(0)).buffer, '') } catch { return true }
      return false
    }, bytes.toString('base64'))
    assert(refused, `${name}: r188 loads a missing picture`)
    assert.equal((await freshProbe('dump', bytes))[0], -1, `${name}: a missing picture gives no error`)
    console.log(`ok ${name}: a missing picture is an error`)
  }
  // PRD-066 Phase 2: valid files that r188 loads also load here (cases 6 to 9).
  {
    const run = bytes => page.evaluate(async ({ base64, mirror }) => {
      const data = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      return (0, eval)(mirror)(data)
    }, { base64: bytes.toString('base64'), mirror })
    // Case 6: a buffer of 65 MiB. The document is the small morph fixture with padding, so r188 dumps the same.
    {
      const small = makeMorphGlb()
      const large = makeMorphGlb(undefined, 65 << 20)
      compare(await freshProbe('dump', large), await run(small), '65 MiB buffer')
      console.log('ok 65 MiB buffer')
    }
    // Case 7: a KHR_animation_pointer channel has no node, so r188 skips it.
    {
      const bytes = makeMorphGlb((json, add) => {
        const input = add([0, 1], 'SCALAR', 1)
        const output = add([0, 1], 'SCALAR', 1)
        json.extensionsUsed = ['KHR_animation_pointer']
        json.animations = [{ samplers: [{ input, output }], channels: [{ sampler: 0, target: { path: 'pointer', extensions: { KHR_animation_pointer: { pointer: '/nodes/0/x' } } } }] }]
      })
      compare(wasmCall('dump', bytes), await run(bytes), 'KHR_animation_pointer channel')
      console.log('ok KHR_animation_pointer channel')
    }
    // Case 8: a node outside all scenes gets its track, as in r188.
    {
      const bytes = makeMorphGlb((json, add) => {
        const input = add([0, 1], 'SCALAR', 1)
        const output = add([0, 0, 0, 1, 0, 0], 'VEC3', 3)
        json.animations = [{ samplers: [{ input, output }], channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }] }]
      })
      compare(wasmCall('dump', bytes), await run(bytes), 'animated node outside the scenes')
      console.log('ok animated node outside the scenes')
    }
    // Case 9: a damaged KTX2 picture and a missing KTX2 file leave their map out, as in r188.
    {
      const bytes = makeMorphGlb(json => withTexture(json, 'KHR_texture_basisu', 0, 'image/ktx2', 0))
      compare(wasmCall('dump', bytes), await run(bytes), 'damaged KTX2 picture')
      console.log('ok damaged KTX2 picture')
    }
    {
      const bytes = makeMorphGlb(json => {
        json.images = [{ uri: 'missing.ktx2' }]
        json.extensionsUsed = ['KHR_texture_basisu']
        json.textures = [{ source: 0, extensions: { KHR_texture_basisu: { source: 0 } } }]
        json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }]
        json.meshes[0].primitives[0].material = 0
      })
      compare(wasmCall('dump', bytes), await run(bytes), 'missing KTX2 file')
      console.log('ok missing KTX2 file')
    }
    // Case 9: abort while the only KTX2 file of a model is on its way. The app gets the error and no model.
    {
      const bytes = makeMorphGlb(json => {
        json.images = [{ uri: 'missing.ktx2' }]
        json.extensionsUsed = ['KHR_texture_basisu']
        json.textures = [{ source: 0, extensions: { KHR_texture_basisu: { source: 0 } } }]
        json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }]
        json.meshes[0].primitives[0].material = 0
      })
      const values = await freshProbe('probeAbortKtx2', bytes)
      assert.equal(values[0], 0, 'an aborted model load gave a model')
      assert.equal(String.fromCharCode(...values.slice(2, 2 + values[1])), 'AbortError: the load was aborted')
      console.log('ok aborted KTX2 model load')
    }
  }
  // Parser and dependency API probes.
  const probeModels = [
    ['Box.glb', readFileSync('test/gltf/models/Box.glb')],
    ['BoxTextured.glb', readFileSync('test/gltf/models/BoxTextured.glb')],
    ['RiggedSimple.glb', readFileSync('test/gltf/models/RiggedSimple.glb')],
    ['AnimatedMorphCube.glb', readFileSync('test/gltf/models/AnimatedMorphCube.glb')],
    ['extensions fixture', extensionBytes]
  ]
  for (const [name, bytes] of probeModels) {
    for (const [fn, kind] of [['probeParser', 'parser'], ['probeDeps', 'deps'], ['probeLoaders', 'loaders']]) {
      const actual = await freshProbe(fn, bytes)
      const expected = await mirrorProbe(bytes, kind)
      compare(actual, expected, `${kind} ${name}`)
    }
  }
  // GLTFLoader setup, setters, register/unregister, parse, parseAsync and GLTFParser.new.
  {
    const box = readFileSync('test/gltf/models/Box.glb')
    compare(await freshProbe('probeLoaderApi', box), await mirrorProbe(box, 'loaderapi'), 'loader api')
    compare(await freshProbe('probeNewParser', null), await mirrorProbe(box, 'new'), 'parser new')
    compare(await freshProbe('probeErrors', badVersionBytes), await mirrorProbe(badVersionBytes, 'errors'), 'parse errors')
  }
  // GLTFLoader.load refuses unsafe paths synchronously and leaves a plain file path pending.
  {
    const values = await freshProbe('probeLoadPaths', null)
    const paths = ['../warden.glb', 'a/../warden.glb', '//server/x.glb', 'https://x/a.glb', 'a%2fb.glb', 'a\\b.glb', '/a.glb', 'a.png']
    let at = 0
    for (let i = 0; i < 7; i++) {
      const len = values[at++]
      assert(len > 0, `path ${i} was not refused`)
      const text = String.fromCharCode(...values.slice(at, at + len))
      at += len
      assert.equal(text, 'Cannot load ' + paths[i], `path ${i} error`)
    }
    assert.equal(values[at], -1, 'a plain png path is not refused synchronously')
    console.log('GLTFLoader.load path policy passed')
  }
  console.log('GLTF parser API probes matched r188')
})
console.log('GLTF model dumps, animation poses and API probes matched r188')

// Compare the loaded Khronos scenes independently of material and texture decoding.
await browser('.', async page => {
  await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: '/node_modules/three/build/three.webgpu.js' } }) })
  for (const name of models.filter(name => existsSync('test/gltf/models/' + name))) {
    const share = await page.evaluate(async name => {
      const T = await import('three')
      const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js')
      const { executor } = await import('/host/web/gpu/exec.js')
      const data = await (await fetch('/test/gltf/models/' + name)).arrayBuffer()
      const asset = await new GLTFLoader().parseAsync(data, '')
      const scene = new T.Scene()
      scene.add(asset.scene)
      scene.overrideMaterial = new T.MeshNormalMaterial()
      const { center, radius: r } = new T.Box3().setFromObject(scene).getBoundingSphere(new T.Sphere())
      const camera = new T.PerspectiveCamera(45, 1, r * .01, r * 10)
      camera.position.copy(center).add(new T.Vector3(r, r * .6, r * 2.6))
      camera.lookAt(center)
      const renderer = new T.WebGPURenderer({ antialias: false })
      await renderer.init()
      renderer.setSize(192, 192)
      const device = renderer.backend.device
      const { instance: { exports: e } } = await WebAssembly.instantiateStreaming(fetch('/dist/gltf.wasm'))
      e.__wasm_call_ctors()
      const input = e.blood_alloc(data.byteLength, 16), out = e.blood_alloc(64, 16)
      new Uint8Array(e.memory.buffer, input, data.byteLength).set(new Uint8Array(data))
      const canvas = document.createElement('canvas')
      const fail = message => { throw Error(message) }
      const exec = executor(device, canvas, e.memory, () => {}, fail)
      if (e.picture(input, data.byteLength, ...center.toArray(), r, out, 16) !== 16) fail(name)
      const pixels = canvas => {
        const copy = document.createElement('canvas')
        copy.width = copy.height = 192
        const context = copy.getContext('2d')
        context.drawImage(canvas, 0, 0)
        return context.getImageData(0, 0, 192, 192).data
      }
      renderer.render(scene, camera)
      const ref = pixels(renderer.domElement)
      await exec.execute(new Uint32Array(e.memory.buffer, out, 16).slice())
      const got = pixels(canvas)
      let same = 0, visible = 0
      for (let i = 0; i < ref.length; i += 4) {
        if (ref[i] || ref[i + 1] || ref[i + 2]) visible++
        if ([0, 1, 2].every(c => Math.abs(ref[i + c] - got[i + c]) <= 4)) same++
      }
      exec.dispose()
      await renderer.dispose()
      device.destroy()
      if (!visible) fail(name + ' empty reference')
      return same * 4 / ref.length
    }, name)
    console.log(name, 'picture', (share * 100).toFixed(2) + '%')
    assert(share >= .999, name + ' picture differs from r188')
  }
})
