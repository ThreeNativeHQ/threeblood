// Runs the audio commands 40..64 of src/audio/commands.blood with Web Audio.
// The engine holds the audio state; this host only builds the Web Audio nodes, schedules playback,
// samples registered analysers after each frame and reports ended events and analyser bytes in the
// next frame input of src/gpu/stream.blood.

const CONTEXT = 40, LISTENER = 41, AUDIO = 42, BUFFER = 43, FILTER = 44, SET_BUFFER = 45
const PLAY = 46, PAUSE = 47, STOP = 48, CONNECT = 49, SET_NODE_SOURCE = 50, DISCONNECT = 51
const SET_FILTERS = 52, SET_LOOP = 53, SET_DETUNE = 54, SET_RATE = 55, SET_VOLUME = 56
const MASTER_VOLUME = 57, LISTENER_FILTER = 58, ANALYSER = 59, DESTROY = 60
const LISTENER_TRANSFORM = 61, PANNER_TRANSFORM = 62, PANNER_SET = 63, ENDED = 64

const FILTER_TYPES = ['lowpass', 'highpass', 'bandpass', 'lowshelf', 'highshelf', 'peaking', 'notch', 'allpass']
const DISTANCE = ['linear', 'inverse', 'exponential']

export function audio(push) {
  const contexts = new Map()
  const nodes = new Map()
  const buffers = new Map()
  const listeners = new Map()
  const audios = new Map()
  const analysers = new Map()
  const releasedFilters = new Set()
  const closedContexts = new Set()
  let eventSeq = 0

  // Browsers start contexts created during frame execution suspended until a trusted user gesture.
  const resumeFromGesture = event => {
    if (!event.isTrusted) return
    for (const context of contexts.values()) {
      if (context.state === 'suspended') context.resume().catch(() => {})
    }
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    for (const name of ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'touchend', 'keydown']) {
      window.addEventListener(name, resumeFromGesture, { capture: true, passive: true })
    }
  }

  function output(rec) { return rec.spatial ? rec.panner : rec.gain }

  function bufferNode(id) { return buffers.get(id)?.buffer ?? null }

  function releaseBuffer(id) {
    const rec = buffers.get(id)
    if (!rec || !rec.released) return
    for (const audio of audios.values()) {
      if (audio.bufferId === id || audio.sourceBufferId === id) return
    }
    buffers.delete(id)
  }

  function dropSourceBuffer(rec) {
    const id = rec.sourceBufferId
    if (!id) return
    rec.sourceBufferId = 0
    releaseBuffer(id)
  }

  function destroyBuffer(id) {
    const rec = buffers.get(id)
    if (!rec) return
    rec.released = true
    releaseBuffer(id)
  }

  function chain(rec, connect) {
    const source = rec.source
    if (!source) return
    const out = output(rec)
    if (connect) {
      if (rec.filters.length) {
        source.connect(rec.filters[0])
        for (let i = 1; i < rec.filters.length; i++) rec.filters[i - 1].connect(rec.filters[i])
        rec.filters[rec.filters.length - 1].connect(out)
      } else source.connect(out)
    } else if (rec.filters.length) {
      try { source.disconnect(rec.filters[0]) } catch {}
      for (let i = 1; i < rec.filters.length; i++) {
        try { rec.filters[i - 1].disconnect(rec.filters[i]) } catch {}
      }
      try { rec.filters[rec.filters.length - 1].disconnect(out) } catch {}
    } else {
      try { source.disconnect(out) } catch {}
    }
  }

  function retireSource(rec, ended = false) {
    if (!rec.source) {
      rec.sourceId = 0
      rec.ownedSource = false
      rec.connected = false
      dropSourceBuffer(rec)
      return
    }
    if (rec.connected) chain(rec, false)
    if (rec.ownedSource) {
      rec.source.onended = null
      if (!ended) try { rec.source.stop() } catch {}
      if (rec.sourceId) nodes.delete(rec.sourceId)
    }
    rec.source = null
    rec.sourceId = 0
    rec.ownedSource = false
    rec.connected = false
    dropSourceBuffer(rec)
  }

  function destroyAnalyser(id) {
    const rec = analysers.get(id)
    if (!rec) return
    try { rec.source.disconnect(rec.node) } catch {}
    try { rec.node.disconnect() } catch {}
    nodes.delete(id)
    analysers.delete(id)
  }

  function destroyAudio(id) {
    const rec = audios.get(id)
    if (!rec) return
    retireSource(rec)
    const attached = []
    for (const [analyserId, analyser] of analysers) if (analyser.audioId === id) attached.push(analyserId)
    for (const analyserId of attached) destroyAnalyser(analyserId)
    if (rec.panner) {
      try { rec.panner.disconnect() } catch {}
      nodes.delete(rec.pannerId)
    }
    try { rec.gain.disconnect() } catch {}
    nodes.delete(rec.gainId)
    const bufferId = rec.bufferId
    audios.delete(id)
    releaseBuffer(bufferId)
  }

  // Frees released filters, then closed contexts, that nothing uses any more.
  function sweep() {
    for (const id of releasedFilters) {
      const filter = nodes.get(id)
      if ([...audios.values()].some(rec => rec.source === filter || rec.filters.includes(filter))) continue
      if ([...listeners.values()].some(rec => rec.filterId === id)) continue
      filter.disconnect()
      nodes.delete(id)
      releasedFilters.delete(id)
    }
    for (const id of closedContexts) {
      const context = contexts.get(id)
      if ([...nodes.values()].some(node => node.context === context)) continue
      context.close().catch(() => {})
      contexts.delete(id)
      closedContexts.delete(id)
    }
  }

  function destroyListener(id) {
    const rec = listeners.get(id)
    if (!rec) return
    const destination = rec.context.destination
    if (rec.filter) {
      try { rec.filter.disconnect(destination) } catch {}
    }
    for (const audio of audios.values()) {
      if (audio.listenerGainId === rec.gainId) {
        retireSource(audio)
        try { audio.gain.disconnect(rec.gain) } catch {}
      }
    }
    try { rec.gain.disconnect() } catch {}
    nodes.delete(rec.gainId)
    listeners.delete(id)
  }

  function sample() {
    for (const [id, rec] of analysers) {
      const bytes = new Uint8Array(rec.node.frequencyBinCount)
      rec.node.getByteFrequencyData(bytes)
      const payload = [++rec.seq, id, bytes.length]
      for (let i = 0; i < bytes.length; i += 4) {
        payload.push((bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8) | ((bytes[i + 2] ?? 0) << 16) | ((bytes[i + 3] ?? 0) << 24))
      }
      push(5, payload)
    }
  }

  function run(code, words, floats, start) {
    let at = start
    const u = () => words[at++]
    const f = () => floats[at++]
    switch (code) {
      case CONTEXT: {
        const id = u()
        const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext
        const context = new Ctor()
        contexts.set(id, context)
        if (context.state === 'suspended' && globalThis.navigator?.userActivation?.hasBeenActive) {
          context.resume().catch(() => {})
        }
        break
      }
      case LISTENER: {
        const id = u(), contextId = u(), gainId = u()
        const context = contexts.get(contextId)
        if (!context) break
        const gain = context.createGain()
        gain.connect(context.destination)
        nodes.set(gainId, gain)
        listeners.set(id, { context, contextId, gainId, gain, filterId: 0, filter: null })
        break
      }
      case AUDIO: {
        const id = u(), listenerId = u(), gainId = u(), pannerId = u()
        const listener = listeners.get(listenerId)
        if (!listener) break
        const context = listener.context
        const gain = context.createGain()
        gain.connect(listener.gain)
        nodes.set(gainId, gain)
        let panner = null
        if (pannerId) {
          panner = context.createPanner()
          panner.panningModel = 'HRTF'
          panner.distanceModel = 'inverse'
          panner.refDistance = 1
          panner.maxDistance = 10000
          panner.rolloffFactor = 1
          panner.coneInnerAngle = 360
          panner.coneOuterAngle = 360
          panner.coneOuterGain = 0
          panner.connect(gain)
          nodes.set(pannerId, panner)
        }
        audios.set(id, {
          context, gain, gainId, panner, pannerId, spatial: pannerId !== 0,
          listenerGainId: listener.gainId,
          filters: [], connected: false, source: null, sourceId: 0, ownedSource: false, sourceBufferId: 0,
          progress: 0, startedAt: 0, playbackRate: 1, loop: false, duration: null, bufferDuration: 0,
          bufferId: 0
        })
        break
      }
      case BUFFER: {
        const id = u(), contextId = u(), rate = f(), length = u(), from = u(), count = u()
        const context = contexts.get(contextId)
        if (!context) break
        if (!from) buffers.set(id, { buffer: context.createBuffer(1, Math.max(length, 1), rate), released: false })
        // slice, because Web Audio does not read shared memory.
        buffers.get(id)?.buffer.copyToChannel(floats.slice(at, at + count), 0, from)
        break
      }
      case FILTER: {
        const id = u(), contextId = u(), kind = u(), frequency = f(), q = f()
        const context = contexts.get(contextId)
        if (!context) break
        const filter = context.createBiquadFilter()
        filter.type = FILTER_TYPES[kind] ?? 'lowpass'
        filter.frequency.value = frequency
        filter.Q.value = q
        nodes.set(id, filter)
        break
      }
      case SET_BUFFER: {
        const id = u(), bufferId = u()
        const rec = audios.get(id)
        if (!rec) break
        const old = rec.bufferId
        rec.bufferId = bufferId
        if (old !== bufferId) releaseBuffer(old)
        break
      }
      case PLAY: {
        const id = u(), sourceId = u(), bufferId = u(), delay = f(), offset = f()
        const hasDuration = u(), duration = f(), loop = u() !== 0, loopStart = f(), loopEnd = f()
        const detune = f(), rate = f()
        const rec = audios.get(id)
        if (!rec) break
        retireSource(rec)
        const context = rec.context
        const source = context.createBufferSource()
        const buffer = bufferNode(bufferId)
        if (buffer) source.buffer = buffer
        source.loop = loop
        source.loopStart = loopStart
        source.loopEnd = loopEnd
        const startAt = context.currentTime + delay
        if (buffer) {
          if (hasDuration) source.start(startAt, rec.progress + offset, duration)
          else source.start(startAt, rec.progress + offset)
        } else {
          source.start(startAt)
        }
        source.detune.setTargetAtTime(detune, context.currentTime, 0.01)
        source.playbackRate.setTargetAtTime(rate, context.currentTime, 0.01)
        const seq = ++eventSeq
        source.onended = () => {
          retireSource(rec, true)
          push(6, [seq, id])
        }
        nodes.set(sourceId, source)
        rec.source = source
        rec.sourceId = sourceId
        rec.ownedSource = true
        rec.connected = false // a new source still needs the connect command of play
        rec.startedAt = startAt
        rec.playbackRate = rate
        rec.loop = loop
        rec.duration = hasDuration ? duration : null
        rec.bufferDuration = buffer ? buffer.duration : 0
        if (rec.bufferId !== bufferId) {
          const old = rec.bufferId
          rec.bufferId = bufferId
          releaseBuffer(old)
        }
        rec.sourceBufferId = bufferId
        break
      }
      case PAUSE: {
        const id = u()
        const rec = audios.get(id)
        if (!rec) break
        const context = rec.context
        rec.progress += Math.max(context.currentTime - rec.startedAt, 0) * rec.playbackRate
        if (rec.loop) {
          const total = rec.duration ?? rec.bufferDuration
          if (total > 0) rec.progress %= total
        }
        // play() makes a new source, so this one and its samples can go.
        if (rec.ownedSource) retireSource(rec)
        break
      }
      case STOP: {
        const id = u(), delay = f()
        const rec = audios.get(id)
        if (!rec) break
        rec.progress = 0
        if (!rec.ownedSource) break
        if (delay > 0) {
          // r188 reports no end after stop().
          rec.source.onended = () => retireSource(rec, true)
          rec.source.stop(rec.context.currentTime + delay)
        } else retireSource(rec)
        break
      }
      case CONNECT: {
        const id = u()
        const rec = audios.get(id)
        if (!rec || rec.connected) break
        chain(rec, true)
        rec.connected = true
        break
      }
      case SET_NODE_SOURCE: {
        const id = u(), nodeId = u()
        const rec = audios.get(id)
        if (!rec) break
        if (rec.ownedSource) retireSource(rec)
        rec.sourceId = nodeId
        rec.source = nodes.get(nodeId) ?? null
        rec.ownedSource = false
        rec.connected = false
        break
      }
      case DISCONNECT: {
        const id = u()
        const rec = audios.get(id)
        if (!rec || !rec.connected) break
        chain(rec, false)
        rec.connected = false
        break
      }
      case SET_FILTERS: {
        const id = u(), count = u()
        const filters = []
        for (let i = 0; i < count; i++) {
          const node = nodes.get(u())
          if (node) filters.push(node)
        }
        const rec = audios.get(id)
        if (!rec) break
        const was = rec.connected
        if (was) chain(rec, false)
        rec.filters = filters
        if (was) {
          chain(rec, true)
          rec.connected = true
        }
        break
      }
      case SET_LOOP: {
        const id = u(), loop = u() !== 0
        const rec = audios.get(id)
        if (!rec) break
        rec.loop = loop
        if (rec.source) rec.source.loop = loop
        break
      }
      case SET_DETUNE: {
        const id = u(), value = f()
        const rec = audios.get(id)
        if (rec?.source) rec.source.detune.setTargetAtTime(value, rec.context.currentTime, 0.01)
        break
      }
      case SET_RATE: {
        const id = u(), value = f()
        const rec = audios.get(id)
        if (!rec) break
        rec.playbackRate = value
        if (rec.source) rec.source.playbackRate.setTargetAtTime(value, rec.context.currentTime, 0.01)
        break
      }
      case SET_VOLUME: {
        const id = u(), value = f()
        const rec = audios.get(id)
        if (rec) rec.gain.gain.setTargetAtTime(value, rec.context.currentTime, 0.01)
        break
      }
      case MASTER_VOLUME: {
        const id = u(), value = f()
        const rec = listeners.get(id)
        if (rec) rec.gain.gain.setTargetAtTime(value, rec.context.currentTime, 0.01)
        break
      }
      case LISTENER_FILTER: {
        const id = u(), filterId = u()
        const rec = listeners.get(id)
        if (!rec) break
        const destination = rec.context.destination
        if (rec.filter) {
          try { rec.gain.disconnect(rec.filter) } catch {}
          try { rec.filter.disconnect(destination) } catch {}
        } else {
          try { rec.gain.disconnect(destination) } catch {}
        }
        if (filterId) {
          const filter = nodes.get(filterId)
          if (filter) {
            rec.gain.connect(filter)
            filter.connect(destination)
            rec.filter = filter
            rec.filterId = filterId
            break
          }
        }
        rec.gain.connect(destination)
        rec.filter = null
        rec.filterId = 0
        break
      }
      case ANALYSER: {
        const id = u(), audioId = u(), fftSize = u()
        const rec = audios.get(audioId)
        if (!rec) break
        const analyser = rec.context.createAnalyser()
        analyser.fftSize = fftSize
        nodes.set(id, analyser)
        const source = output(rec)
        source.connect(analyser)
        analysers.set(id, { node: analyser, seq: 0, audioId, source })
        break
      }
      case DESTROY: {
        const kind = u(), id = u()
        if (kind === 1) destroyListener(id)
        else if (kind === 2) destroyAudio(id)
        else if (kind === 3) destroyAnalyser(id)
        else if (kind === 4) destroyBuffer(id)
        else if (kind === 5 && nodes.has(id)) releasedFilters.add(id)
        else if (kind === 6 && contexts.has(id)) closedContexts.add(id)
        break
      }
      case LISTENER_TRANSFORM: {
        const id = u(), px = f(), py = f(), pz = f(), fx = f(), fy = f(), fz = f()
        const ux = f(), uy = f(), uz = f(), timeDelta = f()
        const rec = listeners.get(id)
        if (!rec) break
        const listener = rec.context.listener
        const end = rec.context.currentTime + Math.max(timeDelta, 0)
        if (listener.positionX) {
          listener.positionX.linearRampToValueAtTime(px, end)
          listener.positionY.linearRampToValueAtTime(py, end)
          listener.positionZ.linearRampToValueAtTime(pz, end)
          listener.forwardX.linearRampToValueAtTime(fx, end)
          listener.forwardY.linearRampToValueAtTime(fy, end)
          listener.forwardZ.linearRampToValueAtTime(fz, end)
          listener.upX.linearRampToValueAtTime(ux, end)
          listener.upY.linearRampToValueAtTime(uy, end)
          listener.upZ.linearRampToValueAtTime(uz, end)
        } else {
          listener.setPosition(px, py, pz)
          listener.setOrientation(fx, fy, fz, ux, uy, uz)
        }
        break
      }
      case PANNER_TRANSFORM: {
        const id = u(), px = f(), py = f(), pz = f(), ox = f(), oy = f(), oz = f(), timeDelta = f()
        const rec = audios.get(id)
        if (!rec?.panner) break
        const panner = rec.panner
        const end = rec.context.currentTime + Math.max(timeDelta, 0)
        if (panner.positionX) {
          panner.positionX.linearRampToValueAtTime(px, end)
          panner.positionY.linearRampToValueAtTime(py, end)
          panner.positionZ.linearRampToValueAtTime(pz, end)
          panner.orientationX.linearRampToValueAtTime(ox, end)
          panner.orientationY.linearRampToValueAtTime(oy, end)
          panner.orientationZ.linearRampToValueAtTime(oz, end)
        } else {
          panner.setPosition(px, py, pz)
          panner.setOrientation(ox, oy, oz)
        }
        break
      }
      case PANNER_SET: {
        const id = u(), field = u()
        const rec = audios.get(id)
        if (!rec?.panner) break
        if (field === 3) {
          rec.panner.distanceModel = DISTANCE[u()] ?? 'inverse'
        } else {
          const value = f()
          if (field === 0) rec.panner.refDistance = value
          else if (field === 1) rec.panner.maxDistance = value
          else if (field === 2) rec.panner.rolloffFactor = value
          else if (field === 4) rec.panner.coneInnerAngle = value
          else if (field === 5) rec.panner.coneOuterAngle = value
          else if (field === 6) rec.panner.coneOuterGain = value
        }
        break
      }
      case ENDED: {
        const id = u()
        const rec = audios.get(id)
        if (rec) rec.progress = 0
        break
      }
    }
    if (releasedFilters.size || closedContexts.size) sweep()
  }
  return {
    run, sample,
    live: () => ({
      contexts: contexts.size, buffers: buffers.size, nodes: nodes.size,
      listeners: listeners.size, audios: audios.size, analysers: analysers.size
    })
  }
}
