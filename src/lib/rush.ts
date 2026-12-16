import { useSyncExternalStore } from 'react'

/** Typical rush-hour drive for one trip, from TomTom. Free = empty roads, toWork = arriving by `arrive`, home = leaving at `leave`. */
export interface Rush { toWork: number; free: number; home: number; homeFree: number; arrive: string; leave: string }

// Kept in memory only. TomTom's terms forbid storing its results, so these are never saved to the CSV files, the server or
// the browser's storage: they are fetched again on each visit. The one place they leave memory is the PDF report (report.ts),
// at the group's request, where they are marked as TomTom's.
const m = new Map<string, Rush>(), subs = new Set<() => void>()
let ver = 0

export const rushKey = (commuteKey: string, sig?: string) => `${commuteKey}|${sig ?? ''}` // a moved pin has a new sig, so it is asked again
export const getRush = (commuteKey: string, sig?: string) => m.get(rushKey(commuteKey, sig))
export const putRush = (commuteKey: string, sig: string | undefined, r: Rush) => { m.set(rushKey(commuteKey, sig), r); ver++; subs.forEach((f) => f()) }
/** Re-renders when a time arrives. Returns a number that changes then, for use in dependency lists. */
export const useRush = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => ver)
/** The time to rank and draw bars by: typical rush hour when known, else the empty-road route time. */
export const typicalMin = (drive: { minutes: number }, r?: Rush) => r?.toWork ?? drive.minutes
/** "15 to 29 min": empty road to typical rush hour. Collapses to one number when they match. */
export const range = (free: number, typical: number) => (free >= typical ? `${typical}` : `${free} to ${typical}`)
