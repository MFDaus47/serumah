import { useMemo, useState } from 'react'
import { metres, nearestStations } from '../lib/calc'
import { DETOUR, MAX_RIDE, MAX_WALK, MIN_TRAIN, NEAR_M, RIDE_WAIT, listingsNear, type Plan, type Reach, type Spot } from '../lib/areas'
import { around, useSnapshot } from '../lib/neighbourhood'
import type { Property, Settings, Station } from '../types'

const STEP = 6, MAX = 12
const mins = (n: number) => Math.max(1, Math.round(n))

/** One line of how a spot reaches a workplace, in words. */
function how(r: Reach) {
  const v = r.via
  if (v.walkAll != null) return `Walk all the way, about ${mins(v.walkAll)} min`
  const first = v.first!.mode === 'walk' ? `Walk ${mins(v.first!.min)} min` : `Grab or a lift ${mins(v.first!.min)} min`
  const last = v.last!.mode === 'walk' ? `walk ${mins(v.last!.min)} min` : `Grab or a lift ${mins(v.last!.min)} min`
  return `${first} to ${v.station!.name}, train ${mins(v.train)} min${v.exit && v.exit.id !== v.station!.id ? ` to ${v.exit.name}` : ''}, then ${last}`
}
/** What getting around takes, in a few words: how you reach the station, and whether the work end needs a ride too. */
const tag = (s: Spot) => {
  const home = s.reach.some((r) => r.via.first?.mode === 'ride'), work = s.reach.some((r) => r.via.last?.mode === 'ride'), all = s.reach.every((r) => r.via.walkAll != null)
  return all ? 'Walk to work' : `${home ? 'Grab or a lift to the station' : 'Walk to the station'}${work ? ', ride at the work end' : ''}`
}

/**
 * Suggested places to look, best first, from the plan MapPage works out (see lib/areas). Closed by default: the plan is only
 * worked out while it is open. Tapping a place shows it on the map, over a colour map of how every spot scores.
 */
export function WhereToLook({ plan, open, onOpen, ride, onRide, spot, onSpot, stations, properties, settings }: {
  plan: Plan | null; open: boolean; onOpen: (b: boolean) => void; ride: boolean; onRide: (b: boolean) => void
  spot: Spot | null; onSpot: (s: Spot | null) => void; stations: Station[]; properties: Property[]; settings: Settings
}) {
  return (
    <details className="group rounded-2xl bg-white p-3 text-sm shadow-sm ring-1 ring-black/5" open={open} onToggle={(e) => onOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium [&::-webkit-details-marker]:hidden">
        <span>Where to look <span className="font-normal text-ink/55">· best areas for everyone's workplaces</span></span>
        <span className="text-ink/40 transition-transform group-open:rotate-180" aria-hidden>⌄</span>
      </summary>
      {open && plan && <Body {...{ plan, ride, onRide, spot, onSpot, stations, properties, settings }} />}
    </details>)
}

function Body({ plan, ride, onRide, spot, onSpot, stations, properties, settings }: {
  plan: Plan; ride: boolean; onRide: (b: boolean) => void; spot: Spot | null; onSpot: (s: Spot | null) => void; stations: Station[]; properties: Property[]; settings: Settings
}) {
  const [shown, setShown] = useState(STEP)
  const snap = useSnapshot()
  const rows = useMemo(() => plan.spots.slice(0, Math.min(shown, MAX)).map((s) => {
    const n = nearestStations({ lat: s.lat, lng: s.lng }, stations, 1)[0]
    return { s, n, listings: listingsNear(properties, s.lat, s.lng), nearby: snap ? around(snap, s.lat, s.lng) : null }
  }), [plan, shown, stations, properties, snap])

  const seg = (on: boolean, label: string, set: () => void) => (
    <button type="button" aria-pressed={on} onClick={set} className={`flex-1 rounded-full px-3 py-1.5 text-center font-medium transition ${on ? 'bg-white shadow-sm' : 'text-ink/60 hover:text-ink'}`}>{label}</button>)

  return (
    <div className="mt-2">
      <div role="group" aria-label="How you get to the station" className="mb-2 flex gap-1 rounded-full bg-black/5 p-1">
        {seg(!ride, 'Walk to the station', () => onRide(false))}{seg(ride, 'Walk or Grab / lift', () => onRide(true))}
      </div>
      {!plan.used.length ? (
        <p className="text-ink/60">{plan.left.length ? `${plan.left.map((w) => w.name).join(', ')} ${plan.left.length > 1 ? 'are' : 'is'} too far from any train station to measure.` : 'Add a workplace with a location, and someone counted who works there, to see which areas suit you.'}</p>
      ) : !rows.length ? (
        <p className="text-ink/60">No spot reaches every workplace by train{ride ? '' : ' on foot. Try “Walk or Grab / lift”'}.</p>
      ) : (
        <>
          {plan.left.length > 0 && <p className="mb-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><b>{plan.left.map((w) => w.name).join(', ')}</b> {plan.left.length > 1 ? 'are' : 'is'} too far from any train station to measure, so {plan.left.length > 1 ? 'they are' : 'it is'} not part of this ranking.</p>}
          <p className="mb-1.5 text-xs text-ink/55">The map is coloured where everyone gets to work quickest: deep green is best, fading to amber at the edge of the best 15%, and the rest is left clear. These are the best spots, at least {metres(2000)} apart.</p>
          <ul className="-mx-1 space-y-0.5">
            {rows.map(({ s, n, listings, nearby }, i) => {
              const on = spot === s
              return (
                <li key={`${s.lat},${s.lng}`}>
                  <button type="button" aria-pressed={on} onClick={() => onSpot(on ? null : s)}
                    className={`block w-full rounded-xl px-2 py-2 text-left transition ${on ? 'bg-signal/10 ring-1 ring-signal/40' : 'hover:bg-black/5'}`}>
                    <span className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium">{n ? (n.d < 700 ? `Around ${n.s.name}` : `${metres(n.d)} from ${n.s.name}`) : 'Spot'}</span>
                      <span className="shrink-0 tabular-nums text-ink/70">about <b className="text-ink">{mins(s.mean)}</b> min</span></span>
                    <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink/65">
                      {s.reach.map((r) => <span key={r.w.id} className="inline-flex items-center gap-1"><i className="h-2 w-2 shrink-0 rounded-sm" style={{ background: r.w.color }} />{r.w.name} {mins(r.min)} min</span>)}
                    </span>
                    {on && <span className="mt-1.5 block space-y-0.5 text-xs text-ink/70">{s.reach.map((r) => <span key={r.w.id} className="block"><b>{r.w.name}:</b> {how(r)}</span>)}</span>}
                    <span className="mt-1 block text-xs text-ink/50">
                      {tag(s)} · {listings ? `${listings} saved ${listings === 1 ? 'listing' : 'listings'} within ${metres(NEAR_M)}` : i < 5 ? 'No listings saved here yet. Worth a search' : 'No listings saved here'}
                      {nearby && <> · {nearby.food.count} food places within 500 m{nearby.grocery.nearest != null && <>, grocery {metres(nearby.grocery.nearest)}</>}</>}
                    </span>
                  </button>
                </li>)
            })}
          </ul>
          {plan.spots.length > rows.length && rows.length < MAX && <button type="button" className="btn mt-2 py-0.5" onClick={() => setShown((n) => n + STEP)}>Show more</button>}
        </>)}
      <p className="mt-2 text-[11px] leading-snug text-ink/50">
        Train times are the published timetable on a weekday around 7:30, with waits and {settings.changeMin} min per change. Everything on the street is an estimate, because there is no street routing for every spot:
        the straight line plus {Math.round((DETOUR - 1) * 100)}%, walking at 80 m a minute (up to {MAX_WALK} min) or in a car at 25 km/h with {RIDE_WAIT} min to get going (up to {MAX_RIDE} min). At the workplace end a Grab or a lift is always allowed. A Grab or a lift counts only with a train ride of at least {MIN_TRAIN} min, otherwise it is just a Grab to work, and rush-hour jams are not included.
        The average per person and the longest trip count equally, and a workplace with more housemates weighs more. Only LRT, MRT and monorail stations are used, so KTM and ERL are missing. Rent is not included, so look at what homes cost in the green areas.
      </p>
    </div>)
}
