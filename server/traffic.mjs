// Typical drive times from TomTom's Routing API: a prediction from past traffic for an ordinary future weekday, not live traffic.
// TomTom's terms forbid storing or caching its results, so nothing here keeps anything: every call asks TomTom again.
const BASE = 'https://api.tomtom.com/routing/1/calculateRoute/'

/** The next Tuesday to Thursday at least two days away (Monday and Friday jams differ), as YYYY-MM-DD on the Kuala Lumpur clock. */
export function nextTypicalDay(now = new Date()) {
  const d = new Date(now.getTime() + 8 * 36e5) // Malaysia is UTC+8 all year
  d.setUTCDate(d.getUTCDate() + 2)
  while (![2, 3, 4].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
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
