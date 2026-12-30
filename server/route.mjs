import { distance, point } from '../shared.mjs'

// Held–Karp for a fixed origin with optional return. Road costs may be asymmetric.
export function optimize(costs, roundTrip = false) {
  const n = costs.length - 1
  if (n < 1 || n > 12) throw new RangeError('Choose 1–12 stops.')
  const full = (1 << n) - 1
  const dp = new Float64Array((full + 1) * n).fill(Infinity)
  const parent = new Int8Array(dp.length).fill(-1)
  for (let j = 0; j < n; j++) dp[(1 << j) * n + j] = costs[0][j + 1]
  for (let mask = 1; mask <= full; mask++) {
    for (let j = 0; j < n; j++) {
      if (!(mask & (1 << j))) continue
      const prev = mask ^ (1 << j)
      const idx = mask * n + j
      for (let k = 0; k < n; k++) {
        if (!(prev & (1 << k))) continue
        const value = dp[prev * n + k] + costs[k + 1][j + 1]
        if (value < dp[idx]) {
          dp[idx] = value
          parent[idx] = k
        }
      }
    }
  }
  let total = Infinity,
    end = -1
  for (let j = 0; j < n; j++) {
    const value = dp[full * n + j] + (roundTrip ? costs[j + 1][0] : 0)
    if (value < total) {
      total = value
      end = j
    }
  }
  if (end === -1) throw new Error('No connected route')
  const order = []
  let mask = full
  while (end !== -1) {
    order.unshift(end + 1)
    const prev = parent[mask * n + end]
    mask ^= 1 << end
    end = prev
  }
  return { order, total }
}

const pathOf = (points) =>
  points.map(([lat, lng]) => lng.toFixed(6) + ',' + lat.toFixed(6)).join(';')
async function osrm(path) {
  const url = process.env.OSRM_URL || 'https://router.project-osrm.org'
  const response = await fetch(url + '/' + path, {
    signal: AbortSignal.timeout(6500),
    headers: { 'User-Agent': 'CivicLens/1.0 local route planner' },
  })
  if (!response.ok) throw new Error('Router unavailable')
  const result = await response.json()
  if (result.code !== 'Ok') throw new Error('No road route')
  return result
}

export async function planRoute(start, reports, roundTrip, router = osrm) {
  const stops = [start, ...reports.map(point)]
  const path = (order) => [start, ...order.map((i) => stops[i]), ...(roundTrip ? [start] : [])]
  const ids = (order) => order.map((i) => reports[i - 1].id)
  function compare(costs) {
    const { order, total } = optimize(costs, roundTrip)
    const baseline =
      reports.reduce((sum, _, i) => sum + costs[i][i + 1], 0) + (roundTrip ? costs.at(-1)[0] : 0)
    return { order, total, saved: Number.isFinite(baseline) ? Math.max(0, baseline - total) : null }
  }
  try {
    const matrix = await router('table/v1/driving/' + pathOf(stops) + '?annotations=duration')
    const { order, saved } = compare(matrix.durations.map((row) => row.map((v) => v ?? Infinity)))
    const data = await router(
      'route/v1/driving/' + pathOf(path(order)) + '?overview=full&geometries=geojson&steps=false',
    )
    const route = data.routes[0]
    return {
      mode: 'driving',
      savedSeconds: saved,
      ids: ids(order),
      metres: route.distance,
      seconds: route.duration,
      legs: route.legs.map((l) => ({ metres: l.distance, seconds: l.duration })),
      geometry: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    }
  } catch {
    const { order, total, saved } = compare(stops.map((a) => stops.map((b) => distance(a, b))))
    const geometry = path(order)
    return {
      mode: 'direct',
      savedMetres: saved,
      ids: ids(order),
      metres: total,
      geometry,
      legs: geometry.slice(1).map((p, i) => ({ metres: distance(geometry[i], p) })),
    }
  }
}
