import { useMemo, useState } from 'react'
import { useApp } from '../store'
import { metres } from '../lib/calc'
import { NEAR_M, rankAreas } from '../lib/areas'
import { around, useSnapshot } from '../lib/neighbourhood'
import { Tags } from '../ui'

const STEP = 8, MAX = 24

/**
 * Stations ranked by how well they suit everyone's workplaces (see lib/areas). Closed by default: the ranking is only worked
 * out when it is opened, and the map and your own listings stay the main thing. Tapping a station shows it on the map.
 */
export function WhereToLook({ focus, onFocus }: { focus: string; onFocus: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="group rounded-2xl bg-white p-3 text-sm shadow-sm ring-1 ring-black/5" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium [&::-webkit-details-marker]:hidden">
        <span>Where to look <span className="font-normal text-ink/55">· areas that suit everyone's workplaces</span></span>
        <span className="text-ink/40 transition-transform group-open:rotate-180" aria-hidden>⌄</span>
      </summary>
      {open && <Rows focus={focus} onFocus={onFocus} />}
    </details>)
}

function Rows({ focus, onFocus }: { focus: string; onFocus: (id: string) => void }) {
  const { st } = useApp()
  const [shown, setShown] = useState(STEP)
  const snap = useSnapshot()
  const { stations, workplaces, tenants, settings, properties } = st
  const a = useMemo(() => rankAreas({ stations, workplaces, tenants, settings, properties }), [stations, workplaces, tenants, settings, properties])
  const rows = useMemo(() => a.rows.slice(0, Math.min(shown, MAX)), [a, shown])
  const busy = useMemo(() => snap ? new Map(rows.map((r) => [r.station.id, around(snap, r.station.lat, r.station.lng)])) : null, [snap, rows])

  if (!a.used.length) return <p className="mt-2 text-ink/60">{a.left.length ? `${a.left.map((w) => w.name).join(', ')} ${a.left.length > 1 ? 'are' : 'is'} too far from any train station to measure.` : 'Add a workplace with a location, and someone counted who works there, to see which areas suit you.'}</p>
  if (!rows.length) return <p className="mt-2 text-ink/60">No station reaches all your workplaces by train.</p>

  return (
    <div className="mt-2">
      <ul className="-mx-1 space-y-0.5">
        {rows.map((r, i) => {
          const b = busy?.get(r.station.id), on = focus === r.station.id
          return (
            <li key={r.station.id}>
              <button type="button" aria-pressed={on} onClick={() => onFocus(on ? '' : r.station.id)}
                className={`block w-full rounded-xl px-2 py-2 text-left transition ${on ? 'bg-signal/10 ring-1 ring-signal/40' : 'hover:bg-black/5'}`}>
                <span className="flex items-center gap-2"><Tags s={r.station} /><span className="min-w-0 flex-1 truncate font-medium">{r.station.name}</span>
                  <span className="shrink-0 tabular-nums text-ink/70">about <b className="text-ink">{Math.round(r.mean)}</b> min</span></span>
                <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink/65">
                  {r.times.map((t) => <span key={t.w.id} className="inline-flex items-center gap-1"><i className="h-2 w-2 shrink-0 rounded-sm" style={{ background: t.w.color }} />{t.w.name} {Math.round(t.min)} min</span>)}
                </span>
                <span className="mt-1 block text-xs text-ink/50">
                  {r.listings ? `${r.listings} saved ${r.listings === 1 ? 'listing' : 'listings'} within ${metres(NEAR_M)}` : i < 5 ? 'No listings saved here yet. Worth a search' : 'No listings saved here'}
                  {b && <> · {b.food.count} food places within 500 m{b.grocery.nearest != null && <>, grocery {metres(b.grocery.nearest)}</>}</>}
                </span>
              </button>
            </li>)
        })}
      </ul>
      {a.rows.length > rows.length && rows.length < MAX && <button type="button" className="btn mt-2 py-0.5" onClick={() => setShown((n) => n + STEP)}>Show more</button>}
      <p className="mt-2 text-[11px] leading-snug text-ink/50">
        Ranked by the train from each station to {a.used.length > 1 ? 'everyone’s workplaces' : a.used[0].name}, on a weekday around 7:30, with waits and {st.settings.changeMin} min per change.
        The average per person and the longest trip count equally, and a workplace with more housemates weighs more. The last walk to the workplace is a straight line at 80 m a minute.
        Only LRT, MRT and monorail stations are ranked, so places served only by KTM or ERL are missing. The walk from the station to a home and the rent are not included.
        {a.left.length > 0 && <> {a.left.map((w) => w.name).join(', ')} {a.left.length > 1 ? 'are' : 'is'} too far from any station and left out.</>}
      </p>
    </div>)
}
