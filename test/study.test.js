import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { area, box, close, intersect, project, subtract, validatePlot } from '../src/geometry.js'
import { checklist, frontageSetback, plantingPlan, study, toZone } from '../src/study.js'

const load = (name) => JSON.parse(readFileSync(new URL(`../public/data/${name}.geojson`, import.meta.url)))
const zone = toZone(load('y7-21'))
const overlays = load('overlays').features.map((f) => ({ name: f.properties.name, shape: toZone({ features: [f] }) }))
const points = [
  [100.606723671, 13.697845575], [100.606510906, 13.697757330],
  [100.606546747, 13.697605281], [100.606653253, 13.697521815],
  [100.606824755, 13.697612583], [100.606801035, 13.697759840],
].map(project)
const example = { frontage: 0, program: 'condo', width: 8, points, zone, overlays }

test('demo yields two distinct concepts within every modeled floor and area limit', () => {
  const result = study(example)
  assert.ok(Math.abs(result.parcelArea - 804) < 0.02)
  assert.equal(result.concepts.length, 2)
  assert.ok(result.concepts[0].plate > result.concepts[1].plate)
  assert.ok(result.concepts[0].levels < result.concepts[1].levels)
  for (const concept of result.concepts) {
    assert.equal(concept.gfa, concept.plate * concept.levels)
    assert.ok(checklist(concept, result).every(([, pass]) => pass))
    for (const floor of result.floors.slice(0, concept.levels)) {
      assert.ok(area(subtract(concept.shape, floor.shape)) < 0.02)
    }
    const planting = plantingPlan(concept, points, result.frame)
    assert.ok(Math.abs(area(planting) - concept.uncovered / 2) < 0.02)
    assert.ok(area(intersect(planting, concept.shape)) < 0.02)
  }
})

test('street width and use update setbacks, floor geometry and use ceilings', () => {
  assert.deepEqual([5, 10, 20, 21].map(frontageSetback), [3.5, 1, 2, 2])
  const narrow = study({ ...example, width: 5 })
  const wide = study({ ...example, width: 16 })
  assert.ok(narrow.floors[0].area < wide.floors[0].area)
  assert.ok(narrow.floors[4].minimumDepth > wide.floors[4].minimumDepth)
  const office = study({ ...example, program: 'office' })
  assert.equal(office.useArea, 1000)
  assert.equal(office.use.openRatio, 0.10)
  assert.ok(office.concepts.every((concept) => concept.gfa <= 1000))
})

test('concave parcels keep notches empty and allow an inset to split into components', () => {
  const irregular = [[0, 0], [14, 0], [14, 5], [32, 5], [32, 0], [46, 0], [46, 18],
    [32, 18], [32, 9], [14, 9], [14, 18], [0, 18]]
  assert.equal(validatePlot(irregular), '')
  const result = study({ ...example, points: irregular, zone: box(-10, -10, 70, 70), overlays: [] })
  assert.equal(result.floors[2].shape.length, 2)
  for (const floor of result.floors) {
    const world = floor.shape.map((polygon) => polygon.map((ring) => ring.map(result.frame.out)))
    assert.ok(area(subtract(world, [[close(irregular)]])) < 0.02)
  }
})

test('reversed polygon orientation preserves the same frontage geometry', () => {
  const forward = study(example)
  const reversed = study({ ...example, points: [...points].reverse(), frontage: points.length - 2 })
  assert.ok(Math.abs(forward.floors[0].area - reversed.floors[0].area) < 0.02)
})

test('invalid, out-of-zone and overlay-intersecting plots do not produce concepts', () => {
  assert.match(validatePlot([[0, 0], [10, 10], [0, 10], [10, 0]]), /cross/)
  assert.match(validatePlot([[0, 0], [10, 0], [5, 0], [10, 10], [0, 10]]), /overlapping|cross or touch/)
  assert.match(study({ ...example, width: NaN }).error, /right-of-way/)
  assert.match(study({ ...example, zone: box(0, 0, 1, 1) }).error, /Y.7-21/)
  assert.match(study({ ...example, overlays: [{ name: 'Planned road', shape: [[close(points)]] }] }).error, /Planned road/)
})
