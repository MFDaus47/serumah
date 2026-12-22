// The report on one home, for the group, as a PDF: does it work for all of us, how does each person get to work, what does it cost, what is
// around it, and how does it compare with the other saved homes. It is drawn with plain shapes and text (see pdf.ts), so it opens anywhere, can
// be selected and searched, and has no script or outside files. The parts are in reportpages.ts; this file puts them together.
// The rush-hour car times (TomTom) are read from the app's memory, so they appear only when they have arrived this visit.
import { around, type Snapshot } from './neighbourhood'
import { costOf, headcount } from './calc'
import { day } from './glance'
import { homesOf, nth, ranked } from './homes'
import { Doc, fitText, jpegOf, PAGE } from './pdf'
import { CW, FAINT, M, RULE, Sheet } from './reportdraw'
import { mapArt, type MapArt } from './reportmap'
import { answer, everyone, going, money, nearby, others, place, points, top } from './reportpages'
import { pointsOf } from './reportpoints'
import { nearOf, tripsOf } from './reporttrips'
import { lastHomeFrom, loadBuses, netNow, timetableEnd } from './transit'
import { CLOSE_KM } from './trips'
import type { AppState, Property } from '../types'

/**
 * The report as the bytes of a PDF. `snap` is the nearby-places snapshot (leave out to skip that part). `art` is the street map
 * (see reportmap.ts); without it, or when its picture cannot be used, the map is drawn schematically.
 */
export function buildReport(p: Property, saved: AppState, snap?: Snapshot, now = new Date(), art?: MapArt): Uint8Array {
  const st = { ...saved, properties: saved.properties.some((x) => x.id === p.id) ? saved.properties.map((x) => (x.id === p.id ? p : x)) : [...saved.properties, p] }
  const s = st.settings, n = headcount(st.tenants, s), cost = costOf(p, s, n), net = netNow(), homes = homesOf(st, net, 'own'), home = homes.get(p.id)!, order = ranked(st, homes)
  const has = p.lat != null && p.lng != null, routes = tripsOf(p, st), near = nearOf(p, st), nearest = near[0], here = snap && has ? around(snap, p.lat!, p.lng!) : null
  const jpegArt = art && jpegOf(art.jpeg), real = art && jpegArt ? { jpeg: jpegArt, view: art.view, roads: art.roads } : undefined
  const own = p.photos.flatMap((v) => jpegOf(v) ?? []), street = !own.length && p.street ? jpegOf(p.street) : undefined, photos = street ? [street] : own
  const made = day(now.toISOString().slice(0, 10)), empty = has ? 'No workplaces added yet.' : 'Place the pin on the map to see travel times.', at = order.findIndex((x) => x.id === p.id)
  const { good, watch } = pointsOf({ p, n, settings: s, cost, trips: home.trips, fit: home.fit, homes: order.length, beaten: home.beaten, station: nearest && { name: nearest.s.name, d: nearest.d, kind: nearest.s.kind }, around: here ?? undefined, lastHome: has ? (w) => lastHomeFrom(net, { lat: w.lat!, lng: w.lng! }, { lat: p.lat!, lng: p.lng! }, s.changeMin) : undefined })

  const R = new Sheet(new Doc(`${p.name || 'Listing'}, Serumah report`, now))
  top(R, p, photos.slice(0, 3), made, street && p.streetCredit)
  answer(R, home, cost, s.allowance, at >= 0 && order.length > 1 ? { at: nth(at + 1), of: order.length } : undefined)
  everyone(R, home.trips, empty); points(R, good, watch)
  R.next(); going(R, { p, st, trips: home.trips, routes, near, real, empty })
  money(R, p, st, cost, n)
  place(R, p, photos.slice(3)); nearby(R, here, snap, near)
  others(R, p, st, homes, order, n)

  const rush = routes.some((t) => t.r), end = timetableEnd(now)
  R.y += 16; R.head('About these numbers', 60)
  R.note(`Made ${made} with Serumah. Travel times are estimates, not live. Car times ${rush ? 'are TomTom’s prediction of typical weekday traffic at each workplace’s hours, from an empty road to rush hour' : 'assume an empty road, so rush hour is slower'}. Train and bus times come from the published weekday timetables (Prasarana and KTMB, via data.gov.my, CC BY 4.0), the trains’ valid until ${end.date}, with waits and ${s.changeMin} min for each change included. Walks and Grab rides to a stop are estimates from the straight line.`)
  R.y += 4; R.note(`How a trip is judged: each person has the longest trip they accept, and for a drive the farthest. Up to ${CLOSE_KM} km only the minutes matter; from there each extra km counts as one more minute. An easy trip is up to half of what a driver accepts, or six tenths for a rider. Costs are split equally between ${n} ${n === 1 ? 'person' : 'people'}.`)

  R.doc.pages.forEach((pg, i, all) => {
    pg.line(M, PAGE.h - 36, M + CW, PAGE.h - 36, RULE, 0.6)
    pg.text(fitText(`Serumah, ${p.name || 'Listing'}`, 7.5, false, CW - 80), M, PAGE.h - 24, { size: 7.5, color: FAINT }); pg.text(`Page ${i + 1} of ${all.length}`, M + CW, PAGE.h - 24, { size: 7.5, color: FAINT, align: 'right' })
  })
  return R.doc.bytes()
}

/** A safe file name for a listing's report. */
export const reportName = (name: string) => `serumah-${(name || 'listing').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'listing'}.pdf`

/** Builds the report and saves it as a PDF the person can open, send or print. `local` is true when the app runs without a server (map tiles then come straight from OpenStreetMap). */
export async function downloadReport(p: Property, st: AppState, local = false) {
  const snap = (await import('../data/neighbourhood.json')).default as Snapshot
  await loadBuses()
  const art = await mapArt(p, st, local).catch(() => undefined) // no street map is fine: the report then draws its schematic one
  const url = URL.createObjectURL(new Blob([buildReport(p, st, snap, new Date(), art) as BlobPart], { type: 'application/pdf' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: reportName(p.name) })
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
