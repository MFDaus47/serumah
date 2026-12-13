import { liveWorkplaces, pool } from './calc'
import { scoreGrid, type Plan, type Reach, type Spot } from './areas'
import type { Settings, Tenant, Workplace } from '../types'

/**
 * "Best areas" by car: the same plan as by train, built from how far you can drive from each workplace at the evening rush
 * (TomTom's reachable range, asked for a few time budgets). A spot's time to a workplace is the smallest budget whose outline
 * it sits inside, so it is "within 30 min", not a measured minute count. A spot outside any workplace's biggest outline is not comparable.
 */
export interface Range { minutes: number; ring: [number, number][] }

/** Is the point inside the outline? (ray casting, y = lat, x = lng) */
function inside(lat: number, lng: number, ring: [number, number][]) {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ya, xa] = ring[i], [yb, xb] = ring[j]
    if ((ya > lat) !== (yb > lat) && lng < ((xb - xa) * (lat - ya)) / (yb - ya) + xa) c = !c
  }
  return c
}

export function planCar({ workplaces, tenants, settings }: { workplaces: Workplace[]; tenants: Tenant[]; settings: Settings }, ranges: Record<string, Range[]>): Plan {
  const used = liveWorkplaces(workplaces, tenants, settings).filter((w) => w.lat != null && w.lng != null && ranges[w.id]?.length)
  const counted = pool(tenants, settings)
  const weights = new Map(used.map((w) => [w.id, Math.max(1, counted.filter((t) => t.workplaceId === w.id).length)]))
  const bands = new Map(used.map((w) => [w.id, [...ranges[w.id]].sort((a, b) => a.minutes - b.minutes)]))
  const wsum = used.reduce((a, w) => a + weights.get(w.id)!, 0)
  const at = (lat: number, lng: number): Spot | null => {
    if (!used.length) return null
    const rc: Reach[] = []
    for (const w of used) {
      const bs = bands.get(w.id)!
      if (!inside(lat, lng, bs[bs.length - 1].ring)) return null // most points stop here, after one check
      const band = bs.find((b) => inside(lat, lng, b.ring)) ?? bs[bs.length - 1]
      rc.push({ w, min: band.minutes, via: { car: true, train: 0 } })
    }
    const mean = rc.reduce((a, x) => a + x.min * weights.get(x.w.id)!, 0) / wsum, longest = Math.max(...rc.map((x) => x.min))
    return { lat, lng, reach: rc, mean, longest, score: (mean + longest) / 2 }
  }
  const none = { spots: [], best: 0, grid: { south: 0, west: 0, north: 0, east: 0, cols: 0, rows: 0, cells: [] as (number | undefined)[] } }
  // the grid only needs to cover where every workplace's biggest outline overlaps
  const box = used.map((w) => { const r = bands.get(w.id)!.at(-1)!.ring; return { south: Math.min(...r.map((p) => p[0])), north: Math.max(...r.map((p) => p[0])), west: Math.min(...r.map((p) => p[1])), east: Math.max(...r.map((p) => p[1])) } })
  const b = { south: Math.max(...box.map((x) => x.south)), north: Math.min(...box.map((x) => x.north)), west: Math.max(...box.map((x) => x.west)), east: Math.min(...box.map((x) => x.east)) }
  const ok = used.length > 0 && b.south < b.north && b.west < b.east
  return { ...(ok ? scoreGrid(at, b) : none), used, left: [], weights, at }
}
