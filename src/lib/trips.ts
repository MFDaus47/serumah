import { liveWorkplaces, pool } from './calc'
import { typicalMin, type Rush } from './rush'
import type { Transit } from './transit'
import type { AppState, Commute, Way, Workplace } from '../types'

/**
 * Who travels where, how, and what that trip is like. Every page that judges a home (Listings, Map, Compare) goes through here,
 * so a home cannot be a good fit on one page and a stretch on another.
 */
export const WAY_MAX: Record<Way, number> = { car: 40, train: 50 } // the longest trip somebody accepts, unless they say otherwise
const EASY: Record<Way, number> = { car: 0.5, train: 0.6 } // up to this part of it a trip is easy (20 min by car, 30 by train)
export const CLOSE_KM = 10 // a drive up to here is close: only its minutes matter
export const MAX_KM = 20 // the farthest drive somebody accepts however quick it is, unless they say otherwise
export type WayPick = 'own' | Way // own = each housemate the way they said

/** One person with somewhere to go. `name` is '' for a workplace nobody is assigned to yet, which counts as one person. */
export interface Goer { id: string; name: string; w: Workplace; way: Way; max: number; maxKm?: number } // maxKm: drivers only
export function goersOf({ tenants, workplaces, settings }: Pick<AppState, 'tenants' | 'workplaces' | 'settings'>, pick: WayPick = 'own'): Goer[] {
  const counted = pool(tenants, settings)
  return liveWorkplaces(workplaces, tenants, settings).filter((w) => w.lat != null && w.lng != null).flatMap((w) => {
    const here = counted.filter((t) => t.workplaceId === w.id).map((t) => ({ id: t.id, name: t.name, own: t.way ?? 'car', max: t.maxMin, maxKm: t.maxKm }))
    return (here.length ? here : [{ id: 'w:' + w.id, name: '', own: 'car' as Way, max: undefined, maxKm: undefined }]).map(({ id, name, own, max, maxKm }) => {
      const way = pick === 'own' ? own : pick
      return { id, name, w, way, max: (way === own && max) || WAY_MAX[way], maxKm: way === 'car' ? maxKm || MAX_KM : undefined } // "45 min on the train" says nothing about driving
    })
  })
}

/** A trip from one home, shared by everybody who goes to that workplace that way. */
export interface Trip {
  key: string; w: Workplace; way: Way; who: Goer[]
  min?: number; km?: number // undefined minutes = not known yet, unless `none`: there is no way there
  none?: boolean; d?: Commute; rush?: Rush; transit?: Transit
}
export type Drive = { d?: Commute; rush?: Rush }
export function tripsFrom(at: { lat?: number; lng?: number }, goers: Goer[], drive: (w: Workplace) => Drive, transit: (w: Workplace) => (lat: number, lng: number) => Transit | null): Trip[] {
  if (at.lat == null || at.lng == null) return []
  const out = new Map<string, Trip>()
  for (const g of goers) {
    const key = `${g.w.id}|${g.way}`, had = out.get(key)
    if (had) { had.who.push(g); continue }
    if (g.way === 'train') { const t = transit(g.w)(at.lat, at.lng); out.set(key, { key, w: g.w, way: g.way, who: [g], min: t?.min, none: !t, transit: t ?? undefined }) }
    else { const { d, rush } = drive(g.w); out.set(key, { key, w: g.w, way: g.way, who: [g], min: d && typicalMin(d, rush), km: d?.distKm, d, rush }) }
  }
  return [...out.values()]
}

// ---- how much of a trip it is -----------------------------------------------------------------------------------------------
export const kmText = (km?: number) => (km == null ? '' : `${km < 9.95 ? km.toFixed(1) : Math.round(km)} km`)
/** What a trip counts as, in minutes: its own, and one more for each km past CLOSE_KM. So 22 min over 20 km (32) is more than 24 min over 7 km (24). */
export const feels = (min: number, km = 0) => min + Math.max(0, km - CLOSE_KM)
export const easyMax = (g: Pick<Goer, 'way' | 'max'>) => g.max * EASY[g.way]
/** How far past this person's own limits a trip is, in plain minutes and km as they typed them. */
export const pastBy = (t: Pick<Trip, 'min' | 'km'>, g: Pick<Goer, 'max' | 'maxKm'>) => ({ min: Math.max(0, Math.round(t.min ?? 0) - g.max), km: Math.max(0, Math.round(t.km ?? 0) - (g.maxKm ?? Infinity)) })
/** Longer or farther than this person accepts. */
export const isOver = (t: Pick<Trip, 'min' | 'km' | 'none'>, g: Pick<Goer, 'max' | 'maxKm'>) => { const by = pastBy(t, g); return !!t.none || by.min + by.km > 0 }
/** "12 min over", "5 km too far", "5 min and 3 km over"; '' when within both limits. */
export const overText = (t: Pick<Trip, 'min' | 'km'>, g: Pick<Goer, 'max' | 'maxKm'>) => { const { min, km } = pastBy(t, g); return min && km ? `${min} min and ${km} km over` : min ? `${min} min over` : km ? `${km} km too far` : '' }

export type TripTone = 'good' | 'ok' | 'bad' | 'none'
/** Easy, fine or too long: as bad as it is for whoever on this trip minds it most. */
export function toneOf(t: Trip): TripTone {
  if (t.none) return 'bad'
  if (t.min == null) return 'none'
  return t.who.some((g) => isOver(t, g)) ? 'bad' : t.who.every((g) => feels(t.min!, t.km) <= easyMax(g)) ? 'good' : 'ok'
}
export const TONE_COLOR: Record<TripTone, string> = { good: '#22a06b', ok: '#e5a10f', bad: '#e5484d', none: '#94a3b8' }
export const and = (xs: string[]) => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
/** "Ali and Mei", or the workplace when nobody is assigned to it. */
export const whoText = (t: Pick<Trip, 'w'>, who: Goer[]) => and(who.map((g) => g.name).filter(Boolean)) || t.w.name

// ---- beaten by --------------------------------------------------------------------------------------------------------------
export interface Rival { id: string; name: string; per: number; rejected: boolean; room: boolean; beds: number; furnished: number; trips: Trip[] }
export interface Beaten { id: string; name: string; why: string }
const LONGER_MIN = 5, LONGER_KM = 2 // slack: a trip this much slower in return for being much closer is still no worse
const MATTERS_RM = 10, MATTERS_TRIP = 5

/** Homes for which another saved home costs no more and is no worse to travel from for any housemate, with the best such home. */
export function beatenBy(homes: Rival[]): Map<string, Beaten> {
  const open = homes.filter((h) => !h.rejected && h.trips.length && h.trips.every((t) => t.none || t.min != null)), out = new Map<string, Beaten>()
  const sum = (h: Rival) => h.trips.reduce((a, t) => a + (t.none ? 1e4 : feels(t.min!, t.km)) * t.who.length, 0)
  for (const b of open) {
    let best: { a: Rival; all: boolean } | undefined
    for (const a of open) {
      if (a === b || a.per > b.per || a.room !== b.room || a.beds < b.beds || a.furnished < b.furnished) continue
      let worse = false, all = true
      for (const y of b.trips) {
        const x = a.trips.find((t) => t.key === y.key)
        if (!x || (x.none && !y.none)) { worse = true; break }
        if (y.none) { all &&= !x.none; continue }
        const km = x.km != null && y.km != null, ex = feels(x.min!, km ? x.km : 0), ey = feels(y.min!, km ? y.km : 0)
        if (ex > ey || x.min! > y.min! + LONGER_MIN || (km && x.km! > y.km! + LONGER_KM) || y.who.some((g) => isOver(x, g) && !isOver(y, g))) { worse = true; break }
        all &&= ex <= ey - 1
      }
      if (worse || (b.per - a.per < MATTERS_RM && sum(b) - sum(a) < MATTERS_TRIP)) continue
      if (!best || a.per < best.a.per || (a.per === best.a.per && sum(a) < sum(best.a))) best = { a, all }
    }
    if (best) {
      const less = Math.round(b.per - best.a.per)
      out.set(b.id, { id: best.a.id, name: best.a.name, why: `${less < MATTERS_RM ? 'Same price' : `RM${less.toLocaleString('en-MY')} less each`}, and ${best.all ? 'a shorter trip for everyone' : 'nobody travels longer'}` })
    }
  }
  return out
}
