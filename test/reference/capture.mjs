import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {browser} from './browser.mjs'
import {ready,hook} from './gpu.mjs'

// Two times at the first size, then one after a resize.
const shots = [[1000, 800, 600], [2600, 800, 600], [2600, 500, 700]]
export async function compare(cwd, name, overlap) {
  const blood = [], reference = [], objects = []
  await browser(cwd + '/dist', async page => {
    await ready(page)
    for (const [time, width, height] of shots) {
      await size(page, width, height)
      await page.evaluate(time => window.tick(time), time)
      assert.equal(await page.locator('p').textContent(), '')
      objects.push(await page.evaluate(() => { const {objects} = window; window.objects = 0; return objects }))
      blood.push(await capture(page, width, height, name + '-blood-' + blood.length))
    }
  }, hook)
  await browser('node_modules/three/build', async page => {
    await page.evaluate(setup, {overlap,callbacks:name==='callbacks',transparent:name==='transparent',manual:name==='manual'})
    for (const [time, width, height] of shots) {
      await size(page, width, height)
      const drawn = await page.evaluate(time => window.show(time), time)
      if (name === 'transparent') assert.equal(objects[reference.length], drawn - 1, 'Drawn objects differ from r188') // r188 has one more draw for its output pass
      reference.push(await capture(page, width, height, name + '-r188-' + reference.length))
    }
    for (let i = 0; i < shots.length; i++) {
      const result = await page.evaluate(difference, [blood[i], reference[i]])
      console.log(name, shots[i].join(' '), JSON.stringify(result))
      assert(result.covered > 0.02 && result.covered < 0.9, 'Reference frame is blank')
      assert(result.within >= 0.999, 'Frame differs from r188')
    }
    const moved = await page.evaluate(difference, [blood[0], blood[1]])
    assert(moved.within < 0.999, 'Cube did not rotate')
  }, hook)
}

async function setup({overlap,callbacks,transparent,manual}) {
  const THREE = await import('/three.webgpu.js')
  document.body.style.margin = 0
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 1000)
  camera.position.z = 2
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({color:0x44aa88}))
  scene.add(cube)
  if (overlap) {
    const other = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.75), new THREE.MeshBasicMaterial({color:0xcc3311}))
    other.position.set(0.4, 0.3, 0.2)
    other.rotation.y = 0.5
    scene.add(other)
  }
  if(transparent){
    const front=new THREE.Mesh(new THREE.BoxGeometry(.6,.65,.1),new THREE.MeshBasicMaterial({color:0xee4433,transparent:true,opacity:.5}))
    front.position.set(-.12,0,.95)
    const back=new THREE.Mesh(new THREE.BoxGeometry(.8,.5,.1),new THREE.MeshBasicMaterial({color:0x3366ee,transparent:true,opacity:.4}))
    back.position.set(.15,0,.8)
    const outside=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial())
    outside.position.x=100
    // Its sphere covers the view, but its two instances do not.
    const hidden=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),2)
    hidden.setMatrixAt(0,new THREE.Matrix4().makeTranslation(-100,0,0))
    hidden.setMatrixAt(1,new THREE.Matrix4().makeTranslation(100,0,0))
    scene.add(front,back,outside,hidden)
  }
  if (manual) {
    const other = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.75), new THREE.MeshBasicMaterial({color:0xcc3311}))
    other.position.set(0.4, 0.3, 0.2)
    scene.add(other)
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
    scene.matrixWorldAutoUpdate = camera.matrixWorldAutoUpdate = false
    other.position.x = 5
    camera.position.x = 1
  }
  const renderer = new THREE.WebGPURenderer()
  renderer.setClearColor(0x101820, 1)
  await renderer.init()
  if (!renderer.backend.isWebGPUBackend) throw Error('Reference fell back from WebGPU')
  renderer.domElement.style.display = 'block'
  document.body.append(renderer.domElement)
  let trace
  if (callbacks) {
    scene.onBeforeRender = (r,s,c)=>{
      if (r!==renderer || s!==scene || c!==camera) throw Error('Callback identity')
      trace += 'B'
      s.children[1].visible = trace==='BAB'
      c.fov = trace==='BAB'?60:75
      c.updateProjectionMatrix()
    }
    scene.onAfterRender = ()=>{trace+='A'}
  }
  window.show = time => {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight)
    cube.rotation.x = time / 2000
    cube.rotation.y = time / 1000
    trace=''
    if (manual) cube.updateMatrixWorld()
    if (callbacks) renderer.render(scene,camera)
    window.objects = 0
    renderer.render(scene, camera)
    if (callbacks && trace!=='BABA') throw Error(trace)
    return window.objects
  }
}

export async function difference(images) {
  const [a, b] = await Promise.all(images.map(async base64 => {
    const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + base64)).blob())
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, bitmap.width, bitmap.height)
  }))
  if (a.width !== b.width || a.height !== b.height) throw Error('Sizes differ')
  let same = 0, covered = 0, worst = 0
  for (let i = 0; i < a.data.length; i += 4) {
    let delta = 0, background = 0
    for (let j = i; j < i + 4; j++) {
      delta = Math.max(delta, Math.abs(a.data[j] - b.data[j]))
      background = Math.max(background, Math.abs(b.data[j] - b.data[j % 4]))
    }
    worst = Math.max(worst, delta)
    if (delta <= 2) same++
    if (background > 2) covered++
  }
  const pixels = a.width * a.height
  return {within: same / pixels, differing: pixels - same, worst, covered: covered / pixels}
}

async function size(page, width, height) {
  await page.setViewportSize({width, height})
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], {polling:50, timeout:6000})
  // Let the resize event reach the host before the next frame.
  await page.evaluate(() => new Promise(done => setTimeout(done, 100)))
}

async function capture(page, width, height, name) {
  const canvas = page.locator('canvas')
  assert.deepEqual(await canvas.evaluate(c => [c.width, c.height]), [width, height])
  const path = process.env.CAPTURE && resolve(process.env.CAPTURE, name + '.png')
  return (await canvas.screenshot(path ? {path} : {})).toString('base64')
}
