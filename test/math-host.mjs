import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { bridge } from '../host/web/bridge.js'

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

// The browser host seeds seed_math from crypto.getRandomValues before app startup.
// Two fresh browser-host instances must generate different UUIDs, while seededRandom stays put.
const dir = mkdtempSync(join(tmpdir(), 'threeblood-math-host-'))
try {
  copyFileSync('examples/probe/package.blood', join(dir, 'package.blood'))
  writeFileSync(join(dir, 'main.blood'), `namespace probe
pub fn root() {}
pub fn start() -> three.Object3D {
    let scene = three.Scene.new()
    scene.name = three.MathUtils.generateUUID()
    let second = three.Object3D.new()
    second.name = three.MathUtils.generateUUID()
    scene.add(move second)
    let third = three.Object3D.new()
    third.name = three.MathUtils.generateUUID()
    scene.add(move third)
    let _ = three.MathUtils.seededRandom(1234567.0)
    scene
}
pub fn marker(mut scene: three.Object3D, x: f64) -> f64 {
    let at = x.to_u64()
    if at < 36u64 {
        return std.text.byte(scene.name, at).to_f64()
    }
    if at < 72u64 {
        return std.text.byte(scene.children[0].name, at - 36u64).to_f64()
    }
    if at < 108u64 {
        return std.text.byte(scene.children[1].name, at - 72u64).to_f64()
    }
    std.f64.floor(three.MathUtils.seededRandom() * 200.0)
}
`)
  execFileSync(resolve('tools/web/build'), ['.'], { cwd: dir, stdio: 'ignore' })
  const module = new WebAssembly.Module(readFileSync(join(dir, 'dist/app.wasm')))
  const open = () => bridge(module)
  const drawAt = (engine, x) => {
    let value
    engine.frame(x, 1, v => { value = v })
    assert.notEqual(value, undefined)
    return value
  }
  const uuids = engine => {
    let text = ''
    for (let i = 0; i < 108; i++) text += String.fromCharCode(drawAt(engine, i))
    return [text.slice(0, 36), text.slice(36, 72), text.slice(72, 108)]
  }
  const seeded = engine => Array.from({ length: 8 }, (_, i) => drawAt(engine, 120 + i))

  const first = await open()
  const second = await open()
  const firstUuids = uuids(first), secondUuids = uuids(second)
  for (const uuid of [...firstUuids, ...secondUuids]) assert.match(uuid, uuidRe)
  assert.notDeepEqual(firstUuids, secondUuids, 'fresh browser-host instances emitted the same UUID sequence')
  assert.deepEqual(seeded(first), seeded(second), 'seededRandom changed across browser-host instances')
  console.log('browser host: fresh instances have distinct UUID sequences and deterministic seededRandom')
} finally {
  rmSync(dir, { recursive: true, force: true })
}

// The native host loads seed_math and seeds it from host entropy before app startup.
// Two native runs must draw different UUIDs (rendered into the clear color here).
const nativeDir = mkdtempSync(join(tmpdir(), 'threeblood-math-native-'))
try {
  writeFileSync(join(nativeDir, 'package.blood'), `Package {
    name: "mathprobe"
    src: "."
    entry: "mathprobe.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
  writeFileSync(join(nativeDir, 'main.blood'), `namespace mathprobe

pub fn root() {}

pub struct App { scene: three.Object3D, camera: three.Object3D, renderer: three.WebGPURenderer }

pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    let id = three.MathUtils.generateUUID()
    let color: u32 = 0u32
    let i: u64 = 0
    while i < 6 {
        let c = std.text.byte(id, i).to_u32()
        let nib = if c >= 97u32 { c - 87u32 } else { c - 48u32 }
        color = (color << 4u32) | (nib & 15u32)
        i += 1
    }
    renderer.setClearColor(color, 1.0)
    let camera = three.PerspectiveCamera.new(75.0, width / height, 0.1, 1000.0)
    camera.position.z = 2.0
    let scene = three.Scene.new()
    let geometry = three.BoxGeometry.new(1.0, 1.0, 1.0)
    let material = three.MeshBasicMaterial.new(color: 0xffffff)
    scene.add(three.Mesh.new(move geometry, move material))
    App { scene, camera, renderer }
}

pub fn animate(mut app: App, time: f64) {
    let _ = time
    app.renderer.render(mut app.scene, mut app.camera)
}

pub fn resize(mut app: App, width: f64, height: f64) {
    app.camera.aspect = width / height
    app.camera.updateProjectionMatrix()
    app.renderer.setSize(width, height)
}
`)
  const out = join(nativeDir, 'out')
  execFileSync(resolve('tools/native/build'), [nativeDir, out], { stdio: 'ignore', timeout: 300000 })
  const pngs = []
  for (const n of [1, 2]) {
    const png = join(nativeDir, `run${n}.png`)
    const run = spawnSync(join(out, 'threeblood-host'), [join(out, 'app.so')], {
      env: {
        ...process.env, STRESS_MODE: 'capture', STRESS_VIEW: 'orbit', STRESS_FREEZE: '0',
        STRESS_OUT: png, WAYLAND_DISPLAY: '',
      },
      encoding: 'utf8', timeout: 120000,
    })
    assert.equal(run.status, 0, `native run ${n}: ${run.stderr || run.signal}`)
    const bytes = readFileSync(png)
    assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG')
    pngs.push(bytes)
  }
  assert.notDeepEqual(pngs[0], pngs[1], 'two native runs rendered the same UUID seed')
  console.log('native host: fresh runs have distinct UUID-derived pictures')
} finally {
  rmSync(nativeDir, { recursive: true, force: true })
}
