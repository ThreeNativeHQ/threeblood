// Rows of the TSL math table. cases.blood has the same rows in the same order.
// out: float compares within 1e-5 relative error; int and uint are exact counts from float bits.
export const table = [
  // ---------- one value ----------
  { name: 'acos', kind: 'compute', input: 'signed unit', out: 'float' },
  { name: 'acosh', kind: 'compute', input: 'positive >= 2', out: 'float' },
  { name: 'all', kind: 'compute', input: 'bvec3', out: 'float' },
  { name: 'any', kind: 'compute', input: 'bvec3', out: 'float' },
  { name: 'asin', kind: 'compute', input: 'signed unit', out: 'float' },
  { name: 'asinh', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'atan', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'atan2', kind: 'compute', input: 'positive y, x', out: 'float' },
  { name: 'atanh', kind: 'compute', input: 'signed unit 0.9', out: 'float' },
  { name: 'cbrt', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'ceil', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'cosh', kind: 'compute', input: '0.1..1.4', out: 'float' },
  { name: 'degrees', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'determinant3', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'determinant4', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'difference', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'distance', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'exp', kind: 'compute', input: '-0.3..0.33', out: 'float' },
  { name: 'exp2', kind: 'compute', input: '-0.3..0.33', out: 'float' },
  { name: 'faceForward', kind: 'compute', input: 'vec3 trio', out: 'float' },
  { name: 'faceforward', kind: 'compute', input: 'vec3 trio', out: 'float' },
  { name: 'floor', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'fract', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'inverse2_0', kind: 'compute', input: 'mat2', out: 'float' },
  { name: 'inverse3_0', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'inverse3_1', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'inverse3_2', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'inverse4_0', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'inverse4_1', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'inverse4_2', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'inverse4_3', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'inverseSqrt', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'inversesqrt', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'length', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'lengthSq', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'log', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'log2', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'negate', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'oneMinus', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'pow2', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'pow3', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'pow4', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'radians', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'reciprocal', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'round', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'saturate', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'sign', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'sinh', kind: 'compute', input: '0.1..1.4', out: 'float' },
  { name: 'tan', kind: 'compute', input: '0.1..1.4', out: 'float' },
  { name: 'tanh', kind: 'compute', input: '0.1..1.4', out: 'float' },
  { name: 'transpose3_0', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'transpose3_1', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'transpose3_2', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'trunc', kind: 'compute', input: 'signed', out: 'float' },
  // ---------- two and three values ----------
  { name: 'mixElement', kind: 'compute', input: 'float pair, t', out: 'float' },
  { name: 'rand', kind: 'compute', input: 'vec2', out: 'float' },
  { name: 'reflect', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'refract', kind: 'compute', input: 'vec3 pair, ratio', out: 'float' },
  { name: 'smoothstep', kind: 'compute', input: 'low, high, x', out: 'float' },
  { name: 'smoothstepElement', kind: 'compute', input: 'x, low, high', out: 'float' },
  { name: 'step', kind: 'compute', input: 'edge, x', out: 'float' },
  { name: 'stepElement', kind: 'compute', input: 'x, edge', out: 'float' },
  { name: 'transformDirection', kind: 'compute', input: 'mat3, vec3', out: 'float' },
  { name: 'transformNormalByViewMatrix', kind: 'compute', input: 'vec3, mat4', out: 'float' },
  { name: 'transformNormalByInverseViewMatrix', kind: 'compute', input: 'vec3, mat4', out: 'float' },
  // ---------- constants of MathNode.js ----------
  { name: 'PI', kind: 'compute', input: 'none', out: 'float' },
  { name: 'PI2', kind: 'compute', input: 'none', out: 'float' },
  { name: 'TWO_PI', kind: 'compute', input: 'none', out: 'float' },
  { name: 'HALF_PI', kind: 'compute', input: 'none', out: 'float' },
  { name: 'EPSILON', kind: 'compute', input: 'none', out: 'float' },
  { name: 'INFINITY', kind: 'compute', input: 'none', out: 'float' },
  // ---------- OperatorNode ----------
  { name: 'equal', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'notEqual', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'lessThan', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'greaterThan', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'lessThanEqual', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'greaterThanEqual', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'not', kind: 'compute', input: 'bvec3', out: 'float' },
  { name: 'xor', kind: 'compute', input: 'bvec3 pair', out: 'float' },
  { name: 'bitAnd', kind: 'compute', input: 'int pair', out: 'float' },
  { name: 'bitNot', kind: 'compute', input: 'int', out: 'float' },
  { name: 'bitOr', kind: 'compute', input: 'int pair', out: 'float' },
  { name: 'bitXor', kind: 'compute', input: 'int pair', out: 'float' },
  { name: 'shiftLeft', kind: 'compute', input: 'int, count', out: 'float' },
  { name: 'shiftRight', kind: 'compute', input: 'uint, count', out: 'float' },
  { name: 'incrementBefore', kind: 'compute', input: 'var', out: 'float' },
  { name: 'decrementBefore', kind: 'compute', input: 'var', out: 'float' },
  { name: 'increment', kind: 'compute', input: 'var', out: 'float' },
  { name: 'decrement', kind: 'compute', input: 'var', out: 'float' },
  // ---------- Hash, noise, MathUtils, checker ----------
  { name: 'hash', kind: 'compute', input: 'uint seeds', out: 'float' },
  { name: 'triNoise3D', kind: 'compute', input: 'vec3, speed, time', out: 'float' },
  { name: 'gain', kind: 'compute', input: 'x in [0,1], k', out: 'float' },
  { name: 'parabola', kind: 'compute', input: 'x in [0,1], k', out: 'float' },
  { name: 'pcurve', kind: 'compute', input: 'x in (0,1), a, b', out: 'float' },
  { name: 'sinc', kind: 'compute', input: 'x, k', out: 'float' },
  { name: 'orthonormalBasis0', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'orthonormalBasis1', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'orthonormalBasis2', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'checker', kind: 'compute', input: 'vec2', out: 'float' },
  // ---------- Bitcast, bit count and packing ----------
  { name: 'bitcast', kind: 'compute', input: 'float -> uint bits', out: 'uint' },
  { name: 'floatBitsToInt', kind: 'compute', input: 'float -> int bits', out: 'uint' },
  { name: 'floatBitsToUint', kind: 'compute', input: 'vec2 -> uvec2 bits', out: 'uint' },
  { name: 'intBitsToFloat', kind: 'compute', input: 'int -> float bits', out: 'uint' },
  { name: 'uintBitsToFloat', kind: 'compute', input: 'uint -> float bits', out: 'uint' },
  { name: 'countLeadingZeros', kind: 'compute', input: 'uint', out: 'uint' },
  { name: 'countOneBits', kind: 'compute', input: 'uint', out: 'uint' },
  { name: 'countTrailingZeros', kind: 'compute', input: 'uint', out: 'uint' },
  { name: 'packHalf2x16', kind: 'compute', input: 'vec2', out: 'uint' },
  { name: 'packSnorm2x16', kind: 'compute', input: 'vec2', out: 'uint' },
  { name: 'packUnorm2x16', kind: 'compute', input: 'vec2', out: 'uint' },
  { name: 'packSnorm4x8', kind: 'compute', input: 'vec4', out: 'uint' },
  { name: 'packUnorm4x8', kind: 'compute', input: 'vec4', out: 'uint' },
  { name: 'unpackHalf2x16', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'unpackSnorm2x16', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'unpackUnorm2x16', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'unpackSnorm4x8', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'unpackUnorm4x8', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'dot4I8Packed', kind: 'compute', input: 'uint pair', out: 'uint' },
  { name: 'dot4U8Packed', kind: 'compute', input: 'uint pair', out: 'uint' },
  { name: 'pack4xI8', kind: 'compute', input: 'ivec4', out: 'uint' },
  { name: 'pack4xI8Clamp', kind: 'compute', input: 'ivec4', out: 'uint' },
  { name: 'pack4xU8', kind: 'compute', input: 'uvec4', out: 'uint' },
  { name: 'pack4xU8Clamp', kind: 'compute', input: 'uvec4', out: 'uint' },
  { name: 'unpack4xI8', kind: 'compute', input: 'uint', out: 'uint' },
  { name: 'unpack4xU8', kind: 'compute', input: 'uint', out: 'uint' },
]

export function cases(T, data) {
  const { float, int, uint, vec2, vec3, vec4, ivec4, uvec4, bvec3, mat2, mat3, mat4, sin, cos, select, Fn } = T
  const idx = uint(T.instanceIndex)
  const x = float(T.instanceIndex)
  const f = x.mul(0.137).sub(4.1) // -4.1 .. 4.5
  const p = x.mul(0.02).add(0.1) // 0.1 .. 1.36
  const q = x.mul(0.015).add(0.05) // 0.05 .. 0.995
  const e = x.mul(0.01).sub(0.3) // -0.3 .. 0.33
  const g = x.mul(0.001).add(2.0) // 2 .. 2.06
  const i = int(T.instanceIndex).sub(20)
  const v = vec3(p, x.mul(0.015).add(0.2), x.mul(0.01).add(0.3))
  const w = vec3(x.mul(0.013).add(0.5), x.mul(0.011).add(0.7), x.mul(0.017).add(0.9))
  const s = sin(p).mul(0.99)
  // Exact binary fractions, so bit-level rows do not change with a driver's fused multiply-add.
  const xs = x.mul(0.015625).sub(0.5) // -0.5 .. 0.484375
  const xc = x.mul(0.015625).sub(0.25) // -0.25 .. 0.734375
  const xb = x.mul(0.125).add(1.5) // 1.5 .. 9.375
  const xu = x.mul(0.015625) // 0 .. 0.984375
  const xv = x.mul(0.0078125) // 0 .. 0.4921875
  const xw = x.mul(0.00390625) // 0 .. 0.24609375
  const xy = x.mul(0.0078125).add(0.5) // 0.5 .. 0.9921875
  const unit = (a) => a.div(a.length())
  const num = (x) => vec4(x, 0, 0, 0)
  const bits = (u) => vec4(float(u.shiftRight(16)), float(u.bitAnd(65535)), 0, 0)
  const bits2 = (u) => vec4(float(u.x.shiftRight(16)), float(u.x.bitAnd(65535)), float(u.y.shiftRight(16)), float(u.y.bitAnd(65535)))
  const bitsI = (v) => bits(uint(v))
  const u32 = (seed) => idx.mul(747796405).add(seed)
  const col = (m, k, n) => n === 2 ? vec4(m.element(0).x, m.element(0).y, m.element(1).x, m.element(1).y)
    : n === 4 ? vec4(m.element(k)) : vec4(m.element(k), 0)
  const m2 = () => mat2(g, g.mul(0.1), g.mul(0.3), g.mul(1.2))
  const m3 = () => mat3(g, x.mul(0.002), g.mul(0.3), x.mul(0.001), g.mul(0.2), x.mul(0.003), g.mul(0.1), x.mul(0.004), g.mul(0.4))
  const m4 = () => mat4(g, x.mul(0.002), g.mul(0.01), g.mul(0.02), x.mul(0.001), g.mul(0.5), x.mul(0.003), g.mul(0.04),
    g.mul(0.05), x.mul(0.004), g.mul(0.6), x.mul(0.005), g.mul(0.07), g.mul(0.08), x.mul(0.006), g.mul(0.7))
  const calc = {
    acos: () => num(s.acos()),
    acosh: () => num(g.acosh()),
    all: () => vec4(select(T.all(v.greaterThan(0.8)), 1, 0), 0, 0, 0),
    any: () => vec4(select(T.any(v.greaterThan(0.8)), 1, 0), 0, 0, 0),
    asin: () => num(s.asin()),
    asinh: () => num(f.asinh()),
    atan: () => num(f.atan()),
    atan2: () => num(p.atan(g)),
    atanh: () => num(s.atanh()),
    cbrt: () => num(f.cbrt()),
    ceil: () => num(f.ceil()),
    cosh: () => num(p.cosh()),
    degrees: () => num(f.degrees()),
    determinant3: () => num(m3().determinant()),
    determinant4: () => num(m4().determinant()),
    difference: () => vec4(T.difference(p, q), 0, 0, 0),
    distance: () => vec4(v.distance(w), 0, 0, 0),
    exp: () => num(e.exp()),
    exp2: () => num(e.exp2()),
    faceForward: () => vec4(T.faceForward(v, w, v.add(w)).normalize(), 0),
    faceforward: () => vec4(T.faceforward(v, w, v.add(w)).normalize(), 0),
    floor: () => num(f.floor()),
    fract: () => num(f.fract()),
    inverse2_0: () => col(m2().inverse(), 0, 2),
    inverse3_0: () => col(m3().inverse(), 0, 3),
    inverse3_1: () => col(m3().inverse(), 1, 3),
    inverse3_2: () => col(m3().inverse(), 2, 3),
    inverse4_0: () => col(m4().inverse(), 0, 4),
    inverse4_1: () => col(m4().inverse(), 1, 4),
    inverse4_2: () => col(m4().inverse(), 2, 4),
    inverse4_3: () => col(m4().inverse(), 3, 4),
    inverseSqrt: () => num(p.inverseSqrt()),
    inversesqrt: () => num(T.inversesqrt(p)),
    length: () => vec4(v.length(), 0, 0, 0),
    lengthSq: () => vec4(T.lengthSq(v), 0, 0, 0),
    log: () => num(p.log()),
    log2: () => num(p.log2()),
    negate: () => num(f.negate()),
    oneMinus: () => num(f.oneMinus()),
    pow2: () => num(f.pow2()),
    pow3: () => num(f.pow3()),
    pow4: () => num(f.pow4()),
    radians: () => num(f.radians()),
    reciprocal: () => num(p.reciprocal()),
    round: () => num(f.round()),
    saturate: () => num(f.saturate()),
    sign: () => num(f.sign()),
    sinh: () => num(p.sinh()),
    tan: () => num(p.tan()),
    tanh: () => num(p.tanh()),
    transpose3_0: () => col(m3().transpose(), 0, 3),
    transpose3_1: () => col(m3().transpose(), 1, 3),
    transpose3_2: () => col(m3().transpose(), 2, 3),
    trunc: () => num(f.trunc()),
    mixElement: () => vec4(T.mixElement(q, p, p.mul(2)), 0, 0, 0),
    rand: () => vec4(T.rand(vec2(p, q)), T.rand(vec2(q, p)), T.rand(vec2(p, p)), T.rand(vec2(q, q))),
    reflect: () => vec4(T.reflect(unit(vec3(p.add(0.5), g, g.add(0.4))), unit(v)), 0),
    refract: () => vec4(T.refract(unit(vec3(p.add(0.4), g.add(0.1), g.add(0.3))), unit(v), q.add(0.3)), 0),
    smoothstep: () => num(T.smoothstep(-1, 2, f)),
    smoothstepElement: () => num(T.smoothstepElement(f, -1, 2)),
    step: () => num(T.step(0.5, f)),
    stepElement: () => num(T.stepElement(f, 0.5)),
    transformDirection: () => vec4(T.transformDirection(m3(), v), 0),
    transformNormalByViewMatrix: () => vec4(T.transformNormalByViewMatrix(v, m4()), 0),
    transformNormalByInverseViewMatrix: () => vec4(T.transformNormalByInverseViewMatrix(v, m4()), 0),
    PI: () => vec4(T.PI, 0, 0, 0),
    PI2: () => vec4(T.PI2, 0, 0, 0),
    TWO_PI: () => vec4(T.TWO_PI, 0, 0, 0),
    HALF_PI: () => vec4(T.HALF_PI, 0, 0, 0),
    EPSILON: () => vec4(T.EPSILON, 0, 0, 0),
    INFINITY: () => vec4(T.INFINITY, 0, 0, 0),
    equal: () => vec4(select(v.equal(vec3(v.x, v.y.add(1), v.z)), 1, 0), 0),
    notEqual: () => vec4(select(v.notEqual(w), 1, 0), 0),
    lessThan: () => vec4(select(T.lessThan(v, w), 1, 0), 0),
    greaterThan: () => vec4(select(T.greaterThan(v, w), 1, 0), 0),
    lessThanEqual: () => vec4(select(T.lessThanEqual(v, w), 1, 0), 0),
    greaterThanEqual: () => vec4(select(T.greaterThanEqual(v, w), 1, 0), 0),
    not: () => vec4(select(T.not(v.lessThan(w)), 1, 0), 0),
    xor: () => vec4(select(T.xor(v.greaterThan(0.8).x, v.greaterThan(0.8).y), 1, 0), 0, 0, 0),
    bitAnd: () => vec4(float(i.bitAnd(6)), float(idx.bitAnd(12)), 0, 0),
    bitNot: () => vec4(float(i.bitNot()), 0, 0, 0),
    bitOr: () => vec4(float(i.bitOr(9)), float(idx.bitOr(9)), 0, 0),
    bitXor: () => vec4(float(i.bitXor(5)), float(idx.bitXor(5)), 0, 0),
    shiftLeft: () => vec4(float(i.shiftLeft(2)), 0, 0, 0),
    shiftRight: () => vec4(float(idx.shiftRight(1)), 0, 0, 0),
    incrementBefore: () => Fn(() => {
      const a = x.mul(0.25).toVar()
      const r = T.incrementBefore(a)
      return vec4(r, a, 0, 0)
    })(),
    decrementBefore: () => Fn(() => {
      const a = x.mul(0.25).toVar()
      const r = T.decrementBefore(a)
      return vec4(r, a, 0, 0)
    })(),
    increment: () => Fn(() => {
      const a = x.mul(0.25).toVar()
      const r = T.increment(a)
      return vec4(float(r), a, 0, 0)
    })(),
    decrement: () => Fn(() => {
      const a = x.mul(0.25).toVar()
      const r = T.decrement(a)
      return vec4(float(r), a, 0, 0)
    })(),
    hash: () => vec4(T.hash(u32(11)), T.hash(u32(2891336453)), T.hash(u32(1)), T.hash(u32(0))),
    triNoise3D: () => vec4(T.triNoise3D(vec3(f.mul(0.2), p, f.mul(0.1)), 0.7, g.add(0.3)), 0, 0, 0),
    gain: () => num(T.gain(q, 1.5)),
    parabola: () => num(T.parabola(q, 1.5)),
    pcurve: () => num(T.pcurve(q, 1.5, 2.0)),
    sinc: () => num(T.sinc(p, 1.4)),
    orthonormalBasis0: () => vec4(T.orthonormalBasis(unit(v)).element(0), 0),
    orthonormalBasis1: () => vec4(T.orthonormalBasis(unit(v)).element(1), 0),
    orthonormalBasis2: () => vec4(T.orthonormalBasis(unit(v)).element(2), 0),
    checker: () => vec4(T.checker(vec2(p.mul(3), q.mul(3))), 0, 0, 0),
    bitcast: () => bits(T.bitcast(xb, 'uint')),
    floatBitsToInt: () => bitsI(T.floatBitsToInt(xs)),
    floatBitsToUint: () => bits2(T.floatBitsToUint(vec2(xb, xs))),
    intBitsToFloat: () => bits(T.floatBitsToUint(T.intBitsToFloat(i.mul(1000003)))),
    uintBitsToFloat: () => bits(T.floatBitsToUint(T.uintBitsToFloat(idx.mul(747796405).add(12345)))),
    countLeadingZeros: () => vec4(float(T.countLeadingZeros(idx.mul(747796405).add(1))), float(T.countLeadingZeros(idx)), 0, 0),
    countOneBits: () => vec4(float(T.countOneBits(idx.mul(747796405).add(1))), 0, 0, 0),
    countTrailingZeros: () => vec4(float(T.countTrailingZeros(idx.mul(747796405).add(1))), float(T.countTrailingZeros(idx)), 0, 0),
    packHalf2x16: () => bits(T.packHalf2x16(vec2(xb, xs))),
    packSnorm2x16: () => bits(T.packSnorm2x16(vec2(xs, xc))),
    packUnorm2x16: () => bits(T.packUnorm2x16(vec2(xu, xy))),
    packSnorm4x8: () => bits(T.packSnorm4x8(vec4(xs, xc, xc.negate(), xy.mul(2).sub(1)))),
    packUnorm4x8: () => bits(T.packUnorm4x8(vec4(xu, xy, xv, xw))),
    unpackHalf2x16: () => {
      const u = idx.bitAnd(63).mul(65537).add(939538432)
      return vec4(T.unpackHalf2x16(u), 0, 0)
    },
    unpackSnorm2x16: () => {
      const u = idx.mul(747796405).add(12345)
      return vec4(T.unpackSnorm2x16(u), 0, 0)
    },
    unpackUnorm2x16: () => {
      const u = idx.mul(747796405).add(12345)
      return vec4(T.unpackUnorm2x16(u), 0, 0)
    },
    unpackSnorm4x8: () => {
      const u = idx.mul(747796405).add(12345)
      return vec4(T.unpackSnorm4x8(u))
    },
    unpackUnorm4x8: () => {
      const u = idx.mul(747796405).add(12345)
      return vec4(T.unpackUnorm4x8(u))
    },
    dot4I8Packed: () => vec4(float(T.dot4I8Packed(idx.mul(747796405).add(12345), idx.mul(2654435761).add(99))), 0, 0, 0),
    dot4U8Packed: () => vec4(float(T.dot4U8Packed(idx.mul(747796405).add(12345), idx.mul(2654435761).add(99))), 0, 0, 0),
    pack4xI8: () => bits(T.pack4xI8(ivec4(i, i.add(1), i.sub(2), i.mul(3)))),
    pack4xI8Clamp: () => bits(T.pack4xI8Clamp(ivec4(i.mul(40), i.sub(10), i.add(20), i.mul(7)))),
    pack4xU8: () => bits(T.pack4xU8(uvec4(idx, idx.add(1), idx.mul(3), idx.add(200)))),
    pack4xU8Clamp: () => bits(T.pack4xU8Clamp(uvec4(idx.mul(10), idx.add(1), idx.mul(3), idx.add(200)))),
    unpack4xI8: () => vec4(T.unpack4xI8(idx.mul(747796405).add(12345))),
    unpack4xU8: () => vec4(T.unpack4xU8(idx.mul(747796405).add(12345))),
  }
  const render = {}
  return { compute: calc, render }
}
