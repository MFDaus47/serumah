// What the report works out for each workplace: the drive, and the train journey. Shared by the report and by the code that fetches its street map.
import { liveWorkplaces, nearestStations } from './calc'
import { driveOf } from './homes'
import { hex, journeySteps } from './journey'
import { lastHomeFrom, netNow, transitTo } from './transit'
import type { MapTrip } from './reportdraw'
import type { AppState, Property } from '../types'

/** One entry per workplace that has a position, in order. Empty when the listing has no pin. */
export function tripsOf(p: Property, st: AppState) {
  const { lat, lng } = p, s = st.settings, net = netNow()
  if (lat == null || lng == null) return []
  return liveWorkplaces(st.workplaces, st.tenants, s).filter((w) => w.lat != null && w.lng != null).map((w) => {
    const { d, rush: r } = driveOf(st, p.id, w), at = { ...w, lat: w.lat!, lng: w.lng! }, transit = transitTo(net, at, s.changeMin)(lat, lng)
    return { w, d, r, transit, last: transit && transit.walkAll == null ? lastHomeFrom(net, at, { lat, lng }, s.changeMin) : undefined, steps: transit ? journeySteps(transit, { name: w.name, color: hex(w.color) }) : [] }
  })
}
export type Trip = ReturnType<typeof tripsOf>[number]

/** The workplaces as the map marks them. */
export const mapTrips = (trips: Trip[]): MapTrip[] => trips.map((t) => ({ name: t.w.name, color: hex(t.w.color), at: [t.w.lat!, t.w.lng!] }))

/** The three stations nearest the pin, by straight-line distance: the ones the report lists, and the ones the map marks. Empty with no pin. */
export const nearOf = (p: Property, st: AppState) => (p.lat != null && p.lng != null ? nearestStations(p as never, st.stations, 3) : [])
