// Runs the Blood Wasm app in a worker and packs each frame for the page.
import { named } from './trap.js'

const capacity = 1 << 18
// ponytail: fixed 8 MiB packets; grow when a scene's command words and blobs need more.
const packetSize = 8 << 20
const packets = [0, 1, 2].map(() => new SharedArrayBuffer(packetSize))
const packetWords = packets.map(buffer => new Uint32Array(buffer))
const packetBytes = packets.map(buffer => new Uint8Array(buffer))
const free = [0, 1, 2]

let wasm, app, output, stress
let wasmBuffer, wasmBytes, wasmWords, frameWords

function views() {
  const buffer = wasm.memory.buffer
  if (buffer === wasmBuffer) return
  wasmBuffer = buffer
  wasmBytes = new Uint8Array(buffer)
  wasmWords = new Uint32Array(buffer)
  frameWords = new Uint32Array(buffer, output, capacity)
}

function copyBytes(slot, at, address, bytes) {
  if (!bytes) return
  if ((at & 3) === 0 && (address & 3) === 0 && (bytes & 3) === 0) {
    const s = address >>> 2, n = bytes >>> 2
    packetWords[slot].set(wasmWords.subarray(s, s + n), at >>> 2)
  } else {
    packetBytes[slot].set(wasmBytes.subarray(address, address + bytes), at)
  }
}

function pack(slot, count) {
  views()
  const words = frameWords
  const end = words[6]
  if (words[0] !== 3 || words[1] !== count || count > capacity || end < 7 || end > count)
    throw Error('Invalid frame')
  const out = packetWords[slot]
  out.set(words.subarray(0, count), 0)
  let cursor = count * 4
  const fit = bytes => {
    if (cursor + bytes > packetSize) throw Error('Frame packet exceeds packet buffer')
  }
  for (let at = 7; at < end;) {
    const command = out[at]
    if (command === 10) {
      const vertexAddress = out[at + 2] + out[at + 3] * 2 ** 32
      const vertexBytes = out[at + 4]
      const indexAddress = out[at + 5] + out[at + 6] * 2 ** 32
      const indexBytes = out[at + 7] * 4
      cursor = (cursor + 3) & ~3
      fit(vertexBytes)
      out[at + 2] = cursor
      out[at + 3] = 0
      copyBytes(slot, cursor, vertexAddress, vertexBytes)
      cursor += vertexBytes
      cursor = (cursor + 3) & ~3
      fit(indexBytes)
      out[at + 5] = cursor
      out[at + 6] = 0
      copyBytes(slot, cursor, indexAddress, indexBytes)
      cursor += indexBytes
      at += 9
    } else if (command === 11) {
      const address = out[at + 2] + out[at + 3] * 2 ** 32
      const bytes = out[at + 4]
      cursor = (cursor + 3) & ~3
      fit(bytes)
      out[at + 2] = cursor
      out[at + 3] = 0
      copyBytes(slot, cursor, address, bytes)
      cursor += bytes
      at += 7
    } else if (command === 12) {
      const cascades = out[at + 3]
      at += 9
      for (let pass = 0; pass < cascades; pass++) {
        const draws = out[at++]
        at += draws * 3
      }
      const draws = out[at++]
      at += draws * 3
    } else if (command === 1) {
      at += 4 + out[at + 2] + out[at + 3]
    } else if (command === 2 || command === 4) {
      at += 7 + out[at + 1] * 23
    } else if (command === 3) {
      at += 3
    } else {
      throw Error('Invalid command')
    }
    if (!Number.isInteger(at) || at > end) throw Error('Invalid command')
  }
}

async function init(message) {
  const module = await WebAssembly.compileStreaming(fetch('./app.wasm'))
  if (WebAssembly.Module.imports(module).length) throw Error('Unexpected Wasm import')
  wasm = named((await WebAssembly.instantiate(module)).exports)
  wasm.__wasm_call_ctors()
  const seed = new Uint32Array(4)
  crypto.getRandomValues(seed)
  wasm.seed_math(seed[0], seed[1], seed[2], seed[3])
  output = wasm.blood_alloc(capacity * 4, 16) >>> 0
  if (!output) throw Error('Frame allocation failed')
  if (typeof wasm.report === 'function') {
    const names = await fetch('./assets.json').then(r => {
      if (!r.ok) throw Error('Missing assets.json')
      return r.json()
    })
    const files = await Promise.all(names.map(async name => {
      const response = await fetch('./assets/' + name)
      if (!response.ok) throw Error('Missing asset ' + name)
      return new Uint8Array(await response.arrayBuffer())
    }))
    let bytes = 4
    for (const file of files) bytes += 4 + ((file.length + 3) & ~3)
    const pointer = wasm.blood_alloc(bytes, 16) >>> 0
    if (!pointer) throw Error('Asset allocation failed')
    const view = new DataView(wasm.memory.buffer, pointer, bytes)
    view.setUint32(0, files.length, true)
    let at = 4
    for (const file of files) {
      view.setUint32(at, file.length, true)
      at += 4
      new Uint8Array(wasm.memory.buffer, pointer + at, file.length).set(file)
      at += (file.length + 3) & ~3
    }
    app = wasm.start(message.width, message.height, pointer, bytes, message.close)
    wasm.blood_free(pointer, bytes)
    if (!app) throw Error('Stress scene initialization failed')
    const reportPointer = wasm.blood_alloc(6 * 4, 16) >>> 0
    if (!reportPointer) throw Error('Report allocation failed')
    const count = wasm.report(app, reportPointer, 6)
    if (count !== 6) throw Error('Invalid stress report')
    const report = new Uint32Array(wasm.memory.buffer, reportPointer, 6)
    stress = {
      built: { trees: report[0], rocks: report[1], houses: report[2], props: report[3], crowd: report[4] },
      randomState: report[5]
    }
    wasm.blood_free(reportPointer, 24)
  } else {
    app = wasm.start(message.width, message.height, message.time)
  }
  postMessage({ type: 'ready', packets, stress })
}

self.onmessage = event => {
  const message = event.data
  try {
    if (message.type === 'init') {
      init(message).catch(error => postMessage({ type: 'error', message: error?.message || String(error) }))
      return
    }
    if (message.type === 'return') {
      free.push(message.slot)
      return
    }
    if (message.type !== 'frame') return
    if (message.resized) wasm.resize(app, message.width, message.height)
    const count = wasm.frame(app, message.time, output, capacity)
    const slot = free.shift()
    if (slot === undefined) throw Error('No free packet buffer')
    try {
      pack(slot, count)
    } catch (error) {
      free.push(slot)
      throw error
    }
    postMessage({ type: 'frame', slot, count })
  } catch (error) {
    postMessage({ type: 'error', message: error?.message || String(error) })
  }
}
