// What is near a listing, from a one-time OpenStreetMap snapshot (src/data/neighbourhood.json, built by
// scripts/build-neighbourhood.py). Distances are straight lines, never walking distances. Only places mapped in
// OpenStreetMap are counted, so a low number can mean "not mapped yet". The file loads when first needed, not with the app.
import { useEffect, useState } from 'react'
import { haversine } from './calc'

/** p: lat, lng, lat, lng… in whole units from the south-west corner; n: one name per place ('' when the map has none). */
export interface Snapshot { v: number; source: string; fetched: string; south: number; west: number; unit: number; cats: Record<string, { p: number[]; n: string[] }> }
export const CATS = [['food', 'Food and cafes'], ['grocery', 'Groceries'], ['gym', 'Gyms'], ['laundry', 'Laundromats'], ['mosque', 'Mosques and suraus']] as const
export type Cat = (typeof CATS)[number][0]
export interface Place { name: string; m: number }
/** nearest: metres to the closest place (null when none); list: the closest few that have a name, nearest first. */
export interface Around { count: number; nearest: number | null; list: Place[] }
export const LIST_MAX = 6

/** Places of each kind within `radius` metres of a point, plus the distance to the nearest one. */
export function around(snap: Snapshot, lat: number, lng: number, radius = 500): Record<Cat, Around> {
  const out = {} as Record<Cat, Around>
  for (const [cat] of CATS) {
    const { p, n } = snap.cats[cat] ?? { p: [], n: [] }; let count = 0, nearest = Infinity; const list: Place[] = []
    for (let i = 0; i < p.length; i += 2) {
      const m = haversine([lat, lng], [snap.south + p[i] * snap.unit, snap.west + p[i + 1] * snap.unit])
      if (m < nearest) nearest = m
      if (m <= radius) count++
      const name = n[i / 2]
      if (name && (list.length < LIST_MAX || m < list[list.length - 1].m)) { // keep only the closest few: insert in order, drop the farthest
        let k = list.length; while (k > 0 && list[k - 1].m > m) k--
        list.splice(k, 0, { name, m }); if (list.length > LIST_MAX) list.pop()
      }
    }
    out[cat] = { count, nearest: Number.isFinite(nearest) ? nearest : null, list: list.map((x) => ({ name: x.name, m: x.m })) }
  }
  return out
}

export const NEED_M = 600 // straight line: about a 10 minute walk by street
/** What each kind is called when it is missing. */
export const NEED_WORD: Record<Cat, string> = { food: 'food', grocery: 'groceries', gym: 'gym', laundry: 'laundry', mosque: 'surau' }
/** How many of the daily needs have a place within a short walk. */
export function needsOf(a: Record<Cat, Around>): { have: number; of: number; missing: Cat[] } {
  const missing = CATS.map(([c]) => c).filter((c) => a[c].nearest == null || a[c].nearest! > NEED_M)
  return { have: CATS.length - missing.length, of: CATS.length, missing }
}

let loaded: Snapshot | undefined, loading: Promise<void> | undefined
/** The snapshot once it has loaded (undefined until then). Re-renders when it arrives. */
export function useSnapshot(): Snapshot | undefined {
  const [snap, set] = useState(loaded)
  useEffect(() => {
    if (loaded) return
    loading ??= import('../data/neighbourhood.json').then((m) => { loaded = m.default as Snapshot })
    let live = true; loading.then(() => live && set(loaded)).catch(() => {})
    return () => { live = false }
  }, [])
  return snap
}
