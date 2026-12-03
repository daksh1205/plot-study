import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import './style.css'
import { area, bounds, close, distance, project, transform, unproject } from './geometry.js'
import { checklist, plantingPlan, study, toZone, zoning } from './study.js'

maplibregl.setWorkerUrl(workerUrl)

const demo = [
  [100.606723671, 13.697845575], [100.606510906, 13.697757330],
  [100.606546747, 13.697605281], [100.606653253, 13.697521815],
  [100.606824755, 13.697612583], [100.606801035, 13.697759840],
]
const siteCenter = [100.60667, 13.69769]
const demoRoad = { id: '73e970e0-a621-48e0-813c-3c191429a3ca', label: 'Sukhumvit Soi 97' }
const localData = (name) => `${import.meta.env.BASE_URL}data/${name}.geojson`
const attribution = '<a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener">Overture Maps · © OpenStreetMap contributors</a> · <a href="https://new-migrate.data.go.th/en/dataset/lup_polygon" target="_blank" rel="noopener">BMA</a>'
const element = (id) => document.getElementById(id)
const empty = () => ({ type: 'FeatureCollection', features: [] })
const collection = (features) => ({ type: 'FeatureCollection', features })
const feature = (type, coordinates, properties = {}) => ({ type: 'Feature', geometry: { type, coordinates }, properties })
const number = (value, digits = 0) => new Intl.NumberFormat('en', { maximumFractionDigits: digits }).format(value)
const sqm = (value, digits = 0) => `${number(value, digits)} m²`
const state = {
  plot: demo.map(project), drawing: [], demo: true, frontage: 0, road: demoRoad,
  pick: false, edit: false, mode: 'envelope', view3d: true, zone: null,
}

let map
let mapReady = false
let markers = []
let calculation = null
let lastOverlayStatus = ''

function setData(id, features) {
  map?.getSource(id)?.setData(collection(features))
}

function mapStyle() {
  const isLocal = ['match', ['get', 'category'], ['primary', 'secondary', 'tertiary', 'trunk', 'motorway'], true, false]
  const widths = (extra = 0) => ['interpolate', ['linear'], ['zoom'],
    13, ['case', isLocal, 2.2 + extra, 0.7 + extra],
    19, ['case', isLocal, 22 + extra, 7.3 + extra]]
  const line = (id, source, color, width, extra = {}) => ({
    id, type: 'line', source, paint: { 'line-color': color, 'line-width': width }, ...extra,
  })
  return {
    version: 8,
    light: { anchor: 'map', color: '#f0fff3', position: [1.5, 205, 35], intensity: 0.45 },
    sources: {
      water: { type: 'geojson', data: localData('water'), tolerance: 0.65 },
      roads: { type: 'geojson', data: localData('segment'), tolerance: 0.6, attribution },
      buildings: { type: 'geojson', data: localData('building'), tolerance: 0.65 },
      zone: { type: 'geojson', data: localData('y7-21') },
      overlays: { type: 'geojson', data: localData('overlays') },
      parcel: { type: 'geojson', data: empty() },
      planting: { type: 'geojson', data: empty() },
      lines: { type: 'geojson', data: empty() },
      mass: { type: 'geojson', data: empty() },
      sketch: { type: 'geojson', data: empty() },
    },
    layers: [
      { id: 'base', type: 'background', paint: { 'background-color': '#293b33' } },
      { id: 'water', type: 'fill', source: 'water', paint: { 'fill-color': '#264d53' } },
      { id: 'zone-wash', type: 'fill', source: 'zone', paint: { 'fill-color': '#759a73', 'fill-opacity': 0.12 } },
      { ...line('zone-boundary', 'zone', '#90b485', 1.5), paint: { 'line-color': '#90b485', 'line-width': 1.5, 'line-dasharray': [5, 4] } },
      { id: 'overlay-wash', type: 'fill', source: 'overlays', paint: { 'fill-color': '#c28a57', 'fill-opacity': 0.13 } },
      line('roads-outline', 'roads', '#182b23', widths(2), { filter: ['==', ['get', 'kind'], 'road'] }),
      line('roads-line', 'roads', '#6d7c68', widths(), { filter: ['==', ['get', 'kind'], 'road'] }),
      { ...line('rail', 'roads', '#a9ab82', 2), filter: ['==', ['get', 'kind'], 'rail'],
        paint: { 'line-color': '#a9ab82', 'line-width': 2, 'line-dasharray': [3, 2] } },
      { id: 'buildings-flat', type: 'fill', source: 'buildings', layout: { visibility: 'none' },
        paint: { 'fill-color': '#6c8275', 'fill-outline-color': '#254236', 'fill-opacity': 0.84 } },
      { id: 'context', type: 'fill-extrusion', source: 'buildings', minzoom: 14,
        paint: { 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-color': '#80948a', 'fill-extrusion-opacity': 0.88 } },
      line('road-hit', 'roads', 'rgba(0,0,0,0.01)', 18, { filter: ['==', ['get', 'kind'], 'road'] }),
      line('road-selected', 'roads', '#e0be78', widths(2), { filter: ['==', ['get', 'id'], demoRoad.id] }),
      { id: 'parcel-fill', type: 'fill', source: 'parcel',
        paint: { 'fill-color': '#7cda90', 'fill-opacity': 0.20 } },
      { id: 'planting', type: 'fill', source: 'planting',
        paint: { 'fill-color': '#b5db70', 'fill-opacity': 0.56 } },
      { ...line('parcel-outline', 'parcel', '#b8ffab', 2.6), paint: { 'line-color': '#b8ffab', 'line-width': 2.6, 'line-dasharray': [2.5, 1.5] } },
      { id: 'massing-flat', type: 'fill', source: 'mass', layout: { visibility: 'none' },
        filter: ['==', ['get', 'base'], 0], paint: { 'fill-color': '#61bc85', 'fill-opacity': 0.5 } },
      { id: 'massing', type: 'fill-extrusion', source: 'mass',
        paint: { 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-opacity': 0.64 } },
      line('frontage', 'lines', '#ffe0a2', 4, { filter: ['==', ['get', 'role'], 'frontage'] }),
      { ...line('build-line', 'lines', '#69e3a1', 2), filter: ['==', ['get', 'role'], 'setback'],
        paint: { 'line-color': '#69e3a1', 'line-width': 2, 'line-dasharray': [2, 1] } },
      { ...line('sketch-line', 'sketch', '#c7ffb2', 2), filter: ['==', ['geometry-type'], 'LineString'] },
      { id: 'sketch-vertices', type: 'circle', source: 'sketch', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-color': '#c7ffb2', 'circle-radius': 5, 'circle-stroke-color': '#1c3929', 'circle-stroke-width': 1.5 } },
    ],
  }
}

async function getGeoJSON(name) {
  const response = await fetch(localData(name))
  if (!response.ok) throw new Error(`Could not load ${name} (${response.status})`)
  return response.json()
}

function updateModelMap() {
  if (!mapReady) return
  const plot = state.plot.map(unproject)
  setData('parcel', plot.length > 2 ? [feature('Polygon', [close(plot)])] : [])
  const frontage = state.frontage < plot.length
    ? [feature('LineString', [plot[state.frontage], plot[(state.frontage + 1) % plot.length]], { role: 'frontage' })] : []
  map.setFilter('road-selected', ['==', ['get', 'id'], state.road?.id ?? ''])
  const result = calculation
  if (!result || result.error) {
    setData('lines', frontage)
    setData('mass', [])
    setData('planting', [])
    return
  }
  const selected = result.concepts[state.mode]
  const world = (point) => unproject(result.frame.out(point))
  const planting = selected ? transform(plantingPlan(selected, state.plot, result.frame), world) : []
  setData('planting', planting.map((coordinates) => feature('Polygon', coordinates)))
  const cuts = transform(result.floors[0]?.shape ?? [], world).flatMap((poly) =>
    poly.map((ring) => feature('LineString', ring, { role: 'setback' })))
  setData('lines', [...frontage, ...cuts])
  const floors = selected ? result.floors.slice(0, selected.levels) : result.floors
  const colors = selected ? ['#5bbb8c', '#9be6a9'] : ['#65b99c', '#93d4ad']
  const mass = floors.flatMap((floor, index) => transform(selected?.shape ?? floor.shape, world)
    .map((coordinates) => feature('Polygon', coordinates, {
      base: index ? floors[index - 1].top : 0,
      top: floor.top - (selected ? 0.07 : 0),
      color: colors[index % 2],
    })))
  setData('mass', mass)
}

function status(message, warning = false) {
  element('result-status').textContent = message
  element('result-status').classList.toggle('warning', warning)
}

const metric = (label, value) => `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`
const rule = (label, value) => `<div class="rule-line"><span>${label}</span><b>${value}</b></div>`

function showChoice() {
  const result = calculation
  const options = result?.concepts ?? []
  if (state.mode !== 'envelope' && !options[state.mode]) state.mode = 'envelope'
  element('concept-tabs').innerHTML = [
    ['envelope', 'Envelope'], ...options.map((concept, index) => [index, concept.name]),
  ].map(([key, name]) => `<button type="button" data-view="${key}" aria-pressed="${String(state.mode) === String(key)}">${name}</button>`).join('')
  const concept = options[state.mode]
  element('legend-mass').textContent = concept ? concept.name : 'Buildable envelope'
  element('legend-planting').hidden = !concept
  if (!concept) {
    const note = result?.error ? '' : options.length
      ? 'The stepped envelope shows where each floor can sit. Floor-area and open-space limits apply to each concept.'
      : 'No ordinary-building concept fits these inputs. Try a wider parcel or check the frontage and its public width.'
    element('concept-details').innerHTML = `${note ? `<p class="concept-intro">${note}</p>` : ''}${
      options.map((option, i) => `<button type="button" class="option-card" data-view="${i}">
      <span class="shape-mark" aria-hidden="true">${i === 0 ? '▰' : '▥'}</span><span><b>${option.name}</b><small>${option.levels} floors · ${number(option.height, 1)} m</small></span><strong>${sqm(option.gfa)}</strong></button>`).join('')
    }${result?.geometryTotal ? `<details class="floor-details"><summary>Envelope by floor</summary><table>
      <thead><tr><th>Floor</th><th>Buildable plate</th><th>Top</th></tr></thead><tbody>
      ${result.floors.map((floor, i) => `<tr><td>${i + 1}</td><td>${sqm(floor.area, 1)}</td><td>${number(floor.top, 2)} m</td></tr>`).join('')}
      </tbody></table></details>` : ''}`
    return
  }
  const planting = concept.uncovered / 2
  element('concept-details').innerHTML = `
    <div class="concept-head"><h3>${concept.name}</h3><strong>${sqm(concept.gfa)}</strong></div>
    <p class="concept-intro">${concept.levels} floors · ${number(concept.height, 1)} m to roof · ${sqm(planting)} reserved for planting</p>
    ${checklist(concept, result).map(([label, passes, detail]) => `<div class="check"><div>${label}<small>${detail}</small></div><span class="${passes ? 'pass' : 'fail'}">${passes ? 'Pass' : 'Fail'}</span></div>`).join('')}
    <details class="floor-details"><summary>Floor area schedule</summary><table><thead><tr><th>Floor</th><th>Area</th><th>Top</th></tr></thead><tbody>
    ${result.floors.slice(0, concept.levels).map((floor, i) => {
      const displayedArea = (Math.round(concept.plate * (i + 1) * 100) - Math.round(concept.plate * i * 100)) / 100
      return `<tr><td>${i + 1}</td><td>${sqm(displayedArea, 2)}</td><td>${number(floor.top, 2)} m</td></tr>`
    }).join('')}
    <tr><th>Total</th><th>${sqm(concept.gfa, 2)}</th><td></td></tr></tbody></table></details>`
}

function recalculate() {
  if (!state.zone) return
  const frontage = state.frontage
  const width = element('road-width').valueAsNumber
  calculation = study({ points: state.plot, frontage, width, program: element('program').value, zone: state.zone, overlays: state.overlays })
  const result = calculation
  element('parcel-size').textContent = result.parcelArea ? sqm(result.parcelArea) : '—'
  if (result.error) {
    status(result.error, true)
    element('metrics').innerHTML = result.parcelArea ? metric('Parcel area', sqm(result.parcelArea)) : ''
    element('descriptors').innerHTML = ''
  } else {
    const highest = result.floors.findLast((floor) => floor.area > 0)?.top
    status(result.concepts.length ? 'Concepts pass the modeled checks.' : 'No concepts fit the modeled checks.', !result.concepts.length)
    element('metrics').innerHTML = metric('Parcel area', sqm(result.parcelArea)) +
      metric('FAR limit', sqm(result.farArea)) + metric('Footprint at first floor', sqm(result.floors[0].area)) +
      metric('Highest modeled floor', highest ? `${number(highest, 1)} m` : '—')
    element('descriptors').innerHTML =
      rule('Zoning FAR / OSR', `${zoning.far}:1 / ${zoning.osr * 100}%`) +
      rule('Use and FAR area ceiling', sqm(result.maxArea)) +
      rule('Street / side setbacks', `${number(result.front, 2)} m / 2–3 m`) +
      rule('Open space by site area', `${result.use.openRatio * 100}% min.`) +
      rule('Street height plane', '2 × opposite-edge distance')
  }
  showChoice()
  updateModelMap()
}

let pendingFrame
function queueCalculation() {
  if (pendingFrame) return
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = undefined
    recalculate()
  })
}

function renderEdges() {
  element('edge').replaceChildren()
  for (let i = 0; i < state.plot.length; i++) {
    const label = `Edge ${i + 1} · ${number(distance(state.plot[i], state.plot[(i + 1) % state.plot.length]), 1)} m`
    element('edge').add(new Option(label, i))
  }
  element('edge').selectedIndex = state.frontage
}

function updateControls() {
  renderEdges()
  element('parcel-name').textContent = state.demo ? 'Sukhumvit Soi 97 study' : 'Custom parcel'
  element('parcel-note').textContent = state.demo ? 'Illustrative boundary on a real site.' : 'Boundary drawn on the map.'
  element('road-name').textContent = state.road?.label ?? 'Choose the frontage road'
  element('road-note').textContent = state.demo
    ? '8 m is a study assumption. Confirm against a survey or road record.'
    : 'Use the legal public right-of-way width from a survey or road record.'
  element('edit').disabled = state.plot.length < 3 || state.draw
  element('edit').setAttribute('aria-pressed', Boolean(state.edit))
  element('draw').setAttribute('aria-pressed', Boolean(state.draw))
  element('pick-road').disabled = state.draw
  element('pick-road').setAttribute('aria-pressed', state.pick)
  element('draw-actions').hidden = !state.draw
  element('draw-help').hidden = !state.draw
  element('finish').disabled = state.drawing.length < 3
  element('undo').disabled = !state.drawing.length
  element('draw-help').textContent = `${state.drawing.length} corners. Select points on the map, then finish.`
  const instruction = state.draw ? 'Click to add corners. Enter closes the parcel.' :
    state.pick ? 'Select the actual frontage road on the map.' :
      state.edit ? 'Drag the highlighted corners. Use arrow keys on a focused corner for fine adjustment.' : ''
  element('map-instruction').hidden = !instruction
  element('map-instruction').textContent = instruction
  if (map) map.getCanvas().style.cursor = state.draw || state.pick ? 'crosshair' : ''
}

function updateSketch() {
  const points = state.drawing.map(unproject)
  const features = points.map((point) => feature('Point', point))
  if (points.length > 1) features.push(feature('LineString', points.length > 2 ? close(points) : points))
  setData('sketch', features)
}

function focusParcel() {
  if (!map) return
  const box = state.plot.length ? bounds([[close(state.plot)]]) : null
  const center = box ? unproject([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]) : siteCenter
  map.easeTo({ center, zoom: 17.9, pitch: state.view3d ? 53 : 0, bearing: state.view3d ? -32 : 0, duration: 420 })
}

function editMarkers() {
  markers.forEach((marker) => marker.remove())
  markers = []
  if (!state.edit || !mapReady) return
  state.plot.forEach((point, i) => {
    const vertex = document.createElement('button')
    vertex.type = 'button'
    vertex.className = 'vertex'
    vertex.setAttribute('aria-label', `Move parcel corner ${i + 1}`)
    const marker = new maplibregl.Marker({ element: vertex, draggable: true }).setLngLat(unproject(point)).addTo(map)
    marker.on('drag', () => {
      state.plot[i] = project(marker.getLngLat().toArray())
      state.demo = false
      queueCalculation()
    })
    marker.on('dragend', updateControls)
    vertex.addEventListener('keydown', (event) => {
      const direction = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key]
      if (!direction) return
      event.preventDefault()
      state.plot[i] = state.plot[i].map((value, j) => value + direction[j] * (event.shiftKey ? 2 : 0.25))
      marker.setLngLat(unproject(state.plot[i]))
      state.demo = false
      updateControls()
      queueCalculation()
    })
    markers.push(marker)
  })
}

function switchView(threeD) {
  state.view3d = threeD
  element('view-2d').setAttribute('aria-pressed', !threeD)
  element('view-3d').setAttribute('aria-pressed', threeD)
  if (!mapReady) return
  for (const id of ['context', 'massing']) map.setLayoutProperty(id, 'visibility', threeD ? 'visible' : 'none')
  for (const id of ['buildings-flat', 'massing-flat']) map.setLayoutProperty(id, 'visibility', threeD ? 'none' : 'visible')
  map.easeTo({ pitch: threeD ? 53 : 0, bearing: threeD ? -32 : 0, duration: 360 })
}

function nearestEdge(road) {
  const segments = road.geometry.type === 'MultiLineString' ? road.geometry.coordinates : [road.geometry.coordinates]
  const lines = segments.map((line) => line.map(project))
  let best = { score: Infinity, index: 0 }
  for (const [index, a] of state.plot.entries()) {
    const b = state.plot[(index + 1) % state.plot.length]
    const mid = a.map((value, j) => (value + b[j]) / 2)
    const parcelVec = b.map((value, j) => value - a[j])
    for (const line of lines) for (let j = 1; j < line.length; j++) {
      const start = line[j - 1]
      const vec = line[j].map((value, p) => value - start[p])
      const length = Math.hypot(...vec)
      if (!length) continue
      const t = Math.max(0, Math.min(1, vec.reduce((sum, v, p) => sum + v * (mid[p] - start[p]), 0) / length ** 2))
      const alignment = Math.abs(vec.reduce((sum, v, p) => sum + v * parcelVec[p], 0)) / (length * Math.hypot(...parcelVec))
      const score = distance(mid, start.map((v, p) => v + t * vec[p])) + 20 * (1 - alignment)
      if (score < best.score) best = { score, index }
    }
  }
  return best.index
}

function finishPlot() {
  if (!state.draw || state.drawing.length < 3) return
  state.plot = state.drawing
  state.drawing = []
  state.draw = false
  state.demo = false
  state.frontage = 0
  state.road = null
  element('road-width').value = ''
  updateSketch()
  updateControls()
  recalculate()
}

function enableInteractions() {
  element('draw').onclick = () => {
    if (state.draw) return
    state.draw = true
    state.pick = false
    state.edit = false
    state.drawing = []
    editMarkers()
    switchView(false)
    updateControls()
    if (window.innerWidth <= 575) element('map').scrollIntoView({ block: 'center' })
  }
  element('undo').onclick = () => { state.drawing.pop(); updateSketch(); updateControls() }
  element('finish').onclick = finishPlot
  element('cancel').onclick = () => { state.draw = false; state.drawing = []; updateSketch(); updateControls() }
  element('edit').onclick = () => { state.edit = !state.edit; state.pick = false; editMarkers(); updateControls() }
  element('pick-road').onclick = () => {
    state.pick = !state.pick
    state.edit = false
    editMarkers()
    if (state.pick) switchView(false)
    updateControls()
    if (state.pick && window.innerWidth <= 575) element('map').scrollIntoView({ block: 'center' })
  }
  element('reset').onclick = () => {
    Object.assign(state, { plot: demo.map(project), drawing: [], draw: false, demo: true, frontage: 0, road: demoRoad, mode: 'envelope', pick: false, edit: false })
    element('road-width').value = 8
    element('program').value = 'condo'
    updateSketch()
    editMarkers()
    updateControls()
    switchView(true)
    recalculate()
    focusParcel()
  }
  element('edge').onchange = (event) => { state.frontage = Number(event.target.value); recalculate() }
  element('road-width').oninput = queueCalculation
  element('program').onchange = recalculate
  element('view-2d').onclick = () => switchView(false)
  element('view-3d').onclick = () => switchView(true)
  element('focus').onclick = focusParcel
  document.querySelector('.header-link').onclick = () => { element('method').open = true }
  for (const id of ['concept-tabs', 'concept-details']) element(id).onclick = (event) => {
    const button = event.target.closest('button[data-view]')
    if (!button) return
    state.mode = button.dataset.view === 'envelope' ? 'envelope' : Number(button.dataset.view)
    showChoice()
    updateModelMap()
    element('concept-tabs').querySelector('[aria-pressed="true"]')?.focus()
  }
  document.addEventListener('keydown', (e) => {
    if (!state.draw || ['INPUT', 'SELECT', 'BUTTON'].includes(e.target.tagName)) return
    if (e.key === 'Enter') finishPlot()
    if (e.key === 'Escape') element('cancel').click()
  })
}

async function initialize() {
  enableInteractions()
  updateControls()
  try {
    const [boundary, overlays] = await Promise.all([getGeoJSON('y7-21'), getGeoJSON('overlays')])
    state.zone = toZone(boundary)
    state.overlays = overlays.features.map((item) => ({ shape: toZone(collection([item])), name: item.properties.name }))
    recalculate()
  } catch {
    status('The official study boundary or overlays could not load. Reload to retry.', true)
  }
  try {
    map = new maplibregl.Map({
      container: 'map', style: mapStyle(), center: siteCenter, zoom: 17.9, pitch: 53, bearing: -32,
      minZoom: 13.5, maxZoom: 21.5, maxBounds: [[100.585, 13.675], [100.623, 13.713]],
      maxPitch: 72, attributionControl: { compact: true },
    })
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
    map.on('error', (event) => {
      const message = event.error?.message || 'Some map data could not load.'
      if (message === lastOverlayStatus) return
      lastOverlayStatus = message
      element('map-error').textContent = 'Some map context could not load. Reload to retry.'
      element('map-error').hidden = false
    })
    map.on('load', () => {
      mapReady = true
      updateModelMap()
      updateSketch()
      if (!state.view3d) switchView(false)
    })
    map.on('click', (event) => {
      if (!mapReady) return
      if (state.draw) {
        if (state.drawing.length < 80) state.drawing.push(project(event.lngLat.toArray()))
        updateSketch()
        updateControls()
        return
      }
      if (!state.pick) return
      const selected = map.queryRenderedFeatures(event.point, { layers: ['road-hit'] })[0]
      if (!selected) {
        element('map-instruction').textContent = 'No mapped road here. Click the centerline of a visible road.'
        return
      }
      state.road = { id: selected.properties.id, label: selected.properties.name || 'Unnamed mapped road' }
      state.frontage = nearestEdge(selected)
      state.pick = false
      state.demo = false
      element('road-width').value = ''
      updateControls()
      recalculate()
      element('road-width').focus()
    })
  } catch {
    element('map-error').textContent = 'This browser could not start the 3D map. Check WebGL support and reload.'
    element('map-error').hidden = false
  }
}

initialize()
