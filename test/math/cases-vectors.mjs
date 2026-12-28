import { makeRows } from './rows.mjs'

export default function (THREE, add) {
  const rows = makeRows()
  const run = (label, exp, op, fn, outLen = 16) => {
    for (const row of rows) {
      const i = [op, ...row.v]
      add(`${label}/${row.name}`, exp, i, fn(i), outLen)
    }
  }

  // ---------- Vector2 ----------
  const v2 = i => new THREE.Vector2(i[1], i[2])
  const w2 = i => new THREE.Vector2(i[3], i[4])
  const m3 = i => new THREE.Matrix3().set(i[3], i[4], i[5], i[6], i[7], i[8], i[9], i[10], i[11])

  run('Vector2.new', 'vec2', 0, i => [i[1], i[2], i[1], i[2], 1], 5)
  run('Vector2.set', 'vec2', 1, i => [i[1], i[2]], 2)
  run('Vector2.setScalar', 'vec2', 2, i => { const v = v2(i); v.setScalar(i[3]); return v.toArray() }, 2)
  run('Vector2.setX', 'vec2', 3, i => { const v = v2(i); v.setX(i[3]); return v.toArray() }, 2)
  run('Vector2.setY', 'vec2', 4, i => { const v = v2(i); v.setY(i[3]); return v.toArray() }, 2)
  run('Vector2.setComponent', 'vec2', 5, i => { const v = v2(i); v.setComponent(1, i[3]); return v.toArray() }, 2)
  run('Vector2.getComponent', 'vec2', 6, i => [v2(i).getComponent(1)], 1)
  run('Vector2.add', 'vec2', 7, i => { const v = v2(i); v.add(w2(i)); return v.toArray() }, 2)
  run('Vector2.addScalar', 'vec2', 8, i => { const v = v2(i); v.addScalar(i[3]); return v.toArray() }, 2)
  run('Vector2.addScaledVector', 'vec2', 9, i => { const v = v2(i); v.addScaledVector(w2(i), i[5]); return v.toArray() }, 2)
  run('Vector2.addVectors', 'vec2', 10, i => new THREE.Vector2().addVectors(v2(i), w2(i)).toArray(), 2)
  run('Vector2.sub', 'vec2', 11, i => { const v = v2(i); v.sub(w2(i)); return v.toArray() }, 2)
  run('Vector2.subScalar', 'vec2', 12, i => { const v = v2(i); v.subScalar(i[3]); return v.toArray() }, 2)
  run('Vector2.subVectors', 'vec2', 13, i => new THREE.Vector2().subVectors(v2(i), w2(i)).toArray(), 2)
  run('Vector2.multiply', 'vec2', 14, i => { const v = v2(i); v.multiply(w2(i)); return v.toArray() }, 2)
  run('Vector2.multiplyScalar', 'vec2', 15, i => { const v = v2(i); v.multiplyScalar(i[3]); return v.toArray() }, 2)
  run('Vector2.divide', 'vec2', 16, i => { const v = v2(i); v.divide(w2(i)); return v.toArray() }, 2)
  run('Vector2.divideScalar', 'vec2', 17, i => { const v = v2(i); v.divideScalar(i[3]); return v.toArray() }, 2)
  run('Vector2.applyMatrix3', 'vec2', 18, i => { const v = v2(i); v.applyMatrix3(m3(i)); return v.toArray() }, 2)
  run('Vector2.min', 'vec2', 19, i => { const v = v2(i); v.min(w2(i)); return v.toArray() }, 2)
  run('Vector2.max', 'vec2', 20, i => { const v = v2(i); v.max(w2(i)); return v.toArray() }, 2)
  run('Vector2.clamp', 'vec2', 21, i => { const v = v2(i); v.clamp(w2(i), new THREE.Vector2(i[5], i[6])); return v.toArray() }, 2)
  run('Vector2.clampScalar', 'vec2', 22, i => { const v = v2(i); v.clampScalar(i[3], i[4]); return v.toArray() }, 2)
  run('Vector2.clampLength', 'vec2', 23, i => { const v = v2(i); v.clampLength(i[3], i[4]); return v.toArray() }, 2)
  run('Vector2.floor', 'vec2', 24, i => { const v = v2(i); v.floor(); return v.toArray() }, 2)
  run('Vector2.ceil', 'vec2', 25, i => { const v = v2(i); v.ceil(); return v.toArray() }, 2)
  run('Vector2.round', 'vec2', 26, i => { const v = v2(i); v.round(); return v.toArray() }, 2)
  run('Vector2.roundToZero', 'vec2', 27, i => { const v = v2(i); v.roundToZero(); return v.toArray() }, 2)
  run('Vector2.negate', 'vec2', 28, i => { const v = v2(i); v.negate(); return v.toArray() }, 2)
  run('Vector2.dot', 'vec2', 29, i => [v2(i).dot(w2(i))], 1)
  run('Vector2.cross', 'vec2', 30, i => [v2(i).cross(w2(i))], 1)
  run('Vector2.lengthSq', 'vec2', 31, i => [v2(i).lengthSq()], 1)
  run('Vector2.length', 'vec2', 32, i => [v2(i).length()], 1)
  run('Vector2.manhattanLength', 'vec2', 33, i => [v2(i).manhattanLength()], 1)
  run('Vector2.normalize', 'vec2', 34, i => { const v = v2(i); v.normalize(); return v.toArray() }, 2)
  run('Vector2.angle', 'vec2', 35, i => [v2(i).angle()], 1)
  run('Vector2.angleTo', 'vec2', 36, i => [v2(i).angleTo(w2(i))], 1)
  run('Vector2.distanceTo', 'vec2', 37, i => [v2(i).distanceTo(w2(i))], 1)
  run('Vector2.distanceToSquared', 'vec2', 38, i => [v2(i).distanceToSquared(w2(i))], 1)
  run('Vector2.manhattanDistanceTo', 'vec2', 39, i => [v2(i).manhattanDistanceTo(w2(i))], 1)
  run('Vector2.setLength', 'vec2', 40, i => { const v = v2(i); v.setLength(i[3]); return v.toArray() }, 2)
  run('Vector2.lerp', 'vec2', 41, i => { const v = v2(i); v.lerp(w2(i), i[5]); return v.toArray() }, 2)
  run('Vector2.lerpVectors', 'vec2', 42, i => new THREE.Vector2().lerpVectors(v2(i), w2(i), i[5]).toArray(), 2)
  run('Vector2.equals', 'vec2', 43, i => [v2(i).equals(w2(i)) ? 1 : 0], 1)
  run('Vector2.fromArray', 'vec2', 44, i => [i[3], i[4]], 2)
  run('Vector2.toArray', 'vec2', 45, i => [7, i[1], i[2], 6], 4)
  run('Vector2.fromBufferAttribute', 'vec2', 46, i => [i[5], i[6]], 2)
  run('Vector2.rotateAround', 'vec2', 47, i => { const v = v2(i); v.rotateAround(new THREE.Vector2(i[3], i[4]), i[5]); return v.toArray() }, 2)
  for (const row of rows) {
    add(`Vector2.random/${row.name}`, 'vec2', [48, ...row.v], out => {
      for (const x of [out[0], out[1]]) {
        if (!(x >= 0 && x < 1)) throw new Error('Vector2.random out of [0,1): ' + x)
      }
      const r = new THREE.Vector2().random()
      if (!(r.x >= 0 && r.x < 1 && r.y >= 0 && r.y < 1)) throw new Error('r188 random out of range')
    }, 2)
  }

  // ---------- Vector3 ----------
  const v3 = i => new THREE.Vector3(i[1], i[2], i[3])
  const w3 = i => new THREE.Vector3(i[4], i[5], i[6])
  const m3b = i => new THREE.Matrix3().set(i[7], i[8], i[9], i[10], i[11], i[12], i[13], i[14], i[15])
  const m4 = i => new THREE.Matrix4().set(
    i[7], i[8], i[9], i[10], i[11], i[12], i[13], i[14],
    i[15], i[16], i[17], i[18], i[19], i[20], i[21], i[22]
  )

  run('Vector3.new', 'vec3', 0, i => [i[1], i[2], i[3], 1], 4)
  run('Vector3.set', 'vec3', 1, i => {
    const v = new THREE.Vector3()
    v.set(i[1], i[2], i[3])
    const w = new THREE.Vector3(0, 0, i[3])
    w.set(i[1], i[2])
    const u = new THREE.Vector3(0, 0, i[3])
    u.set(i[1], i[2], NaN)
    return [...v.toArray(), ...w.toArray(), ...u.toArray()]
  }, 9)
  run('Vector3.setScalar', 'vec3', 2, i => [i[4], i[4], i[4]], 3)
  run('Vector3.setXYZ', 'vec3', 3, i => [i[4], i[5], i[6]], 3)
  run('Vector3.setComponent', 'vec3', 4, i => { const v = v3(i); v.setComponent(1, i[4]); return [...v.toArray(), v3(i).getComponent(2)] }, 4)
  run('Vector3.add', 'vec3', 5, i => { const v = v3(i); v.add(w3(i)); return v.toArray() }, 3)
  run('Vector3.addScalar', 'vec3', 6, i => { const v = v3(i); v.addScalar(i[4]); return v.toArray() }, 3)
  run('Vector3.addScaledVector', 'vec3', 7, i => { const v = v3(i); v.addScaledVector(w3(i), i[4]); return v.toArray() }, 3)
  run('Vector3.addVectors', 'vec3', 8, i => new THREE.Vector3().addVectors(v3(i), w3(i)).toArray(), 3)
  run('Vector3.sub', 'vec3', 9, i => { const v = v3(i); v.sub(w3(i)); return v.toArray() }, 3)
  run('Vector3.subScalar', 'vec3', 10, i => { const v = v3(i); v.subScalar(i[4]); return v.toArray() }, 3)
  run('Vector3.subVectors', 'vec3', 11, i => new THREE.Vector3().subVectors(v3(i), w3(i)).toArray(), 3)
  run('Vector3.multiply', 'vec3', 12, i => { const v = v3(i); v.multiply(w3(i)); return v.toArray() }, 3)
  run('Vector3.multiplyVectors', 'vec3', 13, i => new THREE.Vector3().multiplyVectors(v3(i), w3(i)).toArray(), 3)
  run('Vector3.multiplyScalar', 'vec3', 14, i => { const v = v3(i); v.multiplyScalar(i[4]); return v.toArray() }, 3)
  run('Vector3.divide', 'vec3', 15, i => { const v = v3(i); v.divide(w3(i)); return v.toArray() }, 3)
  run('Vector3.divideScalar', 'vec3', 16, i => { const v = v3(i); v.divideScalar(i[4]); return v.toArray() }, 3)
  run('Vector3.crossVectors', 'vec3', 17, i => new THREE.Vector3().crossVectors(v3(i), w3(i)).toArray(), 3)
  run('Vector3.cross', 'vec3', 18, i => { const v = v3(i); v.cross(w3(i)); return v.toArray() }, 3)
  run('Vector3.dot', 'vec3', 19, i => [v3(i).dot(w3(i))], 1)
  run('Vector3.angleTo', 'vec3', 20, i => [v3(i).angleTo(w3(i))], 1)
  run('Vector3.distanceTo', 'vec3', 21, i => [v3(i).distanceTo(w3(i))], 1)
  run('Vector3.distanceToSquared', 'vec3', 22, i => [v3(i).distanceToSquared(w3(i))], 1)
  run('Vector3.manhattanDistanceTo', 'vec3', 23, i => [v3(i).manhattanDistanceTo(w3(i))], 1)
  run('Vector3.manhattanLength', 'vec3', 24, i => [v3(i).manhattanLength()], 1)
  run('Vector3.length', 'vec3', 25, i => [v3(i).length(), v3(i).lengthSq()], 2)
  run('Vector3.normalize', 'vec3', 26, i => { const v = v3(i); v.normalize(); return v.toArray() }, 3)
  run('Vector3.setLength', 'vec3', 27, i => { const v = v3(i); v.setLength(i[4]); return v.toArray() }, 3)
  run('Vector3.lerp', 'vec3', 28, i => { const v = v3(i); v.lerp(w3(i), i[4]); return v.toArray() }, 3)
  run('Vector3.lerpVectors', 'vec3', 29, i => new THREE.Vector3().lerpVectors(v3(i), w3(i), i[4]).toArray(), 3)
  run('Vector3.minmax', 'vec3', 30, i => [...new THREE.Vector3().copy(v3(i)).min(w3(i)).toArray(), ...new THREE.Vector3().copy(v3(i)).max(w3(i)).toArray()], 6)
  run('Vector3.clamp', 'vec3', 31, i => { const v = v3(i); v.clamp(w3(i), new THREE.Vector3(i[7], i[8], i[9])); return v.toArray() }, 3)
  run('Vector3.clampScalarLength', 'vec3', 32, i => { const v = v3(i); v.clampScalar(i[4], i[5]); const w = v3(i); w.clampLength(i[4], i[5]); return [...v.toArray(), ...w.toArray()] }, 6)
  run('Vector3.floorceil', 'vec3', 33, i => { const v = v3(i); v.floor(); const w = v3(i); w.ceil(); return [...v.toArray(), ...w.toArray()] }, 6)
  run('Vector3.roundtrunc', 'vec3', 34, i => { const v = v3(i); v.round(); const w = v3(i); w.roundToZero(); return [...v.toArray(), ...w.toArray()] }, 6)
  run('Vector3.negate', 'vec3', 35, i => { const v = v3(i); v.negate(); return v.toArray() }, 3)
  run('Vector3.equals', 'vec3', 36, i => [v3(i).equals(w3(i)) ? 1 : 0], 1)
  run('Vector3.applyMatrix3', 'vec3', 37, i => {
    const m = m3b(i)
    return [...new THREE.Vector3().copy(v3(i)).applyMatrix3(m).toArray(), ...new THREE.Vector3().copy(v3(i)).applyNormalMatrix(m).toArray()]
  }, 6)
  run('Vector3.matrix4', 'vec3', 38, i => {
    const m = m4(i)
    const x = new THREE.Vector3().copy(v3(i)).applyMatrix4(m)
    const t = new THREE.Vector3().copy(v3(i)).transformDirection(m)
    const p = new THREE.Vector3().setFromMatrixPosition(m)
    const c = new THREE.Vector3().setFromMatrixColumn(m, 1)
    const s = new THREE.Vector3().setFromMatrixScale(m)
    const c3 = new THREE.Vector3().setFromMatrix3Column(m3b(i), 2)
    return [...x.toArray(), ...t.toArray(), ...p.toArray(), ...c.toArray(), ...s.toArray(), ...c3.toArray()]
  }, 18)
  run('Vector3.axisQuatEuler', 'vec3', 39, i => {
    const axis = new THREE.Vector3(i[4], i[5], i[6])
    const q = new THREE.Quaternion(i[7], i[8], i[9], i[10])
    const e = new THREE.Euler(i[7], i[8], i[9])
    return [
      ...new THREE.Vector3().copy(v3(i)).applyAxisAngle(axis, i[7]).toArray(),
      ...new THREE.Vector3().copy(v3(i)).applyQuaternion(q).toArray(),
      ...new THREE.Vector3().copy(v3(i)).applyEuler(e).toArray()
    ]
  }, 9)
  run('Vector3.projection', 'vec3', 40, i => [
    ...new THREE.Vector3().copy(v3(i)).projectOnVector(w3(i)).toArray(),
    ...new THREE.Vector3().copy(v3(i)).projectOnPlane(w3(i)).toArray(),
    ...new THREE.Vector3().copy(v3(i)).reflect(w3(i)).toArray()
  ], 9)
  run('Vector3.projectCamera', 'vec3', 41, i => {
    const m = m4(i)
    const cam = { matrixWorld: m, matrixWorldInverse: m.clone().invert(), projectionMatrix: new THREE.Matrix4(), projectionMatrixInverse: new THREE.Matrix4() }
    const p = new THREE.Vector3().copy(v3(i)).project(cam)
    const u = new THREE.Vector3().copy(v3(i)).unproject(cam)
    return [...p.toArray(), ...u.toArray()]
  }, 6)
  run('Vector3.sphericalCylindrical', 'vec3', 42, i => [
    ...new THREE.Vector3().setFromSphericalCoords(i[4], i[5], i[6]).toArray(),
    ...new THREE.Vector3().setFromSpherical(new THREE.Spherical(i[4], i[5], i[6])).toArray(),
    ...new THREE.Vector3().setFromCylindrical(new THREE.Cylindrical(i[4], i[5], i[6])).toArray(),
    ...new THREE.Vector3().setFromCylindricalCoords(i[4], i[5], i[6]).toArray()
  ], 12)
  run('Vector3.fromColorEuler', 'vec3', 43, i => [
    ...new THREE.Vector3().setFromColor(new THREE.Color().setRGB(i[4], i[5], i[6])).toArray(),
    ...new THREE.Vector3().setFromEuler(new THREE.Euler(i[4], i[5], i[6])).toArray()
  ], 6)
  run('Vector3.arrayAttr', 'vec3', 44, i => {
    const arr = [9, i[4], i[5], i[6], 8]
    const w = new THREE.Vector3().fromArray(arr, 1)
    const dst = [7, 0, 0, 0, 6]
    w.toArray(dst, 1)
    return [i[5], i[6], i[7], ...w.toArray(), ...dst]
  }, 11)
  for (const row of rows) {
    add(`Vector3.random/${row.name}`, 'vec3', [45, ...row.v], out => {
      for (const x of out.slice(0, 3)) if (!(x >= 0 && x < 1)) throw new Error('Vector3.random out of [0,1): ' + x)
      const len = Math.hypot(out[3], out[4], out[5])
      if (!(Math.abs(len - 1) < 1e-10)) throw new Error('Vector3.randomDirection not unit: ' + len)
      const r = new THREE.Vector3().random()
      const d = new THREE.Vector3().randomDirection()
      if (!(r.x >= 0 && r.x < 1 && Math.abs(d.length() - 1) < 1e-10)) throw new Error('r188 random invalid')
    }, 6)
  }

  // ---------- Vector4 ----------
  const v4 = i => new THREE.Vector4(i[1], i[2], i[3], i[4])
  const w4 = i => new THREE.Vector4(i[5], i[6], i[7], i[8])
  const m4b = i => new THREE.Matrix4().set(
    i[9], i[10], i[11], i[12], i[13], i[14], i[15], i[16],
    i[17], i[18], i[19], i[20], i[21], i[22], i[23], i[24]
  )

  run('Vector4.new', 'vec4', 0, i => [i[1], i[2], i[3], i[4], i[3], i[4], 1], 7)
  run('Vector4.set', 'vec4', 1, i => [i[1], i[2], i[3], i[4]], 4)
  run('Vector4.setScalar', 'vec4', 2, i => [i[5], i[5], i[5], i[5]], 4)
  run('Vector4.setXYZW', 'vec4', 3, i => [i[5], i[6], i[7], i[8]], 4)
  run('Vector4.setComponent', 'vec4', 4, i => { const v = v4(i); v.setComponent(2, i[5]); return [...v.toArray(), v4(i).getComponent(3)] }, 5)
  run('Vector4.add', 'vec4', 5, i => { const v = v4(i); v.add(w4(i)); return v.toArray() }, 4)
  run('Vector4.addScalar', 'vec4', 6, i => { const v = v4(i); v.addScalar(i[5]); return v.toArray() }, 4)
  run('Vector4.addScaledVector', 'vec4', 7, i => { const v = v4(i); v.addScaledVector(w4(i), i[5]); return v.toArray() }, 4)
  run('Vector4.addVectors', 'vec4', 8, i => new THREE.Vector4().addVectors(v4(i), w4(i)).toArray(), 4)
  run('Vector4.sub', 'vec4', 9, i => { const v = v4(i); v.sub(w4(i)); return v.toArray() }, 4)
  run('Vector4.subScalar', 'vec4', 10, i => { const v = v4(i); v.subScalar(i[5]); return v.toArray() }, 4)
  run('Vector4.subVectors', 'vec4', 11, i => new THREE.Vector4().subVectors(v4(i), w4(i)).toArray(), 4)
  run('Vector4.multiply', 'vec4', 12, i => { const v = v4(i); v.multiply(w4(i)); return v.toArray() }, 4)
  run('Vector4.multiplyScalar', 'vec4', 13, i => { const v = v4(i); v.multiplyScalar(i[5]); return v.toArray() }, 4)
  run('Vector4.divide', 'vec4', 14, i => { const v = v4(i); v.divide(w4(i)); return v.toArray() }, 4)
  run('Vector4.divideScalar', 'vec4', 15, i => { const v = v4(i); v.divideScalar(i[5]); return v.toArray() }, 4)
  run('Vector4.dot', 'vec4', 16, i => [v4(i).dot(w4(i))], 1)
  run('Vector4.lengths', 'vec4', 17, i => [v4(i).length(), v4(i).lengthSq(), v4(i).manhattanLength()], 3)
  run('Vector4.normalize', 'vec4', 18, i => { const v = v4(i); v.normalize(); return v.toArray() }, 4)
  run('Vector4.setLength', 'vec4', 19, i => { const v = v4(i); v.setLength(i[5]); return v.toArray() }, 4)
  run('Vector4.lerp', 'vec4', 20, i => { const v = v4(i); v.lerp(w4(i), i[5]); return v.toArray() }, 4)
  run('Vector4.lerpVectors', 'vec4', 21, i => new THREE.Vector4().lerpVectors(v4(i), w4(i), i[5]).toArray(), 4)
  run('Vector4.minmaxequals', 'vec4', 22, i => [...new THREE.Vector4().copy(v4(i)).min(w4(i)).toArray(), ...new THREE.Vector4().copy(v4(i)).max(w4(i)).toArray(), v4(i).equals(w4(i)) ? 1 : 0], 9)
  run('Vector4.clamps', 'vec4', 23, i => [
    ...new THREE.Vector4().copy(v4(i)).clamp(w4(i), new THREE.Vector4(i[5], i[6], i[7], i[8])).toArray(),
    ...new THREE.Vector4().copy(v4(i)).clampScalar(i[5], i[6]).toArray(),
    ...new THREE.Vector4().copy(v4(i)).clampLength(i[5], i[6]).toArray()
  ], 12)
  run('Vector4.roundings', 'vec4', 24, i => {
    const f = new THREE.Vector4().copy(v4(i)).floor()
    const c = new THREE.Vector4().copy(v4(i)).ceil()
    const r = new THREE.Vector4().copy(v4(i)).round()
    const t = new THREE.Vector4().copy(v4(i)).roundToZero()
    return [...f.toArray(), ...c.toArray(), ...r.toArray(), ...t.toArray()]
  }, 16)
  run('Vector4.negate', 'vec4', 25, i => { const v = v4(i); v.negate(); return v.toArray() }, 4)
  run('Vector4.matrix4', 'vec4', 26, i => {
    const m = m4b(i)
    return [
      ...new THREE.Vector4().copy(v4(i)).applyMatrix4(m).toArray(),
      ...new THREE.Vector4().setFromMatrixPosition(m).toArray()
    ]
  }, 8)
  run('Vector4.axisAngle', 'vec4', 27, i => {
    const q = new THREE.Quaternion(i[5], i[6], i[7], i[8])
    const m = m4b(i)
    return [
      ...new THREE.Vector4().setAxisAngleFromQuaternion(q).toArray(),
      ...new THREE.Vector4().setAxisAngleFromRotationMatrix(m).toArray()
    ]
  }, 8)
  run('Vector4.arrayAttr', 'vec4', 28, i => {
    const arr = [9, i[5], i[6], i[7], i[8], 8]
    const w = new THREE.Vector4().fromArray(arr, 1)
    const dst = [7, 0, 0, 0, 0, 6]
    w.toArray(dst, 1)
    return [i[5], i[6], i[7], i[8], ...w.toArray(), ...dst]
  }, 14)
  for (const row of rows) {
    add(`Vector4.random/${row.name}`, 'vec4', [29, ...row.v], out => {
      for (const x of out.slice(0, 4)) if (!(x >= 0 && x < 1)) throw new Error('Vector4.random out of [0,1): ' + x)
      const r = new THREE.Vector4().random()
      if (!(r.x >= 0 && r.x < 1 && r.y >= 0 && r.y < 1 && r.z >= 0 && r.z < 1 && r.w >= 0 && r.w < 1)) throw new Error('r188 Vector4.random invalid')
    }, 4)
  }

  // BufferAttribute mock for fromBufferAttribute ops (keeps catch typo tests honest).
  void makeRows
}
