import { feels, goersOf, type WayPick } from './trips'
import { DETOUR, hasStops, near, nearStops, transitTo, type Net, type Transit } from './transit'
import type { AppState, Property, Way, Workplace } from '../types'

/**
 * "Best areas": a map of how well each spot in the Klang Valley works for everyone's trip to work, each person going their own way
 * (or, if asked, everybody by car or everybody by train and bus).
 *
 * Riders are measured with the published timetable, door to door (lib/transit.ts). Drivers are measured by how far you can drive from
 * the workplace when leaving in the evening rush (TomTom's reachable range, asked for a few time budgets): a spot's time is the smallest
 * budget whose outline it sits inside, so it is "within 30 min", not a measured minute count. Distance counts for drivers too, as a
 * straight line plus a detour: between two spots within 30 min the nearer one is quicker, and past 10 km each km counts as one more minute.
 *
 * The score is the average per person and the longest trip counted equally. A spot where somebody cannot get to work is not comparable.
 */
export const CELL = 500 // metres
export const NEAR_M = 1000 // saved listings within this of a spot count as "here"
const SPOT_GAP = 2000 // two suggested spots are at least this far apart
const M_LAT = 111_320
const VALLEY = { south: 2.82, west: 101.38, north: 3.34, east: 101.9 } // the part of the map worth colouring; grows to take in a workplace outside it
const EDGE = { south: 2.6, west: 101.2, north: 3.7, east: 102 } // the map itself ends here

export interface Range { minutes: number; ring: [number, number][] } // where you can drive to within `minutes`
/** People going to one workplace the same way. */
export interface Group { w: Workplace; way: Way; n: number }
export interface Reach extends Group { min: number; km?: number; transit?: Transit }
export interface Spot { lat: number; lng: number; reach: Reach[]; mean: number; longest: number; score: number }
export interface Plan {
  spots: Spot[]; best: number // suggested places, best first
  grid: { south: number; west: number; north: number; east: number; cols: number; rows: number; cells: (number | undefined)[] } // score per cell, row 0 = south
  used: Group[]; left: Group[] // measured / cannot be measured: no stop near it, or no drive outline
  at: (lat: number, lng: number) => Spot | null // any point scored the same way; null when somebody cannot get to work from there
}

/** Is the point inside the outline? (ray casting, y = lat, x = lng) */
function inside(lat: number, lng: number, ring: [number, number][]) {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ya, xa] = ring[i], [yb, xb] = ring[j]
    if ((ya > lat) !== (yb > lat) && lng < ((xb - xa) * (lat - ya)) / (yb - ya) + xa) c = !c
  }
  return c
}

interface Opts { way: WayPick; net: Net; ranges?: Record<string, Range[]>; grid?: boolean }
/** grid: false skips the whole-map grid and the suggested spots, for when only `at` is needed. */
export function planAreas(st: Pick<AppState, 'workplaces' | 'tenants' | 'settings'>, { way, net, ranges = {}, grid = true }: Opts): Plan {
  const groups = new Map<string, Group>()
  for (const g of goersOf(st, way)) { const k = `${g.w.id}|${g.way}`, had = groups.get(k); if (had) had.n++; else groups.set(k, { w: g.w, way: g.way, n: 1 }) }
  const pos = (w: Workplace) => ({ ...w, lat: w.lat!, lng: w.lng! })
  const ok = (g: Group) => (g.way === 'car' ? !!ranges[g.w.id]?.length : hasStops(net, pos(g.w)))
  const all = [...groups.values()], used = all.filter(ok), left = all.filter((g) => !ok(g))
  // the drive outlines first: most spots fail there, after one check
  const measure = used.map((g) => {
    if (g.way === 'train') return { g, bands: undefined, find: transitTo(net, pos(g.w), st.settings.changeMin) }
    return { g, bands: [...ranges[g.w.id]].sort((a, b) => a.minutes - b.minutes), find: undefined }
  })
  const drives = measure.filter((m) => m.bands), rides = measure.filter((m) => m.find), people = used.reduce((a, g) => a + g.n, 0)

  const at = (lat: number, lng: number): Spot | null => {
    if (!used.length) return null
    const got = new Map<Group, Reach>()
    for (const { g, bands } of drives) {
      if (!inside(lat, lng, bands![bands!.length - 1].ring)) return null
      got.set(g, { ...g, min: (bands!.find((b) => inside(lat, lng, b.ring)) ?? bands![bands!.length - 1]).minutes, km: (near(lat, lng, g.w.lat!, g.w.lng!) * DETOUR) / 1000 })
    }
    const from = rides.length ? nearStops(net, { lat, lng }) : undefined
    for (const { g, find } of rides) { const t = find!(lat, lng, from); if (!t) return null; got.set(g, { ...g, min: t.min, transit: t }) }
    const reach = used.map((g) => got.get(g)!)
    const len = (r: Reach) => (r.km == null ? r.min : feels(Math.min(r.min, ((r.min + r.km) * 2) / 3), r.km)) // "within 30 min" hides how far inside it is: a guess from the distance
    let mean = 0, longest = 0, avg = 0, top = 0
    for (const r of reach) { const l = len(r); mean += (r.min * r.n) / people; avg += (l * r.n) / people; longest = Math.max(longest, r.min); top = Math.max(top, l) }
    return { lat, lng, reach, mean, longest, score: (avg + top) / 2 }
  }
  const none = { south: 0, west: 0, north: 0, east: 0, cols: 0, rows: 0, cells: [] as (number | undefined)[] }
  if (!grid || !used.length) return { spots: [], best: 0, grid: none, used, left, at }
  const lats = used.map((g) => g.w.lat!), lngs = used.map((g) => g.w.lng!), pad = 0.05
  return { ...scoreGrid(at, {
    south: Math.max(EDGE.south, Math.min(VALLEY.south, ...lats.map((x) => x - pad))), north: Math.min(EDGE.north, Math.max(VALLEY.north, ...lats.map((x) => x + pad))),
    west: Math.max(EDGE.west, Math.min(VALLEY.west, ...lngs.map((x) => x - pad))), east: Math.min(EDGE.east, Math.max(VALLEY.east, ...lngs.map((x) => x + pad))),
  }), used, left, at }
}

/** Scores every cell of a 500 m grid with `at`, and picks up to 12 well-spread best spots. */
function scoreGrid(at: Plan['at'], { south, west, north, east }: { south: number; west: number; north: number; east: number }): Pick<Plan, 'spots' | 'best' | 'grid'> {
  const dLat = CELL / M_LAT, dLng = CELL / (M_LAT * Math.cos(((south + north) / 2) * Math.PI / 180))
  const rows = Math.ceil((north - south) / dLat), cols = Math.ceil((east - west) / dLng)
  const spots: Spot[] = []
  const cells: (number | undefined)[] = new Array(Math.max(0, rows * cols))
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const sp = at(south + (r + 0.5) * dLat, west + (c + 0.5) * dLng)
    if (!sp) continue
    cells[r * cols + c] = sp.score
    spots.push(sp)
  }
  spots.sort((a, b) => a.score - b.score)
  const best = spots[0]?.score ?? 0
  const picked: Spot[] = []
  for (const s of spots) { if (picked.every((p) => near(p.lat, p.lng, s.lat, s.lng) >= SPOT_GAP)) picked.push(s); if (picked.length >= 12) break }
  return { spots: picked, best, grid: { south, west, north, east, cols, rows, cells } }
}

/** Saved listings (not rejected) within NEAR_M of a point. */
export const listingsNear = (properties: Property[], lat: number, lng: number) =>
  properties.filter((p) => p.status !== 'Rejected' && p.lat != null && p.lng != null && near(p.lat, p.lng, lat, lng) <= NEAR_M).length
