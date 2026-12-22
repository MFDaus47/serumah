import type { AppState, Property } from '../types'

type Obj = Record<string, unknown>
// The CSV files give boxes back in column order and fill empty ones in, so order does not count and missing, false, '' and [] are all "empty".
const empty = (v: unknown) => v === undefined || v === null || v === false || v === '' || (Array.isArray(v) && !v.length)
function same(a: unknown, b: unknown): boolean {
  if (a === b || (empty(a) && empty(b))) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Obj, y = b as Obj
  return Object.keys(x).every((k) => same(x[k], y[k])) && Object.keys(y).every((k) => k in x || empty(y[k]))
}

/** Key by key: what I changed since `base` wins, everything else is as they have it. */
function keys<T extends object>(base: T | undefined, mine: T, theirs: T): T {
  const b = (base ?? {}) as Obj, m = mine as Obj, out = { ...theirs } as Obj
  for (const k of new Set([...Object.keys(b), ...Object.keys(m)])) if (!same(b[k], m[k])) { if (m[k] === undefined) delete out[k]; else out[k] = m[k] }
  return out as T
}

function rows<T extends { id: string }>(base: T[], mine: T[], theirs: T[]): T[] {
  const b = new Map(base.map((x) => [x.id, x])), m = new Map(mine.map((x) => [x.id, x])), had = new Set(theirs.map((x) => x.id))
  const kept = theirs.flatMap((t) => {
    const was = b.get(t.id), my = m.get(t.id)
    if (my) return [keys(was, my, t)]
    return was && same(was, t) ? [] : [t] // I deleted it: gone, unless they just changed it (or it is new to me)
  })
  return [...kept, ...mine.filter((x) => !had.has(x.id) && !(b.has(x.id) && same(b.get(x.id), x)))] // added by me, or deleted by them while I was changing it
}

/**
 * Puts two people's changes together when both saved at about the same time. `base` is the last copy both had, `mine` is this device,
 * `theirs` is what the server has now. Only when both changed the very same box does one win: mine, the later save.
 * Returns `theirs` itself when nothing of mine is new, so the caller can tell there is nothing left to save.
 */
export function merge3(base: AppState, mine: AppState, theirs: AppState): AppState {
  const next: AppState = {
    ...theirs,
    tenants: rows(base.tenants, mine.tenants, theirs.tenants), workplaces: rows(base.workplaces, mine.workplaces, theirs.workplaces),
    properties: rows(base.properties, mine.properties, theirs.properties), scenarios: rows(base.scenarios, mine.scenarios, theirs.scenarios),
    commutes: keys(base.commutes, mine.commutes, theirs.commutes), walk: keys(base.walk, mine.walk, theirs.walk), settings: keys(base.settings, mine.settings, theirs.settings),
  }
  return same(next, theirs) ? theirs : next
}

/** A listing without what the background lookups fill in: a pin found from the address, the area's name, a street photo. */
const typed = (p: Property) => ({ ...p, ...(p.geo === 'auto' && { lat: 0, lng: 0 }), geo: 0, ...(p.areaAuto && { area: '' }), areaAuto: 0, areaSig: 0, street: 0, streetCredit: 0, streetSig: 0, updatedAt: 0 })
/** Whether a person changed something between two copies, rather than only the background lookups: worth telling the others. */
export function byHand(a: AppState, b: AppState) {
  const found = (x: Property[], y: Property[]) => x.map((p) => { const q = y.find((o) => o.id === p.id); return typed(p.lat == null && q?.geo === 'auto' ? { ...p, geo: 'auto' } : p) })
  return !same([a.tenants, a.workplaces, a.scenarios, a.settings, found(a.properties, b.properties)], [b.tenants, b.workplaces, b.scenarios, b.settings, b.properties.map(typed)])
}
