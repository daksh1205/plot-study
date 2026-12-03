import { writeFile } from 'node:fs/promises'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { PMTiles } from 'pmtiles'

const release = '2026-11-18.0'
const bucket = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles'
const studyBounds = [100.587, 13.677, 100.621, 13.710]
const tileZoom = 14

function tileAt(lon, lat, z) {
  const n = 2 ** z
  return [
    Math.floor((lon + 180) / 360 * n),
    Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n),
  ]
}

function featureTouchesBounds(tileFeature, x, y, z) {
  const n = 2 ** z
  const [left, top, right, bottom] = tileFeature.bbox().map((v) => v / tileFeature.extent)
  const lon = (pixel) => 360 * (x + pixel) / n - 180
  const lat = (pixel) => Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + pixel) / n))) * 180 / Math.PI
  return lon(right) >= studyBounds[0] && lon(left) <= studyBounds[2] &&
    lat(top) >= studyBounds[1] && lat(bottom) <= studyBounds[3]
}

const jobs = [
  ['buildings', 'building', tileZoom, (p) => !p.is_underground && {
    id: p.id,
    height: p.height || (p.num_floors ? p.num_floors * 3.2 : 7),
    heightSource: p.height ? 'Mapped height' : p.num_floors ? 'Estimated from mapped floors' : 'Assumed 7 m',
  }],
  ['transportation', 'segment', tileZoom, (p) => ['road', 'rail'].includes(p.subtype) && {
    id: p.id, kind: p.subtype, category: p.class || 'unknown',
    name: p['@name'] || '',
  }],
  ['base', 'water', 13, (p) => ({ id: p.id, name: p['@name'] || '' })],
]

await Promise.all(jobs.map(async ([theme, layerName, z, select]) => {
  const pmtiles = new PMTiles(`${bucket}/${release}/${theme}.pmtiles`)
  const [left, bottom] = tileAt(studyBounds[0], studyBounds[1], z)
  const [right, top] = tileAt(studyBounds[2], studyBounds[3], z)
  const features = []
  const seen = new Set()
  for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) {
    const tile = await pmtiles.getZxy(z, x, y)
    if (!tile) continue
    const layer = new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers[layerName]
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i)
      const properties = select(feature.properties)
      if (!properties || !featureTouchesBounds(feature, x, y, z)) continue
      const output = feature.toGeoJSON(x, y, z)
      const geometryKey = JSON.stringify(output.geometry, (_name, value) =>
        typeof value === 'number' ? Math.round(value * 1e7) / 1e7 : value)
      const key = properties.id + geometryKey
      if (seen.has(key)) continue
      seen.add(key)
      features.push({ type: 'Feature', geometry: JSON.parse(geometryKey), properties })
    }
  }
  const output = { type: 'FeatureCollection', attribution: `Overture Maps Foundation · ${release}`, features }
  await writeFile(new URL(`../public/data/${layerName}.geojson`, import.meta.url), JSON.stringify(output))
  console.log(layerName, features.length)
}))
