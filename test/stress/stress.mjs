// Builds the stress scene with unmodified three.js r188. Runs in the browser. This is the oracle.
import * as T from 'three/webgpu'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { LIGHT, LOOK, WORLD, layout, orbit, walk } from './layout.mjs'

/** `view: 'close'` hides all but the ground and the crowd and stands next to walker 0. */
export async function stress({ view = 'orbit', crowd = true, shadows = true, antialias = true, forceWebGL = false, width = 1280, height = 720 } = {}) {
  const data = layout(), scene = new T.Scene(), loader = new GLTFLoader()
  const [library, mannequin] = await Promise.all([
    loader.loadAsync('/fixtures/stress/meshes.gltf'), loader.loadAsync('/fixtures/stress/mannequin.glb'),
  ])
  const geometry = name => library.scene.getObjectByName(name).geometry
  const material = ([color, roughness]) => new T.MeshStandardMaterial({ color, roughness })
  const solid = (mesh, cast = true) => { mesh.castShadow = cast; mesh.receiveShadow = true; return mesh }
  scene.background = new T.Color(LIGHT.background)

  const ground = solid(new T.Mesh(geometry('Ground'), material(LOOK.ground)), false)
  ground.scale.set(WORLD * 2, 1, WORLD * 2)
  scene.add(ground)

  const dummy = new T.Object3D()
  const batch = (name, look, items, place) => {
    const mesh = solid(new T.InstancedMesh(geometry(name), material(look), items.length))
    items.forEach((item, i) => {
      dummy.position.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1)
      place(item); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix)
    })
    scene.add(mesh)
  }
  batch('Trunk', LOOK.trunk, data.trees, t => {
    dummy.position.set(t.x, 0, t.z); dummy.rotation.set(0, t.spin, 0); dummy.scale.set(1, t.height * 0.45, 1)
  })
  batch('Canopy', LOOK.canopy, data.trees, t => {
    dummy.position.set(t.x, t.height * 0.3, t.z); dummy.rotation.set(0, t.spin, 0)
    dummy.scale.set(t.height * 0.28, t.height * 0.75, t.height * 0.28)
  })
  batch('Rock', LOOK.rock, data.rocks, r => {
    dummy.position.set(r.x, r.size * 0.2, r.z); dummy.rotation.set(r.rx, r.ry, 0)
    dummy.scale.set(r.size, r.size * 0.7, r.size)
  })
  const wall = material(LOOK.wall), roofing = material(LOOK.roof)
  for (const h of data.houses) {
    const house = new T.Group(), walls = solid(new T.Mesh(geometry('House'), wall)), roof = solid(new T.Mesh(geometry('Roof'), roofing))
    walls.scale.set(h.width, h.height, h.width * 0.8)
    roof.scale.set(h.width * 0.9, h.width * 0.5, h.width * 0.75)
    roof.position.y = h.height
    house.add(walls, roof)
    house.position.set(h.x, 0, h.z)
    house.rotation.y = h.ry
    scene.add(house)
  }
  for (const p of data.props) {
    const look = new T.MeshStandardMaterial({ roughness: p.roughness })
    look.color.setHSL(...p.hsl)
    const prop = solid(new T.Mesh(geometry(p.barrel ? 'Barrel' : 'Crate'), look))
    prop.scale.setScalar(p.size)
    prop.position.set(p.x, p.size / 2, p.z)
    prop.rotation.y = p.ry
    scene.add(prop)
  }
  const clip = T.AnimationClip.findByName(mannequin.animations, 'Walk_Loop')
  const walkers = !crowd ? [] : data.walkers.map(walker => {
    const holder = new T.Group(), body = clone(mannequin.scene), mixer = new T.AnimationMixer(body)
    body.traverse(o => { if (o.isMesh) solid(o) })
    const action = mixer.clipAction(clip).play()
    holder.add(body)
    scene.add(holder)
    return { walker, holder, mixer, action }
  })

  if (view === 'close') scene.children.forEach((o, i) => { o.visible = i === 0 || walkers.some(w => w.holder === o) })

  scene.add(new T.AmbientLight(LIGHT.ambientColor, LIGHT.ambientIntensity))
  const sun = new T.DirectionalLight(LIGHT.sunColor, LIGHT.sunIntensity)
  sun.position.set(...LIGHT.sunDirection).normalize().multiplyScalar(30)
  sun.castShadow = shadows
  sun.shadow.mapSize.set(LIGHT.mapSize, LIGHT.mapSize)
  sun.shadow.bias = LIGHT.bias
  sun.shadow.normalBias = LIGHT.normalBias
  const far = LIGHT.cascades.at(-1)
  if (shadows) sun.shadow.shadowNode = new CSMShadowNode(sun, {
    cascades: LIGHT.cascades.length, maxFar: far, mode: 'custom', lightMargin: LIGHT.lightMargin,
    customSplitsCallback: (_n, _near, _far, out) => out.push(...LIGHT.cascades.map(d => d / far)),
  })
  scene.add(sun, sun.target)

  const camera = new T.PerspectiveCamera(60, width / height, 0.1, 600)
  const renderer = new T.WebGPURenderer({ antialias, forceWebGL, trackTimestamp: false })
  renderer.setPixelRatio(1)
  renderer.setSize(width, height)
  renderer.shadowMap.enabled = shadows
  await renderer.init()
  if (!renderer.backend.isWebGPUBackend !== forceWebGL) throw Error('three.js uses the wrong backend')

  /** Poses everything for an absolute time, so a capture does not depend on frame rate. */
  const pose = time => {
    if (view === 'close') {
      const at = walk(data.walkers[0], time)
      camera.position.set(at.x + 1.5, 1.4, at.z + 2.5)
      camera.lookAt(at.x, 0.9, at.z)
    } else {
      camera.position.set(...orbit(time))
      camera.lookAt(0, 2, 0)
    }
    for (const { walker, holder, mixer, action } of walkers) {
      const at = walk(walker, time)
      holder.position.set(at.x, 0, at.z)
      holder.rotation.y = at.ry
      action.time = (walker.clipOffset * clip.duration + time) % clip.duration
      mixer.update(0)
    }
  }
  return { T, scene, camera, renderer, walkers, pose, render: () => renderer.render(scene, camera) }
}
