import type { Mode, Property, Settings, Station, Tenant } from '../types'

export const rm = (n: number | undefined | null) =>
  n == null || !isFinite(n) ? '—' : 'RM' + n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** Whole ringgit, for headline numbers. */
export const rm0 = (n: number | undefined | null) => (n == null || !isFinite(n) ? '—' : 'RM' + Math.round(n).toLocaleString('en-MY'))
export const mins = (n: number | undefined | null) => (n == null ? '—' : n >= 60 ? `${Math.floor(n / 60)}h ${Math.round(n % 60)}m` : `${Math.round(n)} min`)
export const metres = (n: number) => (n >= 1000 ? (n / 1000).toFixed(2) + ' km' : Math.round(n) + ' m')

/** Great-circle (straight-line) distance in metres. NOT walking distance. */
export function haversine(a: [number, number], b: [number, number]) {
  const R = 6371000, r = Math.PI / 180
  const dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

type Pt = { lat?: number; lng?: number }
export function nearestStations(p: Pt, stations: Station[], n = 3) {
  if (p.lat == null || p.lng == null) return []
  const all = stations.map((s) => ({ s, d: haversine([p.lat!, p.lng!], [s.lat, s.lng]) })).sort((x, y) => x.d - y.d)
  const out: typeof all = [], seen = new Set<string>()
  for (const x of all) { // same-name nodes are one station
    const k = x.s.name + '|' + x.s.kind
    if (!seen.has(k)) { seen.add(k); out.push(x); if (out.length === n) break }
  }
  return out
}

// ---- Train routes -------------------------------------------------------------------------
export interface TrainLeg { line: string; from: Station; to: Station }
export interface TrainRoute { a: Station; b: Station; dA: number; dB: number; legs: TrainLeg[]; transfers: number }

type LineGraph = Map<string, Map<string, Station[]>> // line -> neighbouring line -> stations where you can change
const graphs = new WeakMap<Station[], LineGraph>()
function lineGraph(stations: Station[]) {
  let g = graphs.get(stations)
  if (!g) {
    g = new Map()
    for (const s of stations) for (const x of s.lines ?? []) for (const y of s.lines ?? []) {
      if (x === y) continue
      if (!g.has(x)) g.set(x, new Map())
      const m = g.get(x)!; m.set(y, [...(m.get(y) ?? []), s])
    }
    graphs.set(stations, g)
  }
  return g
}

/** Shortest chains of lines from `from` to `to`, at most `max` changes. */
function lineChains(g: LineGraph, from: string, to: string, max: number) {
  const out: string[][] = []
  const walk = (chain: string[]) => {
    const last = chain[chain.length - 1]
    if (last === to) { out.push(chain); return }
    if (chain.length > max) return
    for (const next of g.get(last)?.keys() ?? []) if (!chain.includes(next)) walk([...chain, next])
  }
  walk([from])
  return out
}

/**
 * Best way by train between a listing and a workplace, using the 3 nearest stations at each end.
 * Lines come from Wikidata; changes happen at stations that serve both lines. No journey time is implied.
 * null = no route within `maxTransfers` changes; undefined = no station data.
 */
export function trainRoute(p: Pt, w: Pt, stations: Station[], maxTransfers = 2): TrainRoute | null | undefined {
  const A = nearestStations(p, stations, 3), B = nearestStations(w, stations, 3)
  if (!A.length || !B.length) return undefined
  const g = lineGraph(stations)
  let best: (TrainRoute & { score: number }) | null = null
  for (const x of A) for (const y of B) {
    if (x.s.id === y.s.id) continue
    for (const la of x.s.lines ?? []) for (const lb of y.s.lines ?? []) {
      for (const chain of lineChains(g, la, lb, maxTransfers)) {
        const legs: TrainLeg[] = []; let at = x.s, ok = true
        for (let i = 0; i < chain.length; i++) {
          let to = y.s
          if (i < chain.length - 1) { // pick the change station that wastes the least distance
            const hubs = g.get(chain[i])?.get(chain[i + 1]) ?? []
            if (!hubs.length) { ok = false; break }
            to = hubs.reduce((m, h) => (haversine([at.lat, at.lng], [h.lat, h.lng]) + haversine([h.lat, h.lng], [y.s.lat, y.s.lng]) < haversine([at.lat, at.lng], [m.lat, m.lng]) + haversine([m.lat, m.lng], [y.s.lat, y.s.lng]) ? h : m))
          }
          if (to.id !== at.id || chain.length === 1) legs.push({ line: chain[i], from: at, to })
          at = to
        }
        if (!ok || !legs.length) continue
        const transfers = legs.length - 1, score = transfers * 2500 + x.d + y.d
        if (!best || score < best.score) best = { a: x.s, b: y.s, dA: x.d, dB: y.d, legs, transfers, score }
      }
    }
  }
  if (!best) return null
  const { score: _score, ...route } = best
  return route
}

/** Rental duration in months (30.4375-day months) between ISO dates, inclusive of end day. */
export function monthsBetween(start: string, end: string) {
  const d = (new Date(end).getTime() - new Date(start).getTime()) / 86400000 + 1
  return isFinite(d) && d > 0 ? d / 30.4375 : 0
}

export const pool = (tenants: Tenant[], s: Settings) => tenants.filter((t) => s.pool.includes(t.status))
export const headcount = (tenants: Tenant[], s: Settings) => Math.max(1, s.headcount ?? pool(tenants, s).length)

/** Workplaces worth measuring to: shown, and not left with only housemates who are out of the group. One nobody is assigned to yet stays, since it may be a place being considered. */
export function liveWorkplaces<W extends { id: string; active: boolean }>(workplaces: W[], tenants: Tenant[], s: Settings): W[] {
  return workplaces.filter((w) => {
    if (!w.active) return false
    const here = tenants.filter((t) => t.workplaceId === w.id)
    return !here.length || here.some((t) => s.pool.includes(t.status))
  })
}

export interface Cost {
  rent: number; utilities: number; internet: number; household: number; perTenant: number
  /** What one person pays of the rent, utilities and internet on their own (they add up to perTenant). */
  rentEach: number; utilitiesEach: number; internetEach: number
  remaining: number; months: number; total: number; moveIn: number; moveInPerTenant: number; moveInEstimated: boolean; count: number
}
/** What one person pays of an amount quoted for the place: an equal share, or all of it for a private room (which is quoted per tenant). */
export const shareOf = (p: Property, count: number, amount: number) => (p.arrangement === 'room' ? amount : amount / count)
/** What is paid up front. A blank amount is estimated from the rent the usual Malaysian way: 2 months security, 1 month in advance,
 *  half a month for utilities. It is a custom, not a law, so anything typed wins, and `depositsExact` says the blanks are RM0. */
export function depositsOf(p: Property): { label: string; amount: number; estimated: boolean }[] {
  const line = (label: string, typed: number, months: number) => {
    const estimated = !typed && !p.depositsExact && p.rent > 0 && months > 0
    return { label, amount: estimated ? p.rent * months : typed, estimated }
  }
  return [line('Security deposit', p.depositSecurity, 2), line('Advance rental', p.depositAdvance, 1), line('Utility deposit', p.depositUtility, 0.5), line('Other one-off charges', p.otherCharges, 0)]
}
/** Equal split of whole-unit costs. A 'room' listing is priced per tenant (not divided). */
export function costOf(p: Property, s: Settings, count: number): Cost {
  const utilities = p.utilitiesIncluded ? 0 : p.utilities ?? s.utilities
  const internet = p.internetIncluded ? 0 : p.internet ?? s.internet
  const household = p.rent + utilities + internet
  const room = p.arrangement === 'room'
  const perTenant = shareOf(p, count, household)
  const start = p.available && p.available > s.start ? p.available : s.start
  const months = monthsBetween(start, s.end)
  const upFront = depositsOf(p), moveInUnit = upFront.reduce((a, d) => a + d.amount, 0)
  const moveIn = room ? moveInUnit * count : moveInUnit
  return {
    rent: p.rent, utilities, internet, household: room ? household * count : household, perTenant,
    rentEach: shareOf(p, count, p.rent), utilitiesEach: shareOf(p, count, utilities), internetEach: shareOf(p, count, internet),
    remaining: s.allowance - perTenant, months, total: perTenant * months, moveIn,
    moveInPerTenant: shareOf(p, count, moveInUnit), moveInEstimated: upFront.some((d) => d.estimated), count,
  }
}

export const ckey = (p: string, w: string, m: Mode) => `${p}|${w}|${m}`

/** Only web links may be opened from a listing: a pasted "javascript:" link must never run. */
export const safeUrl = (u: string) => { try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : '' } catch { return '' } }

/** Colour for a drive time: green = easy, amber = fine, red = long. Rush hour will be slower. */
export const driveTone = (m: number | undefined) => (m == null ? '#94a3b8' : m <= 20 ? '#22c55e' : m <= 40 ? '#f59e0b' : '#ef4444')
