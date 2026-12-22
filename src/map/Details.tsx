import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useApp } from '../store'
import { FitLine } from '../ui'
import { BeatenLine, LastHome, TransitSteps, WayIcon } from '../Trips'
import { ckey, costOf, headcount, metres, mins, rm0 } from '../lib/calc'
import { areaWords, findLinks } from '../lib/findlinks'
import { fitOf } from '../lib/fit'
import { reverseArea } from '../lib/geo'
import { facts, streetViewUrl } from '../lib/glance'
import { driveOf, type Home } from '../lib/homes'
import { clock, hoursOf } from '../lib/hours'
import { linksOf, siteName } from '../lib/links'
import { CATS, NEED_WORD, around, needsOf, useSnapshot } from '../lib/neighbourhood'
import { shortLabel, type Place } from '../lib/places'
import { STAGE, TRACK } from '../lib/progress'
import { downloadReport } from '../lib/report'
import { range, typicalMin, useRush } from '../lib/rush'
import { photosOf } from '../lib/streetphotos'
import { lastHomeFrom, timetableEnd, transitTo, useNet, type Transit } from '../lib/transit'
import { MAX_KM, goersOf, isOver, kmText, overText, tripsFrom, type Drive, type Trip, type WayPick } from '../lib/trips'
import { Gallery } from './Photos'
import type { AppState, Property, PropStatus, Workplace } from '../types'

export type Leg = { line: [number, number][]; m: number; s: number }
const gmaps = (a: [number, number], b: [number, number], mode: 'transit' | 'driving') => `https://www.google.com/maps/dir/?api=1&origin=${a[0]},${a[1]}&destination=${b[0]},${b[1]}&travelmode=${mode}`

/** What is near a place, from an OpenStreetMap snapshot: the daily needs at a glance, the names when opened. */
function Around({ p }: { p: { lat?: number; lng?: number } }) {
  const snap = useSnapshot(), { lat, lng } = p
  const a = useMemo(() => (snap && lat != null && lng != null ? around(snap, lat, lng) : null), [snap, lat, lng]) // ~18,000 distances: only redo it when the pin moves
  if (!snap || !a) return null
  const need = needsOf(a)
  return (
    <details className="group mt-3 rounded-2xl bg-black/[.04] p-3 text-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <span><b className="font-medium">{need.have} of {need.of} daily needs within a short walk</b><span className="block text-xs text-ink/60">{need.missing.length ? `No ${need.missing.map((c) => NEED_WORD[c]).join(' or ')} mapped close by.` : 'Food, groceries, gym, laundry and a surau.'}</span></span>
        <span className="text-ink/40 transition-transform group-open:rotate-180" aria-hidden>⌄</span>
      </summary>
      <div className="mt-2 space-y-3">
        {CATS.map(([k, label]) => (
          <div key={k}>
            <div className="flex items-baseline justify-between"><b>{label}</b><span className="text-xs text-ink/55">{a[k].count} within 500 m</span></div>
            {a[k].list.length ? <ul className="mt-0.5 space-y-0.5">{a[k].list.map((x, i) => <li key={i} className="flex justify-between gap-3"><span className="min-w-0 truncate">{x.name}</span><span className="shrink-0 text-ink/55">{metres(x.m)}</span></li>)}</ul> : <div className="text-xs text-ink/50">None mapped nearby</div>}
          </div>))}
        <p className="text-[11px] leading-snug text-ink/50">Straight-line distances, not walking; “short walk” is within 600 m. Only places mapped in OpenStreetMap appear, so a short list can mean unmapped, especially gyms. Snapshot from {snap.fetched}.</p>
      </div>
    </details>)
}

/** Buttons that search the listing sites for homes around a spot. The name is the area on OpenStreetMap, asked for once the spot has been open a moment. */
export function FindHere({ lat, lng, fallback }: { lat: number; lng: number; fallback: string }) {
  const [area, setArea] = useState('')
  useEffect(() => {
    let live = true; setArea('')
    const t = setTimeout(() => reverseArea(lat, lng).then((a) => live && a && setArea(a)).catch(() => {}), 600)
    return () => { live = false; clearTimeout(t) }
  }, [lat, lng])
  const words = areaWords(area || fallback), links = findLinks(words)
  if (!links.length) return null
  return (
    <div className="find"><span>Homes for rent in <b>{words}</b></span>
      <span className="flex flex-wrap gap-1.5">{links.map((l) => <a key={l.site} className="chip" href={l.href} target="_blank" rel="noreferrer">{l.site} ↗</a>)}</span></div>)
}

interface CardProps { at: { lat: number; lng: number }; w: Workplace; trips: Trip[]; drive: Drive; st: AppState; leg: (k: string) => Leg | undefined; walk?: { minutes: number; distKm?: number }; i: number }
/** Everybody's trip from one place to one workplace, each their own way, with the other way folded under it. */
function WorkCard({ at, w, trips, drive, st, leg, walk, i }: CardProps) {
  const net = useNet(), h = hoursOf(w), from: [number, number] = [at.lat, at.lng], to: [number, number] = [w.lat!, w.lng!]
  const ways = trips.map((t) => t.way), transit = transitTo(net, { ...w, lat: w.lat!, lng: w.lng! }, st.settings.changeMin)(at.lat, at.lng)
  const { d, rush } = drive
  const car = (
    <div className="space-y-0.5 text-[13px] text-ink/70">
      {!d ? <div className="shimmer w-40">calculating…</div> : rush ? <>
        <div>There by {rush.arrive}: <b className="text-ink">{range(rush.free, rush.toWork)} min</b></div>
        <div>Home from {rush.leave}: <b className="text-ink">{range(rush.homeFree, rush.home)} min</b> <span className="text-xs text-ink/50">empty road to typical traffic</span></div></>
        : <div>Empty road. The rush-hour time is not known yet.</div>}
    </div>)
  const train = (t: Transit | null) => !t ? <p className="text-[13px] text-ink/65">No train or bus trip found, even with a Grab at one end and up to three changes.</p> : (
    <div>
      <p className="mb-1.5 text-[13px] text-ink/70">{t.walkAll != null ? 'Close enough to walk the whole way.' : <>Leave home by <b className="text-ink">{clock(t.leave)}</b> to be there at {h.arrive}{t.early >= 3 && <>, {Math.round(t.early)} min early</>}.</>}</p>
      <TransitSteps t={t} place={w.name} color={w.color} />
      {t.walkAll == null && <LastHome last={lastHomeFrom(net, { lat: w.lat!, lng: w.lng! }, at, st.settings.changeMin)} w={w} />}
    </div>)
  const other = !ways.includes('train') ? 'train' as const : !ways.includes('car') ? 'car' as const : null, street = leg('w' + w.id)
  return (
    <div className="rise rounded-2xl bg-black/[.04] p-3 text-sm" style={{ animationDelay: `${i * 80}ms` }}>
      <div className="flex items-baseline gap-2"><i className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: w.color }} /><b className="min-w-0 flex-1 truncate">{w.name}</b><span className="shrink-0 text-xs text-ink/50">{h.arrive} to {h.leave}</span></div>
      {trips.map((t) => { const over = t.who.filter((g) => isOver(t, g)); return (
        <div key={t.key} className="goer">
          <div className="flex items-center gap-2"><WayIcon way={t.way} size={18} /><span className="min-w-0 flex-1 truncate text-ink/70">{t.who.map((g) => g.name).filter(Boolean).join(', ') || 'Nobody yet'}</span>
            <span className="shrink-0 tabular-nums"><b className="text-base">{t.none ? 'No route' : t.min == null ? '…' : mins(t.min)}</b>{t.km != null && <span className="ml-1.5 text-ink/60">{kmText(t.km)}</span>}</span></div>
          {!t.none && t.min != null && over.length > 0 && <p className="text-xs font-medium text-red-700">{over.map((g) => `${g.name ? g.name + ' accepts' : 'The usual limit is'} ${g.max} min${t.way === 'car' ? ` and ${g.maxKm ?? MAX_KM} km` : ''}: this is ${overText(t, g)}`).join('. ')}.</p>}
          <div className="mt-1.5">{t.way === 'car' ? car : train(t.transit ?? null)}</div>
        </div>) })}
      {walk && walk.minutes <= 30 && <p className="mt-2 text-[13px] text-ink/70">Or walk: <b className="text-ink">{mins(walk.minutes)}</b>, {kmText(walk.distKm)}</p>}
      {other && <details className="other"><summary><WayIcon way={other} />{other === 'train' ? <>By train or bus instead <b>{transit ? mins(transit.min) : 'no route'}</b></> : <>By car instead <b>{d ? mins(typicalMin(d, rush)) : street ? mins(street.s / 60) : '…'}</b> {d && kmText(d.distKm)}</>}</summary><div className="pt-2">{other === 'train' ? train(transit) : car}</div></details>}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs [&>a]:py-1"><a className="text-signal hover:underline" href={gmaps(from, to, 'transit')} target="_blank" rel="noreferrer">Trains and buses in Google Maps ↗</a><a className="text-signal hover:underline" href={gmaps(from, to, 'driving')} target="_blank" rel="noreferrer">Traffic ↗</a></div>
    </div>)
}

const shell = (pane?: boolean) => (pane ? 'rise absolute inset-0 z-10 overflow-y-auto overscroll-contain rounded-3xl bg-white shadow-sm ring-1 ring-black/5' : 'swap overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5')
const END = timetableEnd()
const About = () => <>{END.over && <p className="mt-3 text-xs text-amber-800">The saved train timetable ended on {END.date}, so train times may have changed. Check them in Google Maps.</p>}<details className="mt-3 text-[11px] text-ink/50"><summary className="cursor-pointer select-none py-1">About these numbers</summary><p className="mt-1">Trains and buses follow the published weekday timetables (Prasarana and KTMB, via data.gov.my, CC BY 4.0), the trains’ until {END.date}. They are not live, so delays are not included. Where only “every so many minutes” is published, the wait is half of that. Walks and Grab rides to a stop are estimates from the straight line. A change allows the minutes set on the Costs page. Drives go from an empty road to typical traffic at your working hours (a TomTom estimate, not live). Judging a drive, only its minutes matter up to 10 km; each km past that counts as one more minute, so 20 km in 22 min is a longer trip than 7 km in 24; and past 20 km (or the limit somebody set on the Housemates page) it is too far however quick. Places nearby are from OpenStreetMap (© OpenStreetMap contributors, ODbL).</p></details></>

/** The listing's details: photos, the verdict, what it costs, how far it has got, then everybody's trip.
 *  Desktop: a pane in the left column, on top of the list, so the map is never covered. Phone and tablet: a card in the list. */
export function Details({ p, home, wps, st, leg, onClose, pane, onMove, pager, onStar, onStage, onSelect, onEdit }: { p: Property; home: Home; wps: Workplace[]; st: AppState; leg: (k: string) => Leg | undefined; onClose: () => void; pane?: boolean; onMove?: () => void; pager?: { n: number; of: number; step: (d: -1 | 1) => void; dir: number }; onStar: () => void; onStage: (s: PropStatus) => void; onSelect: (id: string) => void; onEdit: () => void }) {
  useRush() // redraw when a rush-hour time arrives
  const { toast, sync } = useApp()
  const report = () => { toast('Making the report…'); downloadReport(p, st, sync === 'local').then(() => toast('Report saved as a PDF.'), () => toast('Could not make the report.', { tone: 'warn' })) }
  const links = linksOf(p), photos = photosOf(p)
  const c = costOf(p, st.settings, headcount(st.tenants, st.settings)), chips = facts(p), done = TRACK.indexOf(p.status)
  const pagerEl = pager && pager.of > 1 && <div className="flex items-center gap-0.5 text-xs text-ink/55" role="group" aria-label="Other listings">
    <button className="btn !px-2.5 py-0.5" disabled={pager.n <= 1} onClick={() => pager.step(-1)} aria-label="Previous listing">‹</button>
    <span className="tabular-nums" aria-live="polite">{pager.n} of {pager.of}</span>
    <button className="btn !px-2.5 py-0.5" disabled={pager.n >= pager.of} onClick={() => pager.step(1)} aria-label="Next listing">›</button></div>
  const tile = (big: string, small: string) => <div className="rounded-2xl bg-black/[.04] px-3 py-2"><div className="text-lg font-semibold leading-tight tabular-nums">{big}</div><div className="text-[11px] text-ink/55">{small}</div></div>
  return (
    <section aria-label={`Details for ${p.name || 'this listing'}`} style={{ '--dir': pager?.dir ?? 0 } as CSSProperties} onKeyDown={(e) => { if (pane && e.key === 'Escape') onClose() }} className={shell(pane)}>
      {pane && <div className="sticky top-0 z-20 flex items-center gap-2 bg-white px-3 py-2"><button type="button" autoFocus className="btn py-0.5" onClick={onClose}>‹ All listings</button><span className="ml-auto">{pagerEl}</span></div>}
      {photos.length > 0 && <Gallery photos={photos} name={p.name} credit={p.street && p.streetCredit} />}
      <div className="p-4">
        <div className="mb-3 flex items-start justify-between gap-2"><div className="min-w-0"><div className="font-semibold leading-tight">{p.name}</div><div className="text-xs text-ink/60">{p.area || p.address}, {rm0(p.rent)} a month</div></div>
          {!pane && <div className="flex shrink-0 items-center gap-1.5">{pagerEl}<button className="btn shrink-0 py-0.5" onClick={onClose} aria-label="Close details">✕</button></div>}</div>
        {p.status !== 'Rejected' && <div className="verdict mb-3" data-tone={home.fit.tone}><b>{home.fit.label}</b><ul>{home.fit.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>}
        {home.beaten && <div className="mb-3"><BeatenLine b={home.beaten} action="Show it" onOpen={() => onSelect(home.beaten!.id)} /></div>}
        <div className="mb-3 grid grid-cols-2 gap-2">{tile(rm0(c.perTenant), p.arrangement === 'room' ? 'a month, own room' : `each a month, ${rm0(c.household)} in all`)}{c.moveInPerTenant > 0 && tile(rm0(c.moveInPerTenant), c.moveInEstimated ? 'to move in, each (estimate)' : 'to move in, each')}</div>
        {chips.length > 0 && <div className="mb-3 flex flex-wrap gap-1.5">{chips.map((x) => <span key={x} className="rounded-full bg-black/5 px-2.5 py-0.5 text-xs">{x}</span>)}</div>}
        {p.status === 'Rejected'
          ? <div className="mb-3 flex items-center gap-2 text-sm text-ink/60">Rejected<button type="button" className="btn btn-quiet" onClick={() => onStage(p.contacted ? (p.viewed ? 'Viewed' : 'Contacted') : 'Considering')}>Bring back</button></div>
          : <div className="track mb-3" role="radiogroup" aria-label={`How far ${p.name} has got`}>{TRACK.map((s, k) => <button key={s} type="button" role="radio" aria-checked={s === p.status} data-done={k <= done || undefined} onClick={() => onStage(s)}>{STAGE[s]}</button>)}</div>}
        <div className="mb-3 flex flex-wrap gap-2">
          <button type="button" className="btn py-0.5" aria-pressed={p.favourite} onClick={onStar}>{p.favourite ? '★ Starred' : '☆ Star'}</button>
          <button type="button" className="btn py-0.5" onClick={onEdit}>{photos.length ? 'Edit' : 'Edit or add photos'}</button>
          {onMove && <button className="btn py-0.5" onClick={onMove}>Move pin</button>}<button className="btn py-0.5" onClick={report}>Report</button>{links.map((l) => <a key={l} className="btn py-0.5" href={l} target="_blank" rel="noreferrer">{links.length > 1 ? siteName(l) : 'Listing'} ↗</a>)}
          <a className="btn py-0.5" href={streetViewUrl(p.lat!, p.lng!)} target="_blank" rel="noreferrer">Street View ↗</a>
          {p.status !== 'Rejected' && <button type="button" className="btn btn-quiet ml-auto py-0.5" onClick={() => onStage('Rejected')}>Reject</button>}</div>
        <div className="space-y-3">
          {wps.map((w, i) => <WorkCard key={w.id} at={{ lat: p.lat!, lng: p.lng! }} w={w} trips={home.trips.filter((t) => t.w.id === w.id)} drive={driveOf(st, p.id, w)} walk={st.commutes[ckey(p.id, w.id, 'walking')]} st={st} leg={leg} i={i} />)}
          {!wps.length && <div className="text-sm text-ink/60">Add workplace locations to see routes.</div>}
        </div>
        <Around p={p} />
        <About />
      </div>
    </section>)
}

/** An area looked up by name, or any spot on the map: the same trips a saved listing shows, and a way to look for homes there. Nothing is saved. */
export function FoundCard({ place, wps, st, pick, leg, driveTo, onClose, pane }: { place: Place & { moved?: boolean }; wps: Workplace[]; st: AppState; pick: WayPick; leg: (k: string) => Leg | undefined; driveTo: (w: Workplace) => Drive; onClose: () => void; pane?: boolean }) {
  useRush() // redraw when a rush-hour time arrives
  const net = useNet(), name = (place.moved ? 'Near ' : '') + shortLabel(place.label)
  const trips = tripsFrom(place, goersOf(st, pick), driveTo, (w) => transitTo(net, { ...w, lat: w.lat!, lng: w.lng! }, st.settings.changeMin))
  const fit = fitOf({ per: 0, allowance: 0, trips })
  return (
    <section aria-label={`Routes from ${name}`} onKeyDown={(e) => { if (pane && e.key === 'Escape') onClose() }} className={shell(pane)}>
      {pane && <div className="sticky top-0 z-20 flex items-center gap-2 bg-white px-3 py-2"><button type="button" autoFocus className="btn py-0.5" onClick={onClose}>‹ All listings</button></div>}
      <div className="p-4">
        <div className="mb-3 flex items-start justify-between gap-2"><div className="min-w-0"><div className="font-semibold leading-tight">{name}</div>
          <div className="text-xs text-ink/60">A spot you are looking at, not saved{place.from === 'tomtom' ? ', found by TomTom' : ''}. Drag its pin to try another.</div></div>
          {!pane && <button className="btn shrink-0 py-0.5" onClick={onClose} aria-label="Close">✕</button>}</div>
        {trips.length > 0 && <div className="mb-3"><FitLine fit={fit} /></div>}
        <div className="mb-3"><FindHere lat={place.lat} lng={place.lng} fallback={shortLabel(place.label)} /></div>
        <div className="space-y-3">
          {wps.map((w, i) => <WorkCard key={w.id} at={place} w={w} trips={trips.filter((t) => t.w.id === w.id)} drive={driveTo(w)} st={st} leg={leg} i={i} />)}
          {!wps.length && <div className="text-sm text-ink/60">Add workplace locations to see routes.</div>}
        </div>
        <div className="mt-3"><a className="btn py-0.5" href={streetViewUrl(place.lat, place.lng)} target="_blank" rel="noreferrer">Street View ↗</a></div>
        <Around p={place} />
        <About />
      </div>
    </section>)
}
