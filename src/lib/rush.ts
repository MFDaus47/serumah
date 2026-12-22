import { useSyncExternalStore } from 'react'
import { setHours } from './hours'
import type { Workplace } from '../types'

/** Typical rush-hour drive for one trip, from TomTom. Free = empty roads, toWork = arriving by `arrive`, home = leaving at `leave`. */
export interface Rush { toWork: number; free: number; home: number; homeFree: number; arrive: string; leave: string }

// This module only holds them in memory. The server keeps each answer for 30 days (server/traffic.mjs, keptOnDisk); the CSV files
// and the browser's storage never do. The PDF report (report.ts) prints them, marked as TomTom's, at the group's request.
const m = new Map<string, Rush>(), subs = new Set<() => void>()
let ver = 0

export const rushKey = (commuteKey: string, sig?: string) => `${commuteKey}|${sig ?? ''}` // a moved pin has a new sig, so it is asked again
export const getRush = (commuteKey: string, sig?: string) => m.get(rushKey(commuteKey, sig))
export const putRush = (commuteKey: string, sig: string | undefined, r: Rush) => { m.set(rushKey(commuteKey, sig), r); ver++; subs.forEach((f) => f()) }
/** Was this time worked out for other hours than the ones somebody typed for the workplace? Untyped hours are the server's own choice. */
export const offHours = (r: Rush, w: Pick<Workplace, 'hours' | 'arrive' | 'leave'>) => { const { arrive = r.arrive, leave = r.leave } = setHours(w); return arrive !== r.arrive || leave !== r.leave }
/** Re-renders when a time arrives. Returns a number that changes then, for use in dependency lists. */
export const useRush = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => ver)
/** The time to rank and draw bars by: typical rush hour when known, else the empty-road route time. */
export const typicalMin = (drive: { minutes: number }, r?: Rush) => r?.toWork ?? drive.minutes
/** "15 to 29 min": empty road to typical rush hour. Collapses to one number when they match. */
export const range = (free: number, typical: number) => (free >= typical ? `${typical}` : `${free} to ${typical}`)
