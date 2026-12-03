import clipping from 'polygon-clipping'
import proj4 from 'proj4'

const utm = proj4('EPSG:4326', '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs')
const origin = utm.forward([100.606, 13.698])

export const project = (point) => utm.forward(point).map((v, i) => v - origin[i])
export const unproject = (point) => utm.inverse(point.map((v, i) => v + origin[i]))
export const close = (ring) => [...ring, ring[0]]
export const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

function signedArea(ring) {
  return ring.slice(1).reduce((sum, p, i) => sum + ring[i][0] * p[1] - ring[i][1] * p[0], 0) / 2
}

export function area(geometry) {
  return geometry.reduce((sum, polygon) => sum + Math.abs(signedArea(polygon[0])) -
    polygon.slice(1).reduce((holes, ring) => holes + Math.abs(signedArea(ring)), 0), 0)
}

const snap = (shape) => transform(shape, (point) => point.map((v) => Math.round(v * 1000) / 1000))

export const intersect = (left, right) => left.length && right.length ? clipping.intersection(snap(left), snap(right)) : []
export const subtract = (left, ...right) => left.length
  ? clipping.difference(snap(left), ...right.filter((shape) => shape.length).map(snap))
  : []

function segmentsMeet(a, b, c, d) {
  const epsilon = 1e-7
  const between = (v, x, y) => v >= Math.min(x, y) - epsilon && v <= Math.max(x, y) + epsilon
  const onSegment = (p, q, r) => Math.abs(cross(p, q, r)) < epsilon &&
    between(r[0], p[0], q[0]) && between(r[1], p[1], q[1])
  return (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) ||
    onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b)
}

export function validatePlot(points) {
  if (points.length < 3) return 'Draw at least three parcel corners.'
  if (points.length > 80) return 'Use up to 80 parcel corners.'
  if (points.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return 'Use valid map coordinates.'
  const ring = close(points)
  const count = points.length
  for (let i = 0; i < count; i++) {
    if (distance(ring[i], ring[i + 1]) < 0.20) return 'Keep parcel corners at least 20 cm apart.'
    const previous = points[(i - 1 + count) % count]
    const next = ring[i + 1]
    if (Math.abs(cross(previous, ring[i], next)) < 1e-7 &&
      (previous[0] - ring[i][0]) * (next[0] - ring[i][0]) + (previous[1] - ring[i][1]) * (next[1] - ring[i][1]) > 0) {
      return 'Remove overlapping parcel edges.'
    }
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue
      if (segmentsMeet(ring[i], ring[i + 1], ring[j], ring[j + 1])) return 'Parcel edges cross or touch. Adjust the corners.'
    }
  }
  if (Math.abs(signedArea(ring)) < 1) return 'The parcel must cover at least 1 m².'
  return ''
}

export function frontageFrame(points, index) {
  const a = points[index]
  const b = points[(index + 1) % points.length]
  const length = distance(a, b)
  const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  const side = Math.sign(signedArea(close(points)))
  const n = [-u[1] * side, u[0] * side]
  return {
    length,
    in: ([x, y]) => [(x - a[0]) * u[0] + (y - a[1]) * u[1], (x - a[0]) * n[0] + (y - a[1]) * n[1]],
    out: ([u0, n0]) => [a[0] + u0 * u[0] + n0 * n[0], a[1] + u0 * u[1] + n0 * n[1]],
  }
}

export function box(x1, y1, x2, y2) {
  return [[close([[x1, y1], [x2, y1], [x2, y2], [x1, y2]])]]
}

export function bounds(geometry) {
  const result = [Infinity, Infinity, -Infinity, -Infinity]
  for (const polygon of geometry) for (const ring of polygon) for (const [x, y] of ring) {
    result[0] = Math.min(result[0], x)
    result[1] = Math.min(result[1], y)
    result[2] = Math.max(result[2], x)
    result[3] = Math.max(result[3], y)
  }
  return result
}

export const transform = (shape, convert) => shape.map((polygon) => polygon.map((ring) => ring.map(convert)))

export function edgeBuffer(a, b, radius) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
  const steps = 12
  // Circumscribe the arc so discretizing it never shrinks the clearance.
  const outer = radius / Math.cos(Math.PI / (2 * steps))
  const round = (p, start) => Array.from({ length: steps + 1 }, (_, index) => {
    const theta = start + index * Math.PI / steps
    return [p[0] + outer * Math.cos(theta), p[1] + outer * Math.sin(theta)]
  })
  return [[close([...round(a, angle + Math.PI / 2), ...round(b, angle - Math.PI / 2)])]]
}
