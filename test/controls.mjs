import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { FlyControls } from 'three/examples/jsm/controls/FlyControls.js'
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js'
import { DragControls } from 'three/examples/jsm/controls/DragControls.js'
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js'
import { FirstPersonControls } from 'three/examples/jsm/controls/FirstPersonControls.js'
import { TransformControls, TransformControlsGizmo, TransformControlsPlane } from 'three/examples/jsm/controls/TransformControls.js'
import { input as hostInput } from '../host/web/input.js'
import { browser } from './reference/browser.mjs'
import { decode } from './reference/frame.mjs'
import { CASES as GIZMO_CASES, nativeApp as gizmoNativeApp, pictures as gizmoPictures } from './controls/pictures.mjs'

const temp = mkdtempSync(join(tmpdir(), 'threeblood-controls-'))
let module
let wasmBytes
let webRecordFrames = null
let nativeRecordFrames = null
try {
  const wasm = join(temp, 'controls.wasm')
  execFileSync('tools/runtime/build', ['test/controls', 'controls_test.root', wasm], { stdio: 'inherit' })
  wasmBytes = readFileSync(wasm)
  module = await WebAssembly.compile(wasmBytes)
} finally { rmSync(temp, { recursive: true }) }

async function engine() {
  const { exports } = await WebAssembly.instantiate(module)
  exports.__wasm_call_ctors()
  return exports
}
const e = await engine()
e.many_controls()

// --- fake DOM for r188 controls in Node ---
function makeDom() {
  const elementListeners = new Map()
  const documentListeners = new Map()
  const windowListeners = new Map()
  const rect = { left: 0, top: 0, width: 800, height: 600 }
  function add(map, type, fn, options) {
    const capture = typeof options === 'boolean' ? options : Boolean(options?.capture)
    if (!map.has(type)) map.set(type, [])
    const list = map.get(type)
    if (!list.some(entry => entry.fn === fn && entry.capture === capture)) list.push({ fn, capture })
  }
  function remove(map, type, fn, options) {
    const capture = typeof options === 'boolean' ? options : Boolean(options?.capture)
    const list = map.get(type)
    if (!list) return
    const index = list.findIndex(entry => entry.fn === fn && entry.capture === capture)
    if (index >= 0) list.splice(index, 1)
  }
  const document = {
    pointerLockElement: null,
    // A browser at scroll 0 has these; TrackballControls.handleResize reads them.
    documentElement: { clientLeft: 0, clientTop: 0 },
    // A browser can refuse the lock; the pointer lock trace sets pointerLockElement itself.
    exitPointerLock() {},
    addEventListener: (type, fn, options) => add(documentListeners, type, fn, options),
    removeEventListener: (type, fn, options) => remove(documentListeners, type, fn, options),
  }
  const element = {
    ownerDocument: document,
    style: {},
    clientWidth: rect.width,
    clientHeight: rect.height,
    offsetWidth: rect.width,
    offsetHeight: rect.height,
    offsetLeft: rect.left,
    offsetTop: rect.top,
    getBoundingClientRect: () => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height, right: rect.left + rect.width, bottom: rect.top + rect.height }),
    setPointerCapture() {},
    releasePointerCapture() {},
    focus() {},
    requestPointerLock() {},
    exitPointerLock() {},
    addEventListener: (type, fn, options) => add(elementListeners, type, fn, options),
    removeEventListener: (type, fn, options) => remove(elementListeners, type, fn, options),
  }
  const windowObject = {
    pageXOffset: 0,
    pageYOffset: 0,
    addEventListener: (type, fn, options) => add(windowListeners, type, fn, options),
    removeEventListener: (type, fn, options) => remove(windowListeners, type, fn, options),
  }
  function fire(map, type, event, captureOnly = null) {
    for (const entry of [...(map.get(type) || [])]) {
      if (captureOnly !== null && entry.capture !== captureOnly) continue
      entry.fn.call(element, event)
    }
  }
  function setBox(left, top, width, height, clientWidth, clientHeight) {
    rect.left = left; rect.top = top; rect.width = width; rect.height = height
    element.clientWidth = clientWidth; element.clientHeight = clientHeight
    element.offsetLeft = left; element.offsetTop = top; element.offsetWidth = width; element.offsetHeight = height
  }
  function dispatch(event) {
    if (event.kind === 16) { setBox(event.left, event.top, event.width, event.height, event.clientWidth, event.clientHeight); return }
    if (event.kind === 17) { fire(elementListeners, 'pointerdown', event); return }
    if (event.kind === 18) { fire(elementListeners, 'pointermove', event); fire(documentListeners, 'pointermove', event); fire(windowListeners, 'pointermove', event); return }
    if (event.kind === 19) { fire(elementListeners, 'pointerup', event); fire(documentListeners, 'pointerup', event); fire(windowListeners, 'pointerup', event); return }
    if (event.kind === 20) { fire(elementListeners, 'pointercancel', event); fire(documentListeners, 'pointercancel', event); fire(windowListeners, 'pointercancel', event); return }
    if (event.kind === 21) { fire(elementListeners, 'wheel', event); return }
    if (event.kind === 22) {
      fire(documentListeners, 'keydown', event, true)
      fire(elementListeners, 'keydown', event)
      fire(windowListeners, 'keydown', event)
      return
    }
    if (event.kind === 23) {
      fire(documentListeners, 'keyup', event, true)
      fire(elementListeners, 'keyup', event)
      fire(windowListeners, 'keyup', event)
      return
    }
    if (event.kind === 24) { fire(elementListeners, 'contextmenu', event); return }
  }
  globalThis.window = windowObject
  globalThis.document = document
  return { element, document, window: windowObject, setBox, dispatch, fireDocument: (type, event) => fire(documentListeners, type, event), elementListeners, documentListeners, windowListeners }
}

function domEvent(event) {
  const mods = {
    ctrlKey: Boolean(event.modifiers & 1), shiftKey: Boolean(event.modifiers & 2),
    altKey: Boolean(event.modifiers & 4), metaKey: Boolean(event.modifiers & 8),
  }
  const base = { ...mods, preventDefault() { this.defaultPrevented = true }, defaultPrevented: false }
  if (event.kind >= 17 && event.kind <= 20) {
    return { ...base, pointerId: event.id, pointerType: event.pointerType, button: event.button,
      clientX: event.clientX, clientY: event.clientY, pageX: event.pageX, pageY: event.pageY }
  }
  if (event.kind === 21) return { ...base, deltaMode: event.deltaMode, deltaX: event.deltaX, deltaY: event.deltaY, deltaZ: event.deltaZ, clientX: event.clientX, clientY: event.clientY }
  if (event.kind === 22 || event.kind === 23) return { ...base, code: event.code, key: event.key, repeat: Boolean(event.repeat) }
  if (event.kind === 24) return { ...base, clientX: event.clientX, clientY: event.clientY }
}

// --- frame input record encoding for the Blood app ---
const f64buffer = new ArrayBuffer(8)
const f64view = new DataView(f64buffer)
function real(value) {
  f64view.setFloat64(0, value, true)
  return [f64view.getUint32(0, true), f64view.getUint32(4, true)]
}
function textWords(text) {
  const bytes = new TextEncoder().encode(text)
  const words = [bytes.length]
  for (let i = 0; i < bytes.length; i += 4) {
    let word = 0
    for (let j = 0; j < 4 && i + j < bytes.length; j++) word |= bytes[i + j] << (j * 8)
    words.push(word >>> 0)
  }
  return words
}
function eventPayload(event) {
  if (event.kind === 16) return [1, ...real(event.left), ...real(event.top), ...real(event.width), ...real(event.height), ...real(event.clientWidth), ...real(event.clientHeight)]
  if (event.kind >= 17 && event.kind <= 20) {
    const type = event.pointerType === 'touch' ? 2 : event.pointerType === 'pen' ? 1 : 0
    return [event.id >>> 0, type, (event.button ?? -1) >>> 0, event.modifiers >>> 0,
      ...real(event.clientX), ...real(event.clientY), ...real(event.pageX), ...real(event.pageY)]
  }
  if (event.kind === 21) return [event.modifiers >>> 0, event.deltaMode >>> 0, ...real(event.deltaX), ...real(event.deltaY), ...real(event.deltaZ), ...real(event.clientX), ...real(event.clientY)]
  if (event.kind === 22 || event.kind === 23) return [event.modifiers >>> 0, event.repeat ? 1 : 0, ...textWords(event.code), ...textWords(event.key)]
  if (event.kind === 24) return [event.modifiers >>> 0, ...real(event.clientX), ...real(event.clientY)]
}
function frameWords(events) {
  const words = []
  for (const event of events) {
    const payload = eventPayload(event)
    words.push(event.kind, payload.length + 2, ...payload)
  }
  return words
}

function scriptInput(frames, flags) {
  const values = [flags, frames.length]
  for (const events of frames) {
    const words = frameWords(events)
    values.push(words.length)
    for (const word of words) values.push(word >>> 0)
  }
  return values
}

// --- Blood trace ---
function readFloats(ptr, n) { return [...new Float64Array(e.memory.buffer, ptr, n)] }
async function bloodOrbit(frames, flags) {
  const values = [flags, frames.length]
  for (const events of frames) {
    const words = frameWords(events)
    values.push(words.length, ...words.map(x => x >>> 0))
  }
  const inputPtr = e.blood_alloc(values.length * 8, 8)
  new Float64Array(e.memory.buffer, inputPtr, values.length).set(values)
  const outPtr = e.blood_alloc(frames.length * 15 * 8 + 64, 8)
  const count = Number(e.orbit_script(inputPtr, values.length, outPtr, frames.length * 15 + 8))
  const trace = readFloats(outPtr, count)
  e.blood_free(inputPtr, values.length * 8)
  e.blood_free(outPtr, frames.length * 15 * 8 + 64)
  return trace
}

// --- r188 Orbit trace ---
function orbitTrace(frames, flags, Ctor = OrbitControls, map = false) {
  const dom = makeDom()
  const ortho = Boolean(flags & 16)
  const camera = ortho ? new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 100) : new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 200)
  camera.position.set(0, 1, 6)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  scene.updateMatrixWorld(true)
  const controls = new Ctor(camera, dom.element)
  controls.enableDamping = Boolean(flags & 1)
  controls.zoomToCursor = Boolean(flags & 2)
  controls.autoRotate = Boolean(flags & 4)
  if (map) {
    if (flags & 128) controls.screenSpacePanning = true
  } else {
    controls.screenSpacePanning = !(flags & 8)
  }
  controls.dampingFactor = 0.08
  controls.minDistance = 2
  controls.maxDistance = 12
  controls.minPolarAngle = 0.2
  controls.maxPolarAngle = 2.7
  controls.minAzimuthAngle = -2.2
  controls.maxAzimuthAngle = 2.2
  controls.zoomSpeed = 1.2
  controls.rotateSpeed = 0.8
  controls.panSpeed = 0.7
  controls.keyPanSpeed = 5
  controls.keyRotateSpeed = 0.6
  controls.autoRotateSpeed = 1.5
  if (flags & 32) {
    controls.keys = { LEFT: 'KeyJ', UP: 'KeyI', RIGHT: 'KeyL', BOTTOM: 'KeyK' }
    controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }
    controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE }
  }
  controls.listenToKeyEvents(dom.element)
  const out = []
  for (const events of frames) {
    for (const event of events) {
      if (event.kind === 16 || event.kind === 17 || event.kind === 18 || event.kind === 19 || event.kind === 20 || event.kind === 21 || event.kind === 22 || event.kind === 23 || event.kind === 24) {
        dom.dispatch(event.kind === 16 ? event : { ...event, ...domEvent(event) })
      }
      if (event.kind === 17) {
        // need listeners bound to the actual event object; handled in dom.dispatch wrapper below
      }
    }
    controls.update()
    scene.updateMatrixWorld(true)
    out.push(
      camera.position.x, camera.position.y, camera.position.z,
      camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w,
      controls.target.x, controls.target.y, controls.target.z,
      controls.getDistance(), controls.getPolarAngle(), controls.getAzimuthalAngle(),
      camera.zoom, controls.state,
    )
  }
  return out
}

// --- script ---
const box = { kind: 16, left: 0, top: 0, width: 800, height: 600, clientWidth: 800, clientHeight: 600 }
const mods = { modifiers: 0 }
const frames = [
  [box],
  [
    { kind: 17, id: 1, pointerType: 'mouse', button: 0, clientX: 400, clientY: 300, pageX: 400, pageY: 300, modifiers: 0 },
    { kind: 18, id: 1, pointerType: 'mouse', button: -1, clientX: 460, clientY: 340, pageX: 460, pageY: 340, modifiers: 0 },
    { kind: 19, id: 1, pointerType: 'mouse', button: 0, clientX: 470, clientY: 350, pageX: 470, pageY: 350, modifiers: 0 },
  ],
  [
    { kind: 21, modifiers: 0, deltaMode: 1, deltaX: 0, deltaY: -3, deltaZ: 0, clientX: 500, clientY: 250 },
    { kind: 21, modifiers: 0, deltaMode: 0, deltaX: 0, deltaY: -1920, deltaZ: 0, clientX: 500, clientY: 250 },
  ],
  [
    { kind: 22, modifiers: 0, repeat: false, code: 'ArrowUp', key: 'ArrowUp' },
    { kind: 23, modifiers: 0, repeat: false, code: 'ArrowUp', key: 'ArrowUp' },
  ],
  ...Array.from({ length: 6 }, () => []),
  [
    { kind: 17, id: 11, pointerType: 'touch', button: 0, clientX: 300, clientY: 300, pageX: 300, pageY: 300, modifiers: 0 },
    { kind: 17, id: 12, pointerType: 'touch', button: 0, clientX: 420, clientY: 300, pageX: 420, pageY: 300, modifiers: 0 },
    { kind: 18, id: 12, pointerType: 'touch', button: -1, clientX: 500, clientY: 320, pageX: 500, pageY: 320, modifiers: 0 },
    { kind: 18, id: 11, pointerType: 'touch', button: -1, clientX: 280, clientY: 280, pageX: 280, pageY: 280, modifiers: 0 },
    { kind: 19, id: 12, pointerType: 'touch', button: 0, clientX: 500, clientY: 320, pageX: 500, pageY: 320, modifiers: 0 },
    { kind: 19, id: 11, pointerType: 'touch', button: 0, clientX: 280, clientY: 280, pageX: 280, pageY: 280, modifiers: 0 },
  ],
  ...Array.from({ length: 8 }, () => []),
]
// Fix r188 dispatch to pass event object (the spread above replaced it with event + dom fields, which dom.dispatch expects).
// Rebuild orbitTrace dispatch cleanly by adapting makeDom fire: dom.dispatch currently accesses event.kind and calls fire with event itself.
// In orbitTrace we passed merged object which kept kind and dom fields; fine.
const expected = orbitTrace(frames, 3)
const actual = await bloodOrbit(frames, 3)
assert.equal(actual.length, expected.length, `trace length actual ${actual.length} expected ${expected.length}`)
let worst = 0
for (let i = 0; i < expected.length; i++) {
  const d = Math.abs(actual[i] - expected[i])
  worst = Math.max(worst, d)
  assert(d <= 1e-9 * (1 + Math.abs(expected[i])), `frame ${Math.floor(i / 15)} field ${i % 15}: r188 ${expected[i]} blood ${actual[i]}`)
}
console.log('orbit path matches r188:', frames.length, 'frames, worst diff', worst)

// MapControls: the same script on the r188 preset of OrbitControls, damping on and off, with
// screen space panning on and off and zoom to cursor.
{
  let mapWorst = 0
  const mapFlags = [64, 65, 64 | 2, 64 | 128, 65 | 128]
  for (const flags of mapFlags) {
    const want = orbitTrace(frames, flags, MapControls, true)
    const got = await bloodOrbit(frames, flags)
    assert.equal(got.length, want.length, `map trace length for flags ${flags}`)
    for (let i = 0; i < want.length; i++) {
      const d = Math.abs(got[i] - want[i])
      mapWorst = Math.max(mapWorst, d)
      assert(d <= 1e-9 * (1 + Math.abs(want[i])), `map flags ${flags} frame ${Math.floor(i / 15)} field ${i % 15}: r188 ${want[i]} blood ${got[i]}`)
    }
  }
  console.log('map path matches r188 for', mapFlags.length, 'flag sets, worst diff', mapWorst)
}

// TrackballControls: mouse, wheel, key, touch and resize, damping on and off, both cameras.
function trackballFrames() {
  const pointer = (kind, x, y, extra = {}) => ({ kind, id: 1, pointerType: 'mouse', button: kind === 18 ? -1 : 0, modifiers: 0, clientX: x, clientY: y, pageX: x, pageY: y, ...extra })
  const touch = (kind, id, x, y, button = kind === 18 ? -1 : 0) => ({ kind, id, pointerType: 'touch', button, modifiers: 0, clientX: x, clientY: y, pageX: x, pageY: y })
  const key = (kind, code) => ({ kind, modifiers: 0, repeat: false, code, key: code })
  const wheel = (deltaY, deltaMode) => ({ kind: 21, modifiers: 0, deltaMode, deltaX: 0, deltaY, deltaZ: 0, clientX: 400, clientY: 300 })
  return [
    [box],
    [pointer(17, 400, 300)],
    [pointer(18, 460, 330)],
    [],
    [pointer(18, 380, 280)],
    [],
    [pointer(19, 380, 280)],
    [], [], [], [],
    [wheel(-120, 0)],
    [], [],
    [wheel(3, 1)],
    [], [],
    [wheel(2, 2)],
    [], [],
    [key(22, 'KeyA')],
    [pointer(17, 420, 310)],
    [pointer(18, 470, 350)],
    [key(22, 'KeyA')],
    [pointer(18, 430, 320)],
    [pointer(19, 430, 320)],
    [key(23, 'KeyA')],
    [key(22, 'KeyS')],
    [pointer(17, 420, 310)],
    [pointer(18, 520, 360)],
    [pointer(19, 520, 360)],
    [key(23, 'KeyS')],
    [key(22, 'KeyD')],
    [pointer(17, 420, 310)],
    [pointer(18, 470, 380)],
    [pointer(19, 470, 380)],
    [key(23, 'KeyD')],
    [pointer(17, 400, 300, { button: 2 })],
    [pointer(18, 430, 340, { button: -1 })],
    [pointer(19, 430, 340, { button: 2 })],
    [],
    [pointer(17, 400, 300, { button: 1 })],
    [pointer(18, 380, 250, { button: -1 })],
    [pointer(19, 380, 250, { button: 1 })],
    [],
    [touch(17, 11, 350, 300)],
    [touch(18, 11, 400, 340)],
    [touch(19, 11, 400, 340)],
    [],
    [touch(17, 21, 300, 300)],
    [touch(17, 22, 420, 300)],
    [touch(18, 22, 500, 340)],
    [touch(18, 21, 290, 320)],
    [touch(17, 23, 380, 330)],
    [touch(18, 23, 400, 360)],
    [touch(19, 23, 400, 360)],
    [touch(19, 22, 500, 340)],
    [touch(18, 21, 280, 300)],
    [touch(19, 21, 280, 300)],
    [],
    [touch(17, 31, 350, 300), touch(18, 31, 380, 330)],
    [touch(20, 31, 380, 330)],
    [{ kind: 24, modifiers: 0, clientX: 400, clientY: 300 }],
    [],
    [{ kind: 16, left: 10, top: 20, width: 640, height: 480, clientWidth: 640, clientHeight: 480 }],
    [pointer(17, 300, 250)],
    [pointer(18, 340, 280)],
    [pointer(19, 340, 280)],
    [],
  ]
}
function trackballTrace(frames, flags) {
  const dom = makeDom()
  const camera = (flags & 4) ? new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 200) : new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 200)
  camera.position.set(0, 1, 6)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  scene.updateMatrixWorld(true)
  const controls = new TrackballControls(camera, dom.element)
  controls.rotateSpeed = 0.8
  controls.zoomSpeed = 1.2
  controls.panSpeed = 0.7
  controls.rollSpeed = 1.5
  controls.staticMoving = Boolean(flags & 1)
  controls.multiTouchRoll = Boolean(flags & 2)
  controls.noRotate = Boolean(flags & 8)
  controls.noZoom = Boolean(flags & 16)
  controls.noPan = Boolean(flags & 32)
  controls.dynamicDampingFactor = 0.35
  controls.minDistance = 2
  controls.maxDistance = 12
  controls.minZoom = 0.5
  controls.maxZoom = 4
  if (flags & 64) {
    controls.keys = ['KeyQ', 'KeyE', 'KeyR']
    controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.DOLLY }
  }
  let changes = 0, starts = 0, ends = 0
  controls.addEventListener('change', () => { changes++ })
  controls.addEventListener('start', () => { starts++ })
  controls.addEventListener('end', () => { ends++ })
  const out = []
  const push = () => {
    const p = camera.position, q = camera.quaternion, u = camera.up
    out.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w, u.x, u.y, u.z, camera.zoom,
      controls.target.x, controls.target.y, controls.target.z, controls.state,
      controls.screen.left, controls.screen.top, controls.screen.width, controls.screen.height,
      changes, starts, ends)
  }
  for (const events of frames) {
    for (const event of events) dom.dispatch(event.kind === 16 ? event : { ...event, ...domEvent(event) })
    if (flags & 128) controls.handleResize()
    controls.update()
    scene.updateMatrixWorld(true)
    push()
  }
  controls.reset()
  scene.updateMatrixWorld(true)
  out.push(camera.position.x, camera.position.y, camera.position.z,
    camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w,
    camera.up.x, camera.up.y, camera.up.z, camera.zoom,
    controls.target.x, controls.target.y, controls.target.z, controls.state, changes, starts, ends)
  controls.dispose()
  return out
}
{
  const frames = trackballFrames()
  const runs = [0, 1, 2, 3, 4, 5, 8, 16, 32, 64, 128, 3 | 128, 4 | 1]
  let worst = 0
  for (const flags of runs) {
    const expected = trackballTrace(frames, flags)
    const actual = bloodCall('trackball_script', scriptInput(frames, flags), frames.length * 22 + 18 + 8)
    worst = Math.max(worst, compareTrace(`trackball flags ${flags}`, expected, actual))
    if (flags === 0) {
      const at = (frame, field) => actual[frame * 22 + field]
      assert.equal(at(1, 20) - at(0, 20), 1, 'a left press starts an interaction')
      assert.equal(at(6, 21) - at(5, 21), 1, 'the release ends it')
      assert.equal(at(6, 14), -1, 'the state is NONE after the release')
      assert(at(4, 0) !== at(1, 0) || at(4, 1) !== at(1, 1) || at(4, 2) !== at(1, 2), 'the drag turns the camera')
      assert(at(13, 0) !== at(10, 0) || at(13, 1) !== at(10, 1) || at(13, 2) !== at(10, 2), 'the wheel zooms the camera')
      assert(at(40, 0) !== at(38, 0) || at(40, 2) !== at(38, 2), 'a right drag pans the target')
      assert(actual[(frames.length + 1) * 22 - 22 + 7] !== undefined, 'the reset row is there')
    }
  }
  console.log('trackball path matches r188 for', runs.length, 'flag sets and', frames.length, 'frames, worst diff', worst)
}

// --- hot frame path allocates nothing ---
{
  for (const [name, frame] of [['mouse drag', frames[1]], ['wheel', frames[2]], ['key', frames[3]], ['touch', frames[10]]]) {
    const words = frameWords(frame)
    const values = [words.length, ...words]
    const inputPtr = e.blood_alloc(values.length * 8, 8)
    new Float64Array(e.memory.buffer, inputPtr, values.length).set(values)
    const outPtr = e.blood_alloc(16, 8)
    const n = Number(e.alloc_probe(inputPtr, values.length, outPtr, 2))
    const probe = readFloats(outPtr, n)
    e.blood_free(inputPtr, values.length * 8)
    e.blood_free(outPtr, 16)
    assert.equal(probe[0], 0, `${name} heap allocations per frame`)
    assert.equal(probe[1], 0, `${name} buffer copies per frame`)
  }
  console.log('100 scripted frames each of mouse drag, wheel, key and touch allocate 0 heap bytes and copy 0 buffers')
}

// --- host/blood/input.blood records against the canonical script ---
{
  const out = mkdtempSync(join(tmpdir(), 'frames-'))
  const output = execFileSync('sh', ['-c', 'tools/native/build examples/cube "$0" 2>&1', out], {
    encoding: 'utf8', env: { ...process.env, NATIVE_TEST: '--show-output -k scripted' }, maxBuffer: 8 * 1024 * 1024 })
  rmSync(out, { recursive: true, force: true })
  const nativeFrames = output.split('\n')
    .map(line => line.trim())
    .filter(line => line.startsWith('NATIVE_FRAME'))
    .map(line => {
      const flat = line.slice('NATIVE_FRAME'.length).trim()
      if (!flat) return []
      const words = flat.split(' ').map(Number)
      const records = []
      for (let at = 0; at < words.length;) {
        const size = words[at + 1]
        records.push(words.slice(at, at + size))
        at += size
      }
      return records
    })
  assert.equal(nativeFrames.length, frames.length, 'native host frame count')
  nativeRecordFrames = nativeFrames
  const nativeTrace = orbitFromFrameRecords(nativeFrames, 3)
  // SDL gives a touch as a 32-bit fraction of the window, so its position is off by less than 0.0001 pixel.
  const worst = compareTrace('native host orbit path', expected, nativeTrace, 1e-7)
  console.log('host/blood/input.blood records replay the canonical orbit path within', worst)
}

// --- browser: real DOM events through the shipped page and host/web/input.js ---
const takenDrags = [] // The records of a left and of a right drag that lost their pointer.
{
  const webRoot = mkdtempSync(join(tmpdir(), 'threeblood-controls-web-'))
  try {
    writeFileSync(join(webRoot, 'index.html'), readFileSync('host/web/gpu/index.html'))
    writeFileSync(join(webRoot, 'controls.wasm'), wasmBytes)
    writeFileSync(join(webRoot, 'input.js'), readFileSync('host/web/input.js'))
    writeFileSync(join(webRoot, 'main.js'), `
import { input } from './input.js'
const canvas = document.querySelector('canvas')
canvas.width = 800
canvas.height = 600
window.ctrlRecords = []
window.ctrlInput = input(canvas, (kind, payload) => {
  window.ctrlRecords.push([kind, payload.length + 2, ...payload])
})
window.takeCtrlRecords = () => { const r = window.ctrlRecords; window.ctrlRecords = []; return r }
const bytes = new Uint8Array(await (await fetch('./controls.wasm')).arrayBuffer())
const { instance } = await WebAssembly.instantiate(bytes)
window.ctrlWasm = instance.exports
window.ctrlWasm.__wasm_call_ctors()
window.runCtrlOrbit = (recordFrames, flags) => {
  const wasm = window.ctrlWasm
  const values = [flags, recordFrames.length]
  for (const records of recordFrames) {
    const flat = records.flat()
    values.push(flat.length, ...flat.map(x => x >>> 0))
  }
  const inPtr = wasm.blood_alloc(values.length * 8, 8)
  new Float64Array(wasm.memory.buffer, inPtr, values.length).set(values)
  const outPtr = wasm.blood_alloc(recordFrames.length * 15 * 8 + 64, 8)
  const count = Number(wasm.orbit_script(inPtr, values.length, outPtr, recordFrames.length * 15 + 8))
  const out = [...new Float64Array(wasm.memory.buffer, outPtr, count)]
  wasm.blood_free(inPtr, values.length * 8)
  wasm.blood_free(outPtr, recordFrames.length * 15 * 8 + 64)
  return out
}
window.ctrlReady = true
`)
    await browser(webRoot, async page => {
      await page.waitForFunction(() => window.ctrlReady === true)
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('canvas')).touchAction), 'none', 'shipped canvas touch-action')
      const browserFrames = [await page.evaluate(() => window.takeCtrlRecords())]
      // Frame 1: mouse drag.
      await page.mouse.move(400, 300)
      await page.mouse.down()
      await page.mouse.move(460, 340, { steps: 1 })
      await page.mouse.up()
      browserFrames.push(await page.evaluate(() => window.takeCtrlRecords()))
      // Frame 2: line-mode wheel then pixel-mode wheel at 500,250.
      await page.mouse.move(500, 250)
      await page.evaluate(() => {
        document.querySelector('canvas').dispatchEvent(new WheelEvent('wheel', {
          deltaMode: 1, deltaX: 0, deltaY: -3, deltaZ: 0, clientX: 500, clientY: 250, bubbles: true, cancelable: true,
        }))
      })
      await page.mouse.wheel(0, -1920)
      browserFrames.push(await page.evaluate(() => window.takeCtrlRecords()))
      // Frame 3: arrow key down and up.
      await page.keyboard.press('ArrowUp')
      browserFrames.push(await page.evaluate(() => window.takeCtrlRecords()))
      // Frames 4..9: no input.
      for (let i = 0; i < 6; i++) browserFrames.push(await page.evaluate(() => window.takeCtrlRecords()))
      // Frame 10: two-finger touch.
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 300, y: 300, id: 11 }, { x: 420, y: 300, id: 12 }],
      })
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: 500, y: 320, id: 12 }, { x: 280, y: 280, id: 11 }],
      })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      browserFrames.push(await page.evaluate(() => window.takeCtrlRecords()))
      // Frames 11..18: no input.
      for (let i = 0; i < 8; i++) browserFrames.push(await page.evaluate(() => window.takeCtrlRecords()))
      assert.equal(browserFrames.length, frames.length, 'browser frame count')
      const touchFrame = browserFrames[10]
      assert.equal(touchFrame.filter(r => r[0] === 20).length, 0, 'browser touch drag must not be cancelled')
      const browserTrace = await page.evaluate(({ list, flags }) => window.runCtrlOrbit(list, flags), { list: browserFrames, flags: 3 })
      if (browserTrace.some((v, i) => !Object.is(v, expected[i]) && Math.abs(v - expected[i]) > 1e-9 * (1 + Math.abs(expected[i])))) {
        console.log('browser frames:', JSON.stringify(browserFrames))
      }
      compareTrace('browser orbit path', expected, browserTrace)
      console.log('browser events through the shipped page and host/web/input.js replay the canonical orbit path')
      // The game in a frame of another page: a drag that ends outside the frame, then one that loses its pointer.
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
      await page.evaluate(() => {
        document.body.innerHTML = '<iframe src="./index.html" style="position:fixed;left:100px;top:100px;width:400px;height:300px;border:0"></iframe>'
      })
      const game = await (await page.waitForSelector('iframe')).contentFrame()
      await game.waitForFunction(() => window.ctrlReady === true)
      const kinds = async () => (await game.evaluate(() => window.takeCtrlRecords())).map(record => record[0]).filter(kind => kind !== 16)
      await page.mouse.move(200, 200)
      await kinds()
      await page.mouse.down()
      assert.equal(await game.evaluate(() => document.querySelector('canvas').hasPointerCapture(1)), true, 'the canvas holds the pointer')
      await page.mouse.move(700, 550)
      await page.mouse.up()
      assert.deepEqual(await kinds(), [17, 18, 19], 'a drag that ends outside the frame')
      for (const [code, button] of [[0, 'left'], [2, 'right']]) {
        await page.mouse.move(250, 250)
        await kinds()
        await page.mouse.down({ button })
        await page.mouse.move(255, 250)
        await game.evaluate(() => document.querySelector('canvas').releasePointerCapture(1))
        await page.mouse.move(280, 270)
        await page.mouse.up({ button })
        const drag = (await game.evaluate(() => window.takeCtrlRecords())).filter(record => record[0] !== 16 && record[0] !== 24)
        assert.deepEqual(drag.map(record => record[0]), [17, 18, 20, 18], 'one cancel and no up when the pointer is taken away')
        assert.equal(drag[2][4] | 0, code, 'the cancel names the button of the drag')
        takenDrags.push(drag)
      }
      console.log('a drag that leaves the frame ends, and a lost pointer cancels its drag')
    }, async () => {})
  } finally {
    rmSync(webRoot, { recursive: true, force: true })
  }
}

// --- host/web/input.js records against the canonical script ---
function inputDom() {
  const canvasListeners = new Map(), windowListeners = new Map()
  const rect = { left: 0, top: 0, width: 800, height: 600 }
  const add = (map, type, fn) => { if (!map.has(type)) map.set(type, []); map.get(type).push(fn) }
  const remove = (map, type, fn) => { const list = map.get(type); if (!list) return; const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1) }
  const windowObject = {
    scrollX: 0, scrollY: 0,
    addEventListener: (type, fn) => add(windowListeners, type, fn),
    removeEventListener: (type, fn) => remove(windowListeners, type, fn),
  }
  const document = { defaultView: windowObject }
  const canvas = {
    ownerDocument: document,
    clientWidth: 800, clientHeight: 600,
    getBoundingClientRect: () => ({ ...rect }),
    addEventListener: (type, fn) => add(canvasListeners, type, fn),
    removeEventListener: (type, fn) => remove(canvasListeners, type, fn),
  }
  function fire(map, type, event) { for (const fn of [...(map.get(type) || [])]) fn(event) }
  function dispatch(event) {
    const base = {
      ctrlKey: Boolean(event.modifiers & 1), shiftKey: Boolean(event.modifiers & 2),
      altKey: Boolean(event.modifiers & 4), metaKey: Boolean(event.modifiers & 8),
      preventDefault() { this.defaultPrevented = true }, defaultPrevented: false,
    }
    if (event.kind >= 17 && event.kind <= 20) {
      const type = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'][event.kind - 17]
      const dom = { ...base, pointerId: event.id, pointerType: event.pointerType, button: event.button,
        clientX: event.clientX, clientY: event.clientY, pageX: event.pageX, pageY: event.pageY, view: windowObject }
      fire(event.kind === 17 ? canvasListeners : windowListeners, type, dom)
      return dom
    }
    if (event.kind === 21) {
      const dom = { ...base, deltaMode: event.deltaMode, deltaX: event.deltaX, deltaY: event.deltaY, deltaZ: event.deltaZ, clientX: event.clientX, clientY: event.clientY }
      fire(canvasListeners, 'wheel', dom); return dom
    }
    if (event.kind === 22 || event.kind === 23) {
      const dom = { ...base, code: event.code, key: event.key, repeat: event.repeat }
      fire(windowListeners, event.kind === 22 ? 'keydown' : 'keyup', dom); return dom
    }
    if (event.kind === 24) {
      const dom = { ...base, clientX: event.clientX, clientY: event.clientY }
      fire(canvasListeners, 'contextmenu', dom); return dom
    }
  }
  function setRect(left, top, width, height, clientWidth = width, clientHeight = height) {
    Object.assign(rect, { left, top, width, height })
    canvas.clientWidth = clientWidth; canvas.clientHeight = clientHeight
  }
  return { canvas, window: windowObject, canvasListeners, windowListeners, fire, dispatch, setRect, rect }
}
function orbitFromFrameRecords(recordFrames, flags) {
  const values = [flags, recordFrames.length]
  for (const records of recordFrames) {
    const flat = records.flat()
    values.push(flat.length, ...flat)
  }
  const inputPtr = e.blood_alloc(values.length * 8 + 8, 8)
  new Float64Array(e.memory.buffer, inputPtr, values.length).set(values)
  const outPtr = e.blood_alloc(recordFrames.length * 15 * 8 + 64, 8)
  const count = Number(e.orbit_script(inputPtr, values.length, outPtr, recordFrames.length * 15 + 8))
  const trace = readFloats(outPtr, count)
  e.blood_free(inputPtr, values.length * 8 + 8)
  e.blood_free(outPtr, recordFrames.length * 15 * 8 + 64)
  return trace
}
{
  const dom = inputDom()
  const records = []
  const current = []
  const push = (kind, payload) => current.push([kind, payload.length + 2, ...payload])
  const cleanup = hostInput(dom.canvas, push)
  const actualFrames = [current.splice(0)]
  for (let i = 1; i < frames.length; i++) {
    for (const event of frames[i]) dom.dispatch(event)
    actualFrames.push(current.splice(0))
  }
  const splitRecords = words => {
    const records = []
    for (let at = 0; at < words.length;) { const n = words[at + 1]; records.push(words.slice(at, at + n)); at += n }
    return records
  }
  const expectedFrames = frames.map(events => splitRecords(frameWords(events)))
  assert.equal(actualFrames.length, expectedFrames.length, 'input.js frame count')
  for (let f = 0; f < expectedFrames.length; f++) {
    assert.deepEqual(actualFrames[f], expectedFrames[f], `input.js frame ${f} records`)
  }
  webRecordFrames = actualFrames
  const expectedTrace = orbitTrace(frames, 3)
  const actualTrace = orbitFromFrameRecords(actualFrames, 3)
  compareTrace('input.js orbit path', expectedTrace, actualTrace)
  cleanup()
  // Touch fallback when a browser sends TouchEvents instead of PointerEvents.
  const touchDom = inputDom()
  const touchRecords = []
  hostInput(touchDom.canvas, (kind, payload) => touchRecords.push([kind, payload.length + 2, ...payload]))
  touchRecords.length = 0
  const touch = (kind, type, touch) => touchDom.fire(kind === 17 ? touchDom.canvasListeners : touchDom.windowListeners, type, {
    ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault() { this.defaultPrevented = true },
    changedTouches: [touch],
  })
  touch(17, 'touchstart', { identifier: 5, clientX: 100, clientY: 120, pageX: 100, pageY: 120 })
  touch(18, 'touchmove', { identifier: 5, clientX: 110, clientY: 130, pageX: 110, pageY: 130 })
  touch(19, 'touchend', { identifier: 5, clientX: 110, clientY: 130, pageX: 110, pageY: 130 })
  assert.deepEqual(touchRecords.map(r => r[0]), [17, 18, 19], 'touch fallback record kinds')
  const touchEvent = (kind, id, x, y, button) => ({ kind, id, pointerType: 'touch', button, clientX: x, clientY: y, pageX: x, pageY: y, modifiers: 0 })
  const expectedTouch = [touchEvent(17, 5, 100, 120, 0), touchEvent(18, 5, 110, 130, -1), touchEvent(19, 5, 110, 130, 0)].map(event => {
    const payload = [event.id, 2, (event.button ?? -1) >>> 0, 0, ...real(event.clientX), ...real(event.clientY), ...real(event.pageX), ...real(event.pageY)]
    return [event.kind, payload.length + 2, ...payload]
  })
  assert.deepEqual(touchRecords, expectedTouch, 'touch fallback records')
  // Element size stays quiet until the box changes.
  const sizeDom = inputDom()
  const sizeRecords = []
  hostInput(sizeDom.canvas, (kind, payload) => sizeRecords.push([kind, payload.length + 2, ...payload]))
  const before = sizeRecords.length
  sizeDom.fire(sizeDom.windowListeners, 'resize', {})
  assert.equal(sizeRecords.length, before, 'resize with same box pushes nothing')
  sizeDom.setRect(10, 20, 700, 500)
  sizeDom.fire(sizeDom.windowListeners, 'resize', {})
  assert.equal(sizeRecords.length, before + 1, 'resize with new box pushes one record')
  assert.equal(sizeRecords[before][0], 16)
  const boxPayload = sizeRecords[before].slice(2)
  assert.equal(boxPayload[0], 1)
  assert.equal(boxPayload[1], ...real(10).slice(0, 1))
  console.log('host/web/input.js records match the canonical frame list, touch fallback and element size')
}

// --- the shipped tools/gpu entry dispatches input for a normal app on both host record paths ---
{
  const normalDir = mkdtempSync(join(tmpdir(), 'threeblood-controls-app-'))
  try {
    const appDir = join(normalDir, 'app')
    mkdirSync(appDir)
    writeFileSync(join(appDir, 'package.blood'), `Package {
    name: "controlsapp"
    src: "."
    entry: "controlsapp.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
    writeFileSync(join(appDir, 'main.blood'), `namespace controlsapp
pub fn root() {}

pub struct App { renderer: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, controls: three.OrbitControls }

pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    let camera = three.PerspectiveCamera.new(50.0, width / height, 0.1, 200.0)
    camera.position.set(0.0, 1.0, 6.0)
    let _ = camera.lookAt(three.Vector3.new(0.0, 0.0, 0.0))
    let scene = three.Scene.new()
    scene.add(camera)
    let controls = three.OrbitControls.new(camera, renderer.domElement)
    controls.enableDamping = true
    controls.minDistance = 2.0
    controls.maxDistance = 12.0
    controls.listenToKeyEvents(renderer.domElement)
    App { renderer, scene, camera, controls }
}

pub fn animate(mut app: App, time: f64) {
    let _ = time
    let _ = app.controls.update()
    let x = app.camera.position.x
    let r = std.f64.clamp(x * 40.0 + 128.0, 0.0, 255.0).to_u32()
    app.renderer.setClearColor((r << 16u32) | (r << 8u32) | r, 1.0)
    app.renderer.render(app.scene, app.camera)
}

pub fn resize(mut app: App, width: f64, height: f64) {
    app.camera.aspect = width / height
    app.camera.updateProjectionMatrix()
    app.renderer.setSize(width, height)
}
`)
    execFileSync(resolve('tools/web/build'), ['app'], { cwd: normalDir, stdio: 'inherit' })
    const normalWasm = readFileSync(join(normalDir, 'dist', 'app.wasm'))
    async function launchNormal() {
      const { exports: game } = await WebAssembly.instantiate(await WebAssembly.compile(normalWasm))
      game.__wasm_call_ctors()
      const capacity = 1 << 16
      const output = game.blood_alloc(capacity * 4, 16)
      const app = game.start(800, 600, 1000)
      assert(app !== 0, 'normal app did not start')
      let time = 1000
      return (records) => {
        time += 16
        const view = new Uint32Array(game.memory.buffer, output, capacity)
        if (records && records.length) {
          let at = 2
          for (const record of records) { view.set(record, at); at += record.length }
          view[0] = 0x4e494254
          view[1] = at
        }
        const count = game.frame(app, time, output, capacity)
        assert.equal(count, 16, 'normal app frame header')
        const { commands } = decode(game, output)
        const clear = commands.find(([code]) => code === 18)
        assert(clear, 'normal app clear pass missing')
        return new Float32Array(new Uint32Array([clear[11]]).buffer)[0]
      }
    }
    const webApp = await launchNormal()
    const webBase = webApp(webRecordFrames[0])
    const webMoved = webApp(webRecordFrames[1])
    assert(Math.abs(webMoved - webBase) > 1e-3, `web input did not move the normal app camera: ${webBase} -> ${webMoved}`)
    const nativeApp = await launchNormal()
    const nativeBase = nativeApp(nativeRecordFrames[0])
    const nativeMoved = nativeApp(nativeRecordFrames[1])
    assert(Math.abs(nativeMoved - nativeBase) > 1e-3, `native input did not move the normal app camera: ${nativeBase} -> ${nativeMoved}`)
    assert(Math.abs(webMoved - nativeMoved) < 1e-4, `web and native camera paths differ: ${webMoved} ${nativeMoved}`)
    console.log('shipped entry moves a normal app camera for web and native input records')
    // TransformControls in a normal app: a pointer drag from each host path moves the attached object.
    const tcRootDir = join(normalDir, 'tc')
    const tcAppDir = join(tcRootDir, 'app')
    mkdirSync(tcAppDir, { recursive: true })
    writeFileSync(join(tcAppDir, 'package.blood'), `Package {
    name: "tcapp"
    src: "."
    entry: "tcapp.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
    writeFileSync(join(tcAppDir, 'main.blood'), `namespace tcapp
pub fn root() {}

pub struct App { renderer: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, child: three.Object3D, controls: three.TransformControls }

pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    let camera = three.PerspectiveCamera.new(45.0, width / height, 0.1, 200.0)
    camera.position.set(0.0, 0.0, 5.0)
    let _ = camera.lookAt(three.Vector3.new(0.0, 0.0, 0.0))
    let scene = three.Scene.new()
    scene.add(camera)
    let child = three.Object3D.new()
    scene.add(child)
    let controls = three.TransformControls.new(camera, renderer.domElement)
    scene.add(controls.getHelper())
    let _ = controls.attach(child)
    controls.mode = "translate"
    controls.space = "world"
    scene.updateMatrixWorld(true)
    App { renderer, scene, camera, child, controls }
}

pub fn animate(mut app: App, time: f64) {
    let _ = time
    let p = app.child.position.get()
    let m = p.x + p.y + p.z
    let r = std.f64.clamp(m * 60.0 + 128.0, 0.0, 255.0).to_u32()
    app.renderer.setClearColor((r << 16u32) | (r << 8u32) | r, 1.0)
    app.renderer.render(app.scene, app.camera)
}

pub fn resize(mut app: App, width: f64, height: f64) {
    app.camera.aspect = width / height
    app.camera.updateProjectionMatrix()
    app.renderer.setSize(width, height)
}
`)
    execFileSync(resolve('tools/web/build'), ['app'], { cwd: tcRootDir, stdio: 'inherit' })
    const tcWasm = readFileSync(join(tcRootDir, 'dist', 'app.wasm'))
    async function launchTC() {
      const { exports: game } = await WebAssembly.instantiate(await WebAssembly.compile(tcWasm))
      game.__wasm_call_ctors()
      const capacity = 1 << 16, output = game.blood_alloc(capacity * 4, 16)
      const app = game.start(800, 600, 1000)
      assert(app !== 0, 'TransformControls app did not start')
      let time = 1000
      return records => {
        time += 16
        const view = new Uint32Array(game.memory.buffer, output, capacity)
        if (records && records.length) {
          let at = 2
          for (const record of records) { view.set(record, at); at += record.length }
          view[0] = 0x4e494254
          view[1] = at
        }
        const count = game.frame(app, time, output, capacity)
        assert.equal(count, 16, 'TransformControls app frame header')
        const { commands } = decode(game, output)
        const clear = commands.find(([code]) => code === 18)
        assert(clear, 'TransformControls app clear pass missing')
        return new Float32Array(new Uint32Array([clear[11]]).buffer)[0]
      }
    }
    const tcWeb = await launchTC()
    const tcWebBase = tcWeb(webRecordFrames[0]), tcWebMoved = tcWeb(webRecordFrames[1])
    assert(Math.abs(tcWebMoved - tcWebBase) > 1e-3, `web input did not move the TransformControls object: ${tcWebBase} -> ${tcWebMoved}`)
    const tcNative = await launchTC()
    const tcNativeBase = tcNative(nativeRecordFrames[0]), tcNativeMoved = tcNative(nativeRecordFrames[1])
    assert(Math.abs(tcNativeMoved - tcNativeBase) > 1e-3, `native input did not move the TransformControls object: ${tcNativeBase} -> ${tcNativeMoved}`)
    assert(Math.abs(tcWebMoved - tcNativeMoved) < 1e-4, `web and native TransformControls drags differ: ${tcWebMoved} ${tcNativeMoved}`)
    console.log('shipped entry moves a normal app TransformControls object for web and native input records')
    // OrbitControls.pan during GAME.start must already see the host canvas dimensions.
    const panRoot = join(normalDir, 'pan')
    const panAppDir = join(panRoot, 'app')
    mkdirSync(panAppDir, { recursive: true })
    writeFileSync(join(panAppDir, 'package.blood'), `Package {
    name: "panapp"
    src: "."
    entry: "panapp.root"
    deps: [Dep { name: "threeblood", caps: [] }]
    caps: []
}
`)
    writeFileSync(join(panAppDir, 'main.blood'), `namespace panapp
pub fn root() {}

pub struct App { renderer: three.WebGPURenderer, scene: three.Object3D, camera: three.Object3D, controls: three.OrbitControls, step: u32 }

pub fn start(width: f64, height: f64) -> App {
    let renderer = three.WebGPURenderer.new()
    renderer.setSize(width, height)
    let camera = three.PerspectiveCamera.new(50.0, width / height, 0.1, 200.0)
    camera.position.set(0.0, 1.0, 6.0)
    let _ = camera.lookAt(three.Vector3.new(0.0, 0.0, 0.0))
    let scene = three.Scene.new()
    scene.add(camera)
    let controls = three.OrbitControls.new(camera, renderer.domElement)
    controls.enableDamping = false
    controls.pan(120.0, 80.0)
    App { renderer, scene, camera, controls, step: 0 }
}

pub fn animate(mut app: App, time: f64) {
    let _ = time
    let color = three.Color.new(0.0, 0.0, 0.0)
    if app.step == 0 {
        let p = three.Object3D.position(app.camera)
        let _ = color.setRGB(p.x(), p.y(), p.z())
        app.step = 1
    } else {
        let t = three.OrbitControls.target(app.controls)
        let _ = color.setRGB(t.x(), t.y(), t.z())
        app.step = 2
    }
    app.scene.background = color
    app.renderer.render(app.scene, app.camera)
}

pub fn resize(mut app: App, width: f64, height: f64) {
    app.camera.aspect = width / height
    app.camera.updateProjectionMatrix()
    app.renderer.setSize(width, height)
}
`)
    execFileSync(resolve('tools/web/build'), ['app'], { cwd: panRoot, stdio: 'inherit' })
    const panWasm = readFileSync(join(panRoot, 'dist', 'app.wasm'))
    const panGame = (await WebAssembly.instantiate(await WebAssembly.compile(panWasm))).exports
    panGame.__wasm_call_ctors()
    const panCap = 1 << 16
    const panOut = panGame.blood_alloc(panCap * 4, 16)
    const panApp = panGame.start(800, 600, 1000)
    assert(panApp !== 0, 'pan app did not start')
    const panFrame = time => {
      assert.equal(panGame.frame(panApp, time, panOut, panCap), 16, 'pan app frame header')
      const { commands } = decode(panGame, panOut)
      const clear = commands.find(([code]) => code === 18)
      assert(clear, 'pan app clear pass missing')
      return [11, 12, 13].map(i => new Float32Array(new Uint32Array([clear[i]]).buffer)[0])
    }
    const panActual = [...panFrame(1016), ...panFrame(1032)]
    const panDom = makeDom()
    const panCamera = new THREE.PerspectiveCamera(50, 800 / 600, 0.1, 200)
    panCamera.position.set(0, 1, 6)
    panCamera.lookAt(0, 0, 0)
    const panScene = new THREE.Scene()
    panScene.add(panCamera)
    panScene.updateMatrixWorld(true)
    const panControls = new OrbitControls(panCamera, panDom.element)
    panControls.enableDamping = false
    panControls.pan(120, 80)
    const panExpected = [...panCamera.position.toArray(), ...panControls.target.toArray()]
    // The clear color carries f32 channels, so compare at f32 precision.
    for (let i = 0; i < panExpected.length; i++) {
      assert(Number.isFinite(panActual[i]), `startup pan value ${i} is not finite: ${panActual[i]}`)
      assert(Math.abs(panActual[i] - panExpected[i]) <= 1e-6 * (1 + Math.abs(panExpected[i])),
        `startup pan value ${i}: r188 ${panExpected[i]} blood ${panActual[i]}`)
    }
    console.log('shipped entry startup OrbitControls.pan matches r188 camera position and target:', panActual.length, 'values')
    await browser(join(normalDir, 'dist'), async page => {
      await page.waitForFunction(() => {
        const canvas = document.querySelector('canvas')
        return canvas && canvas.width === innerWidth && document.querySelector('p').textContent === ''
      }, { timeout: 15000 })
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('canvas')).touchAction), 'none', 'shipped page canvas touch-action')
      await page.evaluate(() => {
        window.ctrlTouchEvents = []
        for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
          window.addEventListener(type, event => { if (event.pointerType === 'touch') window.ctrlTouchEvents.push(type) }, true)
        }
      })
      const shot = () => page.screenshot({ clip: { x: 10, y: 10, width: 4, height: 4 } })
      const waitChange = async before => {
        const deadline = Date.now() + 10000
        while (Date.now() < deadline) {
          await page.waitForTimeout(50)
          const now = await shot()
          if (!now.equals(before)) return
        }
        assert.fail('shipped page canvas did not change')
      }
      const beforeMouse = await shot()
      await page.mouse.move(400, 300)
      await page.mouse.down()
      await page.mouse.move(460, 340, { steps: 1 })
      await page.mouse.up()
      await waitChange(beforeMouse)
      const beforeTouch = await shot()
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 300, y: 300, id: 11 }, { x: 420, y: 300, id: 12 }],
      })
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: 500, y: 320, id: 12 }, { x: 280, y: 280, id: 11 }],
      })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await waitChange(beforeTouch)
      const touchEvents = await page.evaluate(() => window.ctrlTouchEvents)
      assert(touchEvents.includes('pointerdown') && touchEvents.includes('pointermove') && touchEvents.includes('pointerup'), 'touch did not reach the shipped page')
      assert(!touchEvents.includes('pointercancel'), 'shipped page cancelled the touch gesture')
      console.log('shipped browser page moves a normal app camera with mouse drag and touch')
    }, async () => {})
    // Real native host window: drag with X11 events and watch the camera-driven clear color change.
    const nativeOut = join(normalDir, 'native')
    execFileSync(resolve('tools/native/build'), [appDir, nativeOut], {
      stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '8' },
    })
    let displayNumber = 150 + (process.pid % 100)
    while (existsSync('/tmp/.X11-unix/X' + displayNumber)) displayNumber++
    const display = ':' + displayNumber
    const env = { ...process.env, DISPLAY: display, WAYLAND_DISPLAY: '' }
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
    const xvfb = spawn('Xvfb', [display, '-screen', '0', '1280x800x24', '-nolisten', 'tcp'], { stdio: 'ignore' })
    let host = null
    try {
      const socketReady = async () => {
        const limit = Date.now() + 5000
        while (Date.now() < limit) {
          if (existsSync('/tmp/.X11-unix/X' + displayNumber)) return true
          if (xvfb.exitCode !== null) return false
          await delay(50)
        }
        return false
      }
      assert(await socketReady(), 'Xvfb did not start')
      host = spawn(join(nativeOut, 'threeblood-host'), [], { env, stdio: ['ignore', 'ignore', 'pipe'] })
      let hostError = ''
      host.stderr.on('data', chunk => { hostError += chunk })
      const windowReady = async () => {
        const limit = Date.now() + 15000
        while (Date.now() < limit) {
          if (host.exitCode !== null) assert.fail('native host exited: ' + hostError)
          try {
            execFileSync('xdotool', ['search', '--name', 'threeblood-host'], { env, stdio: 'ignore', timeout: 2000 })
            return true
          } catch { await delay(50) }
        }
        return false
      }
      assert(await windowReady(), 'native host window did not open: ' + hostError)
      const magick = existsSync('/usr/bin/magick') ? 'magick' : 'convert'
      const pixel = () => {
        const shot = join(normalDir, 'native-shot.png')
        execFileSync('import', ['-window', 'root', shot], { env, stdio: 'ignore', timeout: 5000 })
        const text = execFileSync(magick, [shot, '-crop', '1x1+20+60', 'txt:-'], { encoding: 'utf8', timeout: 5000 })
        return text.split('\n').find(line => line.includes('0,0:')) || text
      }
      const waitPixel = async (pick, label, ended = false) => {
        const limit = Date.now() + 10000
        let value = null
        while (Date.now() < limit) {
          if (!ended && host.exitCode !== null) assert.fail('native host exited: ' + hostError)
          value = pixel()
          if (pick(value)) return value
          await delay(50)
        }
        assert.fail('native host ' + label + ' timed out: ' + value)
      }
      const before = await waitPixel(value => !value.includes('#000000') && !value.includes('black'), 'first frame')
      execFileSync('xdotool', ['mousemove', '640', '360', 'mousedown', '1', 'mousemove', '760', '430', 'mouseup', '1'], { env, stdio: 'ignore', timeout: 5000 })
      const after = await waitPixel(value => value !== before, 'camera move')
      assert.notEqual(after, before, 'native host camera did not move')
      console.log('shipped native host window moves a normal app camera with X11 mouse drag')
      host.kill('SIGTERM')
      // A pan in start() on a display with two pixels for each logical pixel: the clear color shows the camera.
      const scaledDir = join(normalDir, 'scaled')
      cpSync(panAppDir, scaledDir, { recursive: true })
      const source = readFileSync(join(scaledDir, 'main.blood'), 'utf8')
      const from = source.indexOf('    if app.step == 0 {'), to = source.indexOf('    app.scene.background = color')
      assert(from > 0 && to > from)
      writeFileSync(join(scaledDir, 'main.blood'), source.slice(0, from) + `    let p = three.Object3D.position(app.camera)
    let _ = color.setRGB(p.x() * 0.1 + 0.5, p.y() * 0.1 + 0.5, p.z() * 0.1 + 0.2)
` + source.slice(to))
      const scaledOut = join(normalDir, 'scaled-native')
      execFileSync(resolve('tools/native/build'), [scaledDir, scaledOut], {
        stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '8' },
      })
      const scaledCamera = new THREE.PerspectiveCamera(50, 1280 / 720, 0.1, 200)
      scaledCamera.position.set(0, 1, 6)
      scaledCamera.lookAt(0, 0, 0)
      const scaledElement = makeDom().element
      scaledElement.clientWidth = 640
      scaledElement.clientHeight = 360
      const scaledControls = new OrbitControls(scaledCamera, scaledElement)
      scaledControls.enableDamping = false
      scaledControls.pan(120, 80)
      const { x, y, z } = scaledCamera.position
      const wanted = [x * .1 + .5, y * .1 + .5, z * .1 + .2].map(v => Math.round(255 * new THREE.Color(v, v, v).convertLinearToSRGB().r))
      host = spawn(join(scaledOut, 'threeblood-host'), [], {
        env: { ...env, SDL_VIDEO_X11_SCALING_FACTOR: '2' }, stdio: ['ignore', 'ignore', 'pipe'],
      })
      hostError = ''
      host.stderr.on('data', chunk => { hostError += chunk })
      const shown = await waitPixel(value => !value.includes('#000000') && !value.includes('black'), 'scaled first frame')
      const color = shown.match(/#([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})/i).slice(1).map(v => parseInt(v, 16))
      assert(color.every((v, i) => Math.abs(v - wanted[i]) <= 1), `2x startup pan: r188 ${wanted} blood ${color}`)
      host.kill('SIGTERM')
      await waitPixel(value => value.includes('#000000') || value.includes('black'), 'end of the scaled window', true)
      console.log('shipped native host at 2x scale: a pan in start matches r188:', wanted)
    } finally {
      if (host) host.kill('SIGTERM')
      xvfb.kill('SIGTERM')
    }
  } finally {
    rmSync(normalDir, { recursive: true, force: true })
  }
}

const customFrames = [
  [box],
  [
    { kind: 17, id: 1, pointerType: 'mouse', button: 1, clientX: 400, clientY: 300, pageX: 400, pageY: 300, modifiers: 0 },
    { kind: 18, id: 1, pointerType: 'mouse', button: -1, clientX: 430, clientY: 315, pageX: 430, pageY: 315, modifiers: 0 },
    { kind: 19, id: 1, pointerType: 'mouse', button: 1, clientX: 430, clientY: 315, pageX: 430, pageY: 315, modifiers: 0 },
  ],
  [
    { kind: 17, id: 1, pointerType: 'mouse', button: 2, clientX: 400, clientY: 300, pageX: 400, pageY: 300, modifiers: 0 },
    { kind: 18, id: 1, pointerType: 'mouse', button: -1, clientX: 450, clientY: 340, pageX: 450, pageY: 340, modifiers: 0 },
    { kind: 19, id: 1, pointerType: 'mouse', button: 2, clientX: 450, clientY: 340, pageX: 450, pageY: 340, modifiers: 0 },
  ],
  [
    { kind: 17, id: 1, pointerType: 'mouse', button: 0, clientX: 400, clientY: 300, pageX: 400, pageY: 300, modifiers: 0 },
    { kind: 18, id: 1, pointerType: 'mouse', button: -1, clientX: 460, clientY: 350, pageX: 460, pageY: 350, modifiers: 0 },
    { kind: 19, id: 1, pointerType: 'mouse', button: 0, clientX: 460, clientY: 350, pageX: 460, pageY: 350, modifiers: 0 },
  ],
  [
    { kind: 22, modifiers: 0, repeat: false, code: 'KeyJ', key: 'j' },
    { kind: 22, modifiers: 1, repeat: false, code: 'KeyI', key: 'i' },
  ],
  [
    { kind: 17, id: 7, pointerType: 'touch', button: 0, clientX: 300, clientY: 300, pageX: 300, pageY: 300, modifiers: 0 },
    { kind: 18, id: 7, pointerType: 'touch', button: -1, clientX: 360, clientY: 330, pageX: 360, pageY: 330, modifiers: 0 },
    { kind: 19, id: 7, pointerType: 'touch', button: 0, clientX: 360, clientY: 330, pageX: 360, pageY: 330, modifiers: 0 },
  ],
  [
    { kind: 17, id: 11, pointerType: 'touch', button: 0, clientX: 300, clientY: 300, pageX: 300, pageY: 300, modifiers: 0 },
    { kind: 17, id: 12, pointerType: 'touch', button: 0, clientX: 420, clientY: 300, pageX: 420, pageY: 300, modifiers: 0 },
    { kind: 18, id: 12, pointerType: 'touch', button: -1, clientX: 500, clientY: 340, pageX: 500, pageY: 340, modifiers: 0 },
    { kind: 18, id: 11, pointerType: 'touch', button: -1, clientX: 270, clientY: 320, pageX: 270, pageY: 320, modifiers: 0 },
    { kind: 19, id: 12, pointerType: 'touch', button: 0, clientX: 500, clientY: 340, pageX: 500, pageY: 340, modifiers: 0 },
    { kind: 19, id: 11, pointerType: 'touch', button: 0, clientX: 270, clientY: 320, pageX: 270, pageY: 320, modifiers: 0 },
  ],
  [],
]
{
  const expected = orbitTrace(customFrames, 32)
  const actual = await bloodOrbit(customFrames, 32)
  compareTrace('orbit custom keys/mouseButtons/touches', expected, actual)
  console.log('orbit custom keys, mouseButtons and touches match r188')
}

function bloodCall(name, values, outCapacity) {
  const inputPtr = e.blood_alloc(values.length * 8 + 8, 8)
  new Float64Array(e.memory.buffer, inputPtr, values.length).set(values)
  const outPtr = e.blood_alloc(outCapacity * 8, 8)
  const count = Number(e[name](inputPtr, values.length, outPtr, outCapacity))
  const trace = readFloats(outPtr, count)
  e.blood_free(inputPtr, values.length * 8 + 8)
  e.blood_free(outPtr, outCapacity * 8)
  return trace
}
function fpInput(frames, flags) {
  const values = [flags, frames.length]
  for (const frame of frames) {
    const words = frameWords(frame.events)
    values.push(words.length)
    for (const word of words) values.push(word >>> 0)
    values.push(frame.delta)
  }
  return values
}
function fpTrace(frames, flags) {
  const dom = makeDom()
  const camera = new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 200)
  camera.position.set(0, 1.2, 6)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  scene.updateMatrixWorld(true)
  const controls = new FirstPersonControls(camera, dom.element)
  controls.movementSpeed = 2.5
  controls.lookSpeed = 0.004
  controls.dampingFactor = 0.2
  controls.heightCoef = 1.5
  controls.heightMin = 0.5
  controls.heightMax = 2.0
  controls.verticalMin = 0.6
  controls.verticalMax = 2.4
  controls.autoForward = Boolean(flags & 1)
  controls.heightSpeed = Boolean(flags & 2)
  controls.constrainVertical = Boolean(flags & 4)
  controls.lookVertical = !(flags & 8)
  controls.lookAt(0, 0, 0)
  const out = []
  for (const frame of frames) {
    for (const event of frame.events) dom.dispatch(event.kind === 16 ? event : { ...event, ...domEvent(event) })
    controls.update(frame.delta)
    scene.updateMatrixWorld(true)
    out.push(camera.position.x, camera.position.y, camera.position.z,
      camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w,
      controls.mouseDragOn ? 1 : 0)
  }
  controls.dispose()
  return out
}
const fpFrames = [
  { events: [box], delta: 0.016 },
  { events: [
    { kind: 17, id: 1, pointerType: 'mouse', button: 0, clientX: 400, clientY: 300, pageX: 400, pageY: 300, modifiers: 0 },
    { kind: 18, id: 1, pointerType: 'mouse', button: -1, clientX: 430, clientY: 320, pageX: 430, pageY: 320, modifiers: 0 },
  ], delta: 0.016 },
  { events: [], delta: 0.032 },
  { events: [
    { kind: 19, id: 1, pointerType: 'mouse', button: 0, clientX: 430, clientY: 320, pageX: 430, pageY: 320, modifiers: 0 },
    { kind: 22, modifiers: 0, repeat: false, code: 'KeyW', key: 'w' },
    { kind: 22, modifiers: 0, repeat: false, code: 'ArrowRight', key: 'ArrowRight' },
  ], delta: 0.05 },
  { events: [
    { kind: 23, modifiers: 0, repeat: false, code: 'KeyW', key: 'w' },
    { kind: 23, modifiers: 0, repeat: false, code: 'ArrowRight', key: 'ArrowRight' },
    { kind: 22, modifiers: 0, repeat: false, code: 'KeyR', key: 'r' },
  ], delta: 0.05 },
  { events: [
    { kind: 23, modifiers: 0, repeat: false, code: 'KeyR', key: 'r' },
    { kind: 17, id: 7, pointerType: 'touch', button: 0, clientX: 320, clientY: 280, pageX: 320, pageY: 280, modifiers: 0 },
  ], delta: 0.03 },
  { events: [
    { kind: 18, id: 7, pointerType: 'touch', button: -1, clientX: 360, clientY: 300, pageX: 360, pageY: 300, modifiers: 0 },
  ], delta: 0.03 },
  { events: [
    { kind: 19, id: 7, pointerType: 'touch', button: 0, clientX: 360, clientY: 300, pageX: 360, pageY: 300, modifiers: 0 },
  ], delta: 0.03 },
  { events: [], delta: 0.03 },
]
function transformInput(settings, frames) {
  const values = [settings.mode, settings.axis, settings.local ? 1 : 0, settings.flags ?? 0,
    settings.translationSnap ?? 0, settings.rotationSnap ?? 0, settings.scaleSnap ?? 0,
    ...(settings.viewport ?? [0, 0, 0, 0]),
    settings.minX ?? -Infinity, settings.maxX ?? Infinity,
    settings.minY ?? -Infinity, settings.maxY ?? Infinity,
    settings.minZ ?? -Infinity, settings.maxZ ?? Infinity, frames.length]
  for (const events of frames) {
    const words = frameWords(events)
    values.push(words.length)
    for (const word of words) values.push(word >>> 0)
  }
  return values
}
const AXIS_NAMES = ['X', 'Y', 'Z', 'XY', 'YZ', 'XZ', 'XYZ', 'E', 'XYZE', null]
function transformTrace(settings, frames) {
  const dom = makeDom()
  const flags = settings.flags ?? 0
  const camera = (flags & 16) ? new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 200) : new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 200)
  camera.position.set(3, 2.5, 5)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  const parent = new THREE.Group()
  parent.position.set(0.4, -0.2, 0.1)
  parent.rotation.set(0.1, 0.2, -0.15)
  parent.scale.set(1.1, 0.9, 1.25)
  scene.add(parent)
  const child = new THREE.Object3D()
  child.position.set(0.3, 0.1, -0.2)
  child.rotation.set(0.2, -0.3, 0.25)
  child.scale.set(1.0, 1.2, 0.8)
  parent.add(child)
  scene.updateMatrixWorld(true)
  const controls = new TransformControls(camera, dom.element)
  let ups = 0
  controls.addEventListener('mouseUp', () => ups++)
  scene.add(controls.getHelper())
  controls.attach(child)
  controls.mode = ['translate', 'rotate', 'scale'][settings.mode]
  controls.space = settings.local ? 'local' : 'world'
  controls.translationSnap = (flags & 1) ? settings.translationSnap : null
  controls.rotationSnap = (flags & 2) ? settings.rotationSnap : null
  controls.scaleSnap = (flags & 4) ? settings.scaleSnap : null
  controls.viewport = (flags & 8) ? new THREE.Vector4(...settings.viewport) : null
  controls.minX = settings.minX ?? -Infinity
  controls.maxX = settings.maxX ?? Infinity
  controls.minY = settings.minY ?? -Infinity
  controls.maxY = settings.maxY ?? Infinity
  controls.minZ = settings.minZ ?? -Infinity
  controls.maxZ = settings.maxZ ?? Infinity
  controls.axis = AXIS_NAMES[settings.axis]
  scene.updateMatrixWorld(true)
  const out = []
  for (const events of frames) {
    for (const event of events) dom.dispatch(event.kind === 16 ? event : { ...event, ...domEvent(event) })
    scene.updateMatrixWorld(true)
    out.push(child.position.x, child.position.y, child.position.z,
      child.quaternion.x, child.quaternion.y, child.quaternion.z, child.quaternion.w,
      child.scale.x, child.scale.y, child.scale.z,
      controls.dragging ? 1 : 0, controls.axis === null ? 0 : 1, ups)
  }
  controls.dispose()
  return out
}
function compareTrace(label, expected, actual, limit = 1e-9) {
  assert.equal(actual.length, expected.length, `${label} length: r188 ${expected.length} blood ${actual.length}`)
  let worst = 0
  for (let i = 0; i < expected.length; i++) {
    if (Object.is(actual[i], expected[i])) continue
    const d = Math.abs(actual[i] - expected[i])
    worst = Math.max(worst, d)
    assert(d <= limit * (1 + Math.abs(expected[i])), `${label} value ${i}: r188 ${expected[i]} blood ${actual[i]}`)
  }
  return worst
}
// The pointer position (NDC) that hovers a named handle in the transform scene, found by
// projecting a triangle centroid of its picker mesh as r188 pointerHover does the ray test.
function transformHandlePoint(settings, axisName) {
  const flags = settings.flags ?? 0
  const camera = (flags & 16) ? new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 200) : new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 200)
  camera.position.set(3, 2.5, 5)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  const parent = new THREE.Group()
  parent.position.set(0.4, -0.2, 0.1)
  parent.rotation.set(0.1, 0.2, -0.15)
  parent.scale.set(1.1, 0.9, 1.25)
  scene.add(parent)
  const child = new THREE.Object3D()
  child.position.set(0.3, 0.1, -0.2)
  child.rotation.set(0.2, -0.3, 0.25)
  child.scale.set(1.0, 1.2, 0.8)
  parent.add(child)
  scene.updateMatrixWorld(true)
  const dom = makeDom()
  const controls = new TransformControls(camera, dom.element)
  scene.add(controls.getHelper())
  controls.attach(child)
  controls.mode = ['translate', 'rotate', 'scale'][settings.mode]
  controls.space = settings.local ? 'local' : 'world'
  scene.updateMatrixWorld(true)
  const picker = controls._gizmo.picker[controls.mode]
  const point = new THREE.Vector3()
  for (const handle of picker.children) {
    if (handle.name !== axisName) continue
    const geometry = handle.geometry, position = geometry.getAttribute('position'), index = geometry.getIndex()
    const triangles = index ? index.count / 3 : position.count / 3
    const steps = Math.min(triangles, 300)
    for (let k = 0; k < steps; k++) {
      const t = Math.floor(k * triangles / steps)
      const a = index ? index.getX(t * 3) : t * 3, b = index ? index.getX(t * 3 + 1) : t * 3 + 1, c = index ? index.getX(t * 3 + 2) : t * 3 + 2
      const va = new THREE.Vector3().fromBufferAttribute(position, a), vb = new THREE.Vector3().fromBufferAttribute(position, b), vc = new THREE.Vector3().fromBufferAttribute(position, c)
      point.copy(va).add(vb).add(vc).multiplyScalar(1 / 3).applyMatrix4(handle.matrixWorld).project(camera)
      controls.pointerHover({ x: point.x, y: point.y, button: -1 })
      if (controls.axis === axisName) {
        controls.dispose()
        return { x: point.x, y: point.y }
      }
    }
  }
  controls.dispose()
  throw Error(`no hover point for ${axisName} in mode ${settings.mode} ${settings.local ? 'local' : 'world'}`)
}
function transformClientPoint(settings, ndc) {
  const flags = settings.flags ?? 0
  let originX = 0, originY = 0, width = 800, height = 600
  if (flags & 8) {
    const viewport = settings.viewport
    originX = viewport[0]; originY = 600 - viewport[1] - viewport[3]; width = viewport[2]; height = viewport[3]
  }
  return { clientX: (ndc.x + 1) / 2 * width + originX, clientY: (1 - ndc.y) / 2 * height + originY }
}
for (const flags of [0, 1, 2, 4, 8, 12, 15]) {
  const actual = bloodCall('first_person_script', fpInput(fpFrames, flags), fpFrames.length * 8 + 8)
  const expected = fpTrace(fpFrames, flags)
  compareTrace(`first person flags ${flags}`, expected, actual)
}
console.log('first person paths match r188 for', 7, 'flag sets')

// --- FlyControls paths against r188 ---
function flyTrace(frames, flags) {
  const dom = makeDom()
  const camera = new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 200)
  camera.position.set(0, 1.2, 6)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  scene.updateMatrixWorld(true)
  const controls = new FlyControls(camera, dom.element)
  controls.movementSpeed = 2.5
  controls.rollSpeed = 0.02
  controls.dragToLook = Boolean(flags & 1)
  controls.autoForward = Boolean(flags & 2)
  let changes = 0
  controls.addEventListener('change', () => { changes++ })
  const out = []
  for (const frame of frames) {
    for (const event of frame.events) dom.dispatch(event.kind === 16 ? event : { ...event, ...domEvent(event) })
    controls.update(frame.delta)
    scene.updateMatrixWorld(true)
    out.push(camera.position.x, camera.position.y, camera.position.z,
      camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w, changes)
  }
  controls.dispose()
  return out
}
const flyKeys = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']
function flyFrames() {
  const key = (kind, code, modifiers = 0) => ({ kind, modifiers, repeat: false, code, key: code })
  const pointer = (kind, button, x, y) => ({ kind, id: 4, pointerType: 'mouse', button, clientX: x, clientY: y, pageX: x, pageY: y, modifiers: 0 })
  const out = [{ events: [box], delta: 0.016 }]
  for (const code of flyKeys) {
    out.push({ events: [key(22, code)], delta: 0.05 })
    out.push({ events: [], delta: 0.05 })
    out.push({ events: [key(23, code)], delta: 0.05 })
  }
  // A left drag moves forward, a right drag moves back.
  out.push({ events: [pointer(17, 0, 300, 200)], delta: 0.05 })
  out.push({ events: [pointer(18, -1, 420, 260)], delta: 0.05 })
  out.push({ events: [pointer(19, 0, 420, 260)], delta: 0.05 })
  out.push({ events: [pointer(17, 2, 400, 300)], delta: 0.05 })
  out.push({ events: [pointer(18, -1, 200, 500)], delta: 0.05 })
  out.push({ events: [pointer(19, 2, 200, 500)], delta: 0.05 })
  // A drag that is cancelled.
  out.push({ events: [pointer(17, 0, 500, 100), pointer(18, -1, 600, 200)], delta: 0.05 })
  out.push({ events: [pointer(20, 0, 600, 200)], delta: 0.05 })
  // The context menu, and a key with alt, which FlyControls ignores.
  out.push({ events: [pointer(24, 0, 100, 100)], delta: 0.05 })
  out.push({ events: [key(22, 'KeyW', 4), key(23, 'KeyW', 4)], delta: 0.05 })
  out.push({ events: [], delta: 0.05 })
  return out
}
{
  const frames = flyFrames()
  let worst = 0
  for (const flags of [0, 1, 2, 3]) {
    const expected = flyTrace(frames, flags)
    const actual = bloodCall('fly_script', fpInput(frames, flags), frames.length * 8 + 8)
    worst = Math.max(worst, compareTrace(`fly flags ${flags}`, expected, actual))
  }
  console.log('fly path matches r188 for', frames.length, 'frames and 4 flag sets, worst diff', worst)
}

// --- PointerLockControls against r188 ---
function pointerLockTrace(frames, flags) {
  const dom = makeDom()
  const camera = new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 200)
  camera.position.set(0, 1.2, 6)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)
  const controls = new PointerLockControls(camera, dom.element)
  if (flags & 1) {
    controls.minPolarAngle = 0.4
    controls.maxPolarAngle = 2.2
    controls.pointerSpeed = 1.5
  }
  let changes = 0, locks = 0, unlocks = 0
  controls.addEventListener('change', () => { changes++ })
  controls.addEventListener('lock', () => { locks++ })
  controls.addEventListener('unlock', () => { unlocks++ })
  const direction = new THREE.Vector3()
  const out = []
  for (const frame of frames) {
    for (const event of frame.events) {
      if (event.kind === 25) dom.fireDocument('mousemove', { movementX: event.movementX, movementY: event.movementY })
      else if (event.kind === 26) {
        dom.document.pointerLockElement = event.mode === 2 ? dom.element : null
        dom.fireDocument('pointerlockchange', {})
      }
    }
    if (frame.action === 1) controls.lock()
    else if (frame.action === 2) controls.unlock()
    else if (frame.action === 3) {
      controls.moveForward(0.5)
      controls.moveRight(0.25)
    }
    camera.updateMatrixWorld(true)
    controls.getDirection(direction)
    out.push(camera.position.x, camera.position.y, camera.position.z,
      camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w,
      controls.isLocked ? 1 : 0, changes, locks, unlocks, direction.x, direction.y, direction.z)
  }
  controls.dispose()
  return out
}
function pointerLockInput(frames, flags) {
  const values = [flags, frames.length]
  for (const frame of frames) {
    const words = []
    for (const event of frame.events) {
      if (event.kind === 25) words.push(25, 6, ...real(event.movementX), ...real(event.movementY))
      else if (event.kind === 26) words.push(26, 3, event.mode >>> 0)
    }
    values.push(words.length)
    for (const word of words) values.push(word >>> 0)
    values.push(frame.action ?? 0)
  }
  return values
}
{
  const move = (dx, dy) => ({ kind: 25, movementX: dx, movementY: dy })
  const mode = value => ({ kind: 26, mode: value })
  const frames = [
    { events: [mode(0)] },
    { events: [move(40, -10)] },
    { events: [mode(2)] },
    { events: [move(40, -10)] },
    { events: [move(-120, 60)] },
    { events: [move(2000, 5000)] },
    { events: [move(0, -9000)] },
    { events: [move(500, 0)] },
    { events: [mode(0)] },
    { events: [move(50, 50)] },
    { events: [], action: 1 },
    { events: [], action: 2 },
    { events: [mode(2)] },
    { events: [], action: 3 },
    { events: [], action: 3 },
    { events: [mode(0)] },
  ]
  let worst = 0
  for (const flags of [0, 1]) {
    const expected = pointerLockTrace(frames, flags)
    const actual = bloodCall('pointer_lock_script', pointerLockInput(frames, flags), frames.length * 14 + 8)
    worst = Math.max(worst, compareTrace(`pointer lock flags ${flags}`, expected, actual))
    // The lock follows the answer of the host, and a refused lock leaves isLocked false.
    assert.equal(actual[0 * 14 + 7], 0, 'not locked after the host answers 0')
    assert.equal(actual[2 * 14 + 7], 1, 'locked after the host answers 2')
    assert.equal(actual[10 * 14 + 7], 0, 'a refused lock leaves isLocked false')
    assert.equal(actual[10 * 14 + 9], actual[2 * 14 + 9], 'no lock event for a refused lock')
  }
  console.log('pointer lock path matches r188 for', frames.length, 'frames, worst diff', worst)
}

// --- DragControls against r188 ---
function dragScene(flags) {
  const camera = new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 200)
  camera.position.set(0, 0, 6)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
  const holder = new THREE.Group()
  if (flags & 1) {
    holder.position.set(0.4, -0.2, 0.1)
    holder.rotation.set(0.1, 0.2, -0.15)
    holder.scale.set(1.1, 0.9, 1.25)
  }
  holder.add(mesh)
  scene.add(holder)
  scene.updateMatrixWorld(true)
  return { camera, scene, mesh, holder }
}
function dragCentre(flags) {
  const { camera, mesh } = dragScene(flags)
  const point = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).project(camera)
  return { clientX: (point.x + 1) / 2 * 800, clientY: (1 - point.y) / 2 * 600 }
}
function dragFrames(flags) {
  const centre = dragCentre(flags)
  const h = (dx, dy) => ({ clientX: centre.clientX + dx, clientY: centre.clientY + dy })
  const at = (x, y) => { const p = h(x, y); return { clientX: p.clientX, clientY: p.clientY, pageX: p.clientX, pageY: p.clientY } }
  const pointer = (kind, x, y, extra = {}) => ({ kind, id: 1, pointerType: 'mouse', button: kind === 18 ? -1 : 0, modifiers: 0, ...at(x, y), ...extra })
  const empty = { clientX: 30, clientY: 30, pageX: 30, pageY: 30 }
  return [
    [box],
    [pointer(18, 0, 0, empty)],
    [pointer(18, 0, 0)],
    [pointer(18, 5, 4)],
    [pointer(18, 0, 0, empty)],
    [pointer(17, 0, 0)],
    [pointer(18, 30, 20)],
    [pointer(18, 60, 10)],
    [pointer(19, 60, 10)],
    [pointer(17, 0, 0, { button: 2 })],
    [pointer(18, 40, -20)],
    [pointer(18, -30, 25)],
    [pointer(19, -30, 25, { button: 2 })],
    [pointer(17, 0, 0, { button: 1 })],
    [pointer(18, 15, 25)],
    [pointer(19, 15, 25, { button: 1 })],
    [pointer(17, 0, 0, { id: 7, pointerType: 'touch' })],
    [pointer(18, 20, -10, { id: 7, pointerType: 'touch', button: -1 })],
    [pointer(19, 20, -10, { id: 7, pointerType: 'touch', button: 0 })],
    [pointer(17, 0, 0, { ...empty })],
    [pointer(19, 0, 0, { ...empty })],
    [pointer(18, 20, -10, { id: 7, pointerType: 'touch', button: -1 })],
    [{ kind: 24, modifiers: 0, clientX: 400, clientY: 300 }],
  ]
}
function dragTrace(frames, flags) {
  const dom = makeDom()
  const { camera, scene, mesh, holder } = dragScene(flags)
  const controls = new DragControls([mesh], camera, dom.element)
  controls.transformGroup = Boolean(flags & 2)
  controls.recursive = !(flags & 4)
  if (flags & 8) controls.rotateSpeed = 2.5
  const counts = { hoveron: 0, hoveroff: 0, dragstart: 0, drag: 0, dragend: 0 }
  const codes = { hoveron: 0, hoveroff: 0, dragstart: 0, drag: 0, dragend: 0 }
  for (const type of Object.keys(counts)) {
    controls.addEventListener(type, event => {
      counts[type]++
      codes[type] = event.object === mesh ? 1 : event.object === holder ? 2 : 0
    })
  }
  const out = []
  for (const events of frames) {
    for (const event of events) dom.dispatch(event.kind === 16 ? event : { ...event, ...domEvent(event) })
    scene.updateMatrixWorld(true)
    out.push(mesh.position.x, mesh.position.y, mesh.position.z,
      mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w,
      holder.position.x, holder.position.y, holder.position.z,
      controls.state, counts.hoveron, counts.hoveroff, counts.dragstart, counts.drag, counts.dragend,
      codes.hoveron, codes.hoveroff, codes.dragstart, codes.drag, codes.dragend)
  }
  controls.dispose()
  return out
}
{
  let runs = 0, worst = 0
  for (const flags of [0, 1, 2, 4, 8, 1 | 2, 6, 1 | 8, 1 | 2 | 8]) {
    const frames = dragFrames(flags)
    const expected = dragTrace(frames, flags)
    const actual = bloodCall('drag_script', scriptInput(frames, flags), frames.length * 21 + 8)
    worst = Math.max(worst, compareTrace(`drag flags ${flags}`, expected, actual))
    const at = (frame, field) => actual[frame * 21 + field]
    if (flags === 0) {
      assert.equal(at(2, 11), 1, 'a pointer over the mesh sends hoveron')
      assert.equal(at(2, 16), 1, 'hoveron names the mesh')
      assert.equal(at(3, 11), 1, 'hovering the same mesh again sends no hoveron')
      assert.equal(at(4, 12), 1, 'a pointer off the mesh sends hoveroff')
      assert.equal(at(5, 13), 1, 'a left press starts a pan drag')
      assert(at(7, 0) !== at(5, 0) || at(7, 1) !== at(5, 1), 'the pan drag moves the mesh')
      assert.equal(at(8, 15), 1, 'the release ends the drag')
      assert(at(11, 3) !== at(9, 3) || at(11, 4) !== at(9, 4) || at(11, 5) !== at(9, 5), 'the right drag turns the mesh')
    }
    if (flags & 2) assert(at(7, 7) !== at(5, 7) || at(7, 8) !== at(5, 8), 'transformGroup moves the parent group')
    runs++
  }
  // A touch drag starts on the mesh, moves it and ends on the release.
  {
    const centre = dragCentre(0)
    const touch = (kind, x, y, button = kind === 18 ? -1 : 0) => ({ kind, id: 7, pointerType: 'touch', button, modifiers: 0, clientX: x, clientY: y, pageX: x, pageY: y })
    const frames = [
      [box],
      [touch(17, centre.clientX, centre.clientY)],
      [touch(18, centre.clientX + 20, centre.clientY - 10)],
      [touch(19, centre.clientX + 20, centre.clientY - 10, 0)],
    ]
    const expected = dragTrace(frames, 0)
    const actual = bloodCall('drag_script', scriptInput(frames, 0), frames.length * 21 + 8)
    worst = Math.max(worst, compareTrace('drag touch', expected, actual))
    const at = (frame, field) => actual[frame * 21 + field]
    assert.equal(at(1, 13), 1, 'a touch press on the mesh starts a drag')
    assert.equal(at(2, 14), 1, 'the touch move drags the mesh')
    assert.equal(at(3, 15), 1, 'the touch release ends the drag')
    assert.equal(at(3, 10), -1, 'the state is NONE after the touch release')
  }
  console.log('drag path matches r188 for', runs, 'flag sets, worst diff', worst)
}


const mouse = (kind, x, y, extra = {}) => ({ kind, id: 1, pointerType: 'mouse', button: kind === 18 ? -1 : 0, clientX: x, clientY: y, pageX: x, pageY: y, modifiers: 0, ...extra })
function transformFramesAt(hover) {
  return [
    [box],
    [mouse(17, hover.clientX, hover.clientY)],
    [mouse(18, hover.clientX + 60, hover.clientY + 40)],
    [mouse(18, hover.clientX + 20, hover.clientY + 80)],
    [mouse(19, hover.clientX + 20, hover.clientY + 80)],
    [],
  ]
}
let transformRuns = 0
for (const mode of [0, 1, 2]) {
  const axes = mode === 1 ? [0, 1, 2, 7, 8] : [0, 1, 2, 3, 4, 5, 6]
  for (const axis of axes) {
    for (const local of [false, true]) {
      const settings = { mode, axis, local }
      const hover = transformClientPoint(settings, transformHandlePoint(settings, AXIS_NAMES[axis]))
      const frames = transformFramesAt(hover)
      const actual = bloodCall('transform_script', transformInput(settings, frames), frames.length * 13 + 8)
      const expected = transformTrace(settings, frames)
      compareTrace(`transform mode ${mode} axis ${AXIS_NAMES[axis]} ${local ? 'local' : 'world'}`, expected, actual)
      const down = expected.slice(13, 26), moved = expected.slice(26, 39)
      assert.equal(down[10], 1, `mode ${mode} ${AXIS_NAMES[axis]}: pointerHover picks an axis and pointerDown starts a drag`)
      assert.equal(moved[10], 1, `mode ${mode} ${AXIS_NAMES[axis]}: the drag goes on during the move`)
      assert([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].some(k => Math.abs(moved[k] - down[k]) > 1e-9), `mode ${mode} ${AXIS_NAMES[axis]}: the drag changes the object`)
      transformRuns++
    }
  }
}
console.log('transform hover and drag paths match r188 for', transformRuns, 'mode/axis/space runs')

// A drag that lost its pointer ends as an r188 drag does with an up at that place.
for (const drag of takenDrags) {
  const events = drag.map(record => {
    const [x, y, pageX, pageY] = new Float64Array(Uint32Array.from(record.slice(6)).buffer)
    return { kind: record[0], id: record[2], pointerType: 'mouse', button: record[4] | 0, modifiers: record[5], clientX: x, clientY: y, pageX, pageY }
  })
  const asUp = event => event.kind === 20 ? { ...event, kind: 19 } : event
  const looks = [{ events: [box], delta: .016 }, ...events.map(event => ({ events: [event], delta: .016 })), ...Array(60).fill({ events: [], delta: .016 })]
  const walked = bloodCall('first_person_script', fpInput(looks, 0), looks.length * 8 + 8)
  compareTrace('first person drag that lost its pointer', fpTrace(looks.map(look => ({ ...look, events: look.events.map(asUp) })), 0), walked)
  const last = walked.slice(-8), before = walked.slice(-16, -8)
  assert(Math.hypot(...[0, 1, 2].map(i => last[i] - before[i])) < 1e-6, 'the camera still moves after its drag was taken')
  if (events[0].button !== 0) continue
  const settings = { mode: 0, axis: 0, local: false }
  const hover = transformClientPoint(settings, transformHandlePoint(settings, 'X'))
  const dx = hover.clientX - events[0].clientX, dy = hover.clientY - events[0].clientY
  const shifted = events.map(event => ({ ...event, clientX: event.clientX + dx, clientY: event.clientY + dy, pageX: event.pageX + dx, pageY: event.pageY + dy }))
  const frames = [[box], ...shifted.map(event => [event])]
  const moved = bloodCall('transform_script', transformInput(settings, frames), frames.length * 13 + 8)
  // r188 ends its move listener with the up, so the last move changes nothing there too.
  compareTrace('transform drag that lost its pointer', transformTrace(settings, frames.map(list => list.map(asUp))), moved)
  assert.deepEqual([moved.at(-1), moved.at(-3)], [1, 0], 'one mouseUp, and the drag is over')
  assert(moved[13 * 2] !== moved[13], 'the drag moved the object')
}
console.log('drags that lost their pointer end in first person and transform controls')

const extraRuns = [
  { settings: { mode: 0, axis: 0, local: false, flags: 1, translationSnap: 0.25 }, events: [[320, 200], [400, 250]] },
  { settings: { mode: 0, axis: 0, local: true, flags: 1, translationSnap: 0.25 }, events: [[320, 200], [400, 250]] },
  { settings: { mode: 0, axis: 6, local: true, flags: 1, translationSnap: 0.25 }, events: [[320, 200], [400, 250]] },
  { settings: { mode: 0, axis: 1, local: false, flags: 8, viewport: [100, 50, 400, 300] }, events: [[300, 250], [380, 300]] },
  { settings: { mode: 0, axis: 0, local: false, flags: 16 }, events: [[420, 280], [480, 320]] },
  { settings: { mode: 1, axis: 0, local: false, flags: 2, rotationSnap: Math.PI / 8 }, events: [[420, 280], [500, 340]] },
  { settings: { mode: 1, axis: 7, local: false, flags: 2, rotationSnap: Math.PI / 8 }, events: [[420, 280], [500, 340]] },
  { settings: { mode: 1, axis: 8, local: true, flags: 2, rotationSnap: Math.PI / 8 }, events: [[420, 280], [500, 340]] },
  { settings: { mode: 1, axis: 2, local: true, flags: 16, rotationSnap: Math.PI / 10 }, events: [[420, 280], [500, 340]] },
  { settings: { mode: 2, axis: 0, local: false, flags: 4, scaleSnap: 0.2 }, events: [[420, 280], [520, 340]] },
  { settings: { mode: 2, axis: 6, local: true, flags: 4, scaleSnap: 0.2 }, events: [[420, 280], [520, 340]] },
  { settings: { mode: 2, axis: 4, local: false, flags: 16 }, events: [[420, 280], [520, 340]] },
  { settings: { mode: 0, axis: 9, local: false }, events: [[420, 280], [480, 320]] },
  { settings: { mode: 0, axis: 0, local: false, minX: -0.15, maxX: 0.55, minY: -0.3, maxY: 0.2, minZ: -0.1, maxZ: 0.4 }, events: [[300, 300], [600, 300]] },
  { settings: { mode: 0, axis: 1, local: false, minX: -0.15, maxX: 0.55, minY: -0.3, maxY: 0.2, minZ: -0.1, maxZ: 0.4 }, events: [[420, 400], [420, 50]] },
  { settings: { mode: 0, axis: 2, local: false, minX: -0.15, maxX: 0.55, minY: -0.3, maxY: 0.2, minZ: -0.1, maxZ: 0.4 }, events: [[420, 300], [50, 300]] },
]
for (const run of extraRuns) {
  let hover
  if (run.settings.axis === 9) hover = { clientX: 780, clientY: 30 }
  else hover = transformClientPoint(run.settings, transformHandlePoint(run.settings, AXIS_NAMES[run.settings.axis]))
  const dx = run.events[1][0] - run.events[0][0], dy = run.events[1][1] - run.events[0][1]
  const frames = [
    [box],
    [mouse(17, hover.clientX, hover.clientY)],
    [mouse(18, hover.clientX + dx, hover.clientY + dy)],
    [mouse(19, hover.clientX + dx, hover.clientY + dy)],
    [],
  ]
  const actual = bloodCall('transform_script', transformInput(run.settings, frames), frames.length * 13 + 8)
  const expected = transformTrace(run.settings, frames)
  compareTrace(`transform extra ${JSON.stringify(run.settings)}`, expected, actual)
  if (run.settings.axis === 9) {
    assert.equal(expected[4 * 13 + 10], 0, 'a pointer off the gizmo starts no drag')
    assert.equal(expected[4 * 13 + 11], 0, 'a pointer off the gizmo leaves no axis')
    assert.equal(expected[4 * 13 + 12], 0, 'a pointer off the gizmo fires no mouseUp')
  } else {
    assert.equal(expected[2 * 13 + 10], 1, 'the extra drag is active after the move')
    const down = expected.slice(13, 26), moved = expected.slice(26, 39)
    assert([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].some(k => Math.abs(moved[k] - down[k]) > 1e-9), 'the extra drag changes the object')
  }
}
console.log('transform snaps, viewport, ortho and no-axis runs match r188:', extraRuns.length)

// --- transform drags on web and native host records against r188 ---
{
  const settings = { mode: 0, axis: 0, local: false }
  const hover = transformClientPoint(settings, transformHandlePoint(settings, 'X'))
  const decode = records => {
    const events = []
    for (const record of records) {
      const kind = record[0]
      if (kind === 16) {
        const float = at => new Float64Array(Uint32Array.from(record.slice(at, at + 2)).buffer)[0]
        events.push({ kind, left: float(3), top: float(5), width: float(7), height: float(9), clientWidth: float(11), clientHeight: float(13) })
      } else if (kind >= 17 && kind <= 20) {
        const [clientX, clientY, pageX, pageY] = new Float64Array(Uint32Array.from(record.slice(6)).buffer)
        events.push({ kind, id: record[2], pointerType: ['mouse', 'pen', 'touch'][record[3]] ?? 'mouse', button: record[4] | 0, modifiers: record[5], clientX, clientY, pageX, pageY })
      }
    }
    return events
  }
  const shift = (recordFrames, dx, dy) => recordFrames.map(records => records.map(record => {
    if (record[0] < 17 || record[0] > 20) return record
    const copy = record.slice()
    const values = new Float64Array(Uint32Array.from(record.slice(6)).buffer)
    values[0] += dx; values[1] += dy; values[2] += dx; values[3] += dy
    copy.splice(6, 8, ...new Uint32Array(values.buffer))
    return copy
  }))
  const inputWords = (settings, recordFrames) => {
    const values = transformInput(settings, []).slice(0, -1)
    values.push(recordFrames.length)
    for (const records of recordFrames) {
      const flat = records.flat()
      values.push(flat.length)
      for (const word of flat) values.push(word >>> 0)
    }
    return values
  }
  for (const [host, hostFrames] of [['web', webRecordFrames], ['native', nativeRecordFrames]]) {
    const records = hostFrames.slice(0, 2)
    const down = decode(records[1])[0]
    const dx = hover.clientX - down.clientX, dy = hover.clientY - down.clientY
    const shifted = shift(records, dx, dy)
    const frames = shifted.map(decode)
    const actual = bloodCall('transform_script', inputWords(settings, shifted), frames.length * 13 + 8)
    const expected = transformTrace(settings, frames)
    compareTrace(`transform ${host} host records`, expected, actual)
    const last = expected.slice(-13)
    assert(Math.abs(last[0] - 0.3) > 1e-9 || Math.abs(last[1] - 0.1) > 1e-9 || Math.abs(last[2] + 0.2) > 1e-9, `${host} transform drag moved the object`)
    assert.equal(last[10], 0, `${host} transform drag is over after the up`)
    assert.equal(last[12], 1, `${host} transform drag fires one mouseUp`)
  }
  console.log('transform drags from host/web/input.js and host/blood/input.blood records match r188')
}

// --- TransformControlsGizmo handles, TransformControlsPlane and setColors against r188 ---
function makeDumper() {
  const out = [], matIds = new Map()
  const number = v => out.push(v)
  const flag = v => out.push(v ? 1 : 0)
  const text = v => { const bytes = Buffer.from(v ?? ''); out.push(bytes.length, ...bytes) }
  const materialId = m => { if (!matIds.has(m)) matIds.set(m, matIds.size); return matIds.get(m) }
  const attribute = (g, name) => {
    const a = g.getAttribute(name)
    if (!a) { number(0); return }
    number(1)
    const count = a.count, item = a.itemSize
    number(count); number(item)
    const sums = [0, 0, 0, 0]
    for (let i = 0; i < count; i++) for (let k = 0; k < item && k < 4; k++) sums[k] += a.getComponent(i, k)
    for (let k = 0; k < 4; k++) number(sums[k])
    const sample = [0, Math.floor(count / 2), count > 0 ? count - 1 : 0]
    for (const idx of sample) for (let k = 0; k < 4; k++) number(k < item && idx < count ? a.getComponent(idx, k) : 0)
  }
  const dumpObject = o => {
    text(o.type); text(o.name); flag(o.visible); flag(o.isMesh); flag(o.isLine); flag(o.isTransformControlsGizmo); flag(o.isTransformControlsPlane)
    number(o.renderOrder)
    number(o.position.x); number(o.position.y); number(o.position.z)
    number(o.quaternion.x); number(o.quaternion.y); number(o.quaternion.z); number(o.quaternion.w)
    number(o.scale.x); number(o.scale.y); number(o.scale.z)
    for (const x of o.matrixWorld.elements) number(x)
    if (o.isMesh || o.isLine) {
      const m = o.material
      number(materialId(m)); number(m.color.getHex()); number(m.opacity)
      flag(m.transparent); flag(m.depthTest); flag(m.depthWrite); flag(m.fog); flag(m.toneMapped); flag(m.wireframe); flag(m.vertexColors); flag(m.visible)
      number(m.side); number(m.blending)
      const g = o.geometry
      attribute(g, 'position'); attribute(g, 'normal'); attribute(g, 'uv')
      if (g.getIndex()) {
        number(1)
        const index = g.getIndex(), count = index.count
        number(count)
        for (const idx of [0, Math.floor(count / 2), count > 0 ? count - 1 : 0]) number(idx < count ? index.getX(idx) : 0)
      } else number(0)
    }
    const children = o.children
    number(children.length)
    for (const child of children) dumpObject(child)
  }
  return { out, number, flag, text, dumpObject }
}
function gizmoDumpTrace() {
  const db = makeDumper()
  const camera = new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 200)
  camera.position.set(3, 2.5, 5)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  const parent = new THREE.Group()
  parent.position.set(0.4, -0.2, 0.1)
  parent.rotation.set(0.1, 0.2, -0.15)
  parent.scale.set(1.1, 0.9, 1.25)
  scene.add(parent)
  const child = new THREE.Object3D()
  child.position.set(0.3, 0.1, -0.2)
  child.rotation.set(0.2, -0.3, 0.25)
  child.scale.set(1.0, 1.2, 0.8)
  parent.add(child)
  scene.updateMatrixWorld(true)
  const dom = makeDom()
  const controls = new TransformControls(camera, dom.element)
  const helper = controls.getHelper()
  scene.add(helper)
  controls.attach(child)
  scene.updateMatrixWorld(true)
  db.dumpObject(helper)
  controls.mode = 'rotate'; controls.space = 'local'; controls.axis = 'E'; scene.updateMatrixWorld(true); db.dumpObject(helper)
  controls.mode = 'scale'; controls.space = 'world'; controls.axis = 'XY'; controls.size = 2.5
  controls.showX = false; controls.showE = false; controls.showXYZE = false
  scene.updateMatrixWorld(true); db.dumpObject(helper)
  controls.mode = 'translate'; controls.space = 'world'; controls.axis = 'X'; controls.size = 1.0
  controls.showX = true; controls.showE = true; controls.showXYZE = true
  scene.updateMatrixWorld(true)
  controls.pointerDown({ x: 0.1, y: 0.1, button: 0 }); controls.pointerMove({ x: 0.25, y: 0.2, button: -1 })
  scene.updateMatrixWorld(true); db.dumpObject(helper)
  controls.pointerUp({ x: 0.25, y: 0.2, button: 0 })
  scene.updateMatrixWorld(true); db.dumpObject(helper)
  controls.setColors(0x112233, 'red', 0x445566, 0x778899); controls.axis = 'Y'
  scene.updateMatrixWorld(true); db.dumpObject(helper)
  controls.setColors('blue', 0x00ff00, 'teal', '#ff00ff'); controls.mode = 'scale'; controls.space = 'local'; controls.axis = 'XYZ'
  scene.updateMatrixWorld(true); db.dumpObject(helper)
  const ortho = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 200)
  ortho.position.set(3, 2.5, 5); ortho.lookAt(0, 0, 0); scene.add(ortho)
  controls.camera = ortho; controls.mode = 'translate'; controls.space = 'world'; controls.axis = 'Y'; controls.size = 1.0
  scene.updateMatrixWorld(true); db.dumpObject(helper)
  const holder = new THREE.Group()
  holder.position.set(0.5, 0.2, -0.3); holder.rotation.set(0.2, 0.3, -0.1); holder.scale.set(1.2, 0.8, 0.9)
  scene.add(holder); scene.remove(helper); holder.add(helper)
  scene.updateMatrixWorld(true); db.dumpObject(helper)
  controls.dispose()
  return db.out
}
function gizmoClassesTrace() {
  const db = makeDumper()
  const gizmo = new TransformControlsGizmo()
  db.flag(gizmo.isTransformControlsGizmo)
  db.text(gizmo.type)
  const children = gizmo.children
  db.flag(gizmo.gizmo.translate === children[0]); db.flag(gizmo.gizmo.rotate === children[1]); db.flag(gizmo.gizmo.scale === children[2])
  db.flag(gizmo.picker.translate === children[3]); db.flag(gizmo.picker.rotate === children[4]); db.flag(gizmo.picker.scale === children[5])
  db.flag(gizmo.helper.translate === children[6]); db.flag(gizmo.helper.rotate === children[7]); db.flag(gizmo.helper.scale === children[8])
  db.dumpObject(gizmo)
  const plane = new TransformControlsPlane()
  db.flag(plane.isTransformControlsPlane)
  db.text(plane.type)
  db.dumpObject(plane)
  const cases = [
    ['translate', 'world', 'X'], ['translate', 'local', 'Y'], ['scale', 'world', 'XY'], ['translate', 'world', 'Z'],
    ['translate', 'world', 'YZ'], ['translate', 'world', 'XZ'], ['translate', 'world', 'XYZ'], ['translate', 'world', 'E'], ['rotate', 'local', 'E'],
  ]
  for (const [mode, space, axis] of cases) {
    plane.mode = mode; plane.space = space; plane.axis = axis
    plane.eye = new THREE.Vector3(0.3, 0.4, 0.5); plane.worldPosition = new THREE.Vector3(1, 2, 3)
    plane.worldQuaternion = new THREE.Quaternion(0.1, 0.2, 0.3, 0.9); plane.cameraQuaternion = new THREE.Quaternion(-0.2, 0.1, 0.4, 0.8)
    plane.updateMatrixWorld(true)
    db.text(plane.mode); db.text(plane.space); db.flag(Boolean(plane.axis)); if (plane.axis) db.text(plane.axis)
    db.number(plane.eye.x); db.number(plane.eye.y); db.number(plane.eye.z)
    db.number(plane.worldPosition.x); db.number(plane.worldPosition.y); db.number(plane.worldPosition.z)
    db.number(plane.worldQuaternion.x); db.number(plane.worldQuaternion.y); db.number(plane.worldQuaternion.z); db.number(plane.worldQuaternion.w)
    db.number(plane.position.x); db.number(plane.position.y); db.number(plane.position.z)
    db.number(plane.quaternion.x); db.number(plane.quaternion.y); db.number(plane.quaternion.z); db.number(plane.quaternion.w)
  }
  return db.out
}
function compareDump(label, expected, actual) {
  assert.equal(actual.length, expected.length, `${label} length: r188 ${expected.length} blood ${actual.length}`)
  let worst = 0
  for (let i = 0; i < expected.length; i++) {
    if (Object.is(actual[i], expected[i])) continue
    const d = Math.abs(actual[i] - expected[i])
    assert(Number.isFinite(d) && d <= 1e-6 * (1 + Math.abs(expected[i])), `${label} value ${i}: r188 ${expected[i]} blood ${actual[i]}`)
    worst = Math.max(worst, d)
  }
  return worst
}
{
  const expected = gizmoDumpTrace(), actual = bloodCall('gizmo_dump', [0], 80000)
  compareDump('gizmo dump', expected, actual)
  const classesExpected = gizmoClassesTrace(), classesActual = bloodCall('gizmo_classes', [0], 16000)
  compareDump('gizmo classes', classesExpected, classesActual)
  assert(classesActual.length > 0, 'gizmo class dump is not empty')
  console.log('TransformControlsGizmo handles, materials, visibility and TransformControlsPlane match r188 in', 9, 'states')
}

// --- OrbitControls properties and events against r188 ---
function orbitProps() {
  const dom = makeDom()
  const camera = new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 200)
  camera.position.set(0, 1, 6)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  scene.updateMatrixWorld(true)
  const controls = new OrbitControls(camera, dom.element)
  const out = []
  const flag = v => out.push(v ? 1 : 0)
  const number = v => out.push(v)
  const text = v => out.push(v.length, ...Buffer.from(v))
  const counts = new Array(32).fill(0)
  const eventIndex = new Map([
    ['change', 0], ['start', 1], ['end', 2], ['objectChange', 3], ['mouseDown', 4], ['mouseUp', 5],
    ['dragging-changed', 6], ['axis-changed', 7], ['mode-changed', 8], ['space-changed', 9],
    ['camera-changed', 10], ['object-changed', 11], ['size-changed', 12],
    ['translationSnap-changed', 13], ['rotationSnap-changed', 14], ['scaleSnap-changed', 15],
    ['enabled-changed', 16], ['showX-changed', 17], ['showY-changed', 18], ['showZ-changed', 19],
    ['showXY-changed', 20], ['showYZ-changed', 21], ['showXZ-changed', 22], ['showXYZE-changed', 23],
    ['showE-changed', 24], ['minX-changed', 25], ['maxX-changed', 26], ['minY-changed', 27],
    ['maxY-changed', 28], ['minZ-changed', 29], ['maxZ-changed', 30],
  ])
  const note = e => { const i = eventIndex.get(e.type); if (i !== undefined) counts[i]++ }
  controls.addEventListener('change', note)
  controls.addEventListener('start', note)
  controls.addEventListener('end', note)
  flag(controls.enableDamping)
  number(controls.dampingFactor)
  flag(controls.enableZoom)
  number(controls.zoomSpeed)
  flag(controls.enableRotate)
  number(controls.rotateSpeed)
  number(controls.keyRotateSpeed)
  flag(controls.enablePan)
  number(controls.panSpeed)
  flag(controls.screenSpacePanning)
  number(controls.keyPanSpeed)
  flag(controls.zoomToCursor)
  flag(controls.autoRotate)
  number(controls.autoRotateSpeed)
  text(controls.cursorStyle)
  number(controls.minDistance); number(controls.maxDistance)
  number(controls.minZoom); number(controls.maxZoom)
  number(controls.minTargetRadius); number(controls.maxTargetRadius)
  number(controls.minPolarAngle); number(controls.maxPolarAngle)
  number(controls.minAzimuthAngle); number(controls.maxAzimuthAngle)
  number(controls.target.x); number(controls.target.y); number(controls.target.z)
  number(controls.cursor.x); number(controls.cursor.y); number(controls.cursor.z)
  number(controls.position0.x); number(controls.position0.y); number(controls.position0.z)
  number(controls.target0.x); number(controls.target0.y); number(controls.target0.z)
  number(controls.zoom0)
  number(controls.getPolarAngle()); number(controls.getAzimuthalAngle()); number(controls.getDistance())
  number(controls.state)
  text(controls.keys.LEFT); text(controls.keys.UP); text(controls.keys.RIGHT); text(controls.keys.BOTTOM)
  number(controls.mouseButtons.LEFT ?? -1); number(controls.mouseButtons.MIDDLE ?? -1); number(controls.mouseButtons.RIGHT ?? -1)
  number(controls.touches.ONE ?? -1); number(controls.touches.TWO ?? -1)
  controls.autoRotate = true; controls.autoRotateSpeed = 3.5
  controls.dampingFactor = 0.12; controls.enableDamping = false
  controls.enablePan = false; controls.enableRotate = false; controls.enableZoom = false
  controls.keyPanSpeed = 3; controls.keyRotateSpeed = 2
  controls.maxAzimuthAngle = 1.2; controls.maxDistance = 20; controls.maxPolarAngle = 2.1
  controls.maxTargetRadius = 4; controls.maxZoom = 3
  controls.minAzimuthAngle = -1.5; controls.minDistance = 1.5; controls.minPolarAngle = 0.4
  controls.minTargetRadius = 0.5; controls.minZoom = 0.5
  controls.panSpeed = 1.4; controls.rotateSpeed = 1.3
  controls.screenSpacePanning = false; controls.zoomSpeed = 2.2; controls.zoomToCursor = true
  controls.cursorStyle = 'pointer'
  controls.target.set(0.2, -0.3, 0.1); controls.target.x = 0.35
  controls.cursor = new THREE.Vector3(0.1, 0.2, 0.4); controls.cursor.z = 0.45
  controls.position0 = new THREE.Vector3(1, 2, 3); controls.position0.y = 2.5
  controls.target0.set(0.7, 0.1, -0.2); controls.target0.x = 0.8
  controls.zoom0 = 1.5
  controls.keys = { LEFT: 'KeyA', UP: 'KeyW', RIGHT: 'KeyD', BOTTOM: 'KeyS' }
  controls.mouseButtons = { LEFT: 2, MIDDLE: 0, RIGHT: null }
  controls.touches = { ONE: 1, TWO: 3 }
  flag(controls.autoRotate); number(controls.autoRotateSpeed); number(controls.dampingFactor)
  flag(controls.enableDamping); flag(controls.enablePan); flag(controls.enableRotate); flag(controls.enableZoom)
  number(controls.keyPanSpeed); number(controls.keyRotateSpeed)
  number(controls.maxAzimuthAngle); number(controls.maxDistance); number(controls.maxPolarAngle)
  number(controls.maxTargetRadius); number(controls.maxZoom)
  number(controls.minAzimuthAngle); number(controls.minDistance); number(controls.minPolarAngle)
  number(controls.minTargetRadius); number(controls.minZoom)
  number(controls.panSpeed); number(controls.rotateSpeed); flag(controls.screenSpacePanning)
  number(controls.zoomSpeed); flag(controls.zoomToCursor); text(controls.cursorStyle)
  number(controls.target.x); number(controls.target.y); number(controls.target.z)
  number(controls.cursor.x); number(controls.cursor.y); number(controls.cursor.z)
  number(controls.position0.x); number(controls.position0.y); number(controls.position0.z)
  number(controls.target0.x); number(controls.target0.y); number(controls.target0.z)
  number(controls.zoom0)
  text(controls.keys.LEFT); text(controls.keys.UP); text(controls.keys.RIGHT); text(controls.keys.BOTTOM)
  number(controls.mouseButtons.LEFT ?? -1); number(controls.mouseButtons.MIDDLE ?? -1); number(controls.mouseButtons.RIGHT ?? -1)
  number(controls.touches.ONE ?? -1); number(controls.touches.TWO ?? -1)
  controls.saveState()
  camera.position.set(2, 3, 9)
  controls.target.set(1, 0.5, -0.5)
  camera.zoom = 2.5
  controls.reset()
  number(camera.position.x); number(camera.position.y); number(camera.position.z)
  number(controls.target.x); number(controls.target.y); number(controls.target.z)
  number(camera.zoom)
  number(controls.getPolarAngle()); number(controls.getAzimuthalAngle()); number(controls.getDistance())
  number(counts[0])
  controls.pan(0.3, -0.2)
  number(camera.position.x); number(camera.position.y); number(camera.position.z)
  number(controls.target.x); number(controls.target.y); number(controls.target.z)
  controls.dollyIn(0.8)
  number(controls.getDistance()); number(camera.position.x)
  controls.dollyOut(0.9)
  number(controls.getDistance()); number(camera.position.z)
  controls.rotateLeft(0.15)
  number(controls.getAzimuthalAngle()); number(camera.position.x)
  controls.rotateUp(-0.2)
  number(controls.getPolarAngle()); number(camera.position.y)
  number(counts[0]); number(counts[1]); number(counts[2])
  controls.enablePan = true; controls.enableRotate = true
  controls.listenToKeyEvents(dom.element)
  const pump = code => dom.dispatch({ ...{ kind: 22, modifiers: 0, repeat: false, code, key: code }, ...domEvent({ kind: 22, modifiers: 0, repeat: false, code, key: code }) })
  pump('KeyW')
  number(camera.position.x); number(camera.position.y); number(camera.position.z)
  number(controls.target.x); number(controls.target.y); number(controls.target.z)
  number(counts[1])
  controls.stopListenToKeyEvents()
  const before = counts[0]
  pump('KeyW')
  number(counts[0] - before)
  number(camera.position.x)
  controls.dispose()
  return out
}
{
  const expected = orbitProps()
  const input = new Float64Array(8)
  const inputPtr = e.blood_alloc(64, 8)
  new Float64Array(e.memory.buffer, inputPtr, 8).set(input)
  const outPtr = e.blood_alloc(5000 * 8, 8)
  const n = Number(e.orbit_props(inputPtr, 8, outPtr, 5000))
  const actual = readFloats(outPtr, n)
  e.blood_free(inputPtr, 64)
  e.blood_free(outPtr, 5000 * 8)
  compareTrace('orbit props', expected, actual)
  console.log('orbit properties, vectors, save/reset, programmatic moves, key listening and events match r188:', actual.length, 'values')

// --- FirstPersonControls properties against r188 ---
function firstPersonProps() {
  const dom = makeDom()
  const camera = new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 200)
  camera.position.set(0, 1.2, 6)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  scene.updateMatrixWorld(true)
  const controls = new FirstPersonControls(camera, dom.element)
  const out = []
  const flag = v => out.push(v ? 1 : 0)
  const number = v => out.push(v)
  flag(controls.lookVertical); // keep order check below; placeholder replaced by explicit sequence
  out.length = 0
  number(controls.movementSpeed); number(controls.lookSpeed); number(controls.dampingFactor)
  flag(controls.lookVertical); flag(controls.autoForward); flag(controls.heightSpeed)
  number(controls.heightCoef); number(controls.heightMin); number(controls.heightMax)
  flag(controls.constrainVertical); number(controls.verticalMin); number(controls.verticalMax)
  flag(controls.mouseDragOn); flag(controls.enabled); flag(controls.object === camera); flag(controls.domElement !== null)
  controls.movementSpeed = 4.2; controls.lookSpeed = 0.012; controls.dampingFactor = 0.35
  controls.lookVertical = false; controls.autoForward = true; controls.heightSpeed = true
  controls.heightCoef = 2.5; controls.heightMin = 0.25; controls.heightMax = 3.5
  controls.constrainVertical = true; controls.verticalMin = 0.8; controls.verticalMax = 2.1
  controls.mouseDragOn = true
  number(controls.movementSpeed); number(controls.lookSpeed); number(controls.dampingFactor)
  flag(controls.lookVertical); flag(controls.autoForward); flag(controls.heightSpeed)
  number(controls.heightCoef); number(controls.heightMin); number(controls.heightMax)
  flag(controls.constrainVertical); number(controls.verticalMin); number(controls.verticalMax)
  flag(controls.mouseDragOn)
  controls.mouseDragOn = false
  controls.lookAt(new THREE.Vector3(1, 2, 3))
  number(camera.quaternion.x); number(camera.quaternion.y); number(camera.quaternion.z); number(camera.quaternion.w)
  number(camera.position.x); number(camera.position.y); number(camera.position.z)
  controls.lookAt(-1, 0.25, 4)
  number(camera.quaternion.x); number(camera.quaternion.y); number(camera.quaternion.z); number(camera.quaternion.w)
  controls.lookAt(0, 0, 0).lookAt(0, 1, 0)
  number(camera.quaternion.x); number(camera.quaternion.y); number(camera.quaternion.z); number(camera.quaternion.w)
  const before = camera.quaternion.clone()
  const warn = console.warn
  console.warn = () => {}
  try { controls.handleResize() } finally { console.warn = warn }
  flag(camera.quaternion.x === before.x && camera.quaternion.y === before.y && camera.quaternion.z === before.z && camera.quaternion.w === before.w)
  controls.enabled = false
  controls.update(0.5)
  number(camera.position.x); number(camera.position.y); number(camera.position.z)
  controls.enabled = true
  controls.update(0.5)
  number(camera.position.x); number(camera.position.y); number(camera.position.z)
  number(camera.quaternion.x); number(camera.quaternion.y); number(camera.quaternion.z); number(camera.quaternion.w)
  controls.dispose()
  const second = new FirstPersonControls(camera)
  flag(second.domElement === null)
  number(second.movementSpeed)
  second.lookAt(0, 1, 0)
  number(camera.quaternion.x); number(camera.quaternion.y); number(camera.quaternion.z); number(camera.quaternion.w)
  return out
}
{
  const expected = firstPersonProps()
  const inputPtr = e.blood_alloc(64, 8)
  const outPtr = e.blood_alloc(5000 * 8, 8)
  const n = Number(e.first_person_props(inputPtr, 8, outPtr, 5000))
  const actual = readFloats(outPtr, n)
  e.blood_free(inputPtr, 64)
  e.blood_free(outPtr, 5000 * 8)
  compareTrace('first person props', expected, actual)
  console.log('first person properties, lookAt, handleResize and disabled update match r188:', actual.length, 'values')
}

// --- FirstPersonControls autoForward follows a tilted look direction ---
function firstPersonAuto() {
  const dom = makeDom()
  const camera = new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 200)
  camera.position.set(0, 1.2, 6)
  camera.lookAt(0, 8, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  scene.updateMatrixWorld(true)
  const controls = new FirstPersonControls(camera, dom.element)
  controls.movementSpeed = 2.5
  controls.lookSpeed = 0.004
  controls.dampingFactor = 0.2
  controls.autoForward = true
  controls.heightSpeed = false
  controls.lookAt(0, 8, 0)
  controls.update(0.1)
  controls.update(0.1)
  return [camera.position.x, camera.position.y, camera.position.z,
    camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w]
}
{
  const expectedAuto = firstPersonAuto()
  const inputPtr = e.blood_alloc(64, 8)
  const outPtr = e.blood_alloc(64, 8)
  const n = Number(e.first_person_auto(inputPtr, 8, outPtr, 8))
  const actualAuto = readFloats(outPtr, n)
  e.blood_free(inputPtr, 64)
  e.blood_free(outPtr, 64)
  compareTrace('first person autoForward', expectedAuto, actualAuto)
  assert(expectedAuto[1] > 1.2 && expectedAuto[2] < 6, 'autoForward looks up and forward')
  console.log('first person autoForward follows a tilted look direction like r188:', n, 'values')
}

// --- TransformControls properties and direct pointer methods against r188 ---
const eventIndex = new Map([
  ['change', 0], ['start', 1], ['end', 2], ['objectChange', 3], ['mouseDown', 4], ['mouseUp', 5],
  ['dragging-changed', 6], ['axis-changed', 7], ['mode-changed', 8], ['space-changed', 9],
  ['camera-changed', 10], ['object-changed', 11], ['size-changed', 12],
  ['translationSnap-changed', 13], ['rotationSnap-changed', 14], ['scaleSnap-changed', 15],
  ['enabled-changed', 16], ['showX-changed', 17], ['showY-changed', 18], ['showZ-changed', 19],
  ['showXY-changed', 20], ['showYZ-changed', 21], ['showXZ-changed', 22], ['showXYZE-changed', 23],
  ['showE-changed', 24], ['minX-changed', 25], ['maxX-changed', 26], ['minY-changed', 27],
  ['maxY-changed', 28], ['minZ-changed', 29], ['maxZ-changed', 30],
])
function transformProps() {
  const dom = makeDom()
  const camera = new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 200)
  camera.position.set(3, 2.5, 5)
  camera.lookAt(0, 0, 0)
  const other = new THREE.PerspectiveCamera(60, 1, 0.5, 100)
  const scene = new THREE.Scene()
  scene.add(camera)
  const parent = new THREE.Group()
  parent.position.set(0.4, -0.2, 0.1)
  scene.add(parent)
  const child = new THREE.Object3D()
  child.position.set(0.3, 0.1, -0.2)
  parent.add(child)
  scene.updateMatrixWorld(true)
  const controls = new TransformControls(camera, dom.element)
  scene.add(controls.getHelper())
  const out = []
  const flag = v => out.push(v ? 1 : 0)
  const number = v => out.push(v)
  const text = v => out.push(v.length, ...Buffer.from(v))
  const counts = new Array(32).fill(0)
  const note = e => { const i = eventIndex.get(e.type); if (i !== undefined) counts[i]++ }
  for (const type of eventIndex.keys()) controls.addEventListener(type, note)
  text(controls.mode); text(controls.space); number(controls.size)
  flag(controls.enabled); flag(controls.dragging); flag(controls.axis === null)
  flag(controls.camera === camera); flag(controls.object === undefined)
  flag(controls.translationSnap === null); flag(controls.rotationSnap === null); flag(controls.scaleSnap === null)
  flag(controls.viewport === null)
  flag(controls.showX); flag(controls.showY); flag(controls.showZ); flag(controls.showXY)
  flag(controls.showYZ); flag(controls.showXZ); flag(controls.showXYZE); flag(controls.showE)
  number(controls.minX); number(controls.maxX); number(controls.minY); number(controls.maxY)
  number(controls.minZ); number(controls.maxZ)
  text(controls.getMode())
  const rc = controls.getRaycaster()
  number(rc.ray.origin.x); number(rc.ray.origin.y); number(rc.ray.origin.z)
  number(rc.ray.direction.x); number(rc.ray.direction.y); number(rc.ray.direction.z)
  number(rc.near); number(rc.far)
  controls.mode = 'rotate'; controls.space = 'local'; controls.size = 1.5
  controls.enabled = false; controls.dragging = true; controls.dragging = false
  controls.axis = 'X'; controls.axis = null
  controls.camera = other
  controls.attach(child); controls.detach()
  controls.axis = 'Y'; controls.detach()
  controls.attach(child)
  controls.translationSnap = 0.25; controls.rotationSnap = 0.5; controls.scaleSnap = 0.2
  text(controls.mode); text(controls.space); number(controls.size)
  flag(controls.enabled); flag(controls.dragging); flag(controls.axis === null)
  flag(controls.camera === other); flag(controls.object === child)
  number(controls.translationSnap ?? -1); number(controls.rotationSnap ?? -1); number(controls.scaleSnap ?? -1)
  controls.camera = camera
  controls.setMode('scale'); controls.setSpace('world'); controls.setSize(2)
  controls.setTranslationSnap(0.3); controls.setRotationSnap(0.4); controls.setScaleSnap(0.25)
  text(controls.getMode()); text(controls.mode); text(controls.space); number(controls.size)
  number(controls.translationSnap ?? -1); number(controls.rotationSnap ?? -1); number(controls.scaleSnap ?? -1)
  controls.setTranslationSnap(null); controls.setRotationSnap(null); controls.setScaleSnap(null)
  flag(controls.translationSnap === null); flag(controls.rotationSnap === null); flag(controls.scaleSnap === null)
  controls.showX = false; controls.showY = false; controls.showZ = false; controls.showXY = false
  controls.showYZ = false; controls.showXZ = false; controls.showXYZE = false; controls.showE = false
  flag(controls.showX); flag(controls.showY); flag(controls.showZ); flag(controls.showXY)
  flag(controls.showYZ); flag(controls.showXZ); flag(controls.showXYZE); flag(controls.showE)
  controls.showX = true; controls.showY = true; controls.showZ = true; controls.showXY = true
  controls.showYZ = true; controls.showXZ = true; controls.showXYZE = true; controls.showE = true
  controls.minX = 0.1; controls.maxX = 0.9; controls.minY = -0.8; controls.maxY = 0.8
  controls.minZ = -0.6; controls.maxZ = 0.6; controls.minX = 0.15 // minx in the work list
  number(controls.minX); number(controls.maxX); number(controls.minY); number(controls.maxY)
  number(controls.minZ); number(controls.maxZ)
  controls.viewport = new THREE.Vector4(10, 20, 300, 150)
  flag(controls.viewport === null)
  number(controls.viewport.x); number(controls.viewport.y); number(controls.viewport.z); number(controls.viewport.w)
  controls.viewport.x = 15
  number(controls.viewport.x)
  controls.viewport = null
  flag(controls.viewport === null)
  controls.enabled = true; controls.mode = 'translate'; controls.space = 'world'; controls.size = 1
  for (let i = 0; i < 31; i++) number(counts[i])
  controls.dispose()
  return out
}
{
  const expected = transformProps()
  const inputPtr = e.blood_alloc(64, 8)
  const outPtr = e.blood_alloc(8000 * 8, 8)
  const n = Number(e.transform_props(inputPtr, 8, outPtr, 8000))
  const actual = readFloats(outPtr, n)
  e.blood_free(inputPtr, 64)
  e.blood_free(outPtr, 8000 * 8)
  compareTrace('transform props', expected, actual)
  console.log('transform properties, events, snaps, viewport, min/max and raycaster match r188:', actual.length, 'values')
}

function transformDirect() {
  const dom = makeDom()
  const camera = new THREE.PerspectiveCamera(45, 4 / 3, 0.1, 200)
  camera.position.set(3, 2.5, 5)
  camera.lookAt(0, 0, 0)
  const scene = new THREE.Scene()
  scene.add(camera)
  const parent = new THREE.Group()
  parent.position.set(0.4, -0.2, 0.1)
  parent.rotation.set(0.1, 0.2, -0.15)
  scene.add(parent)
  const child = new THREE.Object3D()
  child.position.set(0.3, 0.1, -0.2)
  child.rotation.set(0.2, -0.3, 0.25)
  parent.add(child)
  scene.updateMatrixWorld(true)
  const controls = new TransformControls(camera, dom.element)
  scene.add(controls.getHelper())
  const counts = new Array(32).fill(0)
  const dragValues = []
  const note = e => {
    const i = eventIndex.get(e.type)
    if (i !== undefined) counts[i]++
    if (e.type === 'dragging-changed') dragValues.push(e.value)
  }
  for (const type of ['change', 'objectChange', 'mouseDown', 'mouseUp', 'dragging-changed', 'axis-changed']) controls.addEventListener(type, note)
  controls.attach(child)
  controls.mode = 'translate'; controls.space = 'world'; controls.axis = 'X'
  scene.updateMatrixWorld(true)
  const out = []
  const flag = v => out.push(v ? 1 : 0)
  const number = v => out.push(v)
  number(child.position.x); number(child.position.y); number(child.position.z)
  controls.pointerDown({ x: 0, y: 0, button: 0 })
  flag(controls.dragging); flag(controls.axis !== null)
  const rc = controls.getRaycaster()
  number(rc.ray.origin.x); number(rc.ray.origin.y); number(rc.ray.origin.z)
  number(rc.ray.direction.x); number(rc.ray.direction.y); number(rc.ray.direction.z)
  controls.pointerMove({ x: 0.2, y: 0.1, button: -1 })
  scene.updateMatrixWorld(true)
  number(child.position.x); number(child.position.y); number(child.position.z)
  number(child.quaternion.x); number(child.quaternion.y); number(child.quaternion.z); number(child.quaternion.w)
  number(child.scale.x); number(child.scale.y); number(child.scale.z)
  controls.reset()
  scene.updateMatrixWorld(true)
  number(child.position.x); number(child.position.y); number(child.position.z)
  number(counts[0]); number(counts[3])
  controls.pointerUp({ x: 0.2, y: 0.1, button: 0 })
  flag(controls.dragging); flag(controls.axis !== null)
  number(counts[4]); number(counts[5]); number(counts[6]); number(counts[7]); number(counts[0])
  number(dragValues.length)
  for (const value of dragValues) number(value ? 1 : 0)
  controls.dispose()
  return out
}
{
  const expected = transformDirect()
  const inputPtr = e.blood_alloc(64, 8)
  const outPtr = e.blood_alloc(4000 * 8, 8)
  const n = Number(e.transform_direct(inputPtr, 8, outPtr, 4000))
  const actual = readFloats(outPtr, n)
  e.blood_free(inputPtr, 64)
  e.blood_free(outPtr, 4000 * 8)
  compareTrace('transform direct', expected, actual)
  assert.deepEqual(expected.slice(-3), [2, 1, 0], 'r188 dragging-changed values')
  console.log('transform pointerDown/Move/Up, reset, getRaycaster and events match r188:', actual.length, 'values')
}
}

// --- gizmo pictures against r188 in the browser and on the native host ---
{
  const root = mkdtempSync(join(tmpdir(), 'threeblood-controls-pictures-'))
  try {
    symlinkSync(resolve('host'), join(root, 'host'))
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'))
    writeFileSync(join(root, 'app.wasm'), wasmBytes)
    gizmoNativeApp(root)
    await browser(root, page => gizmoPictures(page, root))
    console.log(`${GIZMO_CASES.length} pictures of the TransformControls gizmo and plane match r188 in the browser and on the native host`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}
