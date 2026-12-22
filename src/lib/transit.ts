import { useEffect, useState } from 'react'
import rail from '../data/timetable.json'
import { hoursOf, toMin } from './hours'
import type { StationKind } from '../types'

/**
 * Trips by train and bus, worked out from the published weekday timetables (scripts/build-timetable.py): LRT, MRT, Monorail and KTM,
 * plus Rapid KL and MRT feeder buses once their file has loaded. No live data, so no delays.
 *
 * The search runs backwards from where you want to be: "to be at work by 9:00, when is the latest I can be at each stop?" One search
 * per workplace answers every home and every spot on the map. Where the operator publishes exact times (KTM, feeder buses) the trip is
 * a real run and any time left over counts as waiting; where it only publishes "every N minutes" the wait is half of that.
 * Walks and Grab rides to and from stops are estimates (straight line plus a detour), because there is no street routing for every spot.
 */
export const DETOUR = 1.3 // streets are longer than the straight line
export const WALK_M_PER_MIN = 80
export const RIDE_M_PER_MIN = 25_000 / 60 // 25 km/h door to door in town, no rush-hour jam
export const RIDE_WAIT = 4 // minutes to get the ride or the lift going
export const MAX_WALK = 15 // minutes: a longer walk to or from a stop is not counted
export const MAX_RIDE = 15 // minutes, including the wait
export const DIRECT_WALK = 20 // minutes: close enough to walk straight to the workplace
export const MIN_TRAIN = 5 // minutes: a Grab or a lift at either end only counts when you then ride at least this long
const LIFT_SAVES = 15 // minutes a Grab must save before it is suggested over a trip without one
const LINK_M = 400 // stops this close (straight line) can be changed between on foot
const MAX_RIDES = 4
const FEWER_CHANGES = 3 // minutes another change must save to be worth it

const M_LAT = 111_320, COS = Math.cos(3.1 * Math.PI / 180)
/** Metres between two nearby points (flat-earth maths; the valley spans under 1.2 degrees of latitude, so one cosine serves). */
export const near = (aLat: number, aLng: number, bLat: number, bLng: number) => Math.hypot((aLat - bLat) * M_LAT, (aLng - bLng) * M_LAT * COS)

export type LegMode = 'walk' | 'ride'
export interface Leg { mode: LegMode; min: number }
/** Time for the last mile over d straight-line metres: walk if short enough, else a ride when allowed, else not possible. */
export function lastMile(d: number, ride: boolean): Leg | undefined {
  const walk = (d * DETOUR) / WALK_M_PER_MIN
  if (walk <= MAX_WALK) return { mode: 'walk', min: walk }
  if (!ride) return undefined
  const r = RIDE_WAIT + (d * DETOUR) / RIDE_M_PER_MIN
  return r <= MAX_RIDE ? { mode: 'ride', min: r } : undefined
}

// ---- the network ------------------------------------------------------------------------------------------------------------
type Band = [from: number, to: number, every: number] // minutes after midnight; times after midnight run past 1440
interface Run { l: number; s: number[]; t: number[]; d?: number[]; f?: Band[] }
/** The data files as they are stored. */
export interface Raw { v: number; source: string; until: string; nodes: [name: string, lat: number, lng: number, station?: string][]; lines: [name: string, color: string, kind: string][]; runs: Run[] }
export interface Stop { name: string; lat: number; lng: number; sid?: string }
export interface Net { stops: Stop[]; lines: { name: string; color: string; kind: StationKind | 'Bus' }[]; runs: Run[]; through: number[][]; links: { to: number; min: number }[][]; trains: number[]; around: (lat: number, lng: number, m: number) => number[] }

export function makeNet(...raws: Raw[]): Net {
  const stops: Stop[] = [], lines: Net['lines'] = [], runs: Run[] = [], trains: number[] = []
  for (const r of raws) {
    const n0 = stops.length, l0 = lines.length
    for (const [name, lat, lng, sid] of r.nodes) stops.push({ name, lat, lng, sid })
    for (const [name, color, kind] of r.lines) lines.push({ name, color: '#' + color, kind: kind as StationKind | 'Bus' })
    for (const x of r.runs) runs.push({ ...x, l: x.l + l0, s: x.s.map((n) => n + n0) })
  }
  const through: number[][] = stops.map(() => []), isTrain = new Set<number>()
  runs.forEach((r, i) => { for (const n of new Set(r.s)) { through[n].push(i); if (lines[r.l].kind !== 'Bus') isTrain.add(n) } })
  trains.push(...isTrain)
  // stops by 500 m square, so looking around a point does not go through all of them
  const SQ = 500, cells = new Map<string, number[]>(), cell = (lat: number, lng: number) => [Math.floor((lat * M_LAT) / SQ), Math.floor((lng * M_LAT * COS) / SQ)]
  stops.forEach((s, i) => { if (!through[i].length) return; const k = cell(s.lat, s.lng).join(); const c = cells.get(k); if (c) c.push(i); else cells.set(k, [i]) })
  const around = (lat: number, lng: number, m: number) => {
    const [r, c] = cell(lat, lng), k = Math.ceil(m / SQ), out: number[] = []
    for (let i = r - k; i <= r + k; i++) for (let j = c - k; j <= c + k; j++) for (const n of cells.get(`${i},${j}`) ?? []) if (near(lat, lng, stops[n].lat, stops[n].lng) <= m) out.push(n)
    return out
  }
  const links = stops.map((s, i) => (through[i].length ? around(s.lat, s.lng, LINK_M).filter((n) => n !== i).map((n) => ({ to: n, min: (near(s.lat, s.lng, stops[n].lat, stops[n].lng) * DETOUR) / WALK_M_PER_MIN })) : []))
  return { stops, lines, runs, through, links, trains, around }
}

// ---- the search -------------------------------------------------------------------------------------------------------------
/** Being let off somewhere in time: then either the last leg to the place, or a change and another ride. */
interface Off { at: number; ride: number; lift: boolean; leg?: Leg; change?: number; next?: Hop; from?: number }
/** Being at a stop at `at`, boarding at `dep`, and what follows. */
export interface Hop { net: Net; at: number; dep: number; arr: number; run: Run; i: number; j: number; every?: number; ride: number; lift: boolean; then: Off }

/** The latest start of a run that is no later than `s`. Without exact times, you are at the stop half a gap before it on average. */
function startBy(r: Run, s: number, exact: boolean): { at: number; dep: number; every?: number } | undefined {
  if (r.d) {
    let lo = 0, hi = r.d.length; while (lo < hi) { const m = (lo + hi) >> 1; if (r.d[m] <= s) lo = m + 1; else hi = m }
    return lo ? { at: r.d[lo - 1], dep: r.d[lo - 1] } : undefined
  }
  let best: { at: number; dep: number; every?: number } | undefined
  for (const [from, to, every] of r.f!) {
    if (s < from) continue
    let x
    if (exact) { const k = from + Math.floor((Math.min(s, to - 0.01) - from) / every) * every; x = { at: k, dep: k, every } }
    else { const dep = Math.min(s, to); x = { at: Math.max(from, dep - every / 2), dep, every } }
    if (!best || x.at > best.at) best = x
  }
  return best
}

/** For every stop, the best run to board there so as to be at the place by `by`. `ends` are the stops near it, each with the last leg. */
function search(net: Net, ends: { n: number; leg: Leg }[], by: number, changeMin: number, exact = false): (Hop | undefined)[] {
  const off: (Off | undefined)[] = [], best: (Hop | undefined)[] = [], worth = exact ? 0.01 : FEWER_CHANGES
  let fresh = new Set<number>()
  for (const { n, leg } of ends) if (!off[n] || by - leg.min > off[n]!.at) { off[n] = { at: by - leg.min, leg, ride: 0, lift: leg.mode === 'ride' }; fresh.add(n) }
  for (let round = 0; round < MAX_RIDES && fresh.size; round++) {
    const runs = new Set<number>(), up = new Map<number, Hop>()
    for (const n of fresh) for (const r of net.through[n]) runs.add(r)
    for (const ri of runs) {
      const run = net.runs[ri]
      let st: ReturnType<typeof startBy>, j = -1, to: Off | undefined // the best start so far, and where you would get off
      for (let i = run.s.length - 1; i >= 0; i--) {
        const n = run.s[i]
        if (st && to) {
          const at = st.at + run.t[i], old = up.get(n), had = best[n]
          if ((!old || at > old.at) && (!had || at > had.at + worth)) up.set(n, { net, at, dep: st.dep + run.t[i], arr: st.dep + run.t[j], run, i, j, every: st.every, ride: run.t[j] - run.t[i] + to.ride, lift: to.lift, then: to })
        }
        const o = off[n]
        if (o) { const x = startBy(run, o.at - run.t[i], exact); if (x && (!st || x.at > st.at)) { st = x; j = i; to = o } }
      }
    }
    fresh = new Set()
    for (const [n, h] of up) best[n] = h
    for (const [n, h] of up) for (const { to, min } of [{ to: n, min: 0 }, ...net.links[n]]) {
      const change = Math.max(changeMin, min), at = h.at - change, had = off[to]
      if (!had || at > had.at + worth) { off[to] = { at, change, next: h, from: n, ride: h.ride, lift: h.lift }; fresh.add(to) }
    }
  }
  return best
}

/** One way to get there. `min` is how long before `by` you have to leave, so waiting and being `early` are in it. */
export interface Transit { min: number; leave: number; by: number; lift: boolean; changes: number; early: number; walkAll?: number; first?: Leg; hop?: Hop }
type Pt = { lat: number; lng: number }

function done(by: number, first: Leg, hop: Hop): Transit {
  let last = hop, changes = 0
  while (last.then.next) { last = last.then.next; changes++ }
  return { min: by - (hop.at - first.min), leave: hop.at - first.min, by, lift: first.mode === 'ride' || hop.lift, changes, early: last.then.at - last.arr, first, hop }
}
interface Near { close: { n: number; leg: Leg }[]; lifts: { n: number; leg: Leg }[] }
/** The stops you could start from at a spot. Worked out once when several trips start there. */
export const nearStops = (net: Net, p: Pt): Near => ({ close: walkable(net, p), lifts: liftable(net, p) })
const walkable = (net: Net, p: Pt) => net.around(p.lat, p.lng, (MAX_WALK * WALK_M_PER_MIN) / DETOUR).map((n) => ({ n, leg: lastMile(near(p.lat, p.lng, net.stops[n].lat, net.stops[n].lng), false)! })).filter((x) => x.leg)
const liftable = (net: Net, p: Pt) => net.trains.map((n) => ({ n, leg: lastMile(near(p.lat, p.lng, net.stops[n].lat, net.stops[n].lng), true)! })).filter((x) => x.leg?.mode === 'ride')

export type Finder = (lat: number, lng: number, from?: Near) => Transit | null
/** Trips to one place, to be there by `by`. Do the search once, then ask for as many starting points as you like. null = no way there. */
export function finder(net: Net, to: Pt, { by, changeMin }: { by: number; changeMin: number }): Finder {
  const ends = walkable(net, to), onFoot = search(net, ends, by, changeMin), withLift = search(net, [...ends, ...liftable(net, to)], by, changeMin)
  return (lat, lng, from = nearStops(net, { lat, lng })) => {
    const all = (near(lat, lng, to.lat, to.lng) * DETOUR) / WALK_M_PER_MIN
    let plain: { leave: number; leg: Leg; hop: Hop } | undefined, lift: typeof plain
    for (const { n, leg } of from.close) {
      const a = onFoot[n], b = withLift[n]
      if (a && (!plain || a.at - leg.min > plain.leave)) plain = { leave: a.at - leg.min, leg, hop: a }
      if (b?.lift && b.ride >= MIN_TRAIN && (!lift || b.at - leg.min > lift.leave)) lift = { leave: b.at - leg.min, leg, hop: b }
    }
    for (const { n, leg } of from.lifts) { const b = withLift[n]; if (b && b.ride >= MIN_TRAIN && (!lift || b.at - leg.min > lift.leave)) lift = { leave: b.at - leg.min, leg, hop: b } }
    const pick = plain && (!lift || plain.leave >= lift.leave - LIFT_SAVES) ? plain : lift
    if (all <= DIRECT_WALK && (!pick || all <= by - pick.leave)) return { min: all, leave: by - all, by, lift: false, changes: 0, early: 0, walkAll: all }
    return pick ? done(by, pick.leg, pick.hop) : null
  }
}

/** Is there any stop this place can be reached from? */
export const hasStops = (net: Net, p: Pt) => walkable(net, p).length > 0 || liftable(net, p).length > 0

const kept = new WeakMap<Net, Map<string, unknown>>()
function keep<T>(net: Net, key: string, make: () => T): T {
  let m = kept.get(net); if (!m) kept.set(net, m = new Map())
  if (!m.has(key)) { if (m.size > 400) m.clear(); m.set(key, make()) }
  return m.get(key) as T
}
type Work = Pt & Parameters<typeof hoursOf>[0]
/** Trips to a workplace, to be there when it starts. Kept, so asking again costs nothing. */
export const transitTo = (net: Net, w: Work, changeMin: number): Finder =>
  keep(net, `to|${w.lat},${w.lng}|${hoursOf(w).arrive}|${changeMin}`, () => finder(net, w, { by: toMin(hoursOf(w).arrive), changeMin }))
export const lastHomeFrom = (net: Net, w: Pt, home: Pt, changeMin: number): Transit | null =>
  keep(net, `last|${w.lat},${w.lng}|${home.lat},${home.lng}|${changeMin}`, () => lastHome(net, w, home, changeMin))

/** The last way home on a weekday night: the latest you can leave and still get there without a Grab. null = nothing runs there. */
export function lastHome(net: Net, from: Pt, home: Pt, changeMin: number): Transit | null {
  const by = 27 * 60, best = search(net, walkable(net, home), by, changeMin, true)
  let pick: { leg: Leg; hop: Hop } | undefined
  for (const { n, leg } of walkable(net, from)) { const h = best[n]; if (h && (!pick || h.at - leg.min > pick.hop.at - pick.leg.min)) pick = { leg, hop: h } }
  return pick ? done(by, pick.leg, pick.hop) : null
}

// ---- telling it -------------------------------------------------------------------------------------------------------------
export type Step =
  | { kind: 'walk'; min: number; to: string; wait?: undefined }
  | { kind: 'lift'; min: number; to: string; wait?: undefined }
  | { kind: 'ride'; line: string; color: string; mode: StationKind | 'Bus'; from: string; to: string; stops: number; min: number; wait: number; every?: number; dep: number; path: [number, number][] }
  | { kind: 'change'; min: number; at: string; to: string; wait?: undefined }

/** The trip as steps, in order. They add up to `min`, less being early. `place` is what the end is called. */
export function stepsOf(t: Transit, place: string): Step[] {
  if (!t.hop) return [{ kind: 'walk', min: t.walkAll ?? t.min, to: place }]
  const out: Step[] = [], leg = (l: Leg, to: string) => { if (l.min >= 0.01) out.push({ kind: l.mode === 'ride' ? 'lift' : 'walk', min: l.min, to }) }
  const { stops, lines } = t.hop.net, name = (h: Hop, k: number) => stops[h.run.s[k]].name
  leg(t.first!, name(t.hop, t.hop.i))
  let slack = 0
  for (let h: Hop | undefined = t.hop; h; h = h.then.next) {
    const line = lines[h.run.l]
    out.push({ kind: 'ride', line: line.name, color: line.color, mode: line.kind, from: name(h, h.i), to: name(h, h.j), stops: h.j - h.i, min: h.arr - h.dep, wait: slack + h.dep - h.at, every: h.every, dep: h.dep, path: h.run.s.slice(h.i, h.j + 1).map((n) => [stops[n].lat, stops[n].lng]) })
    if (h.then.next) { slack = h.then.at - h.arr; out.push({ kind: 'change', min: h.then.change!, at: name(h, h.j), to: name(h.then.next, h.then.next.i) }) } else leg(h.then.leg!, place)
  }
  return out
}
/** The stops where you first get on and last get off, for marking on the map. */
export function endsOf(t: Transit): Stop[] {
  if (!t.hop) return []
  let last = t.hop; while (last.then.next) last = last.then.next
  return [t.hop.net.stops[t.hop.run.s[t.hop.i]], last.net.stops[last.run.s[last.j]]]
}

// ---- loading ----------------------------------------------------------------------------------------------------------------
/** The last day the saved train timetable is for. Operators publish a new one; scripts/build-timetable.py fetches it. */
export function timetableEnd(now = new Date(), until = (rail as unknown as Raw).until) {
  const last = new Date(`${until}T23:59:59`)
  return { date: `${last.getDate()} ${last.toLocaleString('en-GB', { month: 'short' })} ${last.getFullYear()}`, over: now > last }
}
const TRAINS = makeNet(rail as unknown as Raw)
let all: Net | undefined, loading: Promise<void> | undefined
/** Trains at once; trains and buses as soon as the bus file (about 370 KB) has loaded. */
export const netNow = () => all ?? TRAINS
export const loadBuses = () => (loading ??= import('../data/bus.json').then((m) => { all = makeNet(rail as unknown as Raw, m.default as unknown as Raw) }).catch(() => { loading = undefined }))
/** Re-renders when the buses arrive. */
export function useNet(): Net {
  const [net, set] = useState(netNow)
  useEffect(() => { let live = true; loadBuses().then(() => live && set(netNow())); return () => { live = false } }, [])
  return net
}
