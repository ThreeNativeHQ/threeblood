// The rows of cases.blood in r188 TSL. Both files have the same names, order and code.
export function cases(T, data) {
  const { three: THREE } = data
  const {
    Fn, If, Switch, storage, vec2, vec3, vec4, uvec4, mat4, float, int, uint, assign, Var, Const, floor,
    instanceIndex, localId, globalId, workgroupId, numWorkgroups, subgroupSize,
    invocationLocalIndex, invocationSubgroupIndex, subgroupIndex,
    instancedArray, workgroupArray, computeKernel,
    oscSine, oscTriangle, oscSawtooth, oscSquare,
    packNormalToRGB, unpackRGBToNormal, packNormalToOctahedral, unpackOctahedralToNormal, unpackNormal, colorToDirection, directionToColor,
    remap, remapClamp, rotate, rotateUV, spherizeUV, equirectUV, equirectDirection, spritesheetUV,
    getDistanceAttenuation,
    roughness, metalness, clearcoat, clearcoatRoughness, sheenRoughness, iridescence, iridescenceIOR, iridescenceThickness,
    alphaT, anisotropy, specularF90, shininess, dashSize, gapSize, pointWidth, ior, transmission, thickness, attenuationDistance,
    dispersion, retroreflectivity, ambientOcclusion, diffuseRoughness, diffuseColor, diffuseContribution, emissive, sheen,
    anisotropyT, anisotropyB, specularColor, specularColorBlended, attenuationColor,
    getScreenPosition, getScreenPositionFromClip, getScreenPositionAndDepth, getViewPosition,
    interleavedGradientNoise, isBackgroundDepth, isDepthInFront, safeHalfFloat, vogelDiskSample,
    atomicAdd, atomicSub, atomicFunc, atomicMax, atomicMin, atomicAnd, atomicOr, atomicXor, atomicExchange, atomicStore, atomicLoad,
    workgroupBarrier, storageBarrier, textureBarrier,
    subgroupAdd, subgroupInclusiveAdd, subgroupExclusiveAdd, subgroupMul, subgroupInclusiveMul, subgroupExclusiveMul,
    subgroupMin, subgroupMax, subgroupAnd, subgroupOr, subgroupXor, subgroupBallot, subgroupAll, subgroupAny, subgroupElect,
    subgroupBroadcastFirst, subgroupBroadcast, subgroupShuffle, subgroupShuffleXor, subgroupShuffleUp, subgroupShuffleDown,
    quadBroadcast, quadSwapX, quadSwapY, quadSwapDiagonal,
  } = T

  // The inputs of a value row: a number and a direction from the invocation index.
  const seed = () => float(instanceIndex).mul(0.137).add(0.31)
  const direction = () => vec3(seed().sin(), seed().mul(1.3).cos(), seed().mul(0.7))
  const point = () => vec2(seed().mul(0.21).sub(0.3), seed().mul(0.13).sub(0.1))
  const grid = out => Fn(() => {
    const w = workgroupId
    const at = w.x.add(w.y.mul(4)).add(w.z.mul(8)).mul(4).add(invocationLocalIndex)
    out.element(at).assign(vec4(vec3(w), float(numWorkgroups.x)))
  })()
  const projection = () => mat4(1.3, 0, 0, 0, 0, 1.7, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.2, 0)
  const inverse = () => mat4(0.7, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, -5, 0, 0, -1, 5)

  const rows = {
    rawWGSL: () => {
      const bias = T.code("const bias188 = 0.125;", [], "wgsl")
      const helper = T.wgsl("fn adjust188(x: f32) -> f32 { return x + bias188; }", [bias])
      const f = T.wgslFn("fn pair188(x: f32, y: f32) -> vec2<f32> { return vec2f(adjust188(x), x - y); }", [helper])
      const y = T.expression("0.75", "float")
      return vec4(f(seed(), y), f({ y: seed(), x: y }))
    },
    oscillators: () => {
      const f = seed()
      return vec4(oscSine(f), oscTriangle(f), oscSawtooth(f), oscSquare(f))
    },
    packRGB: () => {
      const v = direction().normalize()
      return vec4(packNormalToRGB(v).add(unpackRGBToNormal(v)), directionToColor(v).x).add(vec4(colorToDirection(packNormalToRGB(v)), 0))
    },
    packNormals: () => {
      const v = direction().normalize()
      const e = packNormalToOctahedral(v)
      const u = unpackNormal(v.xy)
      return vec4(e, u.z, u.x)
    },
    unpackOctahedral: () => vec4(unpackOctahedralToNormal(packNormalToOctahedral(direction().normalize())), 1),
    remap: () => {
      const f = seed()
      return vec4(remap(f, 0, 10), remap(f, 0, 10, 5, 7), remap(f, 0, 10, 0, 1, true), remapClamp(f, 0, 10))
    },
    rotation: () => vec3(seed(), seed().mul(0.5), seed().mul(-0.3)),
    rotate: () => vec4(rotate(direction(), rows.rotation()), 1),
    rotateOrders: () => {
      const v = direction()
      const r = rows.rotation()
      return vec4(rotate(v, r, 'XZY').x, rotate(v, r, 'YXZ').x, rotate(v, r, 'ZXY').x, rotate(v, r, 'ZYX').x)
    },
    uvUtils: () => vec4(rotateUV(point(), seed()), spherizeUV(point(), 0.5)),
    equirect: () => vec4(equirectUV(direction()), equirectDirection(point()).xy),
    spriteSheet: () => {
      const at = point()
      const count = vec2(4, 3)
      return vec4(spritesheetUV(count, at, floor(seed())), spritesheetUV(count, at))
    },
    screen: () => {
      const p = direction()
      return vec4(getScreenPosition(p, projection()), getScreenPositionFromClip(vec4(p, 1)))
    },
    screenDepth: () => {
      const p = direction()
      return vec4(getScreenPositionAndDepth(p, projection()), getViewPosition(point(), seed(), inverse()).x)
    },
    depthUtils: () => {
      const f = seed()
      return vec4(interleavedGradientNoise(point()), isBackgroundDepth(f), isDepthInFront(f, 0.5), 0)
    },
    halfFloat: () => {
      const f = seed()
      return safeHalfFloat(vec4(f.mul(30000).sub(70000), f, f.mul(-3), 0.5))
    },
    vogel: () => {
      const f = seed()
      return vec4(vogelDiskSample(int(f), int(17), f), 0, 0.5)
    },
    // If, ElseIf, Else and Switch, Case, Default of r188 StackNode.js. r188 keeps one condition per stack, so each
    // is in its own Fn.
    controlFlow: () => {
      const f = seed()
      const a = Fn(() => {
        const r = float(0).toVar()
        If(f.lessThan(7), () => { r.assign(1) }).ElseIf(f.lessThan(14), () => { r.assign(2) }).Else(() => { r.assign(3) })
        return r
      })()
      const b = Fn(() => {
        const r = float(0).toVar()
        Switch(uint(f).mod(3)).Case(0, () => { r.assign(4) }).Case(1, () => { r.assign(5) }).Default(() => { r.assign(6) })
        return r
      })()
      return vec4(a, b, f.mod(7), 1)
    },
    // Two storage buffers whose first use is the one created second.
    storageOrder: () => {
      const out = instancedArray(64, 'vec4'), input = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const t = input.element(uint(63).sub(i)).add(1).toVar()
        out.element(i).assign(t.mul(2))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }, { node: input, type: 'vec4' }], compute }
    },
    // A storage buffer that the shader only reads, and a writable one.
    storageReadOnly: () => {
      const out = instancedArray(64, 'vec4'), input = instancedArray(64, 'vec4').toReadOnly()
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(input.element(i).mul(0.5))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }, { node: input, type: 'vec4' }], compute }
    },
    // toAtomic() changes the buffer itself: the alias made before it is atomic too.
    storageWrappers: () => {
      const out = instancedArray(64, 'uint'), counter = instancedArray(64, 'uint')
      const c1 = counter.toAtomic()
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(atomicAdd(c1.element(i), 1))
        atomicAdd(counter.element(i), 2)
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'uint' }, { node: counter, type: 'uint' }], compute }
    },
    // 65 invocations over 64 wide workgroups: a variable of the prelude initialized from an atomic must not run in
    // the padded invocation, so the counter counts 65.
    storagePadded: () => {
      const counter = instancedArray(1, 'uint').toAtomic(), out = instancedArray(65, 'uint')
      const first = atomicAdd(counter.element(0), 1).toVar()
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(i.add(first.mul(0)))
      })().compute(65, [64])
      return { buffers: [{ node: counter, type: 'uint' }, { node: out, type: 'uint' }], compute }
    },
    // Two buffers that the host binds by handle; the one with the larger handle is used first.
    handlesOrder: () => {
      const out = storage(new THREE.StorageBufferAttribute(new Float32Array(256), 4), 'vec4')
      const input = storage(new THREE.StorageBufferAttribute(new Float32Array(256), 4), 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const t = input.element(uint(63).sub(i)).add(1).toVar()
        out.element(i).assign(t.mul(2))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }, { node: input, type: 'vec4' }], handles: { 2147483664: 0, 2147483665: 1 }, compute }
    },
    // rotate() of a vec2 position by a number: the position may come from a swizzle, so only the builder
    // knows it is a vec2.
    rotate2D: () => {
      const t = float(instanceIndex)
      const x = t.mul(0.031).add(-0.4)
      const y = t.mul(-0.017).add(0.6)
      const z = t.mul(0.023).add(0.2)
      const a = rotate(vec3(x, y, z).xy, t.mul(0.11).add(-0.5))
      const b = rotate(vec2(x.mul(-0.7), y), t.mul(0.07).add(0.8), 'ZYX')
      return vec4(a, b)
    },
    // The compute builtins in a value and not in a kernel.
    valueBuiltins: () => vec4(float(localId.x), float(workgroupId.x), float(invocationLocalIndex), float(globalId.x)),
    // A subgroup call in a value: no early return may go in front of it.
    valueSubgroup: () => {
      const f = float(instanceIndex)
      return vec4(subgroupAdd(f), subgroupMin(f), subgroupMax(f), f)
    },
    // r188 LightUtils.getDistanceAttenuation with the three float nodes.
    attenuation: () => {
      const d = seed().mul(3)
      return vec4(getDistanceAttenuation({ lightDistance: d, cutoffDistance: seed().mul(5), decayExponent: 2 }), getDistanceAttenuation({ lightDistance: d, cutoffDistance: 0, decayExponent: d.mod(3).add(1) }), 0, 0)
    },
    // The material property nodes of r188 PropertyNode.js. In a compute shader nothing writes them.
    propertiesFloat: () => vec4(roughness, metalness, clearcoat, clearcoatRoughness)
      .add(vec4(sheenRoughness, iridescence, iridescenceIOR, iridescenceThickness))
      .add(vec4(alphaT, anisotropy, specularF90, shininess))
      .add(vec4(dashSize, gapSize, pointWidth, ior))
      .add(vec4(transmission, thickness, attenuationDistance, dispersion))
      .add(vec4(retroreflectivity, ambientOcclusion, diffuseRoughness, 0)),
    propertiesColor: () => diffuseColor.add(vec4(diffuseContribution, 1)).add(vec4(emissive, 1))
      .add(vec4(sheen, 1)).add(vec4(anisotropyT, 1)).add(vec4(anisotropyB, 1))
      .add(vec4(specularColor, 1)).add(vec4(specularColorBlended, 1)).add(vec4(attenuationColor, 1)),
    coreVars: () => Fn(() => {
      const a = Var(seed())
      a.assign(a.mul(2).add(1))
      const b = Const(seed())
      return vec4(a, b, a.add(b), 1)
    })(),

    // A storage buffer step: every particle moves by its velocity, then gravity changes the velocity.
    particleStep: () => {
      const positions = instancedArray(64, 'vec4')
      const velocities = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const p = positions.element(i)
        const v = velocities.element(i)
        p.assign(p.add(v))
        v.assign(v.add(vec4(0, -0.01, 0, 0)))
      })().compute(64, [64])
      return { buffers: [{ node: positions, type: 'vec4' }, { node: velocities, type: 'vec4' }], compute }
    },
    // Every invocation counts one.
    atomicCounter: () => {
      const counter = instancedArray(1, 'uint').toAtomic()
      const compute = Fn(() => { atomicAdd(counter.element(0), 1) })().compute(64, [64])
      return { buffers: [{ node: counter, type: 'uint' }], compute }
    },
    cellStruct: () => {
      const layout = T.struct({ mass: { type: 'int', atomic: true }, x: { type: 'int', atomic: true } })
      const cells = instancedArray(64, layout), out = T.attributeArray(64)
      const compute = Fn(() => {
        const cell = cells.element(instanceIndex)
        atomicAdd(cell.get('mass'), int(3))
        out.element(instanceIndex).assign(float(atomicLoad(cell.get('mass'))))
      })().compute(64)
      return { buffers: [{ node: cells, type: 'struct' }, { node: out, type: 'float' }], compute }
    },
    drawStruct: () => {
      const layout = T.struct({ vertices: 'uint', instances: { type: 'uint', atomic: true } })
      const draw = T.storageStruct(new THREE.IndirectStorageBufferAttribute(2, 1), layout)
      const compute = Fn(() => {
        draw.get('vertices').assign(uint(3))
        atomicAdd(draw.get('instances'), uint(1))
      })().compute(1)
      return { buffers: [{ node: draw, type: 'uint' }], compute }
    },
    storageWrite: () => {
      const out = T.attributeArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const f = float(i).mul(0.25)
        out.element(i).assign(vec4(float(i), f, f.mul(2), 1))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }], compute }
    },
    dispatchGroups: () => {
      const out = instancedArray(64, 'vec4')
      return { buffers: [{ node: out, type: 'vec4' }], compute: grid(out).compute([4, 2, 2], [4]) }
    },
    dispatchIndirect: () => {
      const out = instancedArray(64, 'vec4')
      const indirect = new THREE.IndirectStorageBufferAttribute(new Uint32Array([3, 2, 1]), 1)
      // r188 makes the GPU buffer of an indirect attribute when a shader or a draw first uses it.
      const prepare = Fn(() => { storage(indirect, 'uint', 3).element(0).assign(3) })().compute(1)
      return { buffers: [{ node: out, type: 'vec4' }], compute: grid(out).compute(indirect, [4]), indirect: [3, 2, 1], prepare }
    },
    storageMatrix: () => {
      const world = instancedArray(64, 'mat4'), out = instancedArray(64, 'mat4')
      const compute = Fn(() => {
        const i = instanceIndex
        const f = float(i).mul(0.25)
        world.element(i).assign(mat4(vec4(f, 1, 0, 0), vec4(0, f, 2, 0), vec4(0, 0, 1, 3), vec4(f, 5, 0, 1)))
        out.element(i).assign(world.element(i).mul(world.element(i)))
        out.element(i).element(uint(3)).assign(world.element(i).mul(vec4(1, f, 2, 1)))
      })().compute(64, [64])
      return { buffers: [{ node: world, type: 'mat4' }, { node: out, type: 'mat4' }], compute }
    },
    storageRead: () => {
      const out = instancedArray(64, 'vec4')
      const input = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(input.element(uint(63).sub(i)).mul(2).add(1))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }, { node: input, type: 'vec4' }], compute }
    },
    // Every invocation works on its own elements.
    atomicOps: () => {
      const out = instancedArray(64, 'uint')
      const a = instancedArray(64, 'uint').toAtomic()
      const b = instancedArray(64, 'uint').toAtomic()
      const c = instancedArray(64, 'uint').toAtomic()
      const d = instancedArray(64, 'uint').toAtomic()
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(atomicAdd(a.element(i), 3))
        atomicSub(a.element(i), 1)
        atomicMax(b.element(i), 50)
        atomicMin(b.element(i), 20)
        out.element(i).addAssign(atomicAnd(c.element(i), 15))
        atomicOr(c.element(i), 48)
        atomicFunc('atomicXor', c.element(i), 17)
        atomicExchange(d.element(i), 7)
        atomicStore(d.element(i), 9)
        out.element(i).addAssign(atomicLoad(d.element(i)))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'uint' }, { node: a, type: 'uint' }, { node: b, type: 'uint' }, { node: c, type: 'uint' }, { node: d, type: 'uint' }], compute }
    },
    workgroupBarrier: () => {
      const out = instancedArray(64, 'uint')
      const shared = workgroupArray('uint', 64)
      const compute = Fn(() => {
        const i = instanceIndex
        const local = localId.x
        shared.element(local).assign(i)
        workgroupBarrier()
        out.element(i).assign(shared.element(uint(63).sub(local)))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'uint' }], compute }
    },
    barriers: () => {
      const out = instancedArray(64, 'uint')
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(i)
        storageBarrier()
        textureBarrier()
        workgroupBarrier()
        out.element(i).addAssign(1)
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'uint' }], compute }
    },
    builtins: () => {
      const out = instancedArray(32, 'uvec4')
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(uvec4(globalId.x, localId.x, workgroupId.x, numWorkgroups.x))
      })().compute(32, [8])
      return { buffers: [{ node: out, type: 'uvec4' }], compute }
    },
    indexBuiltins: () => {
      const out = instancedArray(64, 'uvec4')
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(uvec4(invocationLocalIndex, subgroupSize, invocationSubgroupIndex, subgroupIndex))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'uvec4' }], compute }
    },
    subgroupInput: () => float(instanceIndex).mul(0.137).add(0.31),
    subgroupUint: () => uint(instanceIndex).add(7),
    subgroupArith: () => {
      const out = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const f = rows.subgroupInput()
        out.element(i).assign(vec4(subgroupAdd(f), subgroupInclusiveAdd(f), subgroupExclusiveAdd(f), subgroupMul(f)))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }], compute }
    },
    subgroupMore: () => {
      const out = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const f = rows.subgroupInput()
        out.element(i).assign(vec4(subgroupInclusiveMul(f), subgroupExclusiveMul(f), subgroupMin(f), subgroupMax(f)))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }], compute }
    },
    subgroupBit: () => {
      const out = instancedArray(64, 'uvec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const u = rows.subgroupUint()
        out.element(i).assign(uvec4(subgroupAnd(u), subgroupOr(u), subgroupXor(u), u))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'uvec4' }], compute }
    },
    subgroupBallot: () => {
      const out = instancedArray(64, 'uvec4')
      const compute = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(subgroupBallot(rows.subgroupUint().greaterThan(20)))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'uvec4' }], compute }
    },
    subgroupBool: () => {
      const out = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const f = rows.subgroupInput()
        out.element(i).assign(vec4(subgroupAll(f.greaterThan(0.2)), subgroupAny(f.greaterThan(6)), subgroupElect(), 0))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }], compute }
    },
    subgroupShuffle: () => {
      const out = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const f = rows.subgroupInput()
        out.element(i).assign(vec4(subgroupBroadcastFirst(f), subgroupBroadcast(f, 1), subgroupShuffle(f, 3), subgroupShuffleXor(f, uint(1))))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }], compute }
    },
    subgroupShuffle2: () => {
      const out = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const f = rows.subgroupInput()
        out.element(i).assign(vec4(subgroupShuffleUp(f, uint(1)), subgroupShuffleDown(f, uint(1)), quadBroadcast(f, 1), quadSwapX(f)))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }], compute }
    },
    subgroupQuad: () => {
      const out = instancedArray(64, 'vec4')
      const compute = Fn(() => {
        const i = instanceIndex
        const f = rows.subgroupInput()
        out.element(i).assign(vec4(quadSwapY(f), quadSwapDiagonal(f), f, 0))
      })().compute(64, [64])
      return { buffers: [{ node: out, type: 'vec4' }], compute }
    },
    computeKernel: () => {
      const out = instancedArray(32, 'vec4')
      const kernel = Fn(() => {
        const i = instanceIndex
        out.element(i).assign(vec4(float(i), 1, 2, 3))
      })().computeKernel([32])
      kernel.count = 32
      return { buffers: [{ node: out, type: 'vec4' }], compute: kernel }
    },
  }
  return rows
}
