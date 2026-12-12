import raw from '../data/timetable.json'

/**
 * Train journey times from the official Prasarana timetable (data.gov.my, CC BY 4.0), built by scripts/build-timetable.py.
 * Covers LRT, MRT and Monorail only. Ride times are the published schedule; waits are half of the published gap between trains
 * (the average) or the whole gap (the worst case). There are no live delays, and the data has no walking time inside
 * interchanges, so a change costs a number you choose (Settings.changeMin).
 */
type Bands = [number, number, number][] // [from minute of day, until, minutes between trains]
interface Line {
  id: string; name: string; color: string; kind: string
  stops: [string, number, number, number, number, number][] // [stop id, group, arrive and depart going out, arrive and depart coming back], minutes from that trip's start
  hw: Record<'wd' | 'sa' | 'su', Bands>[]
}
export interface Timetable { v: number; source: string; serviceEnd: string; groups: { n: string; s?: string }[]; lines: Line[] }
export const TT = raw as unknown as Timetable
export type Day = 'wd' | 'sa' | 'su'

export interface RideLeg { line: string; color: string; kind: string; from: string; to: string; stops: number; ride: number; wait: number; waitMax: number }
export interface TimedTrip {
  legs: RideLeg[]; changes: number
  ride: number; wait: number; waitMax: number; change: number // minutes: in the train, waiting (average and worst case), and walking between platforms in total
  total: number; totalMax: number
}

interface Graph { node: [number, number][]; at: Map<number, number[]>; byStation: Map<string, number[]> } // node = [line index, stop index]
const graphs = new WeakMap<Timetable, Graph>()
function graph(tt: Timetable): Graph {
  let g = graphs.get(tt)
  if (!g) {
    const node: [number, number][] = [], at = new Map<number, number[]>(), byStation = new Map<string, number[]>()
    tt.lines.forEach((l, li) => l.stops.forEach((s, si) => {
      const n = node.push([li, si]) - 1
      at.set(s[1], [...(at.get(s[1]) ?? []), n])
      const sid = tt.groups[s[1]].s
      if (sid) byStation.set(sid, [...(byStation.get(sid) ?? []), n])
    }))
    g = { node, at, byStation }
    graphs.set(tt, g)
  }
  return g
}

/** Minutes between trains going this way (0 = the line's first-listed direction, 1 = back) at this time, or undefined when none run. */
export function gapAt(l: Line, day: Day, minute: number, dir: 0 | 1 = 0) {
  return l.hw[dir][day]?.find(([a, b]) => minute >= a && minute < b)?.[2]
}
/** In the train from stop `a` to stop `b` (indexes along the line), arriving at b. */
const rideMin = (l: Line, a: number, b: number) => (a < b ? l.stops[b][2] - l.stops[a][3] : l.stops[b][4] - l.stops[a][5])

/** Is there timetable data for this station (one of our station ids)? */
export const hasTimes = (stationId: string, tt = TT) => graph(tt).byStation.has(stationId)

/**
 * The quickest train journey between two stations, leaving at `at` (minutes since midnight) on a `day` type.
 * Best = least time in the train plus average waits plus `changeMin` per change. null when no data or no way.
 * Search states are (stop, direction of travel) because trains come at different gaps each way on some lines.
 */
export function timedTrip(from: string, to: string, o: { at?: number; day?: Day; changeMin?: number; tt?: Timetable } = {}): TimedTrip | null {
  const { at = 450, day = 'wd', changeMin = 5, tt = TT } = o
  const g = graph(tt), start = g.byStation.get(from), goal = new Set(g.byStation.get(to) ?? [])
  if (!start || !goal.size || from === to) return null
  const dist = new Map<number, number>(), prev = new Map<number, number>()
  const todo: [number, number][] = []
  const push = (u: number, d: number, p?: number) => { if (d < (dist.get(u) ?? Infinity)) { dist.set(u, d); if (p === undefined) prev.delete(u); else prev.set(u, p); todo.push([d, u]) } }
  // boarding at stop n, going `dir`, at elapsed time d: the wait, or undefined when there is no such train
  const board = (n: number, dir: 0 | 1, d: number) => {
    const [li, si] = g.node[n], l = tt.lines[li]
    if (dir === 0 ? si + 1 >= l.stops.length : si === 0) return undefined // end of the line that way
    const gap = gapAt(l, day, at + d, dir)
    return gap === undefined ? undefined : gap / 2
  }
  for (const n of start) for (const dir of [0, 1] as const) { const w = board(n, dir, 0); if (w !== undefined) push(n * 2 + dir, w) }
  while (todo.length) {
    todo.sort((x, y) => x[0] - y[0])
    const [d, u] = todo.shift()!
    if (d > (dist.get(u) ?? Infinity)) continue
    const n = u >> 1, dir = (u & 1) as 0 | 1
    if (goal.has(n)) { // the cheapest goal reached first is the best one
      const path = [u]; for (let p = prev.get(u); p !== undefined; p = prev.get(p)) path.unshift(p)
      return build(tt, g, path, at, day, changeMin)
    }
    const [li, si] = g.node[n], l = tt.lines[li], sj = dir === 0 ? si + 1 : si - 1
    if (sj >= 0 && sj < l.stops.length) push((n + sj - si) * 2 + dir, d + (dir === 0 ? l.stops[sj][3] - l.stops[si][3] : l.stops[sj][5] - l.stops[si][5]), u) // time between departures, so waiting at stops counts
    for (const m of g.at.get(l.stops[si][1]) ?? []) { // change to another line at the same station
      if (g.node[m][0] === li) continue
      for (const nd of [0, 1] as const) { const w = board(m, nd, d); if (w !== undefined) push(m * 2 + nd, d + changeMin + w, u) }
    }
  }
  return null
}

/** Turns the best path into rides and waits, adding them up in clock order (waits depend on the time of day). */
function build(tt: Timetable, g: Graph, path: number[], at: number, day: Day, changeMin: number): TimedTrip {
  const legs: RideLeg[] = []
  let t = at, ride = 0, wait = 0, waitMax = 0, i = 0
  while (i < path.length) {
    const [li, s0] = g.node[path[i] >> 1], l = tt.lines[li], dir = (path[i] & 1) as 0 | 1
    let j = i
    while (j + 1 < path.length && g.node[path[j + 1] >> 1][0] === li) j++
    const s1 = g.node[path[j] >> 1][1], gap = gapAt(l, day, t, dir) ?? 0, r = j > i ? rideMin(l, s0, s1) : 0
    if (j > i) legs.push({ line: l.name, color: l.color, kind: l.kind, from: tt.groups[l.stops[s0][1]].n, to: tt.groups[l.stops[s1][1]].n, stops: Math.abs(s1 - s0), ride: r, wait: gap / 2, waitMax: gap })
    t += gap / 2 + r + (j + 1 < path.length ? changeMin : 0); ride += r; wait += gap / 2; waitMax += gap
    i = j + 1
  }
  const changes = Math.max(0, legs.length - 1), change = changes * changeMin
  return { legs, changes, ride, wait, waitMax, change, total: ride + wait + change, totalMax: ride + waitMax + change }
}
