import { haversine, liveWorkplaces, pool } from './calc'
import { TT, hasTimes, timedTrip, type Timetable } from './timetable'
import type { Property, Settings, Station, Tenant, Workplace } from '../types'

/**
 * "Best areas": a map of how quickly each spot in the Klang Valley reaches everyone's workplaces.
 *
 * A spot reaches a workplace by: the last mile to a station (on foot when it is close, otherwise a Grab or a lift), the timetable
 * train journey, and the last mile from the exit station to the workplace. It can also be on foot all the way when the
 * workplace is close. The score is the average per person and the longest trip counted equally; a workplace with more counted
 * housemates weighs more, and a workplace nobody counted is going to is left out (see liveWorkplaces).
 *
 * Train times are the published timetable. Everything on the street is an estimate (straight line, times a detour factor,
 * at a walking or driving speed), because there is no routing for every spot on the map. It says so wherever it is shown.
 */
export const DETOUR = 1.3 // streets are longer than the straight line
export const WALK_M_PER_MIN = 80
export const RIDE_M_PER_MIN = 25_000 / 60 // 25 km/h door to door in town, no rush-hour jam
export const RIDE_WAIT = 4 // minutes to get the ride or the lift going
export const MAX_WALK = 15 // minutes: a longer walk to or from a station is not counted
export const MAX_RIDE = 15 // minutes, including the wait
export const DIRECT_WALK = 20 // minutes: close enough to walk straight to the workplace
export const MIN_TRAIN = 5 // minutes: a Grab or a lift at either end only counts when you then ride the train at least this long
export const CELL = 500 // metres
export const NEAR_M = 1000 // saved listings within this of a spot count as "here"
const SPOT_GAP = 2000 // two suggested spots are at least this far apart
const M_LAT = 111_320

export type Mode = 'walk' | 'ride'
export interface Leg { mode: Mode; min: number }
export interface Via { car?: boolean; station?: Station; first?: Leg; train: number; exit?: Station; last?: Leg; walkAll?: number } // station: where the train is boarded; exit: where it is left
export interface Reach { w: Workplace; min: number; via: Via }
export interface Spot { lat: number; lng: number; reach: Reach[]; mean: number; longest: number; score: number }
export interface Plan {
  spots: Spot[]; best: number // suggested places, best first
  grid: { south: number; west: number; north: number; east: number; cols: number; rows: number; cells: (number | undefined)[] } // score per cell, row 0 = south
  used: Workplace[]; left: Workplace[] // workplaces measured / too far from everything to measure
  weights: Map<string, number>
  at: (lat: number, lng: number) => Spot | null // any point scored the same way; null when some workplace cannot be reached
}

/** Time for the last mile over d straight-line metres: walk if short enough, else a ride when allowed, else not possible. */
export function lastMile(d: number, ride: boolean): Leg | undefined {
  const walk = (d * DETOUR) / WALK_M_PER_MIN
  if (walk <= MAX_WALK) return { mode: 'walk', min: walk }
  if (!ride) return undefined
  const r = RIDE_WAIT + (d * DETOUR) / RIDE_M_PER_MIN
  return r <= MAX_RIDE ? { mode: 'ride', min: r } : undefined
}

/** Metres between two nearby points (flat-earth maths; the valley spans under 1.2 degrees of latitude, so one cosine serves). */
const COS = Math.cos(3.1 * Math.PI / 180)
const near = (aLat: number, aLng: number, bLat: number, bLng: number) => Math.hypot((aLat - bLat) * M_LAT, (aLng - bLng) * M_LAT * COS)

interface In { stations: Station[]; workplaces: Workplace[]; tenants: Tenant[]; settings: Settings }

/** grid: false skips the whole-map grid and the suggested spots, for when only `at` is needed (listing cards, Compare). */
export function planAreas({ stations, workplaces, tenants, settings }: In, tt: Timetable = TT, grid = true): Plan {
  const located = liveWorkplaces(workplaces, tenants, settings).filter((w) => w.lat != null && w.lng != null)
  const timed = stations.filter((s) => hasTimes(s.id, tt))
  const counted = pool(tenants, settings)
  const weights = new Map(located.map((w) => [w.id, Math.max(1, counted.filter((t) => t.workplaceId === w.id).length)]))

  // station -> workplace: the train, then the last mile from whichever of the workplace's nearest stations is best.
  // Walk when the station is close, otherwise a Grab or a lift, at both ends.
  const exits = new Map(located.map((w) => [w.id, timed
    .map((s) => ({ s, leg: lastMile(haversine([s.lat, s.lng], [w.lat!, w.lng!]), true) })).filter((x) => x.leg)
    .sort((a, b) => a.leg!.min - b.leg!.min).slice(0, 3) as { s: Station; leg: Leg }[]]))
  const used = located.filter((w) => exits.get(w.id)!.length), left = located.filter((w) => !exits.get(w.id)!.length) // a workplace with no station it can reach is reported, not guessed
  const trip = new Map<string, { train: number; last: Leg; to: Station } | null>() // `${station id}|${workplace id}`
  const tripTo = (s: Station, w: Workplace) => {
    const k = s.id + '|' + w.id
    if (!trip.has(k)) {
      let best: { train: number; last: Leg; to: Station } | null = null
      for (const e of exits.get(w.id)!) {
        const train = e.s.id === s.id ? 0 : timedTrip(s.id, e.s.id, { changeMin: settings.changeMin, tt })?.total
        if (train != null && !(e.leg.mode === 'ride' && train < MIN_TRAIN) && (!best || train + e.leg.min < best.train + best.last.min)) best = { train, last: e.leg, to: e.s }
      }
      trip.set(k, best)
    }
    return trip.get(k)!
  }

  const reach = (lat: number, lng: number): Reach[] | null => {
    const cand: { s: Station; first: Leg }[] = []
    for (const s of timed) {
      const d = near(lat, lng, s.lat, s.lng)
      if (d > 3600) continue // beyond the longest ride that counts
      const first = lastMile(d, true)
      if (first) cand.push({ s, first })
    }
    const out: Reach[] = []
    for (const w of used) {
      let best: Reach | null = null
      const walkAll = (near(lat, lng, w.lat!, w.lng!) * DETOUR) / WALK_M_PER_MIN
      if (walkAll <= DIRECT_WALK) best = { w, min: walkAll, via: { train: 0, walkAll } }
      for (const { s, first } of cand) {
        const t = tripTo(s, w)
        if (t && first.mode === 'ride' && t.train < MIN_TRAIN) continue // otherwise it is just a Grab to work, and no rush-hour jam is counted
        if (t && (!best || first.min + t.train + t.last.min < best.min)) best = { w, min: first.min + t.train + t.last.min, via: { station: s, first, train: t.train, exit: t.to, last: t.last } }
      }
      if (!best) return null // cannot reach every workplace from here: not comparable
      out.push(best)
    }
    return out
  }
  const wsum = used.reduce((a, w) => a + weights.get(w.id)!, 0)
  const at = (lat: number, lng: number): Spot | null => {
    const rc = used.length ? reach(lat, lng) : null
    if (!rc) return null
    const mean = rc.reduce((a, x) => a + x.min * weights.get(x.w.id)!, 0) / wsum, longest = Math.max(...rc.map((x) => x.min))
    return { lat, lng, reach: rc, mean, longest, score: (mean + longest) / 2 }
  }
  const none = { south: 0, west: 0, north: 0, east: 0, cols: 0, rows: 0, cells: [] as (number | undefined)[] }
  if (!grid || !used.length || !timed.length) return { spots: [], best: 0, grid: none, used, left, weights, at }

  const pad = 0.03
  const b = { south: Math.min(...timed.map((s) => s.lat)) - pad, north: Math.max(...timed.map((s) => s.lat)) + pad, west: Math.min(...timed.map((s) => s.lng)) - pad, east: Math.max(...timed.map((s) => s.lng)) + pad }
  return { ...scoreGrid(at, b), used, left, weights, at }
}

type Bounds = { south: number; west: number; north: number; east: number }
/** Scores every cell of a 500 m grid over `b` with `at`, and picks up to 12 well-spread best spots. Shared by the train and car plans. */
export function scoreGrid(at: Plan['at'], { south, west, north, east }: Bounds): Pick<Plan, 'spots' | 'best' | 'grid'> {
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
