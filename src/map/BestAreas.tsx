import { useEffect, useRef, type ReactNode } from 'react'
import { WayIcon, WayToggle } from '../Trips'
import { metres, nearestStations } from '../lib/calc'
import { listingsNear, type Group, type Plan, type Reach, type Spot } from '../lib/areas'
import { around, needsOf, useSnapshot } from '../lib/neighbourhood'
import { stepsOf } from '../lib/transit'
import type { WayPick } from '../lib/trips'
import { FindHere } from './Details'
import type { Property, Station } from '../types'

const mins = (n: number) => Math.max(1, Math.round(n))
const names = (gs: Group[]) => [...new Set(gs.map((g) => g.w.name))].join(', ')

/** How a spot reaches a workplace by train or bus, in words. */
function how(r: Reach) {
  const t = r.transit!
  if (t.walkAll != null) return 'on foot'
  const steps = stepsOf(t, r.w.name), first = steps[0], rides = steps.flatMap((s) => (s.kind === 'ride' ? [s.line] : []))
  return `${rides.join(', then ')}${t.lift ? ', with a Grab to or from it' : first.kind === 'walk' ? `, ${mins(first.min)} min walk to it` : ''}`
}

export interface CarState { loading: boolean; err: { code: string; msg: string } | null; retry: () => void }

/** The key for the "Best areas" colours, or why nothing is coloured. `setPick` where the list with that choice is not on screen (phones). */
export function BestKey({ plan, pick, setPick, car }: { plan: Plan; pick: WayPick; setPick?: (w: WayPick) => void; car: CarState | null }) {
  const wrap = (body: ReactNode) => <div className="best-key" role="note" aria-label="Best areas key">{setPick && <div className="mb-1.5"><WayToggle pick={pick} setPick={setPick} label="Best areas for" /></div>}<div className="flex flex-wrap items-center gap-x-2 gap-y-1">{body}</div></div>
  if (car?.loading) return wrap(<span className="text-ink/70">Asking TomTom how far each of you can drive…</span>)
  if (car?.err) return wrap(<><span className="text-amber-800">{car.err.msg}</span>{car.err.code !== 'off' && car.err.code !== 'refused' && <button type="button" className="btn btn-quiet" onClick={car.retry}>Try again</button>}</>)
  if (!plan.used.length) return wrap(<span className="text-ink/70">{plan.left.length ? `${names(plan.left)}: too far from any station or bus stop to measure.` : 'Add a workplace with a location, and someone counted who works there, to see the best areas.'}</span>)
  return wrap(<>
    <span>Best for everyone</span><i className="best-grad" aria-hidden="true" /><span>less so.</span>
    <span className="text-ink/55">Tap anywhere on the map.</span>
    {plan.left.length > 0 && <span className="text-amber-800">{names(plan.left)}: not counted, no stop close enough.</span>}
  </>)
}

/** What a tapped spot (or a numbered best spot) is like: each trip, homes to rent there, saved listings and daily needs nearby. */
export function BestCard({ spot, rank, properties, stations, onOpen, onSize }: { spot: Spot | null; rank?: number; properties: Property[]; stations: Station[]; onOpen: () => void; onSize: () => void }) {
  const snap = useSnapshot(), box = useRef<HTMLDivElement>(null)
  // names and nearby places arrive after the popup has opened: it must grow back into view
  useEffect(() => { if (!box.current) return; const ro = new ResizeObserver(onSize); ro.observe(box.current); return () => ro.disconnect() }, [spot]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!spot) return <p className="m-0 text-sm">From here somebody cannot get to work: too far to drive in an hour, or no train or bus.</p>
  const n = nearestStations({ lat: spot.lat, lng: spot.lng }, stations, 1)[0], car = spot.reach.some((r) => r.way === 'car')
  const listings = listingsNear(properties, spot.lat, spot.lng), need = snap && needsOf(around(snap, spot.lat, spot.lng))
  return (
    <div ref={box} className="best-card text-sm">
      <b className="block">{rank ? `Best spot ${rank}: ` : ''}{n ? (n.d < 700 ? `around ${n.s.name}` : `${metres(n.d)} from ${n.s.name}`) : 'this spot'}</b>
      <ul className="my-2 space-y-1.5 p-0">{spot.reach.map((r) => (
        <li key={r.w.id + r.way} className="flex list-none items-center gap-1.5"><i className="h-2 w-2 shrink-0 rounded-sm" style={{ background: r.w.color }} /><WayIcon way={r.way} size={14} />
          <span className="min-w-0 flex-1 leading-tight"><span className="block truncate">{r.w.name}</span>{r.way === 'train' && <small className="block text-[11px] text-ink/60">{how(r)}</small>}</span>
          <b className="shrink-0 tabular-nums">{r.way === 'car' && <span className="font-normal text-ink/60">within </span>}{mins(r.min)} min</b>{r.way === 'car' && <span className="w-[3.2rem] shrink-0 text-right text-xs tabular-nums text-ink/60">~{Math.round(r.km ?? 0)} km</span>}</li>))}
      </ul>
      <span className="block text-xs text-ink/65">{listings ? `${listings} saved ${listings === 1 ? 'home' : 'homes'}` : 'No saved homes'} within 1 km{need && `, and ${need.have} of ${need.of} daily needs within a short walk`}.</span>
      <div className="mt-2"><FindHere lat={spot.lat} lng={spot.lng} fallback={n?.s.name ?? ''} /></div>
      {/* stopped here: the popup closes on this press, and the map would then read it as a tap on another spot */}
      <button type="button" className="btn mt-2 w-full justify-center" onClick={(e) => { e.stopPropagation(); onOpen() }}>See every trip from here</button>
      <span className="mt-1.5 block text-[11px] leading-snug text-ink/50">{car && 'Drives: typical evening traffic in 15 min steps, distances estimated. '}Trains: the weekday timetable. Rent is not included.</span>
    </div>)
}
