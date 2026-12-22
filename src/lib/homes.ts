import { useMemo, useState } from 'react'
import { useApp } from '../store'
import { ckey, costOf, headcount } from './calc'
import { bestFirst, fitsOf, type Fit } from './fit'
import { getRush, useRush } from './rush'
import { transitTo, useNet, type Net } from './transit'
import { beatenBy, goersOf, tripsFrom, type Beaten, type Drive, type Goer, type Trip, type WayPick } from './trips'
import type { AppState, Property, Workplace } from '../types'

/** A saved home as every page judges it: what each person pays, everybody's trip, the verdict, and a saved home that is better all round. */
export interface Home { per: number; trips: Trip[]; fit: Fit; beaten?: Beaten }
const FURNISHED = { Unfurnished: 0, 'Partially furnished': 1, 'Fully furnished': 2 } as const

/** The drive looked up for a saved home, with its rush-hour time once known. */
export function driveOf(st: Pick<AppState, 'commutes'>, id: string, w: Workplace): Drive { const k = ckey(id, w.id, 'driving'), d = st.commutes[k]; return { d, rush: d && getRush(k, d.sig) } }
export const tripsOf = (p: Property, st: AppState, net: Net, goers: Goer[]) => tripsFrom(p, goers, (w) => driveOf(st, p.id, w), (w) => transitTo(net, { ...w, lat: w.lat!, lng: w.lng! }, st.settings.changeMin))

/** All saved homes, compared with each other: "cheapest", "shortest" and "beaten by" are among the ones not rejected. */
export function homesOf(st: AppState, net: Net, pick: WayPick): Map<string, Home> {
  const goers = goersOf(st, pick), n = headcount(st.tenants, st.settings)
  const rows = st.properties.map((p) => ({ p, id: p.id, name: p.name, rejected: p.status === 'Rejected', per: costOf(p, st.settings, n).perTenant, trips: tripsOf(p, st, net, goers) }))
  const fits = fitsOf(rows, st.settings.allowance), beaten = beatenBy(rows.map((r) => ({ ...r, room: r.p.arrangement === 'room', beds: r.p.bedrooms, furnished: FURNISHED[r.p.furnishing] ?? 0 })))
  return new Map(rows.map((r) => [r.id, { per: r.per, trips: r.trips, fit: fits.get(r.id)!, beaten: beaten.get(r.id) }]))
}
/** The homes a verdict can be given on (not rejected, every trip known), best first. Stars do not count: this is only about how well each one works. */
export const ranked = (st: Pick<AppState, 'properties'>, homes: Map<string, Home>): Property[] =>
  bestFirst(st.properties.filter((p) => p.status !== 'Rejected' && homes.get(p.id)!.fit.tone !== 'none'), (p) => { const h = homes.get(p.id)!; return { starred: false, rejected: false, tone: h.fit.tone, over: h.fit.over, per: h.per } })
/** "1st", "2nd", "11th". */
export const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
export function useHomes(pick: WayPick) {
  const { st } = useApp(), net = useNet(), rv = useRush()
  return useMemo(() => homesOf(st, net, pick), [st.properties, st.workplaces, st.tenants, st.settings, st.commutes, net, rv, pick]) // eslint-disable-line react-hooks/exhaustive-deps
}

const KEY = 'serumah-pick'
/** Everybody their own way, or everybody by car or by train. Remembered in this browser, and the same on Listings and the Map. */
export function usePick() {
  const [pick, set] = useState<WayPick>(() => { const v = localStorage.getItem(KEY); return v === 'car' || v === 'train' ? v : 'own' })
  return [pick, (v: WayPick) => { set(v); localStorage.setItem(KEY, v) }] as const
}
