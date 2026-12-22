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
