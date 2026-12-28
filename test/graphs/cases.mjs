// The graphs of cases.blood in r188 TSL. Both files have the same names, order and code.
// member names: api/r188/checked/005.txt
export function cases(T, data) {
  const { Fn, If, Switch, Loop, Break, Continue, Return, Discard, select, uniform, uniformArray, attribute, varying, texture, color,
    bool, int, uint, float, vec2, vec3, vec4, ivec2, ivec3, ivec4, uvec2, uvec3, uvec4, bvec2, bvec3, bvec4, mat2, mat3, mat4, array, struct,
    add, sub, mul, div, mod, dot, cross, normalize, mix, sin, cos, abs, max, min, pow, sqrt, clamp, uv, positionLocal, positionGeometry,
    positionWorld, positionView, normalLocal, normalGeometry, normalView, normalWorld, modelWorldMatrix, modelViewMatrix,
    cameraProjectionMatrix, cameraViewMatrix, cameraPosition, instanceIndex, vertexIndex, time, output, nodeObject, property } = T
  const { Vector2, Vector3, Vector4, Color, Matrix2, Matrix3, Matrix4 } = data.three
  const f = float(instanceIndex).mul(0.37).sub(9.1)
  const i = int(instanceIndex).sub(20)
  const v = vec3(f, f.mul(1.7).sin(), f.cos().add(0.25))
  const w = vec3(f.mul(0.5).cos(), 0.75, f)

  const compute = {
    operators: () => vec4(add(f, 1.5), sub(2, f), mul(f, v).y, div(f, 3)).add(vec4(f.add(v).z, f.sub(1), v.mul(w).x, w.div(v).y)),
    // More than two operands work from left to right.
    operands: () => vec4(sub(f, 1, 2.5, v.y), div(f, 2, 3, w.y), add(f, v.x, 3), mul(f, 2, 0.5, w.x)).add(vec4(max(f, 0, i, v.z), min(f, 3, i), f.sub(1, 2, 3), f.div(2, w.y, 5)))
      .add(vec4(f.add(1, 2, 3, 4, 5, 6, 7), f.mul(v.y, 2, 3), f.max(1, 2).min(v.x, 7), f.greaterThan(-6).and(i.lessThan(20), i.notEqual(3)).or(i.equal(3), i.equal(30)))),
    remainder: () => vec4(mod(f, 2.5), f.mod(3), float(mod(i, 7)), float(uint(instanceIndex).mod(5))),
    integers: () => vec4(i.add(3).mul(2), i.div(3), uint(instanceIndex).mul(2).add(1), i.mul(0.5)),
    // r188 gives an implicit number the type of its partner when the number fits.
    promotion: () => vec4(i.add(2.75), uint(instanceIndex).add(-1), float(i).add(i), i.sub(uint(3))),
    bits: () => vec4(i.bitAnd(6), i.bitOr(9), i.bitXor(5), i.bitNot()).add(vec4(i.shiftLeft(2), uint(instanceIndex).shiftRight(1), 0, 0)),
    comparisons: () => vec4(f.lessThan(0), i.equal(4), f.greaterThanEqual(w.x), i.notEqual(3).and(f.greaterThan(-5))),
    logic: () => vec4(f.lessThan(0).or(i.lessThanEqual(9)), f.lessThan(0).xor(i.lessThan(30)), f.lessThan(0).not(), 1),
    math: () => vec4(abs(f), sin(f), cos(f), sqrt(abs(f))).add(vec4(max(f, 0.5), min(f, v.y), pow(abs(f), 1.5), clamp(f, -3, 2))),
    vectors: () => vec4(normalize(v), dot(v, w)).add(vec4(cross(v, w), clamp(f))),
    mixing: () => vec4(mix(v, w, 0.3), mix(f, 2, sin(f))).add(vec4(sin(f).mix(v, w), 0)),
    selects: () => vec4(select(f.lessThan(0), v, w), select(i.greaterThan(5), 1, f)).add(vec4(f.greaterThan(1).select(2, 3), 0, 0, 0)),
    vec2s: () => vec4(vec2(f, 2), vec2(f)).add(vec4(vec2(v), vec2(1, i))),
    vec3s: () => vec4(vec3(f), 1).add(vec4(vec3(vec2(f, 1), 2), vec3(v).x)).add(vec4(vec3(w.xy, f), 0)),
    vec4s: () => vec4(v, 1).add(vec4(f)).add(vec4(vec2(f, 1), w.yz)).add(vec4(1, 2, 3, 4)),
    ints: () => vec4(ivec2(f, 3), ivec2(i)).add(vec4(ivec3(v), int(f))).add(vec4(ivec4(i, 1, 2, 3))).add(vec4(ivec4(v, 1))),
    uints: () => vec4(uvec2(instanceIndex, 3), uvec2(7)).add(vec4(uvec3(abs(v)), uint(abs(f)))).add(vec4(uvec4(instanceIndex, 1, 2, 3))),
    bools: () => vec4(bvec2(f.lessThan(0), true), bvec2(i)).add(vec4(bvec3(true, false, i.equal(2)), bool(i))).add(vec4(bvec4(i))),
    conversions: () => vec4(v.toFloat(), i.toFloat(), f.toInt(), float(true)).add(f.toVec4()).add(vec4(v.toVec2(), v.toIVec2())),
    colors: () => vec4(color(0xff8040), 1).add(vec4(color(0.1, 0.2, 0.3).mul(f), color(new Color(0.5, 0.25, 1)).g)),
    objects: () => vec4(nodeObject(1.5), nodeObject(f), 0, 0).add(vec4(nodeObject(new Vector3(1, 2, 3)), 0)),
    constants: () => vec4(new Vector3(1, 2, 3), 0.1).add(vec4(vec3(1e-7, 1e21, -0), 3)).add(vec4(new Vector2(4, 5), 0, 0)),
    mat2s: () => vec4(mat2(1, 2, 3, 4).mul(v.xy), mat2(f, 2, 3, w.x).mul(v.yz)),
    mat3s: () => vec4(mat3(1, 2, 3, 4, 5, 6, 7, 8, 9).mul(v), f).add(vec4(mat3(v, w, v.zxy).mul(w), 1)),
    mat4s: () => mat4(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16).mul(vec4(v, 1)).add(mat4(vec4(v, 1), vec4(w, 0), vec4(f), vec4(1, 2, 3, 4)).mul(v)),
    matrices: () => {
      const m = mat3(v, w, v.zxy)
      return vec4(v.mul(m), m.mul(m).element(1).y).add(vec4(m.mul(2).element(2), mat3(mat4(vec4(v, 1), vec4(w, 0), vec4(f), vec4(1))).element(0).x))
    },
    swizzles: () => vec4(v.zyx, w.r).add(v.xxyy).add(w.bgra.rrgb).add(vec4(v.yz, f.xx)).add(v.xyzx),
    elements: () => vec4(v.element(1), v.element(uint(instanceIndex).mod(3)), vec4(v, w.x).element(i.abs().mod(4)), 0),
    uniforms: () => vec4(uniform(1.25).mul(f), uniform(new Vector3(1, 2, 3)).mul(v)).add(vec4(uniform(new Vector2(3, 4)), uniform(7, 'int'), uniform(9, 'uint')))
      .add(vec4(uniform(new Color(0.1, 0.2, 0.3)), uniform(2).add(uniform(true, 'bool')))),
    // A number outside of the type wraps, as in a typed array.
    uniformWraps: () => vec4(uniform(-1, 'uint').mod(1000), uniform(3000000000, 'int').div(1000), uniform(-7.5, 'int'), uniform(2.5, 'uint')).add(f),
    uniformMatrix: () => uniform(new Matrix4().set(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16)).mul(vec4(v, 1)),
    uniformArrays: () => vec4(uniformArray([1, 2, 3, 4], 'float').element(uint(instanceIndex).mod(4)), uniformArray([new Vector3(1, 2, 3), new Vector3(4, 5, 6)], 'vec3').element(uint(instanceIndex).mod(2))),
    arrays: () => {
      const list = array([f, float(2), v.x.mul(3)])
      return vec4(list.element(uint(instanceIndex).mod(3)), array([v, w]).element(1))
    },
    writtenArray: () => Fn(() => {
      const list = array([f, float(2), v.x.mul(3)]).toVar()
      list.element(1).assign(f.mul(5))
      list.element(uint(instanceIndex).mod(3)).addAssign(1)
      return vec4(list.element(0), list.element(1), list.element(2), 0)
    })(),
    structs: () => {
      const Light = struct({ direction: 'vec3', power: 'float' }, 'Light')
      const a = Light(v, f)
      return vec4(a.get('direction').mul(2), a.get('power'))
    },
    properties: () => Fn(() => {
      const p = property('vec3', 'both')
      p.assign(v.add(1))
      return vec4(property('vec3', 'both'), 1)
    })(),
    variables: () => Fn(() => {
      const a = v.toVar()
      const before = a.x.add(1)
      a.assign(a.mul(2))
      const after = a.x.add(1).toVar()
      a.y.assign(5)
      a.xz.assign(vec2(f, 1))
      a.x.addAssign(3)
      a.element(2).assign(9)
      return vec4(a, after.sub(f))
    })(),
    // An expression becomes a variable when code writes to it.
    assignments: () => Fn(() => {
      const a = vec3(1, 2, 3)
      const b = f.mul(2)
      If(f.lessThan(0), () => { a.assign(w); b.subAssign(1) })
      a.mulAssign(2)
      a.divAssign(4)
      return vec4(a, b)
    })(),
    branches: () => Fn(() => {
      const r = vec4(0).toVar()
      If(i.lessThan(-10), () => { r.x.assign(1) }).ElseIf(i.lessThan(0), () => { r.y.assign(f) }).ElseIf(i.lessThan(10), () => {
        If(i.equal(3), () => { r.z.assign(8) }).Else(() => { r.z.assign(4) })
      }).Else(() => { r.assign(vec4(9)) })
      return r
    })(),
    // A value that two branches use, and a value after them.
    scopes: () => Fn(() => {
      const r = float(0).toVar()
      const k = f.mul(3).sin()
      If(f.lessThan(0), () => { r.assign(k) }).Else(() => { r.assign(k.add(1)) })
      return vec4(r, k, r.add(k), 1)
    })(),
    // One expression node before and after a change of its variable.
    reused: () => Fn(() => {
      const r = f.toVar()
      const e = r.mul(2).add(1)
      const first = e.toVar()
      r.assign(7)
      return vec4(first, e, r.mul(2), r.x)
    })(),
    // An expression runs where the code first reads it.
    late: () => Fn(() => {
      const r = f.toVar()
      const e = r.mul(2).add(1)
      r.assign(7)
      return vec4(e, r, 0, 0)
    })(),
    repeated: () => Fn(() => {
      const r = f.toVar()
      const e = r.mul(2).add(1)
      const k = w.mul(f)
      Loop(3, () => { r.assign(e); r.addAssign(k.y) })
      return vec4(r, e, k.x, 0)
    })(),
    // Only the selected branch runs.
    lazySelect: () => Fn(() => {
      const count = float(0).toVar()
      const bump = Fn(() => { count.addAssign(1); return count.mul(2) })
      const r = select(f.lessThan(0), bump(), f).toVar()
      const half = select(i.greaterThan(9), bump()).toVar()
      return vec4(r, count, half, count)
    })(),
    // test/unit/src/nodes/tsl/TSLCore.tests.js: equal constants stay independent.
    independent: () => Fn(() => {
      const a = int(1), b = int(1), c = nodeObject(1).toVar()
      a.addAssign(4)
      c.addAssign(2)
      return vec4(a, b, c, nodeObject(1))
    })(),
    members: () => Fn(() => {
      const Light = struct({ direction: 'vec3', power: 'float' })
      const a = Light(v, f).toVar()
      a.get('power').assign(3)
      a.get('direction').y.assign(f)
      return vec4(a.get('direction'), a.get('power').add(Light(w).get('power')))
    })(),
    // r188 has no mat2 uniform, so the reference has a constant.
    uniformShapes: () => vec4(uniform(new Matrix3().set(1, 2, 3, 4, 5, 6, 7, 8, 9)).mul(v), 1).add(uniform(new Vector4(1, 2, 3, 4)))
      .add(vec4(mat2(1, 2, 3, 4).mul(v.xy), uniform(5), uniform(new Vector2(6, 7)).y)),
    arrayShapes: () => {
      const k = uint(instanceIndex).mod(2)
      return vec4(uniformArray([new Vector2(1, 2), new Vector2(3, 4)], 'vec2').element(k), uniformArray([5, 6], 'int').element(k), uniformArray([7, 8], 'uint').element(k))
        .add(uniformArray([new Vector4(1, 2, 3, 4), new Vector4(5, 6, 7, 8)], 'vec4').element(k)).add(vec4(uniformArray([new Color(1, 2, 3), new Color(4, 5, 6)], 'color').element(k), 0))
        .add(uniformArray([new Matrix4().makeScale(1, 2, 3), new Matrix4().makeTranslation(4, 5, 6)], 'mat4').element(k).mul(vec4(v, 1)))
    },
    alignedArray: () => vec4(uniform(3), uniformArray([new Matrix2().set(1, 2, 3, 4), new Matrix2().set(5, 6, 7, 8)], 'mat2').element(uint(instanceIndex).mod(2)).mul(v.xy), 1),
    changedArray: () => {
      const list = [new Vector3(1, 2, 3), new Vector3(4, 5, 6)], node = uniformArray(list, 'vec3')
      list[1] = new Vector3(7, 8, 9)
      return vec4(node.element(uint(instanceIndex).mod(2)), 1)
    },
    widths: () => vec4(v.xy.add(w), f.max(v).x).add(vec4(v.clamp(f, 3), v.min(0.5).y)).add(vec4(mix(v, w, v), dot(v.xy, w.xy))).add(vec4(max(f, v), 0)),
    integerMath: () => vec4(abs(i), min(i, 4), max(i, uint(3)), clamp(i, -2, 5)).add(vec4(sin(i), sqrt(abs(i)), pow(abs(i), 2), i.mod(-7))).add(vec4(ivec3(v).mul(2), i.div(-3))),
    vectorConditions: () => vec4(select(v.lessThan(w), v, w), bool(v.lessThan(2))).add(vec4(v.equal(w), v.greaterThan(0).x)).add(vec4(select(f.lessThan(0), vec3(1), 2), 0)),
    placeholder: () => Fn(() => {
      const p = property('float', 'kept', float(4))
      return vec4(p.add(f), p, 0, 0)
    })(),
    // A loop in a function in a branch of a loop. Every r188 loop variable is `i`, so an argument that reads the outer one needs
    // a name in r188. Blood gives each loop its own variable.
    deep: () => {
      const sum = Fn(([x]) => {
        const r = float(0).toVar()
        Loop(3, ({ i }) => { If(i.equal(1), () => { Continue() }); r.addAssign(x.mul(i)) })
        return r
      })
      return Fn(() => {
        const r = float(0).toVar()
        Loop({ start: 0, end: 4, name: 'k' }, ({ k }) => { If(k.greaterThan(1), () => { r.addAssign(sum(f.add(k))) }).Else(() => { r.subAssign(sum(1)) }) })
        return vec4(r, sum(r), 0, 0)
      })()
    },
    switches: () => Fn(() => {
      const r = float(0).toVar()
      Switch(uint(instanceIndex).mod(4)).Case(0, () => { r.assign(5) }).Case(1, () => { r.assign(f) }).Default(() => { r.assign(-1) })
      return vec4(r)
    })(),
    loops: () => Fn(() => {
      const r = vec4(0).toVar()
      Loop(5, ({ i }) => { r.x.addAssign(float(i).mul(f)) })
      Loop(int(instanceIndex).mod(6), ({ i }) => { r.y.addAssign(i) })
      Loop({ start: 1, end: 10, type: 'float', condition: '<=', update: 1.5 }, ({ i }) => { r.z.addAssign(i) })
      Loop({ start: 7, end: 2 }, ({ i }) => { r.w.addAssign(i) })
      return r
    })(),
    // A count always goes up from 0. The value of a uniform can change later, so it does not set the direction.
    loopCounts: () => Fn(() => {
      const r = vec4(f, 0, 0, 0).toVar()
      const count = uniform(-2, 'int'), start = uniform(6, 'int')
      Loop(-3, () => { r.x.addAssign(100) })
      Loop(int(-3), () => { r.x.addAssign(1000) })
      Loop(count, ({ i }) => { r.y.addAssign(i.add(1)) })
      Loop({ start: 0, end: count }, ({ i }) => { r.z.addAssign(i.add(1)) })
      Loop({ start, end: 2 }, () => { r.w.addAssign(1) })
      count.value = 3
      start.value = -1
      return r
    })(),
    loopRanges: () => Fn(() => {
      const r = vec4(f, 0, 0, 0).toVar()
      Loop({ start: 5 }, ({ i }) => { r.x.addAssign(i.add(1)) })
      Loop({ end: 4 }, ({ i }) => { r.y.addAssign(i.add(1)) })
      Loop({ start: 7, end: 2, type: 'uint' }, () => { r.z.addAssign(1) })
      Loop({ start: 3, end: 1, type: 'float' }, ({ i }) => { r.z.addAssign(i.mul(10)) })
      Loop({ start: 3, end: 0, condition: '!=' }, ({ i }) => { r.w.addAssign(i) })
      Loop({ start: 6, end: 2, condition: '>' }, ({ i }) => { r.w.addAssign(i.mul(10)) })
      return r
    })(),
    nestedLoops: () => Fn(() => {
      const r = float(0).toVar()
      Loop(3, 4, ({ i, j }) => { r.addAssign(float(i.mul(j)).add(f)) })
      return vec4(r)
    })(),
    whileLoop: () => Fn(() => {
      const r = float(instanceIndex).toVar()
      const n = float(0).toVar()
      Loop(r.greaterThan(1), () => { r.divAssign(2); n.addAssign(1) })
      return vec4(r, n, 0, 0)
    })(),
    endless: () => Fn(() => {
      const r = float(instanceIndex).toVar()
      Loop(() => { r.addAssign(3); If(r.greaterThan(40), () => { Break() }) })
      return vec4(r)
    })(),
    breaks: () => Fn(() => {
      const r = float(0).toVar()
      Loop(uint(20), ({ i }) => {
        If(i.equal(4), () => { Continue() })
        If(i.greaterThan(int(instanceIndex).mod(11)), () => { Break() })
        r.addAssign(i)
      })
      return vec4(r)
    })(),
    returns: () => Fn(() => {
      If(uint(instanceIndex).mod(3).equal(1), () => { Return() })
      return vec4(v, 1)
    })(),
    functions: () => {
      const wave = Fn(([x, k]) => {
        const y = x.mul(k).toVar()
        If(y.lessThan(0), () => { y.assign(y.mul(-0.5)) })
        return y.sin()
      })
      return vec4(wave(f, 2), wave(v.x, w.x), wave(wave(f, 1), 3), wave(f, 2).add(1))
    },
    // A parameter that the function writes to.
    parameters: () => {
      const grow = Fn(([x]) => { const y = x.toVar(); y.mulAssign(2); return y })
      return Fn(() => {
        const a = f.toVar()
        const b = grow(a)
        a.addAssign(1)
        return vec4(a, b, grow(a), 0)
      })()
    },
    layouts: () => {
      const bent = Fn(([p, k]) => {
        const r = p.mul(k).toVar()
        Loop(3, () => { r.assign(r.add(r.yzx.mul(0.25))) })
        return r
      }, { name: 'bent', type: 'vec3', inputs: [{ name: 'p', type: 'vec3' }, { name: 'k', type: 'float' }] })
      return vec4(bent(v, 0.5), bent(w, f).x)
    },
    clock: () => vec4(time.mul(f), time, 0, 0),
    textures: () => vec4(texture(data.texture, v.xy, 0).rgb, texture(data.texture, vec2(0.3, f), 0).a)
  }

  // Fragment colors of one mesh. `position` moves the vertices, `vertex` gives the clip position.
  const render = {
    geometry: () => ({ fragment: vec4(positionGeometry, attribute('weight', 'float')) }),
    normals: () => ({ fragment: vec4(normalGeometry, 1).add(vec4(normalLocal.mul(2), 0)) }),
    positions: () => ({ fragment: vec4(positionLocal, 1).add(vec4(positionWorld, 0)).add(vec4(positionView, 0)) }),
    directions: () => ({ fragment: vec4(normalView, 1).add(vec4(normalWorld, 0)) }),
    coordinates: () => ({ fragment: vec4(uv(), uv(1)) }),
    moved: () => ({ position: positionLocal.add(normalLocal.mul(sin(positionGeometry.x.mul(3)).mul(0.2))), fragment: vec4(positionLocal, 1).add(vec4(positionWorld, 0)) }),
    varyings: () => ({ fragment: vec4(varying(positionGeometry.mul(2).sin()), attribute('weight', 'float').mul(3).toVarying()) }),
    // Lines, not faces, would show the index of a vertex, so the test sends it as a float.
    indices: () => ({ fragment: vec4(varying(float(vertexIndex)), varying(float(vertexIndex).mul(positionGeometry.x)), 0, 1) }),
    clip: () => ({ vertex: vec4(positionGeometry.xy.mul(0.5), 0.5, 1), fragment: vec4(uv(), 0, 1) }),
    camera: () => ({ vertex: cameraProjectionMatrix.mul(cameraViewMatrix).mul(modelWorldMatrix).mul(vec4(positionLocal, 1)),
      fragment: vec4(cameraPosition, 1).add(vec4(modelViewMatrix.mul(vec4(positionLocal, 1)).xyz, 0)) }),
    sampled: () => ({ fragment: texture(data.texture, uv().mul(3)).mul(vec4(1, 2, 3, 1)) }),
    defaultCoordinates: () => ({ fragment: texture(data.texture).add(texture(data.texture, uv().yx, null, 0)) }),
    displaced: () => ({ position: positionLocal.add(vec3(0, 0, texture(data.texture, uv(), 0).r)), fragment: vec4(positionWorld, 1) }),
    discarded: () => ({ fragment: Fn(() => { Discard(uv().x.greaterThan(0.5)); If(uv().y.lessThan(0.3), () => { Discard() }); return vec4(uv(), 1, 1) })() }),
    outputs: () => ({ fragment: Fn(() => { output.assign(vec4(uv(), 2, 1)); return output.mul(2) })() }),
    missing: () => ({ fragment: vec4(attribute('absent', 'vec3'), 1).add(vec4(0, attribute('weight', 'float'), 0, 0)) }),
    // Both stages read one variable.
    shared: () => { const s = attribute('weight', 'float').mul(2).toVar(); return { position: positionLocal.mul(s.mul(0.1).add(1)), fragment: vec4(s, s.sin(), 0, 1) } },
    integerVarying: () => ({ fragment: vec4(varying(int(vertexIndex).div(100)), varying(uvec2(vertexIndex, 7).div(100)), 1) }),
    writtenVarying: () => {
      const t = varying(vec2(0))
      return { position: Fn(() => { t.assign(uv().mul(2)); return positionLocal })(), fragment: vec4(t, 0, 1) }
    },
    // Two nodes with one name are one varying.
    namedVarying: () => ({
      position: Fn(() => { varying(vec2(0), 'vShared').assign(uv().mul(2)); return positionLocal })(),
      fragment: vec4(varying(vec2(0), 'vShared'), varying(uv().x, 'vOther'), 1)
    }),
    namedInitials: () => ({
      position: positionLocal.add(vec3(varying(uv().x, 'vFirst').mul(0.1), 0, 0)),
      fragment: vec4(varying(uv().y.mul(2), 'vFirst'), varying(uv().y, 'vSecond'), varying(uv().x, 'vSecond'), 1)
    }),
    discardedBranch: () => {
      const hide = Fn(() => { Discard(); return vec4(0) })
      return { fragment: select(uv().x.greaterThan(0.5), hide(), vec4(uv(), 1, 1)) }
    },
    attributeWidths: () => ({ fragment: vec4(attribute('uv', 'vec4').xyz, 1).add(vec4(attribute('position', 'vec2'), attribute('weight', 'vec3').yz)) }),
    // As skinning does it.
    writtenLocals: () => ({
      position: Fn(() => { normalLocal.assign(normalLocal.yzx); positionLocal.addAssign(vec3(0.1, 0, 0)); return positionLocal })(),
      fragment: vec4(normalView, 1).add(vec4(positionWorld, 0))
    }),
    bothStages: () => {
      const bend = Fn(([p]) => sin(p.mul(2)), { name: 'bend', type: 'vec3', inputs: [{ name: 'p', type: 'vec3' }] })
      return { position: positionLocal.add(bend(positionGeometry).mul(0.1)), fragment: vec4(bend(positionLocal), 1) }
    },
    // The shader that r188 itself makes for this material.
    standard: () => ({ material: new data.three.MeshStandardNodeMaterial({ color: new Color(0.8, 0.3, 0.1), roughness: 0.35, metalness: 0.4, emissive: new Color(0.02, 0.01, 0.05) }) })
  }
  return { compute, render }
}
