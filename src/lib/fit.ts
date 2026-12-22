import { easyMax, feels, isOver, overText, pastBy, whoText, type Goer, type Trip, type TripTone } from './trips'

export type FitTone = TripTone
/** `over`: how many people have a longer trip than they accept. */
export interface Fit { tone: FitTone; label: string; reasons: string[]; over: number }

const LABEL: Record<FitTone, string> = { good: 'Good fit', ok: 'Okay', bad: 'A stretch', none: 'Not enough data' }
const NEAR = 5, NEAR_KM = 2 // minutes and km over a limit that still count as nearly fine: the times are estimates
const GAP = 15 // minutes between the closest and farthest workplace worth pointing out

/** "Ali 12 min over" or "Mei 5 km too far", people on the same trip together. The worst first. */
function overLines(trips: Trip[]): string[] {
  const lines: { by: number; text: string }[] = []
  for (const t of trips) {
    const by = new Map<string, Goer[]>()
    for (const g of t.who) if (isOver(t, g)) { const k = overText(t, g); by.set(k, [...(by.get(k) ?? []), g]) }
    for (const [k, who] of by) { const p = pastBy(t, who[0]); lines.push({ by: t.none ? Infinity : p.min + p.km, text: t.none ? `No train or bus for ${whoText(t, who)}` : `${whoText(t, who)} ${k}` }) }
  }
  return lines.sort((a, b) => b.by - a.by).map((l) => l.text)
}

/**
 * A plain-rules verdict on one listing, with the reasons behind it. No scoring and no guessing: it only uses the cost each
 * person pays, the allowance, and each person's trip against the longest they accept, and says "not enough data" when a trip is missing.
 * A drive that is quick but far is never "good" on its minutes alone (see `feels`).
 * `cheapest` and `shortest` are decided by the caller, who knows which listings are being compared.
 */
export function fitOf(i: { per: number; allowance: number; trips: Trip[]; cheapest?: boolean; shortest?: boolean }): Fit {
  const ratio = i.allowance > 0 ? i.per / i.allowance : undefined
  const money: FitTone | undefined = ratio == null ? undefined : ratio > 1 ? 'bad' : ratio > 0.75 ? 'ok' : 'good'
  const people = i.trips.flatMap((t) => t.who.map((g) => ({ t, g }))), over = people.filter(({ t, g }) => isOver(t, g)).length
  if (money === 'bad') return { tone: 'bad', label: LABEL.bad, reasons: ['Over your allowance', ...overLines(i.trips), ...extras(i)], over }

  if (!i.trips.length) return unknown('Add a workplace to see commutes')
  if (i.trips.some((t) => t.min == null && !t.none)) return unknown('Commute times still loading')
  const share = ratio == null ? [] : [`${Math.round(ratio * 100)}% of allowance`]
  if (over) {
    const label = people.length === 1 ? LABEL.bad : over === people.length ? 'Too far for everyone' : `Works for ${people.length - over} of ${people.length}`
    const near = over < people.length && people.every(({ t, g }) => { const p = pastBy(t, g); return !t.none && p.min <= NEAR && p.km <= NEAR_KM })
    return { tone: near ? 'ok' : 'bad', label, reasons: [...overLines(i.trips), ...extras(i), ...share], over }
  }

  const mins = i.trips.map((t) => t.min!), longest = Math.max(...mins), shortest = Math.min(...mins), r = Math.round(longest)
  const easy = people.every(({ t, g }) => feels(t.min!, t.km) <= easyMax(g)), quick = people.every(({ t, g }) => t.min! <= easyMax(g))
  const tone: FitTone = easy && money !== 'ok' ? 'good' : 'ok', reasons = extras(i)
  if (easy) reasons.push(`Everyone within ${r} min`)
  else if (quick) { const far = i.trips.reduce((a, b) => ((b.km ?? 0) > (a.km ?? 0) ? b : a)); reasons.push(`${Math.round(far.km!)} km drive to ${far.w.name}`) } // the distance is the only thing against it
  else reasons.push(`Longest trip ${r} min`)
  if (mins.length > 1 && longest - shortest >= GAP) reasons.push(`${Math.round(longest - shortest)} min between the closest and farthest`)
  reasons[money === 'ok' && easy ? 'unshift' : 'push'](...share) // the money is why it is only okay
  return { tone, label: LABEL[tone], reasons, over: 0 }
}

const unknown = (why: string): Fit => ({ tone: 'none', label: LABEL.none, reasons: [why], over: 0 })
const extras = (i: { cheapest?: boolean; shortest?: boolean }) => [i.cheapest && 'Cheapest each', i.shortest && 'Shortest commute'].filter((x): x is string => !!x)

/** Index of the one smallest value, or -1 when two share it or fewer than two values are known (nothing to be "the cheapest" of). */
export function uniqueMin(values: (number | undefined)[]): number {
  const known = values.filter((v): v is number => v != null)
  if (known.length < 2) return -1
  const low = Math.min(...known)
  return known.filter((v) => v === low).length === 1 ? values.indexOf(low) : -1
}

const ORDER: Record<FitTone, number> = { good: 0, ok: 1, none: 2, bad: 3 } // a listing with missing data could still turn out fine, so it sits above a known stretch

/** The list order: starred first, then by fit (too far for fewer people first), then the lower price each. Rejected ones stay last, in the order they came. Returns a new array. */
export function bestFirst<T>(items: T[], key: (t: T) => { starred: boolean; rejected: boolean; tone: FitTone; over: number; per: number }): T[] {
  return [...items].sort((a, b) => {
    const x = key(a), y = key(b)
    if (x.rejected || y.rejected) return +x.rejected - +y.rejected
    return +y.starred - +x.starred || ORDER[x.tone] - ORDER[y.tone] || x.over - y.over || x.per - y.per
  })
}

/** What the longest trip from a home feels like, distance included; undefined until every trip is known. */
export const longestOf = (trips: Trip[]) => (trips.length && trips.every((t) => t.min != null) ? Math.max(...trips.map((t) => feels(t.min!, t.km))) : undefined)

/**
 * The verdict on each listing among the others. "Cheapest" and "shortest" are judged among the listings not rejected, and only when one
 * stands alone. A trip without minutes is not looked up yet, and no trips at all means no location or no workplace.
 */
export function fitsOf(items: { id: string; per: number; rejected: boolean; trips: Trip[] }[], allowance: number): Map<string, Fit> {
  const cheapest = uniqueMin(items.map((t) => (t.rejected ? undefined : t.per))), shortest = uniqueMin(items.map((t) => (t.rejected ? undefined : longestOf(t.trips))))
  return new Map(items.map((t, i) => [t.id, fitOf({ per: t.per, allowance, trips: t.trips, cheapest: i === cheapest, shortest: i === shortest })]))
}
