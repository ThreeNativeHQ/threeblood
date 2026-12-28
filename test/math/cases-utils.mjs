import { makeRows } from './rows.mjs'

export default function (THREE, add) {
  const rows = makeRows()
  const outLen = 512
  const decode = (out, at) => {
    const n = Math.trunc(out[at])
    let s = ''
    for (let i = 0; i < n; i++) s += String.fromCharCode(out[at + 1 + i])
    return s
  }
  const mk = (op, arr) => [op, ...arr]
  const triple = c => [c.r, c.g, c.b]
  const near = (a, b, label) => {
    if (Object.is(a, b)) return
    if (Number.isNaN(a) && Number.isNaN(b)) return
    if (b === 0) throw new Error(`${label}: ${a} != ${b}`)
    if (Math.abs(a - b) <= 1e-10 + 1e-10 * Math.abs(b)) return
    throw new Error(`${label}: ${a} != ${b}`)
  }
  const nearArr = (out, exp, label) => {
    for (let i = 0; i < exp.length; i++) near(out[i], exp[i], `${label}[${i}]`)
  }

  // ---------- Color ----------
  const hexes = [0x000000, 0xffffff, 0xff0000, 0x00ff00, 0x0000ff, 0x336699, 0x123456, 0xabcdef, 0x800000, 0x010203]
  for (const h of hexes) {
    const r = 0.25, g = -0.5, b = 1.25
    const i = [0, h, r, g, b]
    const c = new THREE.Color(h)
    const exp = [c.r, c.g, c.b, r, 1]
    add(`Color.fromSource(${h.toString(16)})`, 'color', i, out => nearArr(out, exp, 'Color.fromSource'), outLen)
  }
  const styles = ['#ff00ff', 'rgb(10, 20, 30)', 'rgba(10, 20, 30, 0.5)', 'hsl(120, 50%, 50%)', 'skyblue', '#abc']
  styles.forEach((style, idx) => {
    const c = new THREE.Color(style)
    add(`Color.fromSourceStyle(${idx})`, 'color', [1, 0, 0, idx], out => nearArr(out, triple(c), 'Color.fromSourceStyle'), outLen)
    const d = new THREE.Color().setStyle(style)
    const e = new THREE.Color().setStyle(style, THREE.SRGBColorSpace)
    add(`Color.setStyle(${idx})`, 'color', [7, 0, 0, idx], out => nearArr(out, [...triple(d), ...triple(e)], 'Color.setStyle'), outLen)
  })
  for (const row of rows) {
    const i = [2, ...row.v]
    const r = i[1], g = i[2], b = i[3]
    const exp = [
      r, r, r,
      g, b, r,
      ...triple(new THREE.Color().set(0xff0000)),
      ...triple(new THREE.Color().set('rgb(255, 0, 0)'))
    ]
    add(`Color.set/${row.name}`, 'color', i, out => nearArr(out, exp, 'Color.set'), outLen)
    const exp2 = [...triple(new THREE.Color(r, g, b).convertSRGBToLinear()), ...triple(new THREE.Color(r, g, b).convertLinearToSRGB())]
    add(`Color.convert/${row.name}`, 'color', mk(8, i.slice(1)), out => nearArr(out, exp2, 'Color.convert'), outLen)
    const i3 = [11, ...row.v]
    const c1 = new THREE.Color(r, g, b).offsetHSL(i3[4], i3[5], i3[6])
    const c2 = new THREE.Color(r, g, b).addColors(new THREE.Color(g, b, r), new THREE.Color(b, r, g))
    const c3 = new THREE.Color(r, g, b).lerpColors(new THREE.Color(g, b, r), new THREE.Color(b, r, g), i3[4])
    const c4 = new THREE.Color(r, g, b).lerpHSL(new THREE.Color(g, b, r), i3[4])
    const exp3 = [...triple(c1), ...triple(c2), ...triple(c3), ...triple(c4)]
    add(`Color.mix/${row.name}`, 'color', i3, out => nearArr(out, exp3, 'Color.mix'), outLen)
    const i4 = [13, ...row.v]
    const c5 = new THREE.Color(r, g, b)
    c5.add(new THREE.Color(g, b, r))
    const c6 = new THREE.Color(r, g, b).addScalar(i4[4])
    const c7 = new THREE.Color(r, g, b).sub(new THREE.Color(g, b, r))
    const c8 = new THREE.Color(r, g, b).multiply(new THREE.Color(g, b, r))
    const c9 = new THREE.Color(r, g, b).multiplyScalar(i4[4])
    const c10 = new THREE.Color(r, g, b).lerp(new THREE.Color(g, b, r), i4[5])
    const exp4 = [...triple(c5), ...triple(c6), ...triple(c7), ...triple(c8), ...triple(c9), ...triple(c10)]
    add(`Color.arith/${row.name}`, 'color', i4, out => nearArr(out, exp4, 'Color.arith'), outLen)
    const copySrc = new THREE.Color(g, b, r)
    const copyA = new THREE.Color().copySRGBToLinear(copySrc)
    const copyB = new THREE.Color().copyLinearToSRGB(copySrc)
    add(`Color.copySpace/${row.name}`, 'color', [16, ...row.v], out => nearArr(out, [...triple(copyA), ...triple(copyB)], 'Color.copySpace'), outLen)
    const setHslC = new THREE.Color().setHSL(r, g, b)
    const setHslD = new THREE.Color().setHSL(r, g, b, THREE.SRGBColorSpace)
    const hslA = { h: 0, s: 0, l: 0 }
    const hslB = { h: 0, s: 0, l: 0 }
    setHslC.getHSL(hslA)
    setHslC.getHSL(hslB, THREE.SRGBColorSpace)
    const exp5 = [...triple(setHslC), ...triple(setHslD), hslA.h, hslA.s, hslA.l, hslB.h, hslB.s, hslB.l]
    add(`Color.hsl/${row.name}`, 'color', mk(5, i.slice(1)), out => nearArr(out, exp5, 'Color.hsl'), outLen)
    const setRgbC = new THREE.Color().setRGB(r, g, b)
    const setRgbD = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace)
    const setRgbE = new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace)
    const exp6 = [...triple(setRgbC), ...triple(setRgbD), ...triple(setRgbE)]
    add(`Color.setRGB/${row.name}`, 'color', mk(4, i.slice(1)), out => nearArr(out, exp6, 'Color.setRGB'), outLen)
    const crgb = new THREE.Color(r, g, b)
    add(`Color.newRGB/${row.name}`, 'color', [18, ...row.v], out => nearArr(out, triple(crgb), 'Color.newRGB'), 3)
    const csetrgb = new THREE.Color(0.25, 0.5, 0.75).set(r, g, b)
    add(`Color.setRGBArgs/${row.name}`, 'color', [19, ...row.v], out => nearArr(out, triple(csetrgb), 'Color.setRGBArgs'), 3)
  }
  hexes.forEach(h => {
    const hh = h
    const exp = [...triple(new THREE.Color().setHex(hh)), ...triple(new THREE.Color().setHex(hh, THREE.SRGBColorSpace)), ...triple(new THREE.Color().setHex(hh, THREE.LinearSRGBColorSpace))]
    add(`Color.setHex(${h.toString(16)})`, 'color', [3, h, 0, 0], out => nearArr(out, exp, 'Color.setHex'), outLen)
  })
  {
    const coral = new THREE.Color().setColorName('coral')
    const sky = new THREE.Color().setColorName('skyblue', THREE.SRGBColorSpace)
    const exp = [THREE.Color.NAMES.skyblue, ...triple(coral), ...triple(sky)]
    add('Color.names', 'color', [6, 0, 0, 0], out => nearArr(out, exp, 'Color.names'), outLen)
  }
  for (const row of rows) {
    const r = row.v[0], g = row.v[1], b = row.v[2]
    const c = new THREE.Color(r, g, b)
    const hex = c.getHex()
    const s1 = c.getHexString()
    const s2 = c.getHexString(THREE.LinearSRGBColorSpace)
    add(`Color.getHex/${row.name}`, 'color', [9, r, g, b], out => {
      near(out[0], hex, 'getHex')
      if (decode(out, 1) !== s1) throw new Error(`getHexString ${decode(out, 1)} != ${s1}`)
      if (decode(out, 43) !== s2) throw new Error(`getHexString linear ${decode(out, 43)} != ${s2}`)
    }, 84)
    const st1 = c.getStyle()
    const st2 = c.getStyle(THREE.LinearSRGBColorSpace)
    const rgb1 = c.getRGB(new THREE.Color())
    const rgb2 = c.getRGB(new THREE.Color(), THREE.SRGBColorSpace)
    add(`Color.getStyle/${row.name}`, 'color', [10, r, g, b], out => {
      if (decode(out, 0) !== st1) throw new Error(`getStyle ${decode(out, 0)} != ${st1}`)
      if (decode(out, 42) !== st2) throw new Error(`getStyle linear ${decode(out, 42)} != ${st2}`)
      nearArr(out.slice(84), [...triple(rgb1), ...triple(rgb2)], 'getRGB')
    }, 90)
    const m3 = new THREE.Matrix3().set(row.v[3], row.v[4], row.v[5], row.v[6], row.v[7], row.v[8], row.v[9], row.v[10], row.v[11])
    const mi = [12, r, g, b, ...row.v.slice(3, 12)]
    const c1 = new THREE.Color().setFromVector3(new THREE.Vector3(r, g, b))
    const c2 = c1.clone().applyMatrix3(m3)
    const d = new THREE.Color().fromArray([9, r, g, b, 8], 1)
    const dst = [7, 0, 0, 0, 6]
    d.toArray(dst, 1)
    const e = new THREE.Color().fromBufferAttribute({ getX: () => mi[8], getY: () => mi[9], getZ: () => mi[10] }, 1)
    const f = new THREE.Color(r, g, b)
    const fc = f.clone()
    THREE.ColorManagement.convert(fc, THREE.SRGBColorSpace, THREE.LinearSRGBColorSpace)
    const exp = [
      ...triple(c1), ...triple(c2), ...triple(d), ...dst, ...triple(e),
      f.equals(new THREE.Color(r, g, b)) ? 1 : 0,
      ...triple(fc),
      THREE.ColorManagement.enabled ? 1 : 0,
      THREE.ColorManagement.workingColorSpace === THREE.LinearSRGBColorSpace ? 1 : 0
    ]
    add(`Color.arrMatrix/${row.name}`, 'color', mi, out => nearArr(out, exp, 'Color.arrMatrix'), outLen)
  }

  {
    const prev = THREE.ColorManagement.enabled
    THREE.ColorManagement.enabled = false
    const off = THREE.ColorManagement.enabled
    const c = new THREE.Color(0.25, 0.5, 0.75)
    c.setRGB(0.5, 0.5, 0.5, THREE.SRGBColorSpace)
    const d = new THREE.Color(0.25, 0.5, 0.75)
    THREE.ColorManagement.convert(d, THREE.SRGBColorSpace, THREE.LinearSRGBColorSpace)
    THREE.ColorManagement.enabled = true
    const on = THREE.ColorManagement.enabled
    const e = new THREE.Color(0.25, 0.5, 0.75)
    e.setRGB(0.5, 0.5, 0.5, THREE.SRGBColorSpace)
    THREE.ColorManagement.enabled = prev
    const exp = [...triple(c), ...triple(d), off ? 1 : 0, ...triple(e), on ? 1 : 0, 1, 1, 1, 1, 1]
    add('ColorManagement.enabled', 'color', [17, 0, 0, 0], out => nearArr(out, exp, 'ColorManagement.enabled'), 16)
    const white = new THREE.Color()
    add('Color.new()', 'color', [20, 0, 0, 0], out => nearArr(out, triple(white), 'Color.new()'), 3)
    const hexR = new THREE.Color(0xff0000, 0.25, 0.5)
    const hexRSet = new THREE.Color().set(0xff0000, 0.25, 0.5)
    add('Color.fromSource(hex, g, b)', 'color', [21, 0, 0, 0], out => nearArr(out, [...triple(hexR), ...triple(hexRSet)], 'Color.fromSource(hex,g,b)'), 6)
  }
  {
    const prev = THREE.ColorManagement.workingColorSpace
    THREE.ColorManagement.workingColorSpace = THREE.SRGBColorSpace
    const c = new THREE.Color().setHex(0x808080)
    const d = new THREE.Color().setRGB(0.25, 0.5, 0.75)
    const hex = c.getHex()
    const target = new THREE.Color()
    c.getRGB(target)
    const e = new THREE.Color().setRGB(0.25, 0.5, 0.75, THREE.LinearSRGBColorSpace)
    const h = new THREE.Color().setHSL(0.5, 0.5, 0.5)
    const hsl = h.getHSL({ h: 0, s: 0, l: 0 })
    const workingSrgb = THREE.ColorManagement.workingColorSpace === THREE.SRGBColorSpace ? 1 : 0
    THREE.ColorManagement.workingColorSpace = THREE.LinearSRGBColorSpace
    const f = new THREE.Color().setHex(0x808080)
    const workingLinear = THREE.ColorManagement.workingColorSpace === THREE.LinearSRGBColorSpace ? 1 : 0
    THREE.ColorManagement.workingColorSpace = prev
    const exp = [...triple(c), ...triple(d), hex, ...triple(target), ...triple(e), ...triple(h),
      hsl.h, hsl.s, hsl.l, workingSrgb, ...triple(f), workingLinear]
    add('ColorManagement.workingSpace', 'color', [22, 0, 0, 0], out => nearArr(out, exp, 'workingSpace'), 24)
  }
  {
    const def = {
      primaries: [0.7, 0.3, 0.2, 0.6, 0.1, 0.1],
      whitePoint: [0.3127, 0.3290],
      transfer: THREE.SRGBTransfer,
      toXYZ: new THREE.Matrix3().set(0.6, 0, 0, 0, 0.8, 0, 0, 0, 1.2),
      fromXYZ: new THREE.Matrix3().set(1 / 0.6, 0, 0, 0, 1 / 0.8, 0, 0, 0, 1 / 1.2),
      luminanceCoefficients: [0.25, 0.65, 0.10]
    }
    THREE.ColorManagement.define({ 'test-space': def })
    const c = new THREE.Color().setRGB(0.5, 0.25, 0.75, 'test-space')
    const d = new THREE.Color(0.2, 0.4, 0.6)
    THREE.ColorManagement.convert(d, THREE.LinearSRGBColorSpace, 'test-space')
    const e = new THREE.Color(0.2, 0.4, 0.6)
    THREE.ColorManagement.convert(e, 'test-space', THREE.SRGBColorSpace)
    const p = THREE.ColorManagement.getPrimaries('test-space')
    const target = THREE.ColorManagement.getLuminanceCoefficients(new THREE.Vector3(), 'test-space')
    const exp = [...triple(c), ...triple(d), ...triple(e), ...p,
      THREE.ColorManagement.getTransfer('test-space') === THREE.SRGBTransfer ? 1 : 0,
      target.x, target.y, target.z,
      THREE.ColorManagement.getTransfer(THREE.NoColorSpace) === THREE.LinearTransfer ? 1 : 0]
    add('ColorManagement.define', 'color', [23, 0, 0, 0], out => nearArr(out, exp, 'define'), 20)
  }

  // ---------- MathUtils ----------
  const runU = (label, op, fn, outLen = 32) => {
    for (const row of rows) {
      const i = [op, ...row.v]
      add(`${label}/${row.name}`, 'utils', i, fn(i), outLen)
    }
  }
  runU('MathUtils.constants', 0, i => [THREE.MathUtils.DEG2RAD, THREE.MathUtils.RAD2DEG, THREE.MathUtils.degToRad(i[1]), THREE.MathUtils.radToDeg(i[1])], 4)
  runU('MathUtils.interp', 1, i => [
    THREE.MathUtils.clamp(i[1], i[2], i[3]),
    THREE.MathUtils.euclideanModulo(i[1], i[2]),
    THREE.MathUtils.mapLinear(i[1], i[2], i[3], i[4], i[5]),
    THREE.MathUtils.inverseLerp(i[2], i[3], i[1]),
    THREE.MathUtils.lerp(i[1], i[2], i[3])
  ], 5)
  runU('MathUtils.curves', 2, i => [
    THREE.MathUtils.damp(i[1], i[2], i[3], i[4]),
    THREE.MathUtils.pingpong(i[1], i[2]),
    THREE.MathUtils.smoothstep(i[1], i[2], i[3]),
    THREE.MathUtils.smootherstep(i[1], i[2], i[3])
  ], 4)
  runU('MathUtils.power', 3, i => [
    THREE.MathUtils.isPowerOfTwo(i[1]) ? 1 : 0,
    THREE.MathUtils.ceilPowerOfTwo(i[1]),
    THREE.MathUtils.floorPowerOfTwo(i[1])
  ], 3)
  for (const [low, high, spread] of [[0, 5, 4], [-3, 2, 1], [7, 7, 0.5], [-10, -4, 2]]) {
    add(`MathUtils.rand(${low},${high},${spread})`, 'utils', [4, low, high, spread, 0], out => {
      const ri = out[0], rf = out[1], rs = out[2]
      if (!Number.isInteger(ri) || ri < low || ri > high) throw new Error(`randInt out of range: ${ri}`)
      if (!(rf >= low && rf <= high)) throw new Error(`randFloat out of range: ${rf}`)
      if (!(rs >= -0.5 * spread && rs <= 0.5 * spread)) throw new Error(`randFloatSpread out of range: ${rs}`)
      const a = THREE.MathUtils.randInt(low, high), b = THREE.MathUtils.randFloat(low, high), c = THREE.MathUtils.randFloatSpread(spread)
      if (!Number.isInteger(a) || a < low || a > high || !(b >= low && b <= high) || !(c >= -0.5 * spread && c <= 0.5 * spread)) throw new Error('r188 rand invalid')
    }, 5)
  }
  for (const row of rows) {
    const i = [5, ...row.v]
    const exp = [
      THREE.MathUtils.seededRandom(i[1]),
      THREE.MathUtils.seededRandom(),
      THREE.MathUtils.seededRandom(),
      THREE.MathUtils.seededRandom(i[2]),
      THREE.MathUtils.seededRandom()
    ]
    add(`MathUtils.seededRandom/${row.name}`, 'utils', i, out => nearArr(out, exp, 'seededRandom'), 512)
    const i6 = [6, ...row.v]
    const orders = ['XYX', 'YZY', 'ZXZ', 'XZX', 'YXY', 'ZYZ']
    const qs = orders.map(order => {
      const q = new THREE.Quaternion()
      THREE.MathUtils.setQuaternionFromProperEuler(q, i6[1], i6[2], i6[3], order)
      return [q.x, q.y, q.z, q.w]
    }).flat()
    add(`MathUtils.properEuler/${row.name}`, 'utils', i6, out => nearArr(out, qs, 'properEuler'), 24)
    const typed = [new Uint8Array(1), new Int8Array(1), new Uint16Array(1), new Int16Array(1), new Uint32Array(1), new Int32Array(1), new Float32Array(1)]
    const exp7 = []
    for (const a of typed) {
      exp7.push(THREE.MathUtils.normalize(i[1], a), THREE.MathUtils.denormalize(i[2], a))
    }
    add(`MathUtils.normalize/${row.name}`, 'utils', mk(7, row.v), out => nearArr(out, exp7, 'normalize'), 14)
  }
  add('MathUtils.generateUUID', 'utils', [8], out => {
    if (out[0] !== 36) throw new Error('UUID length ' + out[0])
    if (out[1] !== 45 || out[2] !== 45 || out[4] !== 45 || out[6] !== 45) throw new Error('UUID hyphens wrong')
    if (out[3] !== 52) throw new Error('UUID version nibble ' + out[3])
    if (![56, 57, 97, 98].includes(out[5])) throw new Error('UUID variant char ' + out[5])
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(THREE.MathUtils.generateUUID())) throw new Error('r188 UUID invalid')
  }, 8)

  // ---------- Interpolants ----------
  const mkInterpInput = (kind, t, pp, sv, stride, opts = {}) => {
    const a = new Array(120).fill(0)
    a[0] = kind
    a[1] = t
    a[2] = pp.length
    a[3] = stride
    pp.forEach((v, k) => { a[4 + k] = v })
    sv.forEach((v, k) => { a[12 + k] = v })
    if (opts.inT) opts.inT.forEach((v, k) => { a[44 + k] = v })
    if (opts.outT) opts.outT.forEach((v, k) => { a[76 + k] = v })
    a[108] = opts.start ?? 0
    a[109] = opts.end ?? 0
    a[110] = opts.rb ? 1 : 0
    if (opts.rb) opts.rb.forEach((v, k) => { a[111 + k] = v })
    a[116] = opts.tangents ? 1 : 0
    return a
  }
  const classes = [null, THREE.DiscreteInterpolant, THREE.LinearInterpolant, THREE.CubicInterpolant, THREE.QuaternionLinearInterpolant, THREE.BezierInterpolant]
  const ending = [THREE.ZeroCurvatureEnding, THREE.ZeroSlopeEnding, THREE.WrapAroundEnding]
  const evalRef = (kind, t, pp, sv, stride, opts = {}) => {
    const C = classes[kind]
    const svT = Float64Array.from(sv)
    const rb = opts.rb ? Float64Array.from(opts.rb) : undefined
    const it = rb ? new C(Float64Array.from(pp), svT, stride, rb) : new C(Float64Array.from(pp), svT, stride)
    if (kind === 3) {
      it.settings = { endingStart: ending[opts.start ?? 0], endingEnd: ending[opts.end ?? 0] }
    }
    if (kind === 5 && opts.tangents) {
      it.inTangents = Float64Array.from(opts.inT)
      it.outTangents = Float64Array.from(opts.outT)
    }
    const res = it.evaluate(t)
    return Array.from(res)
  }
  let iseed = 424242
  const rnd = () => {
    iseed = (Math.imul(1664525, iseed) + 1013904223) >>> 0
    return iseed / 2 ** 31 - 1
  }
  for (let kind = 1; kind <= 5; kind++) {
    for (let cfg = 0; cfg < 4; cfg++) {
      const stride = kind === 4 ? 4 : (cfg === 1 ? 1 : 2)
      const n = cfg === 3 ? 3 : 4
      const pp = cfg === 0 ? [0, 1, 2, 3]
        : cfg === 1 ? [-2, -0.5, 1.5, 4]
        : cfg === 2 ? [0, 1, 1.999, 3]
        : [0.5, 1, 2.5]
      const sv = []
      for (let k = 0; k < n; k++) {
        if (kind === 4) {
          const a = rnd(), b = rnd(), c = rnd()
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(a, b, c)).normalize()
          sv.push(q.x, q.y, q.z, q.w)
        } else {
          for (let c = 0; c < stride; c++) sv.push(rnd() * 3)
        }
      }
      const start = cfg === 0 ? 0 : cfg === 1 ? 1 : cfg === 2 ? 2 : 1
      const end = cfg === 0 ? 0 : cfg === 1 ? 1 : cfg === 2 ? 2 : 2
      const rb = cfg === 1 || cfg === 3 ? Array.from({ length: stride }, (_, k) => 9 + k) : undefined
      const tangents = kind === 5 && cfg !== 2
      let inT, outT
      if (tangents) {
        inT = new Array(32).fill(0)
        outT = new Array(32).fill(0)
        for (let k = 0; k < n; k++) {
          for (let comp = 0; comp < stride; comp++) {
            const v = sv[k * stride + comp]
            const nextP = k + 1 < n ? pp[k + 1] : pp[k] + 0.5
            const prevP = k > 0 ? pp[k - 1] : pp[0] - 0.5
            const nextV = k + 1 < n ? sv[(k + 1) * stride + comp] : v + 0.1
            const prevV = k > 0 ? sv[(k - 1) * stride + comp] : v - 0.1
            const o = k * stride * 2 + comp * 2
            inT[o] = pp[k] - 0.3 * (pp[k] - prevP)
            inT[o + 1] = v - 0.2 * (v - prevV)
            outT[o] = pp[k] + 0.3 * (nextP - pp[k])
            outT[o + 1] = v + 0.2 * (nextV - v)
          }
        }
      }
      const opts = { start, end, rb, tangents, inT, outT }
      const tvals = []
      for (let k = 0; k < n; k++) {
        tvals.push(pp[k] - 1e-7, pp[k] + 1e-7)
      }
      tvals.push(pp[0] - 0.5, pp[n - 1] + 0.5)
      if (cfg === 2) {
        tvals.push(1.0, 1.0001, 1.5, 1.75, 1.998, 1.999)
      }
      while (tvals.length < 50) {
        const r = rnd()
        tvals.push(pp[0] - 0.5 + (r + 1) * 0.5 * (pp[n - 1] - pp[0] + 1))
      }
      for (let s = 0; s < 50; s++) {
        const t = tvals[s]
        const input = mkInterpInput(kind, t, pp, sv, stride, opts)
        const exp = evalRef(kind, t, pp, sv, stride, opts)
        add(`Interp.k${kind}c${cfg}s${s}`, 'interp', input, out => nearArr(out, exp, 'interp'), stride)
      }
    }
  }

  // Interpolant base methods against an r188 Mock subclass with the same default semantics.
  class MockInterpolant extends THREE.Interpolant {
    interpolate_(i1) { return this.copySampleValue_(i1 - 1) }
  }
  const mpp = Float64Array.from([0, 1, 2, 3])
  const msv = Float64Array.from([1, 11, 2, 22, 3, 33, 4, 44])
  const mrb = () => Float64Array.from([0, 0])
  const baseInput = (op, extra) => [op, ...(extra ?? new Array(118).fill(0))]
  add('Interpolant.fields', 'interp_methods', baseInput(0), out => nearArr(out, [2, 33, 2, 0, 0, 2400, 2400, 2400], 'fields'), 8)
  {
    const it = new MockInterpolant(mpp, msv, 2, mrb())
    const a0 = Array.from(it.copySampleValue_(0))
    const b0 = Array.from(it.copySampleValue_(1))
    const c0 = Array.from(it.copySampleValue_(2))
    const exp = [a0[0], a0[1], b0[0], b0[1], c0[0], c0[1], it.resultBuffer[0], it.resultBuffer[1]]
    add('Interpolant.copySampleValue_', 'interp_methods', baseInput(1), out => nearArr(out, exp, 'copySampleValue_'), 8)
  }
  add('Interpolant.settings', 'interp_methods', baseInput(2), out => nearArr(out, [1, THREE.ZeroSlopeEnding, THREE.WrapAroundEnding, THREE.ZeroCurvatureEnding], 'settings'), 4)
  {
    const it = new MockInterpolant(mpp, msv, 2, mrb())
    it.intervalChanged_(1, 0, 1)
    const before = it.resultBuffer[0]
    const r = it.interpolate_(1, 0, 0.5, 1)
    const exp = [before, r[0], r[1], it.resultBuffer[0], it.resultBuffer[1]]
    add('Interpolant.interpolate_', 'interp_methods', baseInput(3), out => nearArr(out, exp, 'interpolate_'), 5)
  }
  for (const t of [-1, 0, 0.5, 1, 2.5, 3, 10]) {
    const it = new MockInterpolant(mpp, msv, 2, mrb())
    const r = it.evaluate(t)
    add(`Interpolant.evaluate(${t})`, 'interp_methods', baseInput(4, [t]), out => nearArr(out, Array.from(r), 'evaluate'), 2)
  }
  for (const seq of [[-1, 0, 0.5, 1, 2], [10, 3, 2.5, 1, -2], [1.5, 1.5, 2, 0, 4]]) {
    const it = new MockInterpolant(mpp, msv, 2, mrb())
    const exp = []
    for (const t of seq) exp.push(...Array.from(it.evaluate(t)))
    const inp = [5, ...seq, 0, 0, 0, 0, 0, 0]
    add(`Interpolant.evaluateSequence(${seq.join(',')})`, 'interp_methods', inp, out => nearArr(out, exp, 'evaluateSequence'), 10)
  }
  {
    const first = new Float64Array(2)
    const li = new THREE.LinearInterpolant(new Float64Array([0, 1]), new Float64Array([1, 3, 2, 4]), 2, first)
    const res = li.evaluate(0.5)
    const exp = [1, 2, res[0], res[1], first[0], first[1], li.resultBuffer === first ? 1 : 0, res.length]
    const second = new Float64Array(2)
    li.resultBuffer = second
    const res2 = li.evaluate(0.25)
    exp.push(1, 2, first[0], first[1], res2[0], res2[1], li.resultBuffer === second ? 1 : 0, second[0], second[1], 1, 1)
    add('Interpolant.sharedResultBuffer', 'interp_methods', baseInput(6), out => nearArr(out, exp, 'sharedResultBuffer'), 19)
  }
  {
    const exp = [1.5, 3.5, 2, 1.25, 3.25, 1.25, 3.25, 1.5, 3.5, 2, NaN]
    add('Interpolant.retainedResult', 'interp_methods', baseInput(8), out => nearArr(out, exp, 'retainedResult'), 11)
  }
  {
    const pp = new Float64Array([0, 1, 2, 3])
    const sv = new Float64Array([0, 10, 20, 30])
    const lin = new THREE.LinearInterpolant(pp, sv, 1)
    lin.intervalChanged_(1, 0, 1)
    const linearMid = lin.interpolate_(1, 0, 0.5, 1)[0]
    const dis = new THREE.DiscreteInterpolant(pp, sv, 1)
    dis.intervalChanged_(1, 0, 1)
    const discreteMid = dis.interpolate_(1, 0, 0.5, 1)[0]
    const cub = new THREE.CubicInterpolant(pp, sv, 1)
    cub.intervalChanged_(1, 0, 1)
    const cubicMid = cub.interpolate_(1, 0, 0.5, 1)[0]
    cub.intervalChanged_(2, 1, 2)
    const cubicMid2 = cub.interpolate_(2, 1, 1.5, 2)[0]
    const qit = new THREE.QuaternionLinearInterpolant(
      new Float64Array([0, 1]),
      new Float64Array([0, 0, 0, 1, 0, Math.SQRT1_2, 0, Math.SQRT1_2]), 4)
    qit.intervalChanged_(1, 0, 1)
    const qres = Array.from(qit.interpolate_(1, 0, 0.5, 1))
    const bz = new THREE.BezierInterpolant(new Float64Array([0, 1]), new Float64Array([0, 10]), 1)
    bz.outTangents = new Float64Array([0.25, 2.0, 0, 0])
    bz.inTangents = new Float64Array([0, 0, 0.75, 8.0])
    bz.intervalChanged_(1, 0, 1)
    const bezierMid = bz.interpolate_(1, 0, 0.5, 1)[0]
    const exp = [linearMid, discreteMid, cubicMid, cubicMid2, ...qres, bezierMid]
    add('Interpolant.directInterpolate', 'interp_methods', baseInput(9), out => nearArr(out, exp, 'directInterpolate'), 9)
  }
  {
    const ppq = new Float64Array([0, 1, 2, 3])
    const svq = new Float64Array([
      0, 0, 0, 1,
      0.7071067811865476, 0, 0, 0.7071067811865476,
      0, 0.7071067811865476, 0, 0.7071067811865476,
      0, 0, 0.7071067811865476, 0.7071067811865476
    ])
    const rb = new Float64Array(4)
    const qit = new THREE.QuaternionLinearInterpolant(ppq, svq, 4, rb)
    const res = qit.evaluate(1.25)
    add('QuaternionLinearInterpolant.noAlloc', 'interp_methods', baseInput(7), out => {
      if (out[0] !== 0) throw new Error('quaternion interpolation heap allocations: ' + out[0])
      if (out[1] !== 0) throw new Error('quaternion interpolation buffer copies: ' + out[1])
      nearArr(out.slice(2, 6), Array.from(res), 'quaternion interpolation')
      nearArr(out.slice(2, 6), Array.from(rb), 'quaternion result buffer')
    }, 6)
  }
}
