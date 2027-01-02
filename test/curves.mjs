import assert from 'node:assert/strict'
import { instance } from './reference/instance.mjs'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import {
  Vector2, Vector3, Curve, CurvePath, Path, EllipseCurve, ArcCurve, LineCurve, LineCurve3,
  SplineCurve, CatmullRomCurve3, CubicBezierCurve, CubicBezierCurve3, QuadraticBezierCurve, QuadraticBezierCurve3
} from 'three'
import { CatmullRom, QuadraticBezier, CubicBezier } from '../node_modules/three/src/extras/core/Interpolations.js'

mkdirSync('dist', { recursive: true })
execFileSync('tools/runtime/build', ['test/curves', 'curves_test.root', 'dist/curves.wasm'], { stdio: 'inherit' })
const module = await WebAssembly.compile(readFileSync('dist/curves.wasm'))
const e = instance(module)

const IN = 128
const OUT = 100000
const inPtr = e.blood_alloc(IN * 8, 16)
const outPtr = e.blood_alloc(OUT * 8, 16)
assert(inPtr && outPtr)

const typeCodes = new Map(['Curve', 'CurvePath', 'Path', 'EllipseCurve', 'ArcCurve', 'LineCurve', 'LineCurve3',
  'SplineCurve', 'CatmullRomCurve3', 'CubicBezierCurve', 'CubicBezierCurve3', 'QuadraticBezierCurve', 'QuadraticBezierCurve3']
  .map((name, i) => [name, i + 1]))
const typeCode = curve => typeCodes.get(curve.type) ?? 0
const curveTypeCode = curve => curve.curveType === 'centripetal' ? 0 : curve.curveType === 'chordal' ? 1 : curve.curveType === 'catmullrom' ? 2 : 3
const flag = x => x ? 1 : 0
const add2 = (out, p) => out.push(p.x, p.y)
const add3 = (out, p) => out.push(p.x, p.y, p.z)
const addPoints2 = (out, points) => { out.push(points.length); for (const p of points) add2(out, p) }
const addPoints3 = (out, points) => { out.push(points.length); for (const p of points) add3(out, p) }
const addFrames = (out, frames) => { addPoints3(out, frames.tangents); addPoints3(out, frames.normals); addPoints3(out, frames.binormals) }
const sampleT = i => i / 199

function run(label, input, expected) {
  new Float64Array(e.memory.buffer, inPtr, IN).set(input)
  e.sample(inPtr, input.length, outPtr, OUT)
  const view = new Float64Array(e.memory.buffer, outPtr, OUT)
  const count = view[0]
  assert.equal(count, expected.length, label + ' value count')
  for (let i = 0; i < count; i++) {
    const a = view[1 + i], b = expected[i]
    const equal = b === 0 || !Number.isFinite(b) ? Object.is(a, b)
      : Math.abs(a - b) <= 1e-10 + 1e-10 * Math.abs(b)
    assert(equal, label + ' [' + i + ']: ' + a + ' vs ' + b)
  }
}

function ellipse(label, aX = 0, aY = 0, xRadius = 1, yRadius = 1, aStartAngle = 0, aEndAngle = Math.PI * 2, aClockwise = false, aRotation = 0) {
  const curve = new EllipseCurve(aX, aY, xRadius, yRadius, aStartAngle, aEndAngle, aClockwise, aRotation)
  const out = []
  for (let i = 0; i < 200; i++) add2(out, curve.getPoint(sampleT(i)))
  out.push(curve.aX, curve.aY, curve.xRadius, curve.yRadius, curve.aStartAngle, curve.aEndAngle,
    flag(curve.aClockwise), curve.aRotation, flag(curve.isEllipseCurve), typeCode(curve))
  run(label, [1, aX, aY, xRadius, yRadius, aStartAngle, aEndAngle, flag(aClockwise), aRotation], out)
}

function arc(label, aX = 0, aY = 0, aRadius = 1, aStartAngle = 0, aEndAngle = Math.PI * 2, aClockwise = false) {
  const curve = new ArcCurve(aX, aY, aRadius, aStartAngle, aEndAngle, aClockwise)
  const out = []
  for (let i = 0; i < 200; i++) add2(out, curve.getPoint(sampleT(i)))
  out.push(curve.aX, curve.aY, curve.xRadius, curve.yRadius, curve.aStartAngle, curve.aEndAngle,
    flag(curve.aClockwise), curve.aRotation, flag(curve.isArcCurve), flag(curve.isEllipseCurve), typeCode(curve))
  run(label, [2, aX, aY, aRadius, aStartAngle, aEndAngle, flag(aClockwise)], out)
}

function line(label, v1, v2) {
  const curve = new LineCurve(v1, v2)
  const out = []
  for (let i = 0; i < 200; i++) add2(out, curve.getPoint(sampleT(i)))
  out.push(curve.v1.x, curve.v1.y, curve.v2.x, curve.v2.y, flag(curve.isLineCurve), typeCode(curve))
  run(label, [3, v1.x, v1.y, v2.x, v2.y], out)
}

function line3(label, v1, v2) {
  const curve = new LineCurve3(v1, v2)
  const out = []
  for (let i = 0; i < 200; i++) add3(out, curve.getPoint(sampleT(i)))
  out.push(curve.v1.x, curve.v1.y, curve.v1.z, curve.v2.x, curve.v2.y, curve.v2.z, flag(curve.isLineCurve3), typeCode(curve))
  run(label, [4, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z], out)
}

function spline(label, points) {
  const curve = new SplineCurve(points)
  const out = []
  for (let i = 0; i < 200; i++) add2(out, curve.getPoint(sampleT(i)))
  out.push(flag(curve.isSplineCurve), typeCode(curve))
  out.push(curve.points.length)
  for (const p of curve.points) add2(out, p)
  const input = [5, points.length]
  for (const p of points) input.push(p.x, p.y)
  run(label, input, out)
}

function catmull(label, points, closed = false, curveType = 'centripetal', tension = 0.5) {
  const curve = new CatmullRomCurve3(points, closed, curveType, tension)
  const out = []
  for (let i = 0; i < 200; i++) add3(out, curve.getPoint(sampleT(i)))
  out.push(flag(curve.closed), curveTypeCode(curve), curve.tension, flag(curve.isCatmullRomCurve3), typeCode(curve))
  out.push(curve.points.length)
  for (const p of curve.points) add3(out, p)
  const input = [6, points.length, flag(closed), curveTypeCode(curve), tension]
  for (const p of points) input.push(p.x, p.y, p.z)
  run(label, input, out)
}

function cubic(label, v0, v1, v2, v3) {
  const curve = new CubicBezierCurve(v0, v1, v2, v3)
  const out = []
  for (let i = 0; i < 200; i++) add2(out, curve.getPoint(sampleT(i)))
  for (const p of [curve.v0, curve.v1, curve.v2, curve.v3]) add2(out, p)
  out.push(flag(curve.isCubicBezierCurve), typeCode(curve))
  run(label, [7, v0.x, v0.y, v1.x, v1.y, v2.x, v2.y, v3.x, v3.y], out)
}

function cubic3(label, v0, v1, v2, v3) {
  const curve = new CubicBezierCurve3(v0, v1, v2, v3)
  const out = []
  for (let i = 0; i < 200; i++) add3(out, curve.getPoint(sampleT(i)))
  for (const p of [curve.v0, curve.v1, curve.v2, curve.v3]) add3(out, p)
  out.push(flag(curve.isCubicBezierCurve3), typeCode(curve))
  run(label, [8, v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z, v3.x, v3.y, v3.z], out)
}

function quadratic(label, v0, v1, v2) {
  const curve = new QuadraticBezierCurve(v0, v1, v2)
  const out = []
  for (let i = 0; i < 200; i++) add2(out, curve.getPoint(sampleT(i)))
  for (const p of [curve.v0, curve.v1, curve.v2]) add2(out, p)
  out.push(flag(curve.isQuadraticBezierCurve), typeCode(curve))
  run(label, [9, v0.x, v0.y, v1.x, v1.y, v2.x, v2.y], out)
}

function quadratic3(label, v0, v1, v2) {
  const curve = new QuadraticBezierCurve3(v0, v1, v2)
  const out = []
  for (let i = 0; i < 200; i++) add3(out, curve.getPoint(sampleT(i)))
  for (const p of [curve.v0, curve.v1, curve.v2]) add3(out, p)
  out.push(flag(curve.isQuadraticBezierCurve3), typeCode(curve))
  run(label, [10, v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z], out)
}

function catmullInput(points, closed, curveType, tension) {
  const input = [21, points.length, flag(closed), curveType === 'centripetal' ? 0 : curveType === 'chordal' ? 1 : 2, tension]
  for (const p of points) input.push(p.x, p.y, p.z)
  return input
}

function extended(label, points, closed, curveType, tension) {
  const curve = new CatmullRomCurve3(points, closed, curveType, tension)
  const out = []
  out.push(typeCode(curve), curve.arcLengthDivisions, flag(curve.needsUpdate), curve.getLength())
  const lens10 = curve.getLengths(10)
  out.push(lens10.length, ...lens10)
  const lens = curve.getLengths()
  out.push(lens.length, ...lens)
  for (let i = 0; i < 200; i++) out.push(curve.getUtoTmapping(sampleT(i)))
  for (let i = 0; i < 200; i++) add3(out, curve.getPointAt(sampleT(i)))
  for (let i = 0; i < 200; i++) add3(out, curve.getTangent(sampleT(i)))
  for (let i = 0; i < 200; i++) add3(out, curve.getTangentAt(sampleT(i)))
  addPoints3(out, curve.getPoints(5))
  addPoints3(out, curve.getSpacedPoints(5))
  curve.needsUpdate = true
  curve.updateArcLengths()
  out.push(flag(curve.needsUpdate), curve.getLength())
  run(label, catmullInput(points, closed, curveType, tension), out)
}

function pathCase() {
  const p = new Path()
  const first = new LineCurve(new Vector2(0.5, -1.5), new Vector2(2.0, 0.5))
  p.moveTo(0.5, -1.5)
  p.add(first)
  p.moveTo(2.0, 0.5)
  p.quadraticCurveTo(3.0, 2.5, 4.0, 0.5)
  p.bezierCurveTo(4.5, -2.0, 5.5, 3.0, 6.5, 0.5)
  p.splineThru([new Vector2(7.0, 2.0), new Vector2(8.0, -1.0), new Vector2(9.0, 1.5)])
  p.arc(1.0, -2.0, 1.5, 0.2, 3.7, false)
  p.absarc(-2.0, 1.0, 0.75, 0.0, 2.5, true)
  p.ellipse(0.5, 0.25, 2.0, 1.0, 0.3, 4.1, false, 0.7)
  p.absellipse(-1.5, -0.5, 1.2, 0.8, 0.1, 5.5, true, -0.4)
  const out = []
  out.push(typeCode(p), p.curves.length, p.currentPoint.x, p.currentPoint.y, flag(p.autoClose), p.getLength())
  const lengths = p.getCurveLengths()
  out.push(lengths.length, ...lengths)
  for (let i = 0; i < 200; i++) add2(out, p.getPoint(sampleT(i)))
  for (let i = 0; i < 200; i++) add2(out, p.getPointAt(sampleT(i)))
  for (let i = 0; i < 200; i++) add2(out, p.getTangentAt(sampleT(i)))
  addPoints2(out, p.getPoints())
  addPoints2(out, p.getSpacedPoints())
  addPoints2(out, p.getPoints(3))
  addPoints2(out, p.getSpacedPoints(3))
  p.closePath()
  out.push(p.curves.length, flag(p.curves[p.curves.length - 1].isLineCurve), p.getLength())
  for (const t of [0.25, 0.5, 0.75]) add2(out, p.getPoint(t))
  p.closePath()
  out.push(p.curves.length)
  const beforeEdit = p.getLength()
  first.v2.set(3.0, 0.25)
  first.updateArcLengths()
  p.updateArcLengths()
  assert.notEqual(p.getLength(), beforeEdit, 'editing a retained child changes the parent path length')
  out.push(p.curves.length, p.getLength())
  for (const t of [0.25, 0.5]) add2(out, p.getPoint(t))
  run('path', [22], out)
}

function curvePathCase() {
  const p = new CurvePath()
  p.add(new LineCurve3(new Vector3(0, 0, 0), new Vector3(2, 0, 0)))
  p.add(new CubicBezierCurve3(new Vector3(2, 0, 0), new Vector3(3, 1, 0), new Vector3(4, -1, 1), new Vector3(5, 0, 1)))
  p.add(new QuadraticBezierCurve3(new Vector3(5, 0, 1), new Vector3(6, 2, 2), new Vector3(7, 1, 0)))
  const out = []
  out.push(typeCode(p), p.curves.length, flag(p.autoClose), p.getLength())
  const lengths = p.getCurveLengths()
  out.push(lengths.length, ...lengths)
  for (let i = 0; i < 200; i++) add3(out, p.getPoint(sampleT(i)))
  for (let i = 0; i < 200; i++) add3(out, p.getPointAt(sampleT(i)))
  addPoints3(out, p.getPoints())
  addPoints3(out, p.getSpacedPoints())
  p.autoClose = true
  addPoints3(out, p.getPoints())
  addPoints3(out, p.getSpacedPoints())
  p.closePath()
  out.push(p.curves.length, flag(p.curves[p.curves.length - 1].isLineCurve3), flag(p.curves[p.curves.length - 1].isLineCurve), p.getLength())
  for (let i = 0; i < 200; i++) add3(out, p.getPoint(sampleT(i)))
  p.closePath()
  out.push(p.curves.length)
  run('curvePath', [23], out)
}

function pathNewCase() {
  const points = [new Vector2(0, 0), new Vector2(1, 2), new Vector2(3, -1), new Vector2(4, 1)]
  const out = []
  const p1 = new Path(points)
  out.push(typeCode(p1), p1.curves.length, p1.currentPoint.x, p1.currentPoint.y, p1.getLength())
  addPoints2(out, p1.getPoints(4))
  const p2 = new Path()
  p2.setFromPoints(points)
  out.push(p2.curves.length, p2.currentPoint.x, p2.currentPoint.y, p2.getLength())
  for (let i = 0; i < 200; i++) add2(out, p2.getPoint(sampleT(i)))
  const p3 = new Path()
  p3.arc(1.0, 2.0, 3.0)
  out.push(p3.curves.length, p3.currentPoint.x, p3.currentPoint.y, p3.getLength())
  for (let i = 0; i < 200; i++) add2(out, p3.getPoint(sampleT(i)))
  const p4 = new Path()
  p4.ellipse(1.0, 2.0, 3.0, 2.0)
  out.push(p4.curves.length, p4.currentPoint.x, p4.currentPoint.y, p4.getLength())
  for (let i = 0; i < 200; i++) add2(out, p4.getPoint(sampleT(i)))
  const input = [24, points.length]
  for (const p of points) input.push(p.x, p.y)
  run('pathNew', input, out)
}

function nestedPathCase() {
  const outer = new CurvePath()
  {
    const inner = new CurvePath()
    inner.add(new LineCurve3(new Vector3(0, 0, 1), new Vector3(1, 0, 2)))
    outer.add(inner)
  }
  outer.closePath()
  const out = []
  const cs = outer.curves
  out.push(cs.length)
  const last = cs[cs.length - 1]
  out.push(flag(last.isLineCurve3), flag(last.isLineCurve))
  out.push(last.v1.x, last.v1.y, last.v1.z, last.v2.x, last.v2.y, last.v2.z)
  out.push(outer.getLength())
  for (let i = 0; i < 200; i++) add3(out, outer.getPoint(sampleT(i)))
  run('nestedPath', [27], out)
}

function pathSamplesCase() {
  const p1 = new Path()
  p1.moveTo(0, 0)
  p1.lineTo(3, 0)
  p1.quadraticCurveTo(4, 2, 3, 4)
  p1.bezierCurveTo(2, 5, 1, 5, 0, 4)
  const samples = p1.getPoints(6)
  const p2 = new Path()
  p2.setFromPoints(samples)
  const out = []
  out.push(typeCode(p2), p2.curves.length, p2.currentPoint.x, p2.currentPoint.y, p2.getLength())
  for (let i = 0; i < 200; i++) add2(out, p2.getPoint(sampleT(i)))
  addPoints2(out, p2.getPoints(4))
  const p3 = new Path(samples)
  out.push(p3.curves.length, p3.getLength())
  run('pathSamples', [29], out)
}

function pathChildCase() {
  const outer = new CurvePath()
  {
    const inner = new Path()
    inner.moveTo(0, 0)
    inner.lineTo(2, 0)
    outer.add(inner)
    inner.lineTo(2, 3)
    inner.updateArcLengths()
  }
  outer.updateArcLengths()
  const out = []
  out.push(outer.curves.length, typeCode(outer.curves[0]), outer.curves[0].curves.length, outer.getLength())
  const lens = outer.getCurveLengths()
  out.push(lens.length, ...lens)
  for (let i = 0; i < 200; i++) add2(out, outer.getPoint(sampleT(i)))
  for (let i = 0; i < 200; i++) add2(out, outer.getPointAt(sampleT(i)))
  addPoints2(out, outer.getPoints())
  run('pathChild', [30], out)
}

function sharedCase() {
  const line = new LineCurve(new Vector2(0, 0), new Vector2(2, 0)), first = new Path(), second = new CurvePath(), out = []
  first.add(line)
  second.add(line)
  second.add(new LineCurve(new Vector2(2, 0), new Vector2(2, 5)))
  out.push(first.getLength() + second.getLength())
  line.v2.set(6, 8)
  for (const c of [line, first, second]) c.updateArcLengths()
  out.push(first.getLength(), second.getLength(), line.getLength(), first.curves[0].getPoint(0.5).x, second.getLength(), line.getLength())
  run('shared', [31], out)
}

function copyCase() {
  const source = new Path(), line = new LineCurve(new Vector2(0, 0), new Vector2(2, 0)), other = new Path(), out = []
  source.add(line)
  source.moveTo(2, 0)
  source.splineThru([new Vector2(7, 2), new Vector2(8, -1), new Vector2(9, 1.5)])
  source.absellipse(1, 2, 3, 4, 0, 2, true, 0.5)
  const copy = source.clone()
  other.lineTo(50, 60)
  other.copy(source)
  line.v2.set(6, 8)
  source.lineTo(9, 9)
  source.updateArcLengths()
  for (const path of [source, copy, other]) {
    out.push(typeCode(path), path.curves.length, ...path.curves.map(typeCode), path.currentPoint.x, path.getLength())
    for (let i = 0; i < 200; i++) add2(out, path.getPoint(sampleT(i)))
  }
  run('copy', [33], out)
}

function baseCase() {
  const c = new Curve()
  const out = [typeCode(c), c.arcLengthDivisions, flag(c.needsUpdate)]
  c.arcLengthDivisions = 50
  c.needsUpdate = true
  out.push(c.arcLengthDivisions, flag(c.needsUpdate))
  run('curveBase', [25], out)
}

function framesCase() {
  const points = [new Vector3(0, 0, 0), new Vector3(2, 1, 0), new Vector3(2, 0, 2), new Vector3(0, 1, 2)]
  const curve = new CatmullRomCurve3(points, true, 'centripetal', 0.5)
  const out = []
  addFrames(out, curve.computeFrenetFrames(6))
  addFrames(out, curve.computeFrenetFrames(6, true))
  const input = [26, points.length, 1, 0, 0.5]
  for (const p of points) input.push(p.x, p.y, p.z)
  run('frenetFrames', input, out)
}

function interpolantsCase() {
  const params = [0.25, -1.5, 2.0, 3.5, 0.5, -2.0, 1.0, -1.0, 0.0, 0.5, -0.5, 2.0]
  const out = []
  for (let i = 0; i < 200; i++) {
    const t = sampleT(i)
    out.push(CatmullRom(t, params[0], params[1], params[2], params[3]))
    out.push(QuadraticBezier(t, params[4], params[5], params[6]))
    out.push(CubicBezier(t, params[7], params[8], params[9], params[10]))
  }
  run('interpolants', [28, ...params], out)
}

const catmullPositions = [
  new Vector3(-60, -100, 60), new Vector3(-60, 20, 60), new Vector3(-60, 120, 60),
  new Vector3(60, 20, -60), new Vector3(60, -100, -60)
]

ellipse('ellipse default')
ellipse('ellipse circle', 0, 0, 10, 10, 0, Math.PI * 2, false, 0)
ellipse('ellipse rotated partial', 1.5, -2.0, 4.0, 1.25, 0.4, 3.9, false, 0.7)
ellipse('ellipse clockwise', -1.0, 2.5, 2.0, 3.0, 5.2, 0.3, true, -0.4)
ellipse('ellipse same points', 0, 0, 3, 2, 1.0, 1.0, false, 0)
ellipse('ellipse split', 0, 0, 2, 2, 0, Math.PI, true, 0)
arc('arc default')
arc('arc clockwise partial', 1, -2, 3, 0.5, 4.0, true)
arc('arc reversed', -1, 1, 2.5, 5.0, 0.5, false)
line('line diagonal', new Vector2(0, 0), new Vector2(10, 10))
line('line negative', new Vector2(10, 10), new Vector2(-10, 10))
line('line endpoint one', new Vector2(-8, 5), new Vector2(3, -2))
line3('line3 diagonal', new Vector3(0, 0, 0), new Vector3(3, 4, 5))
line3('line3 negative', new Vector3(4, -2, 1), new Vector3(-3, 5, -2))
spline('spline wave', [new Vector2(-10, 0), new Vector2(-5, 5), new Vector2(0, 0), new Vector2(5, -5), new Vector2(10, 0)])
spline('spline two points', [new Vector2(-1, 2), new Vector2(3, -4)])
spline('spline one point', [new Vector2(4, -3)])
spline('spline three points', [new Vector2(0, 0), new Vector2(2, 3), new Vector2(4, 1)])
for (const closed of [false, true]) {
  for (const curveType of ['centripetal', 'chordal', 'catmullrom']) {
    catmull('catmull ' + curveType + (closed ? ' closed' : ' open'), catmullPositions, closed, curveType, 0.5)
  }
}
catmull('catmull tension', catmullPositions, false, 'catmullrom', 0.25)
catmull('catmull repeated', [new Vector3(0, 0, 0), new Vector3(0, 0, 0), new Vector3(1, 2, 3), new Vector3(2, 0, 1)], false, 'centripetal', 0.5)
cubic('cubic 2d', new Vector2(-0, 0), new Vector2(-5, 15), new Vector2(20, 15), new Vector2(10, 0))
cubic('cubic 2d flat', new Vector2(0, 0), new Vector2(1, 2), new Vector2(3, -2), new Vector2(4, 0))
cubic3('cubic 3d', new Vector3(-1, 0, 2), new Vector3(0, 3, -1), new Vector3(2, -2, 4), new Vector3(5, 1, -3))
quadratic('quadratic 2d', new Vector2(-10, 0), new Vector2(20, 15), new Vector2(10, 0))
quadratic('quadratic 2d flat', new Vector2(0, 0), new Vector2(2, 4), new Vector2(4, 0))
quadratic3('quadratic 3d', new Vector3(-1, 2, 0), new Vector3(3, -1, 4), new Vector3(6, 2, -2))
extended('extended catmullrom', catmullPositions, false, 'catmullrom', 0.5)
extended('extended centripetal closed', catmullPositions, true, 'centripetal', 0.5)
pathCase()
curvePathCase()
pathNewCase()
nestedPathCase()
pathSamplesCase()
pathChildCase()
sharedCase()
copyCase()
baseCase()
framesCase()
interpolantsCase()

console.log('curves, paths and interpolants match r188 at 200 sample points each')

function memoryPlateauCase() {
  const batch = () => {
    new Float64Array(e.memory.buffer, inPtr, IN)[0] = 32
    e.sample(inPtr, 1, outPtr, OUT)
  }
  for (let i = 0; i < 100; i++) batch()
  const warmed = e.memory.buffer.byteLength
  for (let i = 0; i < 20000; i++) batch()
  const after = e.memory.buffer.byteLength
  assert.equal(after, warmed, 'disposed paths give their memory back')
}
memoryPlateauCase()
console.log('20,000 disposed paths need no new memory')
for (const use of [0, 1, 2, 5]) {
  const fresh = instance(module)
  assert.throws(() => fresh.stale(use), WebAssembly.RuntimeError, 'use of a disposed curve ' + use)
}
e.stale(3)
{
  const path = new Path().lineTo(2, 3)
  assert.equal(e.stale(4), path.curves[0].getPointAt(0.5).y, 'a segment that the app keeps with retain(), after path.dispose()')
}
console.log('a use of a disposed curve stops the app')
