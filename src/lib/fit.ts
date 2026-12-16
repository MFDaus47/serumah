export type FitTone = 'good' | 'ok' | 'bad' | 'none'
export interface Fit { tone: FitTone; label: string; reasons: string[] }

/** Minutes up to which a trip is easy / fine, matching the colours on the bars (green, amber, red). */
const LIMITS = { car: [20, 40], train: [30, 50] } as const
const LABEL: Record<FitTone, string> = { good: 'Good fit', ok: 'Okay', bad: 'A stretch', none: 'Not enough data' }
const GAP = 15 // minutes between the closest and farthest workplace worth pointing out

/**
 * A plain-rules verdict on one listing, with the reasons behind it. No scoring and no guessing: it only uses the cost each
 * person pays, the allowance and the trip to every workplace, and says "not enough data" when a trip is missing.
 * `cheapest` and `shortest` are decided by the caller, who knows which listings are being compared.
 */
export function fitOf(i: { per: number; allowance: number; mins: (number | undefined)[]; way: 'car' | 'train'; cheapest?: boolean; shortest?: boolean }): Fit {
  const ratio = i.allowance > 0 ? i.per / i.allowance : undefined
  const money: FitTone | undefined = ratio == null ? undefined : ratio > 1 ? 'bad' : ratio > 0.75 ? 'ok' : 'good'
  if (money === 'bad') return { tone: 'bad', label: LABEL.bad, reasons: ['Over your allowance', ...extras(i)] }

  if (!i.mins.length) return unknown('Add a workplace to see commutes')
  const known = i.mins.filter((m): m is number => m != null)
  if (known.length < i.mins.length) return unknown('Commute times still loading')

  const longest = Math.max(...known), shortestMin = Math.min(...known), r = Math.round(longest)
  const [easy, fine] = LIMITS[i.way]
  const time: FitTone = longest <= easy ? 'good' : longest <= fine ? 'ok' : 'bad'
  const tone: FitTone = time === 'bad' ? 'bad' : time === 'ok' || money === 'ok' ? 'ok' : 'good'

  const reasons: string[] = []
  if (time === 'bad') reasons.push(`Longest trip ${r} min`)
  if (i.cheapest) reasons.push('Cheapest each')
  if (i.shortest) reasons.push('Shortest commute')
  reasons.push(time === 'good' ? `Everyone within ${r} min` : time === 'ok' ? `Longest trip ${r} min` : '')
  if (known.length > 1 && longest - shortestMin >= GAP) reasons.push(`${Math.round(longest - shortestMin)} min between the closest and farthest`)
  if (ratio != null) reasons[money === 'ok' && time === 'good' ? 'unshift' : 'push'](`${Math.round(ratio * 100)}% of allowance`) // the money is why it is only okay
  return { tone, label: LABEL[tone], reasons: reasons.filter(Boolean) }
}

const unknown = (why: string): Fit => ({ tone: 'none', label: LABEL.none, reasons: [why] })
const extras = (i: { cheapest?: boolean; shortest?: boolean }) => [i.cheapest && 'Cheapest each', i.shortest && 'Shortest commute'].filter((x): x is string => !!x)

/** Index of the one smallest value, or -1 when two share it or fewer than two values are known (nothing to be "the cheapest" of). */
export function uniqueMin(values: (number | undefined)[]): number {
  const known = values.filter((v): v is number => v != null)
  if (known.length < 2) return -1
  const low = Math.min(...known)
  return known.filter((v) => v === low).length === 1 ? values.indexOf(low) : -1
}

const ORDER: Record<FitTone, number> = { good: 0, ok: 1, none: 2, bad: 3 } // a listing with missing data could still turn out fine, so it sits above a known stretch

/** The phone list order: starred first, then by fit, then the lower price each. Rejected ones stay last, in the order they came. Returns a new array. */
export function bestFirst<T>(items: T[], key: (t: T) => { starred: boolean; rejected: boolean; tone: FitTone; per: number }): T[] {
  return [...items].sort((a, b) => {
    const x = key(a), y = key(b)
    if (x.rejected || y.rejected) return +x.rejected - +y.rejected
    return +y.starred - +x.starred || ORDER[x.tone] - ORDER[y.tone] || x.per - y.per
  })
}

/**
 * The verdict on each listing among the others. "Cheapest" and "shortest" are judged among the listings not rejected, and only when one
 * stands alone. `mins` are the trips to each workplace; undefined means not looked up yet, and an empty list means no location or no workplace.
 */
export function fitsOf(items: { id: string; per: number; rejected: boolean; mins: (number | undefined)[] }[], allowance: number, way: 'car' | 'train'): Map<string, Fit> {
  const longest = items.map((t) => (t.mins.length && t.mins.every((m) => m != null) ? Math.max(...(t.mins as number[])) : undefined))
  const cheapest = uniqueMin(items.map((t) => (t.rejected ? undefined : t.per))), shortest = uniqueMin(items.map((t, i) => (t.rejected ? undefined : longest[i])))
  return new Map(items.map((t, i) => [t.id, fitOf({ per: t.per, allowance, mins: t.mins, way, cheapest: i === cheapest, shortest: i === shortest })]))
}
