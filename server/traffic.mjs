// Typical drive times from TomTom's Routing API: a prediction from past traffic for an ordinary future weekday, not live traffic.
// TomTom's terms (11.4) forbid keeping results on a server. The owner chose to keep the rush-hour times anyway (keptOnDisk, used by
// /api/traffic) for a private, temporary tool. Place search and drive ranges are still not kept.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const BASE = 'https://api.tomtom.com/routing/1/calculateRoute/'

/** The next Tuesday to Thursday at least two days away (Monday and Friday jams differ), as YYYY-MM-DD on the Kuala Lumpur clock. */
export function nextTypicalDay(now = new Date()) {
  const d = new Date(now.getTime() + 8 * 36e5) // Malaysia is UTC+8 all year
  d.setUTCDate(d.getUTCDate() + 2)
  while (![2, 3, 4].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** TomTom's free key allows only a few requests per second (about 5), and a 429 counts against you. Wraps `fetchImpl` so calls
 *  start at least `gapMs` apart however many are asked for at once, and retries a 429 once after its Retry-After (at most 2 s). */
export function paced(fetchImpl, gapMs = 300) {
  let next = 0
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const turn = async () => { const at = Math.max(Date.now(), next); next = at + gapMs; if (at > Date.now()) await wait(at - Date.now()) }
  return async (url, init) => {
    await turn()
    // one more try after "too many at once" or a hiccup, but not once the caller has run out of time
    const r = await fetchImpl(url, init).catch((e) => { if (init?.signal?.aborted) throw e; return null })
    if (r && r.status !== 429 && r.status < 500) return r
    if (r?.status === 429) await wait(Math.min(2, Number(r.headers.get('retry-after')) || 1) * 1000)
    await turn()
    return fetchImpl(url, init)
  }
}

async function leg(key, from, to, when, fetchImpl) {
  const q = new URLSearchParams({ key, travelMode: 'car', routeType: 'fastest', traffic: 'true', computeTravelTimeFor: 'all', ...when })
  const r = await fetchImpl(`${BASE}${from.lat},${from.lng}:${to.lat},${to.lng}/json?${q}`, { signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw Object.assign(new Error('TomTom answered ' + r.status), { status: r.status }) // never include the URL: it holds the key
  const s = (await r.json()).routes?.[0]?.summary
  if (!s) throw new Error('TomTom found no route')
  const min = (sec) => Math.round(sec / 60)
  return { typical: min(s.historicTrafficTravelTimeInSeconds ?? s.travelTimeInSeconds), free: min(s.noTrafficTravelTimeInSeconds ?? s.travelTimeInSeconds) }
}

/** Minutes to arrive by `arrive` (to work) and to leave at `leave` (back home), in typical traffic and on empty roads. */
export async function peakTimes({ key, from, to, arrive = '08:00', leave = '18:00', fetchImpl = fetch, now }) {
  const day = nextTypicalDay(now), at = (hhmm) => `${day}T${hhmm}:00+08:00`
  const [a, b] = await Promise.all([leg(key, from, to, { arriveAt: at(arrive) }, fetchImpl), leg(key, to, from, { departAt: at(leave) }, fetchImpl)])
  return { toWork: a.typical, free: a.free, home: b.typical, homeFree: b.free, arrive, leave, day }
}

const RANGE = 'https://api.tomtom.com/routing/1/calculateReachableRange/'

/** Where you can drive from `from` in each of `minutes`, leaving at `leave` on a typical weekday: one outline per budget, as [lat, lng] pairs. */
export async function reachRanges({ key, from, minutes, leave = '18:00', fetchImpl = fetch, now }) {
  const departAt = `${nextTypicalDay(now)}T${leave}:00+08:00`
  return Promise.all(minutes.map(async (m) => {
    const q = new URLSearchParams({ key, travelMode: 'car', routeType: 'fastest', traffic: 'true', departAt, timeBudgetInSec: String(m * 60) })
    const r = await fetchImpl(`${RANGE}${from.lat},${from.lng}/json?${q}`, { signal: AbortSignal.timeout(15_000) })
    if (!r.ok) throw Object.assign(new Error('TomTom answered ' + r.status), { status: r.status }) // never include the URL: it holds the key
    const b = (await r.json()).reachableRange?.boundary
    if (!b?.length) throw new Error('TomTom found no range')
    return { minutes: m, ring: b.map((p) => [p.latitude, p.longitude]) }
  }))
}

const SEARCH = 'https://api.tomtom.com/search/2/search/'

/** Answers by key, in one JSON file so a reload or restart does not ask again. Old or surplus entries go when a new one is written. */
export function keptOnDisk(file, ms, max = 2000) {
  let map
  const load = () => { if (!map) { try { map = new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8')))) } catch { map = new Map() } } return map }
  const fresh = (e) => Date.now() - e?.at < ms
  return {
    get: (key) => (fresh(load().get(key)) ? load().get(key).r : undefined),
    set(key, r) {
      load().delete(key); map.set(key, { at: Date.now(), r }) // newest last, so the size limit drops the oldest
      for (const [k, e] of map) if (!fresh(e) || map.size > max) map.delete(k)
      try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file + '.tmp', JSON.stringify(Object.fromEntries(map))); renameSync(file + '.tmp', file) }
      catch { /* a cache that cannot be written only makes the app slower */ }
    },
  }
}

/** TomTom's best matches for a typed place name, leaning towards Kuala Lumpur: the backup for when OpenStreetMap finds nothing. Kept nowhere. */
export async function searchPlaces({ key, q, fetchImpl = fetch }) {
  const p = new URLSearchParams({ key, countrySet: 'MY', limit: '5', lat: '3.12', lon: '101.66', radius: '60000' })
  const r = await fetchImpl(`${SEARCH}${encodeURIComponent(q)}.json?${p}`, { signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw Object.assign(new Error('TomTom answered ' + r.status), { status: r.status }) // never include the URL: it holds the key
  return ((await r.json()).results ?? []).flatMap((x) => {
    const { lat, lon } = x.position ?? {}, label = [x.poi?.name, x.address?.freeformAddress].filter(Boolean).join(', ')
    return Number.isFinite(lat) && Number.isFinite(lon) && label ? [{ lat, lng: lon, label }] : []
  })
}
