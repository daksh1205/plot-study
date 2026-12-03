import { area, bounds, box, close, edgeBuffer, frontageFrame, intersect, project, subtract, transform, validatePlot } from './geometry.js'

export const zoning = { code: 'Y.7-21', far: 5, osr: 0.06 }
export const programs = {
  condo: { label: 'Condominium', floorHeight: 3.15, openRatio: 0.30, unrestrictedArea: 10_000, widerRoad: 30, widerArea: Infinity },
  office: { label: 'Office', floorHeight: 3.70, openRatio: 0.10, unrestrictedArea: 1000, widerRoad: 16, widerArea: 10_000 },
}

const maxModeledHeight = 22.9
const tolerance = 0.02

export function frontageSetback(width) {
  if (width < 10) return 6 - width / 2
  if (width <= 20) return width / 10
  return 2
}

function profileLimit(height) {
  // Keep the generated concepts in the ordinary-building profile.
  return height >= 15 ? 1000 : 2000
}

function floorPlates(parcel, points, frontage, width, front, levels, floorHeight) {
  const setbacks = new Map()
  const [minX, , maxX, maxY] = bounds(parcel)
  return Array.from({ length: levels }, (_, index) => {
    const top = (index + 1) * floorHeight
    const side = top > 9 || index >= 2 ? 3 : 2
    if (!setbacks.has(side)) {
      const buffers = points.flatMap((point, i) => i === frontage ? [] :
        [edgeBuffer(point, points[(i + 1) % points.length], side)])
      setbacks.set(side, subtract(parcel, ...buffers))
    }
    const minimumDepth = Math.max(front, top / 2 - width)
    const shape = minimumDepth >= maxY ? [] :
      intersect(setbacks.get(side), box(minX - 1, minimumDepth, maxX + 1, maxY + 1))
    return { shape, area: area(shape), top, minimumDepth, side }
  })
}

function inOneZone(parcel, zone) {
  return area(subtract(parcel, zone)) <= 0.001
}

export const toZone = (geojson) => geojson.features.flatMap(({ geometry }) =>
  transform(geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates, project))

export function study({ points, frontage, width, program, zone, overlays = [] }) {
  const error = validatePlot(points)
  if (error) return { error }
  const geographicParcel = [[close(points)]]
  const parcelArea = area(geographicParcel)
  if (!inOneZone(geographicParcel, zone)) return { error: 'Draw the entire parcel within the highlighted Y.7-21 boundary.', parcelArea }
  const overlay = overlays.find(({ shape }) => area(intersect(geographicParcel, shape)) > tolerance)
  if (overlay) return { error: `${overlay.name} intersects this parcel. This case needs separate review.`, parcelArea }
  if (!Number.isInteger(frontage) || frontage < 0 || frontage >= points.length) return { error: 'Select the parcel edge that fronts the public road.', parcelArea }
  if (!Number.isFinite(width) || width < 2 || width > 79) return { error: 'Enter a public right-of-way width between 2 and 79 m.', parcelArea }

  const use = programs[program]
  const frame = frontageFrame(points, frontage)
  const localPoints = points.map(frame.in)
  const parcel = [[close(localPoints)]]
  const front = frontageSetback(width)
  const farArea = parcelArea * zoning.far
  const useArea = width >= use.widerRoad ? use.widerArea : use.unrestrictedArea
  const levels = Math.floor(maxModeledHeight / use.floorHeight)
  const floors = floorPlates(parcel, localPoints, frontage, width, front, levels, use.floorHeight)
  const geometryTotal = floors.reduce((sum, floor) => sum + floor.area, 0)
  const maxArea = Math.min(farArea, useArea)
  const candidates = floors[0]?.area > 0 ? findCandidates({ floors, parcelArea, maxArea, use, frame }) : []
  return {
    frame, parcelArea, front, floors, maxArea, farArea, useArea, width, geometryTotal,
    maxModeledHeight, use, concepts: selectConcepts(candidates),
  }
}

function findCandidates({ floors, parcelArea, maxArea, use, frame }) {
  const [xMin, yMin, xMax, yMax] = bounds(floors[0].shape)
  const dx = xMax - xMin
  const dy = yMax - yMin
  const results = []
  const positions = [0, 0.25, 0.5, 0.75, 1]
  const sizes = [1, 0.87, 0.75, 0.63, 0.51, 0.40, 0.30, 0.22]
  for (const widthRatio of sizes) for (const depthRatio of sizes) {
    const span = dx * widthRatio
    const depth = dy * depthRatio
    const plate = span * depth
    const uncovered = parcelArea - plate
    if (Math.min(span, depth) < 3 || plate > maxArea || uncovered + tolerance < use.openRatio * parcelArea) continue
    // The street-facing side must exceed 1/8 of the perimeter.
    if (span <= (span + depth) / 4) continue
    const cap = Math.min(maxArea, uncovered / zoning.osr)
    for (const alignX of widthRatio === 1 ? [0] : positions) for (const alignY of depthRatio === 1 ? [0] : positions) {
      const x = xMin + (dx - span) * alignX
      const y = yMin + (dy - depth) * alignY
      if (y > 20 || x + span <= 0 || x >= frame.length) continue
      const overlap = Math.min(x + span, frame.length) - Math.max(x, 0)
      if (overlap <= (span + depth) / 4) continue
      const shape = box(x, y, x + span, y + depth)
      if (area(subtract(shape, floors[0].shape)) > tolerance) continue
      for (const [i, floor] of floors.entries()) {
        const gfa = plate * (i + 1)
        if (gfa > cap || gfa > profileLimit(floor.top) ||
          (i > 0 && area(subtract(shape, floor.shape)) > tolerance)) break
        results.push({ shape, plate, gfa, uncovered, levels: i + 1, height: floor.top, y, overlap, span, depth, floor })
      }
    }
  }
  return results
}

function selectConcepts(candidates) {
  if (candidates.length === 0) return []
  const compact = candidates.reduce((best, next) =>
    next.levels > best.levels || (next.levels === best.levels && next.gfa > best.gfa) ? next : best)
  const broadCandidates = candidates.filter((candidate) =>
    candidate.levels < compact.levels && candidate.plate > compact.plate * 1.08)
  const distinctCandidates = candidates.filter((candidate) =>
    candidate.levels !== compact.levels || Math.abs(candidate.plate - compact.plate) > compact.plate * 0.08)
  const alternatives = broadCandidates.length ? broadCandidates : distinctCandidates
  if (!alternatives.length) return [{ ...compact, name: 'Compact block' }]
  const broad = alternatives.reduce((best, next) => next.gfa > best.gfa ? next : best)
  return [{ ...broad, name: 'Broad block' }, { ...compact, name: 'Compact block' }]
}

export function checklist(concept, result) {
  const { parcelArea, farArea, useArea, use, width } = result
  return [
    ['Floor area ratio', concept.gfa <= farArea + tolerance, `${(concept.gfa / parcelArea).toFixed(2)} / ${zoning.far.toFixed(2)}`],
    ['Uncovered open space', concept.uncovered >= use.openRatio * parcelArea - tolerance,
      `${(100 * concept.uncovered / parcelArea).toFixed(1)}% of parcel / ${100 * use.openRatio}% minimum`],
    ['Zoning open-space ratio', concept.uncovered >= concept.gfa * zoning.osr - tolerance,
      `${(100 * concept.uncovered / concept.gfa).toFixed(1)}% of GFA / ${100 * zoning.osr}% baseline`],
    ['Street-facing facade', concept.overlap > (concept.span + concept.depth) / 4 && concept.y <= 20,
      `${concept.overlap.toFixed(1)} m along road · ${concept.y.toFixed(1)} m deep`],
    ['Setbacks and height plane', concept.y + tolerance >= Math.max(result.front, concept.height / 2 - width) &&
      area(subtract(concept.shape, concept.floor.shape)) <= tolerance, `${concept.height.toFixed(1)} m to roof`],
    ['Use and building class', concept.gfa <= Math.min(useArea, profileLimit(concept.height)) && concept.height < 23,
      'Ordinary building · one public frontage'],
  ]
}

export function plantingPlan(concept, points, frame) {
  const parcel = [[close(points.map(frame.in))]]
  const open = subtract(parcel, concept.shape)
  const target = area(open) / 2
  const [minX, minY, maxX, maxY] = bounds(open)
  let low = minY
  let high = maxY
  let planting = open
  for (let step = 0; step < 20; step++) {
    const y = (low + high) / 2
    const strip = intersect(open, box(minX - 1, y, maxX + 1, maxY + 1))
    if (area(strip) >= target) {
      planting = strip
      low = y
    } else {
      high = y
    }
  }
  return planting
}
