// The two lists on the first page of the report: what is good about a home, and what to know before choosing it. Plain rules on the numbers
// the app already has, one sentence each, the most important first. Nothing here is a guess: what is not known is left out or said to be unknown.
import { rm0, metres, type Cost } from './calc'
import type { Fit } from './fit'
import { day } from './glance'
import { clock, hoursOf, toMin } from './hours'
import { NEED_WORD, needsOf, type Around, type Cat } from './neighbourhood'
import type { Transit } from './transit'
import { and, easyMax, feels, isOver, overText, type Beaten, type Goer, type Trip } from './trips'
import type { Property, Settings, Workplace } from '../types'

export interface PointsIn {
  p: Property; n: number; settings: Settings; cost: Cost; trips: Trip[]; fit: Fit
  homes: number // how many saved homes it is judged among
  beaten?: Beaten; station?: { name: string; d: number; kind: string }; around?: Record<Cat, Around>
  lastHome?: (w: Workplace) => Transit | null // the last train or bus home, for those who ride
}
const NEAR_STATION = 1000, FAR_STATION = 1500 // metres, in a straight line
const names = (who: Goer[]) => and(who.map((g) => g.name).filter(Boolean))
const forWho = (who: Goer[]) => (names(who) ? ` for ${names(who)}` : '')

export function pointsOf({ p, n, settings: s, cost: c, trips, fit, homes, beaten, station, around, lastHome }: PointsIn): { good: string[]; watch: string[] } {
  const good: string[] = [], watch: string[] = [], whole = p.arrangement !== 'room', known = trips.length > 0 && trips.every((t) => t.min != null || t.none)
  const past: string[] = [], whoPast: Goer[] = []
  for (const t of trips) {
    if (t.none) { watch.push(`No train or bus takes ${names(t.who) || 'anyone'} to ${t.w.name}`); continue }
    if (t.min == null) { watch.push(`The drive to ${t.w.name} is not worked out yet`); continue }
    const by = new Map<string, Goer[]>()
    for (const g of t.who) if (isOver(t, g)) by.set(overText(t, g), [...(by.get(overText(t, g)) ?? []), g])
    for (const [over, who] of by) { past.push(`The trip to ${t.w.name} is ${over}${forWho(who)}`); whoPast.push(...who) }
  }
  if (past.length > 2) watch.push(`The trip to work is too long or too far for ${names(whoPast) || `${whoPast.length} people`}`); else watch.push(...past)
  if (s.allowance > 0) { if (c.remaining >= 0) good.push(`${rm0(c.remaining)} a month under the allowance, each`); else watch.push(`${rm0(-c.remaining)} a month over the allowance, each`) }
  if (fit.reasons.includes('Cheapest each')) good.push(`The cheapest of your ${homes} homes`)
  if (known && !fit.over) good.push(trips.every((t) => t.who.every((g) => feels(t.min!, t.km) <= easyMax(g))) ? 'An easy trip to work for everyone' : 'Everyone is within their own limits')
  if (fit.reasons.includes('Shortest commute')) good.push(`The shortest commute of your ${homes} homes`)
  if (beaten) watch.push(`${beaten.name} beats this one: ${beaten.why}`)
  if (lastHome) for (const t of trips) {
    if (t.way !== 'train' || t.none || t.transit?.walkAll != null) continue
    const last = lastHome(t.w), leave = hoursOf(t.w).leave
    if (!last?.hop) watch.push(`No train or bus home${forWho(t.who)} at night`)
    else if (last.leave < toMin(leave)) watch.push(`${names(t.who) || t.w.name} finishes at ${leave}, but the last way home by train leaves at ${clock(last.leave)}`)
  }
  if (p.minTenancy > Math.ceil(c.months) && c.months > 0) watch.push(`Minimum tenancy is ${p.minTenancy} months, your stay is ${c.months.toFixed(1)}`)
  if (p.available > s.start) watch.push(`Free from ${day(p.available)}, after you need it (${day(s.start)})`)
  if (whole && p.bedrooms > 0 && p.bedrooms < n) watch.push(`${p.bedrooms} ${p.bedrooms === 1 ? 'bedroom' : 'bedrooms'} for ${n} people`)
  if (c.moveInEstimated) watch.push('Some move-in amounts are estimates, so ask the owner')
  const inRent = [p.utilitiesIncluded && 'utilities', p.internetIncluded && 'internet'].filter(Boolean) as string[]
  if (inRent.length) good.push(`The rent includes ${and(inRent)}`)
  if (around) {
    const need = needsOf(around)
    if (!need.missing.length) good.push('Food, groceries, gym, laundry and a surau close by')
    else watch.push(`No ${need.missing.map((k) => NEED_WORD[k]).join(' or ')} mapped within a short walk`)
  }
  if (station) {
    const at = `${metres(station.d)} away in a straight line`
    if (station.d <= NEAR_STATION) good.push(`${station.name} station (${station.kind}) is ${at}`)
    else if (station.d >= FAR_STATION) watch.push(`The nearest station, ${station.name} (${station.kind}), is ${at}`)
  }
  if (p.furnishing === 'Fully furnished') good.push('Fully furnished'); else if (p.furnishing === 'Unfurnished') watch.push('It comes unfurnished')
  return { good, watch }
}
