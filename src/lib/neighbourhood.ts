// What is near a listing, from a one-time OpenStreetMap snapshot (src/data/neighbourhood.json, built by
// scripts/build-neighbourhood.py). Distances are straight lines, never walking distances. Only places mapped in
// OpenStreetMap are counted, so a low number can mean "not mapped yet". The file loads when first needed, not with the app.
import { useEffect, useState } from 'react'
import { haversine } from './calc'

export interface Snapshot { v: number; source: string; fetched: string; south: number; west: number; unit: number; cats: Record<string, number[]> }
export const CATS = [['food', 'Food and cafes'], ['grocery', 'Groceries'], ['gym', 'Gyms'], ['laundry', 'Laundromats'], ['mosque', 'Mosques and suraus']] as const
export type Cat = (typeof CATS)[number][0]
export interface Around { count: number; nearest: number | null } // nearest: metres to the closest place, null when none in the snapshot

/** Places of each kind within `radius` metres of a point, plus the distance to the nearest one. */
export function around(snap: Snapshot, lat: number, lng: number, radius = 500): Record<Cat, Around> {
  const out = {} as Record<Cat, Around>
  for (const [cat] of CATS) {
    const a = snap.cats[cat] ?? []; let count = 0, nearest = Infinity
    for (let i = 0; i < a.length; i += 2) {
      const la = snap.south + a[i] * snap.unit, lo = snap.west + a[i + 1] * snap.unit
      const m = haversine([lat, lng], [la, lo])
      if (m < nearest) nearest = m
      if (m <= radius) count++
    }
    out[cat] = { count, nearest: Number.isFinite(nearest) ? nearest : null }
  }
  return out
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
