import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { distance, isPoint, PRIORITY_RADIUS } from '../shared.mjs'

// Each local bucket holds all sites that could be within 200 m of a point in it.
const index = new Map()
const cell = ([lat, lng]) => [Math.floor(lat * 50), Math.floor(lng * 50)]
const records = JSON.parse(
  gunzipSync(readFileSync(new URL('./data/kerala.json.gz', import.meta.url))),
)
for (const site of records) {
  let south = 90,
    north = -90,
    west = 180,
    east = -180
  for (const [lat, lng] of site[2]) {
    south = Math.min(south, lat)
    north = Math.max(north, lat)
    west = Math.min(west, lng)
    east = Math.max(east, lng)
  }
  const [a, b] = cell([south - 0.002, west - 0.002]),
    [c, d] = cell([north + 0.002, east + 0.002])
  for (let y = a; y <= c; y++)
    for (let x = b; x <= d; x++) {
      const key = y + ',' + x
      if (!index.has(key)) index.set(key, [])
      index.get(key).push(site)
    }
}

export function siteDistance(p, shape) {
  if (shape.length === 1) return distance(p, shape[0])
  // Project short edges onto a local plane. Treat the inside of a campus as zero distance.
  const scale = Math.cos((p[0] * Math.PI) / 180)
  let inside = false,
    nearest = Infinity
  for (let i = 1; i < shape.length; i++) {
    const [lat, lng] = shape[i - 1],
      [endLat, endLng] = shape[i]
    const x = (lng - p[1]) * scale,
      y = lat - p[0],
      dx = (endLng - lng) * scale,
      dy = endLat - lat
    if (lat > p[0] !== endLat > p[0] && x - (y * dx) / dy > 0) inside = !inside
    const t = Math.min(1, Math.max(0, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    nearest = Math.min(nearest, distance(p, [lat + t * dy, lng + t * (endLng - lng)]))
  }
  const closed = shape[0][0] === shape.at(-1)[0] && shape[0][1] === shape.at(-1)[1]
  return inside && closed ? 0 : nearest
}

export function nearestSite(p, sites) {
  let closest = null,
    best = Infinity
  for (const [kind, name, shape] of sites) {
    const metres = siteDistance(p, shape)
    if (
      metres <= PRIORITY_RADIUS &&
      (metres < best || (metres === best && name && !closest?.name))
    ) {
      best = metres
      closest = { kind, name: name || '', metres: Math.round(metres) }
    }
  }
  return closest
}

export function localCheck(p) {
  const sites = index.get(cell(p).join(','))
  return sites ? { checked: true, site: nearestSite(p, sites) } : null
}

// Query a coarse map cell, never the exact coordinates or any account data.
const cache = new Map()
async function overpass([y, x]) {
  const padX = Math.min(0.03, 0.002 / Math.cos(((y / 50) * Math.PI) / 180))
  const bounds = [y / 50 - 0.002, x / 50 - padX, (y + 1) / 50 + 0.002, (x + 1) / 50 + padX]
    .map((v) => v.toFixed(5))
    .join(',')
  const kinds = '^(school|hospital|kindergarten|clinic|college|university)$'
  const data =
    '[out:json][timeout:8];(nwr["amenity"~"' +
    kinds +
    '"](' +
    bounds +
    ');nwr["healthcare"~"^(hospital|clinic)$"](' +
    bounds +
    ');way["building"~"' +
    kinds +
    '"](' +
    bounds +
    '););out geom;'
  const r = await fetch(process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'User-Agent': 'CivicLensLocal/1.0 (municipal reporting)' },
    body: new URLSearchParams({ data }),
    signal: AbortSignal.timeout(5500),
  })
  if (!r.ok) throw new Error('Map service unavailable')
  const json = await r.json()
  if (json.remark || !Array.isArray(json.elements)) throw new Error('Incomplete results')
  const sites = []
  for (const e of json.elements) {
    const t = e.tags || {}
    const kind = [t.amenity, t.healthcare, t.building].find((k) => new RegExp(kinds).test(k))
    if (!kind || t.disused === 'yes' || t.abandoned === 'yes') continue
    const paths =
      e.type === 'relation'
        ? e.members.filter((m) => m.role !== 'inner').map((m) => m.geometry)
        : [e.geometry || [e]]
    for (const path of paths) {
      const shape = path?.map((n) => [n?.lat, n?.lon]).filter(isPoint)
      if (shape?.length) sites.push([kind, t['name:en'] || t.name || '', shape])
    }
  }
  return sites
}

export async function checkPlace(p) {
  const local = localCheck(p)
  if (local) return local
  const bucket = cell(p),
    key = bucket.join(',')
  if (!cache.has(key) || cache.get(key).expires < Date.now()) {
    if (cache.size >= 96) cache.delete(cache.keys().next().value)
    const entry = { expires: Date.now() + 86400000 }
    entry.promise = overpass(bucket).catch(() => {
      entry.expires = Date.now() + 30000
      return null
    })
    cache.set(key, entry)
  }
  const sites = await cache.get(key).promise
  return sites ? { checked: true, site: nearestSite(p, sites) } : { checked: false, site: null }
}
