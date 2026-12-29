import { makeRows } from './rows.mjs'

export default function (THREE, add) {
  const rows = makeRows()
  const run = (label, op, fn, outLen = 32) => {
    for (const row of rows) {
      const i = [op, ...row.v]
      add(`${label}/${row.name}`, 'vol', i, fn(i), outLen)
    }
  }
  const V3 = (i, at) => new THREE.Vector3(i[at], i[at + 1], i[at + 2])
  const V2 = (i, at) => new THREE.Vector2(i[at], i[at + 1])
  const B2 = (i, at) => new THREE.Box2(V2(i, at), V2(i, at + 2))
  const B3 = (i, at) => new THREE.Box3(V3(i, at), V3(i, at + 3))
  const M4 = (i, at) => new THREE.Matrix4().set(
    i[at], i[at + 1], i[at + 2], i[at + 3], i[at + 4], i[at + 5], i[at + 6], i[at + 7],
    i[at + 8], i[at + 9], i[at + 10], i[at + 11], i[at + 12], i[at + 13], i[at + 14], i[at + 15]
  )
  const M3 = (i, at) => new THREE.Matrix3().set(i[at], i[at + 1], i[at + 2], i[at + 3], i[at + 4], i[at + 5], i[at + 6], i[at + 7], i[at + 8])
  const opt3 = v => v ? [1, v.x, v.y, v.z] : [0, NaN, NaN, NaN]
  const opt1 = v => v === null || v === undefined ? [0, NaN] : [1, v]
  const boxFields = b => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]
  const attrPoints = (i, n) => ({
    count: n,
    getX: idx => i[1 + idx * 4], getY: idx => i[2 + idx * 4], getZ: idx => i[3 + idx * 4], getW: idx => i[4 + idx * 4]
  })
  const refNode = (box, mat) => {
    const o = new THREE.Object3D()
    o.matrixAutoUpdate = false
    o.matrix.copy(mat)
    o.matrixWorld.copy(mat)
    o.matrixWorldNeedsUpdate = false
    const g = new THREE.BufferGeometry()
    g.boundingBox = box.clone()
    o.geometry = g
    return o
  }

  // ---------- Box2 ----------
  run('Box2.new', 0, i => { const b = B2(i, 1); return [...b.min.toArray(), ...b.max.toArray(), 1] }, 5)
  run('Box2.set', 1, i => { const b = B2(i, 1); return [b.min.x, b.max.x] }, 2)
  run('Box2.setFromPoints', 2, i => {
    const b = new THREE.Box2().setFromPoints([V2(i, 1), V2(i, 3), V2(i, 5)])
    return [...b.min.toArray(), ...b.max.toArray()]
  }, 4)
  run('Box2.setFromCenterAndSize', 3, i => {
    const b = new THREE.Box2().setFromCenterAndSize(V2(i, 1), V2(i, 3))
    return [...b.min.toArray(), ...b.max.toArray()]
  }, 4)
  run('Box2.makeEmpty', 4, i => { const b = new THREE.Box2().makeEmpty(); return [b.isEmpty() ? 1 : 0, b.min.x, b.max.x] }, 3)
  run('Box2.centerSize', 5, i => { const b = B2(i, 1); return [...b.getCenter(new THREE.Vector2()).toArray(), ...b.getSize(new THREE.Vector2()).toArray()] }, 4)
  run('Box2.expand', 6, i => {
    const b = B2(i, 1)
    b.expandByPoint(V2(i, 5)).expandByVector(V2(i, 7)).expandByScalar(i[9])
    return [...b.min.toArray(), ...b.max.toArray()]
  }, 4)
  run('Box2.contains', 7, i => {
    const b = B2(i, 1)
    return [b.containsPoint(V2(i, 5)) ? 1 : 0, b.containsBox(B2(i, 7)) ? 1 : 0]
  }, 2)
  run('Box2.getParameter', 8, i => B2(i, 1).getParameter(V2(i, 5), new THREE.Vector2()).toArray(), 2)
  run('Box2.intersectsBox', 9, i => [B2(i, 1).intersectsBox(B2(i, 5)) ? 1 : 0], 1)
  run('Box2.clampDistance', 10, i => {
    const b = B2(i, 1)
    const p = V2(i, 5)
    return [...b.clampPoint(p, new THREE.Vector2()).toArray(), b.distanceToPoint(p)]
  }, 3)
  run('Box2.ops', 11, i => {
    const b = B2(i, 1), c = B2(i, 5)
    const inter = b.clone().intersect(c), uni = b.clone().union(c), tr = b.clone().translate(V2(i, 9))
    return [inter.min.x, inter.max.x, uni.min.x, uni.max.x, tr.min.x, tr.max.x, b.equals(c) ? 1 : 0]
  }, 7)

  // ---------- Box3 ----------
  run('Box3.new', 30, i => [...boxFields(B3(i, 1)), 1], 7)
  run('Box3.set', 31, i => { const b = B3(i, 1); return [b.min.x, b.max.z] }, 2)
  run('Box3.setFromArray', 32, i => {
    const arr = [0, ...i.slice(1, 12)]
    return boxFields(new THREE.Box3().setFromArray(arr))
  }, 6)
  run('Box3.setFromBufferAttribute', 33, i => boxFields(new THREE.Box3().setFromBufferAttribute(attrPoints(i, 2))), 6)
  run('Box3.setFromPoints', 34, i => { const b = new THREE.Box3().setFromPoints([V3(i, 1), V3(i, 4)]); return [b.min.x, b.max.z] }, 2)
  run('Box3.setFromCenterAndSize', 35, i => boxFields(new THREE.Box3().setFromCenterAndSize(V3(i, 1), V3(i, 4))), 6)
  run('Box3.makeEmpty', 36, i => { const b = new THREE.Box3().makeEmpty(); return [b.isEmpty() ? 1 : 0, b.min.x, b.max.x] }, 3)
  run('Box3.centerSize', 37, i => { const b = B3(i, 1); return [...b.getCenter(new THREE.Vector3()).toArray(), ...b.getSize(new THREE.Vector3()).toArray()] }, 6)
  run('Box3.expand', 38, i => {
    const b = B3(i, 1)
    b.expandByPoint(V3(i, 7)).expandByVector(V3(i, 10)).expandByScalar(i[13])
    return boxFields(b)
  }, 6)
  run('Box3.contains', 39, i => [B3(i, 1).containsPoint(V3(i, 7)) ? 1 : 0, B3(i, 1).containsBox(B3(i, 10)) ? 1 : 0], 2)
  run('Box3.getParameter', 40, i => B3(i, 1).getParameter(V3(i, 7), new THREE.Vector3()).toArray(), 3)
  run('Box3.intersects', 41, i => {
    const b = B3(i, 1), c = B3(i, 7)
    const s = new THREE.Sphere(V3(i, 13), i[16])
    const p = new THREE.Plane(V3(i, 17), i[20])
    return [b.intersectsBox(c) ? 1 : 0, b.intersectsSphere(s) ? 1 : 0, b.intersectsPlane(p) ? 1 : 0]
  }, 3)
  run('Box3.intersectsTriangle', 42, i => [B3(i, 1).intersectsTriangle(new THREE.Triangle(V3(i, 7), V3(i, 10), V3(i, 13))) ? 1 : 0], 1)
  run('Box3.clampBoundingSphere', 43, i => {
    const b = B3(i, 1), p = V3(i, 7)
    const c = b.clampPoint(p, new THREE.Vector3())
    const s = b.getBoundingSphere(new THREE.Sphere())
    return [...c.toArray(), b.distanceToPoint(p), ...s.center.toArray(), s.radius]
  }, 8)
  run('Box3.ops', 44, i => {
    const b = B3(i, 1), c = B3(i, 7)
    const inter = b.clone().intersect(c), uni = b.clone().union(c), tr = b.clone().translate(V3(i, 13))
    return [inter.min.x, inter.max.x, uni.min.x, uni.max.x, tr.min.z, tr.max.z, b.equals(c) ? 1 : 0]
  }, 7)
  run('Box3.applyMatrix4', 45, i => { const b = B3(i, 1); b.applyMatrix4(M4(i, 7)); return boxFields(b) }, 6)
  run('Box3.setFromObject', 46, i => {
    const node = refNode(B3(i, 1), M4(i, 7))
    const child = refNode(B3(i, 23), new THREE.Matrix4())
    node.add(child)
    return boxFields(new THREE.Box3().setFromObject(node, false))
  }, 6)
  run('Box3.expandByObjectPrecise', 47, i => {
    const node = refNode(new THREE.Box3(), M4(i, 7))
    const verts = [i[1], i[2], i[3], i[4], i[5], i[6]]
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float64Array(verts), 3))
    node.geometry = g
    return boxFields(new THREE.Box3().expandByObject(node, true))
  }, 6)

  // ---------- Sphere ----------
  run('Sphere.new', 70, i => { const s = new THREE.Sphere(V3(i, 1), i[4]); return [...s.center.toArray(), s.radius, 1] }, 5)
  run('Sphere.set', 71, i => { const s = new THREE.Sphere().set(V3(i, 1), i[4]); return [...s.center.toArray(), s.radius] }, 4)
  run('Sphere.setFromPoints', 72, i => {
    const pts = [V3(i, 1), V3(i, 4), V3(i, 7)]
    const s = new THREE.Sphere().setFromPoints(pts)
    const t = new THREE.Sphere().setFromPoints(pts, V3(i, 10))
    return [...s.center.toArray(), s.radius, ...t.center.toArray(), t.radius]
  }, 8)
  run('Sphere.makeEmpty', 73, i => {
    const s = new THREE.Sphere()
    const empty = s.isEmpty() ? 1 : 0
    s.makeEmpty()
    return [empty, s.isEmpty() ? 1 : 0, s.radius]
  }, 3)
  run('Sphere.containsDistance', 74, i => {
    const s = new THREE.Sphere(V3(i, 1), i[4]), p = V3(i, 5)
    return [s.containsPoint(p) ? 1 : 0, s.distanceToPoint(p)]
  }, 2)
  run('Sphere.intersects', 75, i => {
    const s = new THREE.Sphere(V3(i, 1), i[4])
    const t = new THREE.Sphere(V3(i, 5), i[8])
    const b = B3(i, 9)
    const p = new THREE.Plane(V3(i, 15), i[18])
    return [s.intersectsSphere(t) ? 1 : 0, s.intersectsBox(b) ? 1 : 0, s.intersectsPlane(p) ? 1 : 0]
  }, 3)
  run('Sphere.clampBoundingBox', 76, i => {
    const s = new THREE.Sphere(V3(i, 1), i[4]), p = V3(i, 5)
    const c = s.clampPoint(p, new THREE.Vector3())
    const b = s.getBoundingBox(new THREE.Box3())
    return [...c.toArray(), b.min.x, b.max.x]
  }, 5)
  run('Sphere.applyTranslate', 77, i => {
    const s = new THREE.Sphere(V3(i, 1), i[4])
    s.applyMatrix4(M4(i, 5))
    s.translate(V3(i, 21))
    return [...s.center.toArray(), s.radius]
  }, 4)
  run('Sphere.expandUnion', 78, i => {
    const s = new THREE.Sphere(V3(i, 1), i[4])
    s.expandByPoint(V3(i, 5))
    const t = new THREE.Sphere(V3(i, 8), i[11])
    s.union(t)
    return [...s.center.toArray(), s.radius, s.equals(t) ? 1 : 0]
  }, 5)

  // ---------- Plane ----------
  run('Plane.new', 90, i => { const p = new THREE.Plane(V3(i, 1), i[4]); return [...p.normal.toArray(), p.constant, 1] }, 5)
  run('Plane.setComponents', 91, i => {
    const p = new THREE.Plane().set(V3(i, 1), i[4])
    const a = [...p.normal.toArray(), p.constant]
    p.setComponents(i[5], i[6], i[7], i[8])
    return [...a, ...p.normal.toArray(), p.constant]
  }, 8)
  run('Plane.fromPoints', 92, i => {
    const p = new THREE.Plane().setFromNormalAndCoplanarPoint(V3(i, 1), V3(i, 4))
    const q = new THREE.Plane().setFromCoplanarPoints(V3(i, 7), V3(i, 10), V3(i, 13))
    return [...p.normal.toArray(), p.constant, ...q.normal.toArray(), q.constant]
  }, 8)
  run('Plane.normalizeNegate', 93, i => {
    const p = new THREE.Plane(V3(i, 1), i[4]).normalize()
    const q = new THREE.Plane(V3(i, 1), i[4]).negate()
    return [...p.normal.toArray(), p.constant, ...q.normal.toArray(), q.constant]
  }, 8)
  run('Plane.distances', 94, i => {
    const p = new THREE.Plane(V3(i, 1), i[4])
    return [p.distanceToPoint(V3(i, 5)), p.distanceToSphere(new THREE.Sphere(V3(i, 8), i[11]))]
  }, 2)
  run('Plane.projectCoplanar', 95, i => {
    const p = new THREE.Plane(V3(i, 1), i[4])
    return [...p.projectPoint(V3(i, 5), new THREE.Vector3()).toArray(), ...p.coplanarPoint(new THREE.Vector3()).toArray()]
  }, 6)
  run('Plane.line', 96, i => {
    const p = new THREE.Plane(V3(i, 1), i[4])
    const l = new THREE.Line3(V3(i, 5), V3(i, 8))
    const a = p.intersectLine(l, new THREE.Vector3(), true)
    const b = p.intersectLine(l, new THREE.Vector3(), false)
    return [...opt3(a), ...opt3(b), p.intersectsLine(l) ? 1 : 0]
  }, 9)
  run('Plane.boxSphere', 97, i => {
    const p = new THREE.Plane(V3(i, 1), i[4])
    return [p.intersectsBox(B3(i, 5)) ? 1 : 0, p.intersectsSphere(new THREE.Sphere(V3(i, 11), i[14])) ? 1 : 0]
  }, 2)
  run('Plane.applyMatrix4', 98, i => {
    const p = new THREE.Plane(V3(i, 1), i[4]).applyMatrix4(M4(i, 5))
    const m = M4(i, 5)
    const q = new THREE.Plane(V3(i, 1), i[4]).applyMatrix4(m, new THREE.Matrix3().getNormalMatrix(m))
    return [...p.normal.toArray(), p.constant, ...q.normal.toArray(), q.constant]
  }, 8)
  run('Plane.translateEquals', 99, i => {
    const p = new THREE.Plane(V3(i, 1), i[4]).translate(V3(i, 5))
    const q = new THREE.Plane(V3(i, 8), i[11])
    return [...p.normal.toArray(), p.constant, p.equals(q) ? 1 : 0]
  }, 5)

  // ---------- Line3 ----------
  const L3 = (i, at) => new THREE.Line3(V3(i, at), V3(i, at + 3))
  run('Line3.newSet', 120, i => {
    const l = L3(i, 1), m = new THREE.Line3().set(V3(i, 1), V3(i, 4))
    return [...l.start.toArray(), ...l.end.toArray(), ...m.start.toArray()]
  }, 9)
  run('Line3.centerDelta', 121, i => {
    const l = L3(i, 1)
    return [...l.getCenter(new THREE.Vector3()).toArray(), ...l.delta(new THREE.Vector3()).toArray()]
  }, 6)
  run('Line3.distances', 122, i => { const l = L3(i, 1); return [l.distanceSq(), l.distance()] }, 2)
  run('Line3.at', 123, i => L3(i, 1).at(i[7], new THREE.Vector3()).toArray(), 3)
  run('Line3.closestParam', 124, i => {
    const l = L3(i, 1), p = V3(i, 7)
    return [l.closestPointToPointParameter(p, false), l.closestPointToPointParameter(p, true)]
  }, 2)
  run('Line3.closestPoint', 125, i => L3(i, 1).closestPointToPoint(V3(i, 7), true, new THREE.Vector3()).toArray(), 3)
  run('Line3.distanceToLine', 126, i => {
    const a = L3(i, 1), b = L3(i, 7)
    const c1 = new THREE.Vector3(), c2 = new THREE.Vector3()
    const d = a.distanceSqToLine3(b, c1, c2)
    return [d, ...c1.toArray(), ...c2.toArray()]
  }, 7)
  run('Line3.applyEquals', 127, i => {
    const l = L3(i, 1)
    l.applyMatrix4(M4(i, 7))
    const other = L3(i, 1)
    return [...l.start.toArray(), ...l.end.toArray(), l.equals(other) ? 1 : 0]
  }, 7)

  // ---------- Ray ----------
  const Ry = (i, at) => new THREE.Ray(V3(i, at), V3(i, at + 3))
  run('Ray.newSet', 140, i => {
    const r = Ry(i, 1), s = new THREE.Ray().set(V3(i, 1), V3(i, 4))
    return [...r.origin.toArray(), ...r.direction.toArray(), ...s.origin.toArray(), ...s.direction.toArray()]
  }, 12)
  run('Ray.atLookAt', 141, i => {
    const r = Ry(i, 1)
    const a = r.at(i[7], new THREE.Vector3()).toArray()
    r.lookAt(V3(i, 8))
    return [...a, ...r.direction.toArray()]
  }, 6)
  run('Ray.recast', 142, i => { const r = Ry(i, 1); r.recast(i[7]); return r.origin.toArray() }, 3)
  run('Ray.closest', 143, i => Ry(i, 1).closestPointToPoint(V3(i, 7), new THREE.Vector3()).toArray(), 3)
  run('Ray.distance', 144, i => { const r = Ry(i, 1), p = V3(i, 7); return [r.distanceToPoint(p), r.distanceSqToPoint(p)] }, 2)
  run('Ray.distanceSegment', 145, i => {
    const r = Ry(i, 1), p1 = new THREE.Vector3(), p2 = new THREE.Vector3()
    const d = r.distanceSqToSegment(V3(i, 7), V3(i, 10), p1, p2)
    return [d, ...p1.toArray(), ...p2.toArray()]
  }, 7)
  run('Ray.sphere', 146, i => {
    const r = Ry(i, 1), s = new THREE.Sphere(V3(i, 7), i[10])
    const t = r.intersectSphere(s, new THREE.Vector3())
    return [...opt3(t), r.intersectsSphere(s) ? 1 : 0]
  }, 5)
  run('Ray.plane', 147, i => {
    const r = Ry(i, 1), p = new THREE.Plane(V3(i, 7), i[10])
    const d = r.distanceToPlane(p)
    const t = r.intersectPlane(p, new THREE.Vector3())
    return [...opt1(d), ...opt3(t), r.intersectsPlane(p) ? 1 : 0]
  }, 7)
  run('Ray.box', 148, i => {
    const r = Ry(i, 1), b = B3(i, 7)
    const t = r.intersectBox(b, new THREE.Vector3())
    return [...opt3(t), r.intersectsBox(b) ? 1 : 0]
  }, 5)
  run('Ray.triangle', 149, i => {
    const r = Ry(i, 1), a = V3(i, 7), b = V3(i, 10), c = V3(i, 13)
    const t1 = r.intersectTriangle(a, b, c, true, new THREE.Vector3())
    const t2 = r.intersectTriangle(a, b, c, false, new THREE.Vector3())
    return [...opt3(t1), ...opt3(t2)]
  }, 8)
  run('Ray.applyEquals', 150, i => {
    const r = Ry(i, 1)
    r.applyMatrix4(M4(i, 7))
    const other = Ry(i, 1)
    return [...r.origin.toArray(), ...r.direction.toArray(), r.equals(other) ? 1 : 0]
  }, 7)

  // ---------- Triangle ----------
  const Tri = (i, at) => new THREE.Triangle(V3(i, at), V3(i, at + 3), V3(i, at + 6))
  run('Triangle.new', 170, i => { const t = Tri(i, 1); return [...t.a.toArray(), ...t.b.toArray(), ...t.c.toArray()] }, 9)
  run('Triangle.setPoints', 171, i => {
    const t = new THREE.Triangle().set(V3(i, 1), V3(i, 4), V3(i, 7))
    const pts = [V3(i, 10), V3(i, 13), V3(i, 16)]
    const u = new THREE.Triangle().setFromPointsAndIndices(pts, 0, 1, 2)
    return [...t.a.toArray(), ...t.b.toArray(), ...t.c.toArray(), ...u.c.toArray()]
  }, 12)
  run('Triangle.setFromAttribute', 172, i => {
    const t = new THREE.Triangle().setFromAttributeAndIndices(attrPoints(i, 3), 0, 1, 2)
    return [...t.a.toArray(), ...t.b.toArray(), ...t.c.toArray()]
  }, 9)
  run('Triangle.getNormalArea', 173, i => {
    const a = V3(i, 1), b = V3(i, 4), c = V3(i, 7)
    const t = new THREE.Triangle(a, b, c)
    const n = new THREE.Vector3()
    THREE.Triangle.getNormal(a, b, c, n)
    const m = t.getMidpoint(new THREE.Vector3())
    const pl = t.getPlane(new THREE.Plane())
    return [...n.toArray(), t.getArea(), ...m.toArray(), ...pl.normal.toArray(), pl.constant]
  }, 11)
  run('Triangle.baryContains', 174, i => {
    const a = V3(i, 1), b = V3(i, 4), c = V3(i, 7), p = V3(i, 10)
    const t = new THREE.Vector3()
    const r = THREE.Triangle.getBarycoord(p, a, b, c, t)
    return [r ? 1 : 0, ...t.toArray(), THREE.Triangle.containsPoint(p, a, b, c) ? 1 : 0]
  }, 5)
  run('Triangle.interpolation', 175, i => {
    const a = V3(i, 1), b = V3(i, 4), c = V3(i, 7), p = V3(i, 10)
    const v1 = V3(i, 13), v2 = V3(i, 16), v3 = V3(i, 19)
    const t3 = new THREE.Vector3()
    const r3 = THREE.Triangle.getInterpolation(p, a, b, c, v1, v2, v3, t3)
    const u1 = V2(i, 13), u2 = V2(i, 16), u3 = V2(i, 19)
    const t2 = new THREE.Vector2()
    const r2 = THREE.Triangle.getInterpolation(p, a, b, c, u1, u2, u3, t2)
    return [r3 ? 1 : 0, ...t3.toArray(), r2 ? 1 : 0, ...t2.toArray()]
  }, 7)
  run('Triangle.interpolatedAttribute', 176, i => {
    const v = THREE.Triangle.getInterpolatedAttribute(attrPoints(i, 3), 0, 1, 2, V3(i, 13), new THREE.Vector3())
    return v.toArray()
  }, 3)
  run('Triangle.frontFacing', 177, i => [THREE.Triangle.isFrontFacing(V3(i, 1), V3(i, 4), V3(i, 7), V3(i, 10)) ? 1 : 0], 1)
  run('Triangle.closestPoint', 178, i => Tri(i, 1).closestPointToPoint(V3(i, 10), new THREE.Vector3()).toArray(), 3)
  run('Triangle.intersectsEquals', 179, i => {
    const t = Tri(i, 1), u = Tri(i, 10)
    return [t.intersectsBox(B3(i, 19)) ? 1 : 0, t.equals(u) ? 1 : 0]
  }, 2)

  // ---------- Frustum / FrustumArray ----------
  run('Frustum.newSet', 200, i => {
    const ps = []
    for (let k = 0; k < 6; k++) ps.push(new THREE.Plane(V3(i, 1 + k * 4), i[4 + k * 4]))
    const f = new THREE.Frustum(...ps)
    const g = new THREE.Frustum().set(...ps)
    return [f.planes[0].constant, f.planes[5].constant, g.planes[1].normal.x]
  }, 3)
  run('Frustum.setFromProjectionMatrix', 201, i => {
    const m = M4(i, 1)
    const f = new THREE.Frustum().setFromProjectionMatrix(m)
    const out = []
    for (let k = 0; k < 6; k++) out.push(...f.planes[k].normal.toArray(), f.planes[k].constant)
    const g = new THREE.Frustum().setFromProjectionMatrix(m, THREE.WebGPUCoordinateSystem, true)
    out.push(g.planes[4].constant, g.planes[5].constant)
    return out
  }, 26)
  run('Frustum.tests', 202, i => {
    const f = new THREE.Frustum().setFromProjectionMatrix(M4(i, 1))
    const s = new THREE.Sphere(V3(i, 17), i[20])
    const b = B3(i, 21)
    const p = V3(i, 27)
    return [f.intersectsSphere(s) ? 1 : 0, f.intersectsBox(b) ? 1 : 0, f.containsPoint(p) ? 1 : 0]
  }, 3)
  run('Frustum.objectSprite', 203, i => {
    const f = new THREE.Frustum().setFromProjectionMatrix(M4(i, 1))
    const s = new THREE.Sphere(V3(i, 17), i[20])
    const obj = new THREE.Object3D()
    obj.boundingSphere = s
    obj.updateMatrixWorld(true)
    return [f.intersectsObject(obj) ? 1 : 0, f.intersectsSphere(s) ? 1 : 0]
  }, 2)
  run('FrustumArray.new', 210, i => [THREE.WebGLCoordinateSystem === 2000 ? 2000 : -1, 1], 2)
  run('FrustumArray.setFromArrayCamera', 211, i => {
    const m0 = M4(i, 1), inv0 = M4(i, 17), m1 = M4(i, 33), inv1 = M4(i, 49)
    const cameras = [
      { projectionMatrix: m0, matrixWorldInverse: inv0, coordinateSystem: THREE.WebGLCoordinateSystem, reversedDepth: false },
      { projectionMatrix: m1, matrixWorldInverse: inv1, coordinateSystem: THREE.WebGLCoordinateSystem, reversedDepth: false }
    ]
    const fa = new THREE.FrustumArray().setFromArrayCamera({ cameras })
    const s = new THREE.Sphere(V3(i, 65), i[68])
    const b = B3(i, 69)
    const p = V3(i, 75)
    const obj = new THREE.Object3D()
    obj.boundingSphere = s
    obj.updateMatrixWorld(true)
    return [
      fa.getFrustum(0).planes[0].constant,
      fa.intersectsSphere(s) ? 1 : 0,
      fa.intersectsBox(b) ? 1 : 0,
      fa.containsPoint(p) ? 1 : 0,
      fa.intersectsObject(obj) ? 1 : 0,
      fa.intersectsSphere(s) ? 1 : 0
    ]
  }, 6)

  // ---------- SphericalHarmonics3 ----------
  const shCoeffs = (i, at) => {
    const out = []
    for (let k = 0; k < 9; k++) out.push(V3(i, at + k * 3))
    return out
  }
  run('SphericalHarmonics3.new', 220, i => [0, 0, 1], 3)
  run('SphericalHarmonics3.setZero', 221, i => {
    const sh = new THREE.SphericalHarmonics3().set(shCoeffs(i, 1))
    const c0 = sh.coefficients[0].clone(), c8 = sh.coefficients[8].clone()
    sh.zero()
    return [...c0.toArray(), ...c8.toArray(), ...sh.coefficients[4].toArray()]
  }, 9)
  run('SphericalHarmonics3.getAt', 222, i => {
    const sh = new THREE.SphericalHarmonics3()
    for (let k = 0; k < 9; k++) sh.coefficients[k].set(i[1 + k], i[10 + k], i[19 + k])
    const n = V3(i, 28)
    return [...sh.getAt(n, new THREE.Vector3()).toArray(), ...sh.getIrradianceAt(n, new THREE.Vector3()).toArray()]
  }, 6)
  run('SphericalHarmonics3.ops', 223, i => {
    const sh = new THREE.SphericalHarmonics3(), other = new THREE.SphericalHarmonics3()
    for (let k = 0; k < 9; k++) {
      sh.coefficients[k].set(i[1 + k], i[2 + k], i[3 + k])
      other.coefficients[k].set(i[4 + k], i[5 + k], i[6 + k])
    }
    const a = sh.clone().add(other)
    const b = sh.clone().addScaledSH(other, i[7])
    const c = sh.clone().scale(i[7])
    const d = sh.clone().lerp(other, i[7])
    return [...a.coefficients[2].toArray(), ...b.coefficients[2].toArray(), ...c.coefficients[2].toArray(), ...d.coefficients[2].toArray(), d.equals(other) ? 1 : 0]
  }, 13)
  run('SphericalHarmonics3.array', 224, i => {
    const arr = [9, ...i.slice(1, 28), 8]
    const sh = new THREE.SphericalHarmonics3().fromArray(arr, 1)
    const dst = new Array(29).fill(0)
    dst[0] = 7; dst[28] = 6
    sh.toArray(dst, 1)
    return [...sh.coefficients[0].toArray(), ...sh.coefficients[8].toArray(), dst[0], dst[1], dst[2], dst[3], dst[27], dst[28]]
  }, 12)
  run('SphericalHarmonics3.getBasisAt', 225, i => {
    const basis = new Array(9).fill(0)
    THREE.SphericalHarmonics3.getBasisAt(V3(i, 1), basis)
    return basis
  }, 9)
  run('toJSON and fromJSON', 226, i => {
    const v = i.slice(1, 9).map(x => Number.isFinite(x) ? x : 0.5)
    const box = B3(v, 0), sphere = new THREE.Sphere(V3(v, 0), v[6]), plane = new THREE.Plane(V3(v, 3), v[7])
    const all = [box, sphere, plane, new THREE.Color().setRGB(v[0], v[1], v[2]), new THREE.Quaternion(v[0], v[1], v[2], v[3]),
      new THREE.Box3().fromJSON(box.toJSON()), new THREE.Sphere().fromJSON(sphere.toJSON()), new THREE.Plane().fromJSON(plane.toJSON())]
    return all.flatMap(x => [...JSON.stringify(x) + '\n'].map(c => c.charCodeAt(0)))
  }, 2048)
}
