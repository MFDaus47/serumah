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
