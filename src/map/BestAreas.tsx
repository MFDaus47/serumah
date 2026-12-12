import { metres, nearestStations } from '../lib/calc'
import { DETOUR, NEAR_M, listingsNear, type Plan, type Reach, type Spot } from '../lib/areas'
import { around, useSnapshot } from '../lib/neighbourhood'
import type { Property, Station } from '../types'

const mins = (n: number) => Math.max(1, Math.round(n))
const names = (ws: { name: string }[]) => ws.map((w) => w.name).join(', ')

/** One line of how a spot reaches a workplace, in words. */
function how(r: Reach) {
  const v = r.via
  if (v.walkAll != null) return `walk all the way, about ${mins(v.walkAll)} min`
  const leg = (l: NonNullable<typeof v.first>) => `${l.mode === 'walk' ? 'walk' : 'Grab or a lift'} ${mins(l.min)}`
  return `${leg(v.first!)} to ${v.station!.name}, train ${mins(v.train)}${v.exit && v.exit.id !== v.station!.id ? ` to ${v.exit.name}` : ''}, ${leg(v.last!)}`
}

/** The key for the "Best areas" colours, or why nothing is coloured. */
export function BestKey({ plan }: { plan: Plan }) {
  if (!plan.used.length) return (
    <div className="best-key text-ink/70">{plan.left.length ? `${names(plan.left)} ${plan.left.length > 1 ? 'are' : 'is'} too far from any train station to measure.` : 'Add a workplace with a location, and someone counted who works there, to see the best areas.'}</div>)
  return (
    <div className="best-key flex flex-wrap items-center gap-x-2" role="note" aria-label="Best areas key">
      <span>Quickest for everyone</span><i className="best-grad" aria-hidden="true" /><span>Slower.</span>
      <span className="text-ink/55">Tap the map for any spot.</span>
      {plan.left.length > 0 && <span className="text-amber-800">{names(plan.left)}: too far from a station, not counted.</span>}
    </div>)
}

/** What a tapped spot (or a numbered best spot) is like: each counted workplace's trip, saved listings and food nearby. */
export function BestCard({ spot, rank, properties, stations, changeMin }: { spot: Spot | null; rank?: number; properties: Property[]; stations: Station[]; changeMin: number }) {
  const snap = useSnapshot()
  if (!spot) return <p className="m-0 text-sm">No spot here reaches every workplace by train.</p>
  const n = nearestStations({ lat: spot.lat, lng: spot.lng }, stations, 1)[0]
  const listings = listingsNear(properties, spot.lat, spot.lng), nearby = snap && around(snap, spot.lat, spot.lng)
  return (
    <div className="best-card text-sm">
      <b className="block">{rank ? `Best spot ${rank}: ` : ''}{n ? (n.d < 700 ? `around ${n.s.name}` : `${metres(n.d)} from ${n.s.name}`) : 'this spot'}</b>
      <span className="text-ink/60">About {mins(spot.mean)} min on average, longest {mins(spot.longest)} min</span>
      <ul className="my-1.5 space-y-1 p-0">{spot.reach.map((r) => (
        <li key={r.w.id} className="list-none"><i className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: r.w.color }} /><b>{r.w.name} {mins(r.min)} min:</b> {how(r)}</li>))}
      </ul>
      <span className="block text-xs text-ink/65">{listings ? `${listings} saved ${listings === 1 ? 'listing' : 'listings'} within ${metres(NEAR_M)}` : `No listings saved within ${metres(NEAR_M)} yet`}
        {nearby && <>, {nearby.food.count} food places within 500 m</>}</span>
      <span className="mt-1 block text-[11px] leading-snug text-ink/50">Train: published timetable, weekday about 7:30, {changeMin} min per change. Walks and rides are estimates (straight line plus {Math.round((DETOUR - 1) * 100)}%, no traffic). Rent not included.</span>
    </div>)
}
