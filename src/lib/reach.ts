import { useEffect, useMemo, useState } from 'react'
import { api, NoServer, TrafficOff } from './api'
import { sig } from './auto'
import { setHours } from './hours'
import type { Range } from './areas'
import type { Workplace } from '../types'

/** Drive-time outlines asked for, in minutes. Four per workplace: that is four TomTom requests, once per visit. */
export const BUDGETS = [15, 30, 45, 60]

// Kept in memory only: TomTom's terms forbid storing its results. A moved workplace, or one with new hours, has a new key, so it is asked again.
const cache = new Map<string, Range[]>(), pending = new Map<string, Promise<Range[]>>()
const keyOf = (w: Workplace) => `${w.id}|${sig(w.lat, w.lng)}|${setHours(w).leave ?? ''}`
const ask = (w: Workplace) => {
  const k = keyOf(w)
  if (!pending.has(k)) pending.set(k, api.reach({ lat: w.lat!, lng: w.lng! }, BUDGETS, setHours(w).leave).then((r) => { cache.set(k, r); return r }).finally(() => pending.delete(k)))
  return pending.get(k)!
}

/** Drive outlines for these workplaces, fetched only while `on` (so Best areas by train never costs a request). */
export function useCarRanges(ws: Workplace[], on: boolean) {
  const [ver, setVer] = useState(0), [err, setErr] = useState<{ code: string; msg: string } | null>(null), [tries, setTries] = useState(0)
  const keys = ws.map(keyOf).join(' ')
  const missing = on && ws.some((w) => !cache.has(keyOf(w)))
  useEffect(() => {
    if (!on) return
    const todo = ws.filter((w) => !cache.has(keyOf(w)))
    if (!todo.length) return
    let dead = false
    Promise.all(todo.map(ask)).then(() => { if (!dead) { setErr(null); setVer((n) => n + 1) } }, (e) => !dead && setErr(e instanceof NoServer ? { code: 'off', msg: 'Car times need the Serumah server.' } : e instanceof TrafficOff ? { code: e.code, msg: e.message } : { code: 'busy', msg: 'Could not get drive ranges.' }))
    return () => { dead = true }
  }, [keys, on, tries]) // eslint-disable-line react-hooks/exhaustive-deps
  const ranges = useMemo(() => Object.fromEntries(ws.filter((w) => cache.has(keyOf(w))).map((w) => [w.id, cache.get(keyOf(w))!])), [keys, ver]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ranges, loading: missing && !err, err, retry: () => { setErr(null); setTries((n) => n + 1) } }
}
