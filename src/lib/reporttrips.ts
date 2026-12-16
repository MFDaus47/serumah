// What the report works out for each workplace: the drive, and the train journey. Shared by the report and by the code that fetches its street map.
import { ckey, liveWorkplaces, nearestStations, trainRoute } from './calc'
import { hex, journeySteps } from './journey'
import { getRush } from './rush'
import { timedTrip } from './timetable'
import type { MapTrip } from './reportdraw'
import type { AppState, Property } from '../types'

/** One entry per workplace that has a position, in order. Empty when the listing has no pin. */
export function tripsOf(p: Property, st: AppState) {
  if (p.lat == null || p.lng == null) return []
  const s = st.settings
  return liveWorkplaces(st.workplaces, st.tenants, s).filter((w) => w.lat != null && w.lng != null).map((w) => {
    const d = st.commutes[ckey(p.id, w.id, 'driving')], o = trainRoute(p as never, w as never, st.stations)
    const tt = o ? timedTrip(o.a.id, o.b.id, { changeMin: s.changeMin }) : null
    // a rush-hour time belongs to the pin position it was asked for (sig), so a moved pin is not given its old time
    return { w, d, r: d && getRush(ckey(p.id, w.id, 'driving'), d.sig), o, tt, steps: o ? journeySteps(o, tt, { name: w.name, color: hex(w.color) }, s.changeMin) : [] }
  })
}
export type Trip = ReturnType<typeof tripsOf>[number]

/** The workplaces as the map marks them. */
export const mapTrips = (trips: Trip[]): MapTrip[] => trips.map((t) => ({ name: t.w.name, color: hex(t.w.color), at: [t.w.lat!, t.w.lng!] }))

/** The three stations nearest the pin, by straight-line distance: the ones the report lists, and the ones the map marks. Empty with no pin. */
export const nearOf = (p: Property, st: AppState) => (p.lat != null && p.lng != null ? nearestStations(p as never, st.stations, 3) : [])
