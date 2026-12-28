// Keyboard, pointer and wheel events for the next frame input. host/native/src/input.rs sends the
// same records from winit. This module owns kinds 16 to 31, see src/gpu/stream.blood.
//   16 element box: 1, left, top, width, height, clientWidth, clientHeight
//   17 pointerdown, 18 pointermove, 19 pointerup, 20 pointercancel:
//      pointerId, pointerType (0 mouse, 1 pen, 2 touch), button, modifiers, clientX, clientY, pageX, pageY
//   21 wheel: modifiers, deltaMode, deltaX, deltaY, deltaZ, clientX, clientY
//   22 keydown, 23 keyup: modifiers, repeat, code, key
//   24 contextmenu: modifiers, clientX, clientY
const view = new DataView(new ArrayBuffer(8))
function real(value) {
  view.setFloat64(0, value, true)
  return [view.getUint32(0, true), view.getUint32(4, true)]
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
function modifiers(event) {
  return (event.ctrlKey ? 1 : 0) | (event.shiftKey ? 2 : 0) | (event.altKey ? 4 : 0) | (event.metaKey ? 8 : 0)
}
function pointerType(event) {
  return event.pointerType === 'touch' ? 2 : event.pointerType === 'pen' ? 1 : 0
}
function page(value, client, scroll) {
  return typeof value === 'number' && !Number.isNaN(value) ? value : client + scroll
}
function pointerWords(event) {
  const x = event.clientX || 0, y = event.clientY || 0
  const pageX = page(event.pageX, x, event.view?.scrollX || 0)
  const pageY = page(event.pageY, y, event.view?.scrollY || 0)
  return [
    (event.pointerId ?? 1) >>> 0,
    pointerType(event),
    (event.button ?? -1) >>> 0,
    modifiers(event),
    ...real(x), ...real(y), ...real(pageX), ...real(pageY),
  ]
}
function touchWords(event, touch, button, scrollX, scrollY) {
  const x = touch.clientX || 0, y = touch.clientY || 0
  return [
    (touch.identifier ?? 1) >>> 0,
    2,
    (button ?? 0) >>> 0,
    modifiers(event),
    ...real(x), ...real(y), ...real(page(touch.pageX, x, scrollX)), ...real(page(touch.pageY, y, scrollY)),
  ]
}
function keyWords(event) {
  return [modifiers(event), event.repeat ? 1 : 0, ...textWords(event.code || ''), ...textWords(event.key || '')]
}

export function input(canvas, push) {
  const element = canvas.ownerDocument?.defaultView || globalThis
  const scrollX = () => element.scrollX || 0
  const scrollY = () => element.scrollY || 0
  let box = ''
  function measure() {
    const rect = canvas.getBoundingClientRect()
    const left = rect.left, top = rect.top, width = rect.width, height = rect.height
    const clientWidth = canvas.clientWidth, clientHeight = canvas.clientHeight
    const key = [left, top, width, height, clientWidth, clientHeight].join(',')
    if (key === box) return
    box = key
    push(16, [1, ...real(left), ...real(top), ...real(width), ...real(height), ...real(clientWidth), ...real(clientHeight)])
  }
  measure()

  // The canvas keeps a pressed pointer as the r188 controls do, so a release outside of the page or its frame arrives.
  // Each held pointer keeps the button that pressed it.
  const held = new Map()
  const taken = new Set()
  const down = event => {
    taken.delete(event.pointerId)
    push(17, pointerWords(event))
    try {
      canvas.setPointerCapture(event.pointerId)
      held.set(event.pointerId, event.button)
    } catch {} // The pointer is gone or locked.
  }
  const move = event => push(18, pointerWords(event))
  // A pointer ends once, with the button that pressed it. The up of a pointer that was taken away stays out.
  const end = (kind, event) => {
    const words = pointerWords(event), button = held.get(event.pointerId)
    held.delete(event.pointerId)
    if (taken.delete(event.pointerId)) return
    if (kind === 20 && button !== undefined) words[2] = button >>> 0
    push(kind, words)
  }
  const up = event => end(19, event)
  const cancel = event => end(20, event)
  // After an up or a cancel the pointer is no longer held. A pointer lock takes the capture, and its up still arrives.
  const lost = event => {
    if (!held.has(event.pointerId) || canvas.ownerDocument.pointerLockElement) return
    cancel(event)
    taken.add(event.pointerId)
  }
  const wheel = event => {
    push(21, [
      modifiers(event), event.deltaMode >>> 0,
      ...real(event.deltaX || 0), ...real(event.deltaY || 0), ...real(event.deltaZ || 0),
      ...real(event.clientX || 0), ...real(event.clientY || 0),
    ])
    event.preventDefault()
  }
  const keyDown = event => push(22, keyWords(event))
  const keyUp = event => push(23, keyWords(event))
  const context = event => {
    push(24, [modifiers(event), ...real(event.clientX || 0), ...real(event.clientY || 0)])
    event.preventDefault()
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('lostpointercapture', lost)
  element.addEventListener('pointermove', move)
  element.addEventListener('pointerup', up)
  element.addEventListener('pointercancel', cancel)
  canvas.addEventListener('wheel', wheel, { passive: false })
  element.addEventListener('keydown', keyDown)
  element.addEventListener('keyup', keyUp)
  canvas.addEventListener('contextmenu', context)
  element.addEventListener('resize', measure)
  element.addEventListener('scroll', measure, { passive: true })
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
  resizeObserver?.observe(canvas)

  // Browsers without pointer events still deliver touch as pointers.
  let pointerSeen = false
  for (const [name, handler] of [['pointerdown', down], ['pointermove', move]]) {
    canvas.addEventListener(name, () => { pointerSeen = true }, { capture: true, passive: true })
    element.addEventListener(name, () => { pointerSeen = true }, { capture: true, passive: true })
  }
  const touch = (kind, button) => event => {
    if (pointerSeen) return
    for (const changed of event.changedTouches || []) push(kind, touchWords(event, changed, button, scrollX(), scrollY()))
    if (kind !== 18 || event.cancelable) event.preventDefault()
  }
  const touchStart = touch(17, 0), touchMove = touch(18, -1), touchEnd = touch(19, 0), touchCancel = touch(20, 0)
  canvas.addEventListener('touchstart', touchStart, { passive: false })
  element.addEventListener('touchmove', touchMove, { passive: false })
  element.addEventListener('touchend', touchEnd, { passive: false })
  element.addEventListener('touchcancel', touchCancel, { passive: false })

  // Canvas coordinates move with page scroll even without a resize.
  return () => {
    resizeObserver?.disconnect()
    canvas.removeEventListener('pointerdown', down)
    canvas.removeEventListener('lostpointercapture', lost)
    element.removeEventListener('pointermove', move)
    element.removeEventListener('pointerup', up)
    element.removeEventListener('pointercancel', cancel)
    canvas.removeEventListener('wheel', wheel)
    element.removeEventListener('keydown', keyDown)
    element.removeEventListener('keyup', keyUp)
    canvas.removeEventListener('contextmenu', context)
    element.removeEventListener('resize', measure)
    element.removeEventListener('scroll', measure)
    canvas.removeEventListener('touchstart', touchStart)
    element.removeEventListener('touchmove', touchMove)
    element.removeEventListener('touchend', touchEnd)
    element.removeEventListener('touchcancel', touchCancel)
  }
}
