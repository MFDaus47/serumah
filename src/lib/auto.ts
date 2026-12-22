import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { ckey, haversine, liveWorkplaces, nearestStations } from './calc'
import { reverseArea, route } from './geo'
import { findHome } from './places'
import { api, NoServer, TrafficOff } from './api'
import { getRush, offHours, putRush, rushKey } from './rush'
import { setHours } from './hours'
import { shrink } from './shrink'
import { creditLine, wantsStreet } from './streetphotos'
import type { Commute, Mode, Workplace } from '../types'

const failed = new Set<string>() // jobs that errored or found nothing; "Retry" clears it
const missed = new Set<string>() // names geocoding could not find
let trafficStop: { code: string; msg: string } | null = null // why rush-hour times stopped (no key, TomTom refused or did not answer)
let streetStop: { code: string; msg: string } | null = null // the same for street photos (Mapillary)
const WALK_ROUTE_M = 3500 // straight line: nobody walks farther to work, so no walking route is asked for
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const rushJob = (key: string, sg: string | undefined, w: Workplace) => `t|${rushKey(key, sg)}|${Object.values(setHours(w)).join('-')}`
export const sig = (...n: (number | undefined)[]) => n.map((x) => x?.toFixed(5)).join(',')

export interface Auto { status: string; retry: () => void; lost: string[] }
export const AutoCtx = createContext<Auto>({ status: '', retry: () => {}, lost: [] })
// eslint-disable-next-line react-refresh/only-export-components
export const useAuto = () => useContext(AutoCtx)

/** Background automation: locations, areas, walking/driving routes, a street photo for listings without photos. Never invents values; failures stay "unavailable". */
export function useAutomation() {
  const { st, set, get } = useApp()
  const running = useRef(false)
  const [status, setStatus] = useState('')
  const [tick, setTick] = useState(0)
  const [lost, setLost] = useState<string[]>([]) // names the address search could not find

  useEffect(() => {
    if (running.current) return
    running.current = true
    ;(async () => {
      for (let guard = 0; guard < 500; guard++) {
        const s = get() // always the latest state, even right after a background write
        let cur = '' // the job in flight: if it throws, it is marked failed so it is not retried in a loop
        try {
          const live = liveWorkplaces(s.workplaces, s.tenants, s.settings) // nobody going there, nothing to look up or route
          const g = [...live.map((x) => ({ ...x, k: 'w' as const })), ...s.properties.map((x) => ({ ...x, k: 'p' as const }))]
            .find((x) => x.lat == null && x.address && !/confirm/i.test(x.address) && !failed.has(`g|${x.id}|${x.address}`))
          if (g) {
            cur = `g|${g.id}|${g.address}`; setStatus(`Locating ${g.name}…`)
            const hit = await findHome(g.name, g.address)
            if (!hit) { failed.add(cur); missed.add(g.name); setLost([...missed]) } else {
              missed.delete(g.name); setLost([...missed])
              const list = g.k === 'w' ? 'workplaces' : 'properties'
              set((x) => ({ [list]: (x[list] as { id: string }[]).map((e) => (e.id === g.id ? { ...e, lat: hit.lat, lng: hit.lng, geo: 'auto' } : e)) }), true)
            }
            continue
          }
          const ap = s.properties.find((p) => p.lat != null && (!p.area || p.areaAuto) && p.areaSig !== sig(p.lat, p.lng) && !failed.has(`a|${p.id}|${sig(p.lat, p.lng)}`))
          if (ap) {
            const sg = sig(ap.lat, ap.lng); cur = `a|${ap.id}|${sg}`
            setStatus(`Finding the area of ${ap.name}…`)
            const area = await reverseArea(ap.lat!, ap.lng!); await sleep(1100)
            if (area) set((x) => ({ properties: x.properties.map((e) => (e.id === ap.id && sig(e.lat, e.lng) === sg && (!e.area || e.areaAuto) ? { ...e, area, areaAuto: true, areaSig: sg } : e)) }), true)
            else failed.add(cur)
            continue
          }
          // The place saved last goes first, and drives before walks: that is what somebody who just saved one is waiting for.
          const open = s.properties.filter((p) => p.status !== 'Rejected' && p.lat != null).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), pinned = live.filter((w) => w.lat != null)
          const need = (m: Mode) => open.flatMap((p) => pinned.map((w) => ({ p, w, m, key: ckey(p.id, w.id, m), sg: sig(p.lat, p.lng, w.lat, w.lng) })))
            .find((j) => { const c = s.commutes[j.key]; return c?.source !== 'manual' && c?.sig !== j.sg && !failed.has(j.key + j.sg) && (m === 'driving' || haversine([j.p.lat!, j.p.lng!], [j.w.lat!, j.w.lng!]) <= WALK_ROUTE_M) })
          const routeJob = async (job: NonNullable<ReturnType<typeof need>>) => {
            cur = job.key + job.sg; setStatus(`Finding the way from ${job.p.name} to ${job.w.name}…`)
            const r = await route([job.p.lat!, job.p.lng!], [job.w.lat!, job.w.lng!], job.m === 'walking' ? 'foot' : 'car')
            const c: Commute = { minutes: Math.round(r.seconds / 60), distKm: r.meters / 1000, walkM: job.m === 'walking' ? r.meters : undefined, sig: job.sg, source: 'routing', updatedAt: new Date().toISOString() }
            set((x) => ({ commutes: { ...x.commutes, [job.key]: c } }), true); await sleep(500)
          }
          const drive = need('driving')
          if (drive) { await routeJob(drive); continue }
          // Typical rush-hour time from TomTom. The server keeps each answer for 30 days, so after the first visit these come back quickly.
          const tj = trafficStop ? undefined : open.flatMap((p) => pinned.map((w) => ({ p, w, key: ckey(p.id, w.id, 'driving') })))
            .find((j) => { const c = s.commutes[j.key], r = c && getRush(j.key, c.sig); return c && c.source !== 'manual' && (!r || offHours(r, j.w)) && !failed.has(rushJob(j.key, c.sig, j.w)) })
          if (tj) {
            const c = s.commutes[tj.key]; cur = rushJob(tj.key, c.sig, tj.w); setStatus(`Rush hour from ${tj.p.name} to ${tj.w.name}…`)
            try {
              const r = await api.traffic({ lat: tj.p.lat!, lng: tj.p.lng! }, { lat: tj.w.lat!, lng: tj.w.lng! }, setHours(tj.w))
              if (offHours(r, tj.w)) failed.add(cur) // an older server that ignores the hours: use its answer, and do not ask for ever
              putRush(tj.key, c.sig, r)
              if (!r.cached) await sleep(300) // the pause is for TomTom; a kept answer never reached it
            } catch (e) {
              if (e instanceof NoServer) trafficStop = { code: 'off', msg: '' } // running without the server: nothing to ask
              else if (e instanceof TrafficOff) trafficStop = { code: e.code, msg: e.message }
              else throw e
              cur = ''
            }
            continue
          }
          const walk = need('walking')
          if (walk) { await routeJob(walk); continue }
          const wj = open.map((p) => ({ p, n: nearestStations(p, s.stations, 1)[0] })).find((j) => j.n && s.walk[`${j.p.id}|${j.n.s.id}`]?.sig !== sig(j.p.lat, j.p.lng) && !failed.has(`s|${j.p.id}|${j.n.s.id}|${sig(j.p.lat, j.p.lng)}`))
          if (wj) {
            const k = `${wj.p.id}|${wj.n!.s.id}`, sg = sig(wj.p.lat, wj.p.lng); cur = `s|${k}|${sg}`
            setStatus(`Walking route to ${wj.n!.s.name}…`)
            const r = await route([wj.p.lat!, wj.p.lng!], [wj.n!.s.lat, wj.n!.s.lng], 'foot')
            set((x) => ({ walk: { ...x.walk, [k]: { m: r.meters, min: r.seconds / 60, sig: sg } } }), true); await sleep(500); continue
          }
          const sp = streetStop ? undefined : s.properties.find((p) => wantsStreet(p, sig(p.lat, p.lng)) && !failed.has(`v|${p.id}|${sig(p.lat, p.lng)}`))
          if (sp) {
            const sg = sig(sp.lat, sp.lng); cur = `v|${sp.id}|${sg}`; setStatus(`Looking for a street photo of ${sp.name}…`)
            try {
              const best = (await api.streetPhotos(sp.lat!, sp.lng!, true))[0]
              const found = best ? { street: await shrink(await api.streetPhoto(best.id)), streetCredit: creditLine(best.by, best.id) } : { street: undefined, streetCredit: undefined }
              // Checked again on save: meanwhile the pin may have moved, or photos may have been added.
              set((x) => ({ properties: x.properties.map((e) => (e.id === sp.id && sig(e.lat, e.lng) === sg && wantsStreet(e, sg) ? { ...e, ...found, streetSig: sg } : e)) }), true)
              await sleep(500)
            } catch (e) {
              if (e instanceof NoServer) streetStop = { code: 'off', msg: '' }
              else if (e instanceof TrafficOff) streetStop = { code: e.code, msg: e.message }
              else throw e
              cur = ''
            }
            continue
          }
          if (streetStop && streetStop.code !== 'off') { setStatus(`Couldn't look for street photos: ${streetStop.msg}`); break }
          if (trafficStop && trafficStop.code !== 'off') { setStatus(`Couldn't get rush-hour times: ${trafficStop.msg}`); break }
          setStatus(missed.size ? `Couldn't find ${[...missed].join(', ')} automatically. Drag or click its spot on the Map page.` : ''); break
        } catch (e) {
          if (cur) failed.add(cur)
          setStatus('Automation paused: ' + (e instanceof Error ? e.message : 'network error')); await sleep(1500)
        }
      }
      running.current = false
    })()
  }, [st.workplaces, st.properties, st.tenants, st.settings.pool, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  return { status, lost, retry: () => { failed.clear(); missed.clear(); trafficStop = null; streetStop = null; setLost([]); setTick((n) => n + 1) } }
}
