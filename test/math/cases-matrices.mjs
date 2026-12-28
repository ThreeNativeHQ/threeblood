import { makeRows } from './rows.mjs'

export default function (THREE, add) {
  const rows = makeRows()
  const run = (label, exp, op, fn, outLen = 80) => {
    for (const row of rows) {
      const i = [op, ...row.v]
      add(`${label}/${row.name}`, exp, i, fn(i), outLen)
    }
  }
  const el = m => Array.from(m.elements)
  const rngRows = [...rows.filter(r => r.name !== 'edge'), { name: 'edge', v: rows.find(r => r.name === 'edge').v }]

  // ---------- Matrix2 ----------
  const m2 = i => new THREE.Matrix2().set(i[1], i[2], i[3], i[4])
  run('Matrix2.new', 'mat2', 0, i => [...el(new THREE.Matrix2(i[1], i[2], i[3], i[4])), 1], 5)
  run('Matrix2.set', 'mat2', 1, i => el(m2(i)), 4)
  run('Matrix2.identity', 'mat2', 2, i => el(m2(i).identity()), 4)
  run('Matrix2.fromArray', 'mat2', 3, i => el(new THREE.Matrix2().fromArray([9, i[1], i[2], i[3], i[4], 8], 1)), 4)

  // ---------- Matrix3 ----------
  const a3 = i => new THREE.Matrix3().set(i[1], i[2], i[3], i[4], i[5], i[6], i[7], i[8], i[9])
  const b3 = i => new THREE.Matrix3().set(i[10], i[11], i[12], i[13], i[14], i[15], i[16], i[17], i[18])
  const m4 = (i, at) => new THREE.Matrix4().set(
    i[at], i[at + 1], i[at + 2], i[at + 3], i[at + 4], i[at + 5], i[at + 6], i[at + 7],
    i[at + 8], i[at + 9], i[at + 10], i[at + 11], i[at + 12], i[at + 13], i[at + 14], i[at + 15]
  )
  const a4 = i => m4(i, 1)
  const b4 = i => m4(i, 17)

  run('Matrix3.new', 'mat3', 0, i => [...el(a3(i)), 1], 10)
  run('Matrix3.set', 'mat3', 1, i => el(a3(i)), 9)
  run('Matrix3.identity', 'mat3', 2, i => el(a3(i).identity()), 9)
  run('Matrix3.multiplyFamilies', 'mat3', 3, i => {
    const m = a3(i).clone().multiply(b3(i))
    const n = new THREE.Matrix3().multiplyMatrices(a3(i), b3(i))
    const p = a3(i).clone().premultiply(b3(i))
    return [...el(m), ...el(n), ...el(p)]
  }, 27)
  run('Matrix3.scalarDet', 'mat3', 4, i => [...el(a3(i).clone().multiplyScalar(i[19])), a3(i).determinant()], 10)
  run('Matrix3.invertTranspose', 'mat3', 5, i => [...el(a3(i).clone().invert()), ...el(a3(i).clone().transpose())], 18)
  run('Matrix3.fromMatrix4', 'mat3', 6, i => {
    const m = m4(i, 10)
    return [...el(new THREE.Matrix3().setFromMatrix4(m)), ...el(new THREE.Matrix3().getNormalMatrix(m))]
  }, 18)
  run('Matrix3.extractBasis', 'mat3', 7, i => {
    const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3()
    a3(i).extractBasis(x, y, z)
    return [...x.toArray(), ...y.toArray(), ...z.toArray()]
  }, 9)
  run('Matrix3.setUvTransform', 'mat3', 8, i => el(a3(i).clone().setUvTransform(i[19], i[20], i[21], i[22], i[23], i[24], i[25])), 9)
  run('Matrix3.scaleRotateTranslate', 'mat3', 9, i => [
    ...el(a3(i).clone().scale(i[19], i[20])),
    ...el(a3(i).clone().rotate(i[19])),
    ...el(a3(i).clone().translate(i[19], i[20]))
  ], 27)
  run('Matrix3.makers', 'mat3', 10, i => [
    ...el(new THREE.Matrix3().makeTranslation(i[19], i[20])),
    ...el(new THREE.Matrix3().makeRotation(i[19])),
    ...el(new THREE.Matrix3().makeScale(i[19], i[20]))
  ], 27)
  run('Matrix3.arrayEquals', 'mat3', 11, i => {
    const m = new THREE.Matrix3().fromArray([9, i[1], i[2], i[3], i[4], i[5], i[6], i[7], i[8], i[9], 8, 7], 1)
    const dst = [6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 4]
    m.toArray(dst, 1)
    const tr = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    m.transposeIntoArray(tr)
    return [a3(i).equals(b3(i)) ? 1 : 0, ...el(m), ...dst, ...tr]
  }, 31)

  // ---------- Matrix4 ----------
  run('Matrix4.new', 'mat4', 0, i => [...el(a4(i)), 1], 17)
  run('Matrix4.set', 'mat4', 1, i => el(a4(i)), 16)
  run('Matrix4.identityCopyPosition', 'mat4', 2, i => [...el(a4(i).clone().identity()), ...el(a4(i).clone().copyPosition(b4(i)))], 32)
  run('Matrix4.setFromMatrix3', 'mat4', 3, i => el(new THREE.Matrix4().setFromMatrix3(a3(i))), 16)
  run('Matrix4.multiplyFamilies', 'mat4', 4, i => [
    ...el(a4(i).clone().multiply(b4(i))),
    ...el(new THREE.Matrix4().multiplyMatrices(a4(i), b4(i))),
    ...el(a4(i).clone().premultiply(b4(i))),
    ...el(a4(i).clone().multiplyScalar(i[33]))
  ], 64)
  run('Matrix4.determinants', 'mat4', 5, i => [a4(i).determinant(), a4(i).determinantAffine(), a4(i).getMaxScaleOnAxis()], 3)
  run('Matrix4.invertTranspose', 'mat4', 6, i => [...el(a4(i).clone().invert()), ...el(a4(i).clone().transpose())], 32)
  run('Matrix4.basisRotation', 'mat4', 7, i => {
    const x = new THREE.Vector3(i[33], i[34], i[35])
    const y = new THREE.Vector3(i[36], i[37], i[38])
    const z = new THREE.Vector3(i[39], i[40], i[41])
    const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3()
    a4(i).clone().extractBasis(bx, by, bz)
    return [
      ...el(new THREE.Matrix4().makeBasis(x, y, z)),
      ...bx.toArray(), ...by.toArray(), ...bz.toArray(),
      ...el(new THREE.Matrix4().extractRotation(a4(i)))
    ]
  }, 41)
  run('Matrix4.rotations', 'mat4', 8, i => [
    ...el(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(i[33], i[34], i[35]), i[36])),
    ...el(new THREE.Matrix4().makeRotationX(i[36])),
    ...el(new THREE.Matrix4().makeRotationY(i[36])),
    ...el(new THREE.Matrix4().makeRotationZ(i[36]))
  ], 64)
  run('Matrix4.scaleShearTranslate', 'mat4', 9, i => [
    ...el(new THREE.Matrix4().makeScale(i[33], i[34], i[35])),
    ...el(new THREE.Matrix4().makeShear(i[33], i[34], i[35], i[36], i[37], i[38])),
    ...el(new THREE.Matrix4().makeTranslation(i[33], i[34], i[35])),
    ...el(new THREE.Matrix4().makeTranslation(new THREE.Vector3(i[33], i[34], i[35])))
  ], 64)
  run('Matrix4.positionScale', 'mat4', 10, i => [
    ...el(a4(i).clone().setPosition(i[33], i[34], i[35])),
    ...el(a4(i).clone().setPosition(new THREE.Vector3(i[33], i[34], i[35]))),
    ...el(a4(i).clone().scale(new THREE.Vector3(i[36], i[37], i[38])))
  ], 48)
  run('Matrix4.fromEulerQuaternion', 'mat4', 11, i => [
    ...el(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(i[33], i[34], i[35], 'XYZ'))),
    ...el(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(i[33], i[34], i[35], 'YXZ'))),
    ...el(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(i[36], i[37], i[38], i[39])))
  ], 48)
  run('Matrix4.lookAt', 'mat4', 12, i => el(new THREE.Matrix4().lookAt(
    new THREE.Vector3(i[33], i[34], i[35]),
    new THREE.Vector3(i[36], i[37], i[38]),
    new THREE.Vector3(i[39], i[40], i[41])
  )), 16)
  run('Matrix4.makePerspective', 'mat4', 13, i => [
    ...el(new THREE.Matrix4().makePerspective(i[33], i[34], i[35], i[36], i[37], i[38])),
    ...el(new THREE.Matrix4().makePerspective(i[33], i[34], i[35], i[36], i[37], i[38], THREE.WebGPUCoordinateSystem, true))
  ], 32)
  run('Matrix4.makeOrthographic', 'mat4', 14, i => [
    ...el(new THREE.Matrix4().makeOrthographic(i[33], i[34], i[35], i[36], i[37], i[38])),
    ...el(new THREE.Matrix4().makeOrthographic(i[33], i[34], i[35], i[36], i[37], i[38], THREE.WebGPUCoordinateSystem, true))
  ], 32)
  run('Matrix4.arrayEquals', 'mat4', 15, i => {
    const m = new THREE.Matrix4().fromArray([
      9, i[1], i[2], i[3], i[4], i[5], i[6], i[7], i[8],
      i[9], i[10], i[11], i[12], i[13], i[14], i[15], i[16], 8, 7
    ], 1)
    const dst = [6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5]
    m.toArray(dst, 1)
    return [a4(i).equals(b4(i)) ? 1 : 0, ...el(m), ...dst]
  }, 36)
  run('Matrix4.composeDecompose', 'mat4', 16, i => {
    const t = new THREE.Vector3(i[33], i[34], i[35])
    const r = new THREE.Quaternion(i[36], i[37], i[38], i[39])
    const sc = new THREE.Vector3(i[40], i[41], i[42])
    const m = new THREE.Matrix4().compose(t, r, sc)
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3()
    m.clone().decompose(p, q, s)
    return [...p.toArray(), q.x, q.y, q.z, q.w, ...s.toArray(), ...el(m)]
  }, 26)

  // ---------- Quaternion ----------
  const qa = i => new THREE.Quaternion(i[1], i[2], i[3], i[4])
  const qb = i => new THREE.Quaternion(i[5], i[6], i[7], i[8])
  run('Quaternion.new', 'quat', 0, i => [...qa(i).toArray(), 1], 5)
  run('Quaternion.setLength', 'quat', 1, i => {
    const q = new THREE.Quaternion().set(i[1], i[2], i[3], i[4])
    return [...q.toArray(), q.lengthSq(), q.length()]
  }, 6)
  run('Quaternion.setFromEuler', 'quat', 2, i => [
    ...new THREE.Quaternion().setFromEuler(new THREE.Euler(i[5], i[6], i[7], 'XYZ')).toArray(),
    ...new THREE.Quaternion().setFromEuler(new THREE.Euler(i[5], i[6], i[7], 'ZYX'), false).toArray()
  ], 8)
  run('Quaternion.setFromAxisAngle', 'quat', 3, i => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(i[5], i[6], i[7]), i[8]).toArray(), 4)
  run('Quaternion.setFromRotationMatrix', 'quat', 4, i => new THREE.Quaternion().setFromRotationMatrix(m4(i, 5)).toArray(), 4)
  run('Quaternion.setFromUnitVectors', 'quat', 5, i => new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(i[5], i[6], i[7]), new THREE.Vector3(i[8], i[9], i[10])
  ).toArray(), 4)
  run('Quaternion.angleDotEquals', 'quat', 6, i => [qa(i).angleTo(qb(i)), qa(i).dot(qb(i)), qa(i).equals(qb(i)) ? 1 : 0], 3)
  run('Quaternion.rotateSlerp', 'quat', 7, i => [
    ...qa(i).clone().rotateTowards(qb(i), i[9]).toArray(),
    ...qa(i).clone().slerp(qb(i), i[9]).toArray(),
    ...new THREE.Quaternion().slerpQuaternions(qa(i), qb(i), i[9]).toArray()
  ], 12)
  run('Quaternion.identityInvertConjugate', 'quat', 8, i => [
    ...qa(i).clone().identity().toArray(),
    ...qa(i).clone().invert().toArray(),
    ...qa(i).clone().conjugate().toArray()
  ], 12)
  run('Quaternion.normalizeMultiply', 'quat', 9, i => [
    ...qa(i).clone().normalize().toArray(),
    ...qa(i).clone().multiply(qb(i)).toArray(),
    ...qa(i).clone().premultiply(qb(i)).toArray(),
    ...new THREE.Quaternion().multiplyQuaternions(qa(i), qb(i)).toArray()
  ], 16)
  run('Quaternion.flat', 'quat', 10, i => {
    const dst = [7, 0, 0, 0, 0]
    const src0 = [0, i[1], i[2], i[3], i[4]]
    const src1 = [0, i[5], i[6], i[7], i[8]]
    THREE.Quaternion.multiplyQuaternionsFlat(dst, 1, src0, 1, src1, 1)
    const d2 = [7, 0, 0, 0, 0]
    THREE.Quaternion.slerpFlat(d2, 1, src0, 1, src1, 1, i[9])
    return [...dst, ...d2]
  }, 10)
  run('Quaternion.arrayAttr', 'quat', 12, i => {
    const q = new THREE.Quaternion().fromArray([9, i[1], i[2], i[3], i[4], 8], 1)
    const dst = [7, 0, 0, 0, 0, 6]
    q.toArray(dst, 1)
    const attr = { count: 2, getX: idx => i[1 + idx * 4], getY: idx => i[2 + idx * 4], getZ: idx => i[3 + idx * 4], getW: idx => i[4 + idx * 4] }
    const w = new THREE.Quaternion().fromBufferAttribute(attr, 1)
    return [...q.toArray(), ...dst, ...w.toArray()]
  }, 14)
  for (const row of rows) {
    add(`Quaternion.random/${row.name}`, 'quat', [11, ...row.v], out => {
      const len = Math.hypot(out[0], out[1], out[2], out[3])
      if (!(Math.abs(len - 1) < 1e-10)) throw new Error('Quaternion.random not unit: ' + len)
      const r = new THREE.Quaternion().random()
      if (!(Math.abs(r.length() - 1) < 1e-10)) throw new Error('r188 Quaternion.random not unit')
    }, 4)
  }

  // ---------- Euler ----------
  run('Euler.new', 'euler', 0, i => [i[1], i[2], i[3], 1, THREE.Euler.DEFAULT_ORDER === 'XYZ' ? 1 : 0, 1], 6)
  run('Euler.setReorder', 'euler', 1, i => {
    const e = new THREE.Euler().set(i[1], i[2], i[3], 'YXZ')
    const a = e.order === 'YXZ' ? 1 : 0
    const before = [e.x, e.y, e.z]
    e.reorder('ZXY')
    return [...before, a, e.order === 'ZXY' ? 1 : 0]
  }, 5)
  run('Euler.fromMatrixQuat', 'euler', 2, i => {
    const e = new THREE.Euler().setFromRotationMatrix(m4(i, 5), 'XYZ')
    const e2 = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(i[5], i[6], i[7], i[8]), 'YZX')
    return [e.x, e.y, e.z, e2.x, e2.y, e2.z]
  }, 6)
  run('Euler.fromVector3Array', 'euler', 3, i => {
    const e = new THREE.Euler().setFromVector3(new THREE.Vector3(i[1], i[2], i[3]), 'ZYX')
    return [e.x, e.y, e.z, e.equals(new THREE.Euler(i[1], i[2], i[3], 'XYZ')) ? 1 : 0]
  }, 4)
  run('Euler.array', 'euler', 4, i => {
    const e = new THREE.Euler().fromArray([i[1], i[2], i[3]])
    const dst = [6, 0, 0, 0, 5]
    e.toArray(dst, 1)
    return [e.x, e.y, e.z, 6, e.x, e.y, e.z, 5]
  }, 8)

  // ---------- Spherical / Cylindrical ----------
  run('Spherical.new', 'spherical', 0, i => {
    const s = new THREE.Spherical(i[1], i[2], i[3])
    return [s.radius, s.phi, s.theta]
  }, 3)
  run('Spherical.setMakeSafe', 'spherical', 1, i => {
    const s = new THREE.Spherical().set(i[1], i[2], i[3]).makeSafe()
    return [s.radius, s.phi, s.theta]
  }, 3)
  run('Spherical.fromVector', 'spherical', 2, i => {
    const s = new THREE.Spherical().setFromVector3(new THREE.Vector3(i[1], i[2], i[3]))
    const t = new THREE.Spherical().setFromCartesianCoords(i[1], i[2], i[3])
    return [s.radius, s.phi, s.theta, t.radius, t.phi, t.theta]
  }, 6)
  run('Cylindrical.new', 'spherical', 3, i => {
    const c = new THREE.Cylindrical(i[1], i[2], i[3])
    return [c.radius, c.theta, c.y]
  }, 3)
  run('Cylindrical.setCoords', 'spherical', 4, i => {
    const c = new THREE.Cylindrical().set(i[1], i[2], i[3])
    const d = new THREE.Cylindrical().setFromVector3(new THREE.Vector3(i[1], i[2], i[3]))
    const e = new THREE.Cylindrical().setFromCartesianCoords(i[1], i[2], i[3])
    return [c.radius, c.theta, c.y, d.radius, d.theta, d.y, e.radius, e.theta, e.y]
  }, 9)

  void rngRows
}
