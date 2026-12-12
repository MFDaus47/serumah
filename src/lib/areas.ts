import { haversine, liveWorkplaces, pool } from './calc'
import { TT, hasTimes, timedTrip, type Timetable } from './timetable'
import type { Property, Station, Tenant, Workplace, Settings } from '../types'

/**
 * "Where to look": every LRT, MRT and monorail station ranked by how well it suits everyone's workplaces.
 * Only workplaces that still have counted housemates take part (see liveWorkplaces), and a workplace with more counted
 * housemates weighs more in the average. Journey = timetable train time (weekday 07:30, waits and changes included)
 * plus the walk from the exit station to the workplace, taken as a straight line at WALK_M_PER_MIN (so a lower bound).
 * Nothing here is measured on streets, and rent is not part of it.
 */
export const WALK_M_PER_MIN = 80
const EXIT_RADIUS = 2000 // a workplace further than this from every timetable station is left out, not guessed
const EXITS = 3 // exit stations tried per workplace, nearest first

export interface AreaTime { w: Workplace; min: number }
export interface AreaRow {
  station: Station
  times: AreaTime[]
  mean: number // average minutes per person (a workplace counts once per counted housemate there)
  longest: number
  score: number // lower is better
  listings: number // saved listings (not rejected) within `NEAR_M` of the station
}
export interface Areas { rows: AreaRow[]; left: Workplace[] /* too far from any station to measure */; used: Workplace[] }
export const NEAR_M = 1000

interface In { stations: Station[]; workplaces: Workplace[]; tenants: Tenant[]; settings: Settings; properties: Property[] }

export function rankAreas({ stations, workplaces, tenants, settings, properties }: In, tt: Timetable = TT): Areas {
  const located = liveWorkplaces(workplaces, tenants, settings).filter((w) => w.lat != null && w.lng != null)
  const timed = stations.filter((s) => hasTimes(s.id, tt))
  const weight = (w: Workplace) => Math.max(1, pool(tenants, settings).filter((t) => t.workplaceId === w.id).length)
  const exits = new Map(located.map((w) => [w.id, timed
    .map((s) => ({ s, d: haversine([s.lat, s.lng], [w.lat!, w.lng!]) })).filter((x) => x.d <= EXIT_RADIUS).sort((a, b) => a.d - b.d).slice(0, EXITS)]))
  const used = located.filter((w) => exits.get(w.id)!.length), left = located.filter((w) => !exits.get(w.id)!.length)
  if (!used.length) return { rows: [], left, used }
  const live = properties.filter((p) => p.status !== 'Rejected' && p.lat != null && p.lng != null)

  const rows: AreaRow[] = []
  for (const s of timed) {
    const times: AreaTime[] = []
    for (const w of used) {
      let best = Infinity
      for (const { s: e, d } of exits.get(w.id)!) {
        const train = e.id === s.id ? 0 : timedTrip(s.id, e.id, { changeMin: settings.changeMin, tt })?.total
        if (train != null) best = Math.min(best, train + d / WALK_M_PER_MIN)
      }
      if (best < Infinity) times.push({ w, min: best })
    }
    if (times.length < used.length) continue // cannot reach every workplace by train from here: not comparable
    const wt = times.reduce((a, t) => a + weight(t.w), 0)
    const mean = times.reduce((a, t) => a + t.min * weight(t.w), 0) / wt, longest = Math.max(...times.map((t) => t.min))
    rows.push({ station: s, times, mean, longest, score: (mean + longest) / 2, listings: live.filter((p) => haversine([p.lat!, p.lng!], [s.lat, s.lng]) <= NEAR_M).length })
  }
  return { rows: rows.sort((a, b) => a.score - b.score), left, used }
}
