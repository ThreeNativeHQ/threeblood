// Runs the live scene of a page in a frame, above its picture. It starts alone on a wide screen with WebGPU, and waits for the
// button on a phone, with saved data or with reduced motion. It stops while it is out of view.
const box = document.querySelector('[data-live]')
if (box) {
  const button = document.querySelector('[data-toggle]'), state = document.querySelector('[data-state]')
  let frame = null, stopped = false, visible = true
  const hold = () => frame?.contentWindow?.hold?.(stopped || !visible || document.hidden)
  const say = () => {
    button.textContent = !frame || stopped ? 'Run it live' : 'Pause'
    state.textContent = !frame ? 'A picture of the scene.' : stopped ? 'Paused.' : box.classList.contains('on') ? 'Live. Drag to turn the camera.' : 'Loading the scene…'
  }
  const run = () => {
    frame = document.createElement('iframe')
    frame.src = box.dataset.live
    frame.title = `${box.dataset.name}, live scene`
    box.append(frame)
    say()
  }
  addEventListener('message', event => {
    if (event.source !== frame?.contentWindow || event.data !== 'live') return
    box.classList.add('on')
    hold()
    say()
  })
  button.onclick = () => {
    if (!frame) return run()
    stopped = !stopped
    hold()
    say()
  }
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; hold() }).observe(box)
  document.addEventListener('visibilitychange', hold)

  const adapter = await navigator.gpu?.requestAdapter().catch(() => null)
  if (!adapter) state.textContent = 'This browser has no WebGPU, so you see a picture of the scene.'
  else {
    button.hidden = false
    say()
    const wait = matchMedia('(prefers-reduced-motion: reduce), (max-width: 899px)').matches || navigator.connection?.saveData
    if (!wait) document.readyState === 'complete' ? run() : addEventListener('load', run, { once: true })
  }
}
