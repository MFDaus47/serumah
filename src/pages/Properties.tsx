import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../store'
import { type Commutes, type Property, type Settings, type Workplace } from '../types'
import { Badge, confetti, Count, Empty, FitLine, Menu, Modal, Title } from '../ui'
import { ckey, costOf, driveTone, headcount, liveWorkplaces, metres, nearestStations, rm0 } from '../lib/calc'
import { getRush, range, typicalMin, useRush } from '../lib/rush'
import { planAreas, type Plan } from '../lib/areas'
import { STAGE, TRACK, compareSet, comparePicks, rejectedLast, stage } from '../lib/progress'
import { around, useSnapshot } from '../lib/neighbourhood'
import { linksOf, siteName } from '../lib/links'
import { photosOf } from '../lib/streetphotos'
import { ListingForm } from '../ListingForm'
import { Gallery, Thumb } from '../map/Photos'
import { useLayout } from '../lib/useLayout'
import { bestFirst, fitsOf, type Fit } from '../lib/fit'
import { api, shareUrl } from '../lib/api'
import { downloadReport } from '../lib/report'

/** Colour for a door-to-door trip: green = easy, amber = fine, red = long. */
const tripTone = (m: number) => (m <= 30 ? '#22a06b' : m <= 50 ? '#e5a10f' : '#e5484d')
const toneFor = (way: 'car' | 'train') => (way === 'car' ? driveTone : tripTone)

type Way = 'car' | 'train'
interface Leg { w: Workplace; min?: number; text?: string }
/** Minutes from a listing to each workplace: by car (the Map's drive time, typical rush hour when known) or by train (the Best areas
 *  estimate, door to door). null = no train trip reaches every workplace from here. A car time not looked up yet has no minutes. */
function legsOf(p: Property, way: Way, wps: Workplace[], plan: Plan, commutes: Commutes): Leg[] | null {
  if (way === 'train') { const s = plan.at(p.lat!, p.lng!); return s && s.reach.map((r) => ({ w: r.w, min: r.min, text: `${Math.round(r.min)} min` })) }
  return wps.map((w) => {
    const k = ckey(p.id, w.id, 'driving'), d = commutes[k], rush = getRush(k, d?.sig)
    return { w, min: d && typicalMin(d, rush), text: d && `${rush ? range(rush.free, rush.toWork) : Math.round(d.minutes)} min` }
  })
}
/** Car or train: the commute the cards and Compare show. */
const WayToggle = ({ way, setWay }: { way: Way; setWay: (w: Way) => void }) => (
  <div className="hscroll items-center" role="group" aria-label="Commute by"><span className="text-sm text-ink/55">Commute by</span>
    {(['car', 'train'] as const).map((w) => <button key={w} className="chip" aria-pressed={way === w} onClick={() => setWay(w)}>{w === 'car' ? 'Car' : 'Train'}</button>)}</div>
)

/** One small bar per workplace for the chosen way of getting there. */
function Trips({ p, way, wps, plan }: { p: Property; way: Way; wps: Workplace[]; plan: Plan }) {
  const { st } = useApp()
  useRush() // redraw when a rush-hour drive time arrives
  if (!(way === 'car' ? wps.length : plan.used.length)) return null
  if (p.lat == null || p.lng == null) return <p className="text-xs text-ink/50">Add its location to see commute times.</p>
  const legs = legsOf(p, way, wps, plan, st.commutes)
  if (!legs) return <p className="text-xs text-ink/50">No train trip reaches every workplace from here. Try Car.</p>
  return (
    <div>
      <div className="mb-1 text-[11px] text-ink/50">{way === 'car' ? 'By car, as on the Map (typical rush hour when known).' : 'By train, door to door. An estimate.'}</div>
      <ul className="space-y-1" aria-label={way === 'car' ? 'Drive time to each workplace' : 'Train time to each workplace, door to door'}>
        {legs.map((l) => <li key={l.w.id} className="trip"><span className="truncate"><span className="dot mr-1.5" style={{ background: l.w.color }} />{l.w.name}</span>
          <span className="bar">{l.min != null && <i style={{ width: `${Math.min(100, (l.min / 60) * 100)}%`, background: toneFor(way)(l.min) }} />}</span>
          <b>{l.text ?? '…'}</b></li>)}
      </ul>
    </div>)
}

interface Row { legs: Leg[] | null; per: number; fit: Fit }
/** The trips, cost and fit label of each listing. "Cheapest" and "Shortest" are judged among the listings you have not rejected. */
function rowsOf(list: Property[], way: Way, wps: Workplace[], plan: Plan, settings: Settings, commutes: Commutes, n: number): Map<string, Row> {
  const rows = list.map((p) => {
    const legs = p.lat == null || p.lng == null ? null : legsOf(p, way, wps, plan, commutes)
    return { p, legs, per: costOf(p, settings, n).perTenant }
  })
  const fits = fitsOf(rows.map((r) => ({ id: r.p.id, per: r.per, rejected: r.p.status === 'Rejected', mins: r.legs?.map((l) => l.min) ?? [] })), settings.allowance, way)
  return new Map(rows.map((r) => [r.p.id, { legs: r.legs, per: r.per, fit: fits.get(r.p.id)! }]))
}

/** Phones: a short row per listing, so several fit on a screen: name, price each, a bar per workplace, and the fit label. Tap to open the full card. */
function CompactRow({ p, row, way, hasPlaces, onOpen, onStar }: { p: Property; row: Row; way: Way; hasPlaces: boolean; onOpen: () => void; onStar: () => void }) {
  const rej = p.status === 'Rejected', tone = toneFor(way)
  return (
    <article className={`card rise flex min-w-0 items-start gap-1 !p-0 ${rej ? 'is-out' : ''}`}>
      <button className="crow min-w-0 flex-1 cursor-pointer rounded-2xl py-3 pl-4 pr-1 text-left" onClick={onOpen} aria-label={`Open ${p.name}`}>
        <span className="flex items-center gap-3">
          <Thumb key={photosOf(p)[0]} src={photosOf(p)[0]} size="h-16 w-20" />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-3">
              <b className="line-clamp-2 min-w-0 flex-1 text-[15px] leading-snug">{p.name}</b>
              <b className="shrink-0 tabular-nums">{rm0(row.per)}<span className="ml-0.5 text-[11px] font-medium text-ink/50">/mo</span></b>
            </span>
            <span className="mt-0.5 block truncate text-xs text-ink/55">{[p.area || p.address || 'No area yet', STAGE[p.status], p.demo && 'Sample'].filter(Boolean).join(' · ')}</span>
          </span>
        </span>
        {!rej && (p.lat == null ? <span className="mt-2 block text-xs text-ink/50">Add its location to see commute times.</span>
          : !row.legs ? <span className="mt-2 block text-xs text-ink/50">No train trip reaches every workplace. Try Car.</span>
          : <>
            {hasPlaces && <span className="trips-sm" data-many={row.legs.length > 3 || undefined} role="list" aria-label={way === 'car' ? 'Drive time to each workplace' : 'Train time to each workplace'}>
              {row.legs.map((l) => <span key={l.w.id} role="listitem" className="trip-sm" aria-label={`${l.w.name}: ${l.text ?? 'still loading'}`}>
                <span className="truncate"><span className="dot mr-1" style={{ background: l.w.color }} />{l.w.name}</span>
                <span className="bar">{l.min != null && <i style={{ width: `${Math.min(100, (l.min / 60) * 100)}%`, background: tone(l.min) }} />}</span>
                <b>{l.min != null ? `${Math.round(l.min)}m` : '…'}</b></span>)}
            </span>}
            <FitLine fit={row.fit} /></>)}
      </button>
      <button className={`star mr-1 ${p.favourite ? 'on' : ''}`} aria-label={p.favourite ? `Remove star from ${p.name}` : `Star ${p.name}`} aria-pressed={p.favourite} onClick={onStar}>{p.favourite ? '★' : '☆'}</button>
    </article>)
}

/** Two to four places side by side. The best value in each row is marked. */
function Compare({ ids, setIds, way, setWay, wps, plan, n, onClose }: { ids: string[]; setIds: (x: string[]) => void; way: Way; setWay: (w: Way) => void; wps: Workplace[]; plan: Plan; n: number; onClose: () => void }) {
  const { st } = useApp(), snap = useSnapshot()
  useRush() // redraw when a rush-hour drive time arrives
  const open = st.properties.filter((p) => p.status !== 'Rejected')
  const cols = ids.flatMap((id) => st.properties.filter((p) => p.id === id)).map((p) => {
    const here = p.lat != null && p.lng != null, legs = here ? legsOf(p, way, wps, plan, st.commutes) : null
    return { p, c: costOf(p, st.settings, n), legs, food: here && snap ? around(snap, p.lat!, p.lng!).food.count : undefined, stn: nearestStations(p, st.stations, 1)[0] }
  })
  type Col = (typeof cols)[0]
  type Row = [string, (c: Col) => number | undefined, (v: number, c: Col) => string, 'low' | 'high' | '']
  const rows: Row[] = [
    ['Each a month', (c) => c.c.perTenant, (v) => rm0(v), 'low'],
    ['Left from the allowance', (c) => c.c.remaining, (v) => rm0(v), 'high'],
    ['Move-in, each', (c) => c.c.moveInPerTenant, (v, c) => (c.c.moveInEstimated ? 'about ' : '') + rm0(v), 'low'],
    ['Whole stay, each', (c) => c.c.total, (v) => rm0(v), 'low'],
    ...(way === 'car' ? wps : plan.used).map((w) => [`${way === 'car' ? 'Drive' : 'Train'} to ${w.name}`, (c: Col) => c.legs?.find((l) => l.w.id === w.id)?.min, (v: number) => `${Math.round(v)} min`, 'low'] as Row),
    ['Longest trip', (c) => (c.legs?.length && c.legs.every((l) => l.min != null) ? Math.max(...c.legs.map((l) => l.min!)) : undefined), (v) => `${Math.round(v)} min`, 'low'],
    ['Nearest station', (c) => c.stn?.d, (v, c) => `${c.stn!.s.name}, ${metres(v)}`, 'low'],
    ['Food and cafes within 500 m', (c) => c.food, (v) => String(v), 'high'],
    ['Bedrooms', (c) => (c.p.arrangement === 'room' ? undefined : c.p.bedrooms), (v) => String(v), ''],
  ]
  const pick = (id: string) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
  const quick = (['starred', 'shortlisted', 'all'] as const).map((k) => ({ k, ids: compareSet(st.properties, k) }))
  const same = (a: string[]) => a.length === ids.length && a.every((x) => ids.includes(x))
  return (
    <Modal title="Compare places" onClose={onClose}>
      <div className="mb-2"><WayToggle way={way} setWay={setWay} /></div>
      <div className="hscroll mb-2" role="group" aria-label="Quick picks">{quick.map(({ k, ids: q }) => <button key={k} className="chip" aria-pressed={q.length > 0 && same(q)} disabled={!q.length} onClick={() => setIds(q)}>{k === 'starred' ? '★ Starred' : k === 'shortlisted' ? 'Shortlisted' : 'All'} ({q.length})</button>)}</div>
      <div className="hscroll mb-3" role="group" aria-label="Places to compare">{open.map((p) => <button key={p.id} className="chip" aria-pressed={ids.includes(p.id)} onClick={() => pick(p.id)}>{p.favourite && '★ '}{p.name}</button>)}</div>
      {cols.length < 2 ? <Empty icon="⚖️">Pick at least two places above.</Empty> : (
        <div className="overflow-x-auto rounded-2xl ring-1 ring-black/5">
          <table className="cmp w-full">
            <thead><tr><th /><>{cols.map((c) => <th key={c.p.id} scope="col">{c.p.name}<div className="font-normal text-ink/50">{STAGE[c.p.status]}</div></th>)}</></tr></thead>
            <tbody>{rows.map(([label, get, show, better]) => {
              // compared as shown, so two places that both read "23 min" are both marked
              const vs = cols.map(get), txt = cols.map((c, i) => (vs[i] == null ? '' : show(vs[i]!, c))), ok = vs.filter((v): v is number => v != null)
              const b = better && new Set(txt.filter(Boolean)).size > 1 ? vs.indexOf(better === 'low' ? Math.min(...ok) : Math.max(...ok)) : -1
              return <tr key={label}><th scope="row">{label}</th>{cols.map((c, i) => <td key={c.p.id} data-best={(b >= 0 && txt[i] !== '' && txt[i] === txt[b]) || undefined}>{txt[i] || '—'}</td>)}</tr>
            })}</tbody>
          </table>
        </div>)}
      <p className="mt-3 text-xs text-ink/50">{way === 'car' ? 'Drive times are the Map’s: empty road, or typical rush hour when known.' : 'Train times are door to door from the published timetable, with walks and rides estimated from straight lines.'} Station distances are straight lines. Food counts places mapped in OpenStreetMap. The best value in each row is highlighted.</p>
    </Modal>)
}
export default function Properties() {
  const { st, set, toast, sync } = useApp()
  const report = (p: Property) => { toast('Making the report…'); return downloadReport(p, st, sync === 'local').then(() => toast('Report saved as a PDF.'), () => toast('Could not make the report.', { tone: 'warn' })) }
  const [shared, setShared] = useState<Record<string, string>>({}) // listing id -> share token
  useEffect(() => { if (sync !== 'local') api.shares().then(setShared).catch(() => {}) }, [sync === 'local']) // eslint-disable-line react-hooks/exhaustive-deps
  const copy = (t: string, what: string) => navigator.clipboard.writeText(shareUrl(t)).then(() => toast(what), () => window.prompt('Copy this link', shareUrl(t)))
  const share = (p: Property) => api.share(p.id).then((t) => { setShared((s) => ({ ...s, [p.id]: t })); return copy(t, 'Link copied. Anyone who has it can see this listing’s details, but not your notes or housemates.') }).catch((e) => toast(e.message, { tone: 'warn' }))
  const unshare = (p: Property) => api.unshare(p.id).then(() => { setShared((s) => { const { [p.id]: _, ...rest } = s; return rest }); toast('Stopped sharing. The old link no longer works.') }).catch((e) => toast(e.message, { tone: 'warn' }))
  const [edit, setEdit] = useState<Property | 'new' | null>(null)
  const [q, setQ] = useState(''); const [stat, setStat] = useState('')
  const n = headcount(st.tenants, st.settings)
  const upd = (id: string, p: Partial<Property>) => set((s) => ({ properties: s.properties.map((x) => (x.id === id ? { ...x, ...p, updatedAt: new Date().toISOString() } : x)) }))
  const remove = (p: Property) => { set((s) => ({ properties: s.properties.filter((x) => x.id !== p.id) })); toast(`Deleted ${p.name}`, { undo: true }) }
  const list = rejectedLast(st.properties.filter((p) => (!stat || p.status === stat || (stat === '★' && p.favourite)) && (p.name + p.area + p.address).toLowerCase().includes(q.toLowerCase())), (p) => p.status === 'Rejected')
  const reject = (p: Property) => { upd(p.id, stage('Rejected')); toast(`Rejected ${p.name}. It moves to the end of the list.`, { undo: true }) }
  const [cmp, setCmp] = useState<string[] | null>(null)
  const phone = useLayout() === 'phone'
  const [open, setOpen] = useState<string[]>([]) // phones: which listings are expanded from their short row
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))
  const [way, setWayRaw] = useState<Way>(() => (localStorage.getItem('serumah-way') === 'train' ? 'train' : 'car')) // car by default: it matches the Map
  const setWay = (w: Way) => { setWayRaw(w); localStorage.setItem('serumah-way', w) }
  const wps = liveWorkplaces(st.workplaces, st.tenants, st.settings).filter((w) => w.lat != null)
  // the Best areas scoring without its map grid: train door to door from each listing to every workplace
  const plan = useMemo(() => planAreas(st, undefined, false), [st.stations, st.workplaces, st.tenants, st.settings]) // eslint-disable-line react-hooks/exhaustive-deps
  useRush() // the fit labels follow rush-hour drive times as they arrive
  const rows = rowsOf(list, way, wps, plan, st.settings, st.commutes, n)
  // the list sorts itself: starred, then best fit, then cheapest (the fit label on each listing says why it sits where it does)
  const shown = bestFirst(list, (p) => ({ starred: p.favourite, rejected: p.status === 'Rejected', tone: rows.get(p.id)!.fit.tone, per: rows.get(p.id)!.per }))
  const demoCount = st.properties.filter((p) => p.demo).length

  return (
    <div>
      <Title sub={`${st.properties.length} saved. Prices per person are split ${n} ways.`} right={<>
        {st.properties.filter((p) => p.status !== 'Rejected').length > 1 && <button className="btn" onClick={() => setCmp(comparePicks(st.properties))}>Compare</button>}
        <button className="btn btn-primary" onClick={() => setEdit('new')}>+ Add listing</button></>}>Listings</Title>
      {demoCount > 0 && <div className="note mb-4">{demoCount === 1 ? '1 sample listing shows' : `${demoCount} sample listings show`} how things work.<button className="btn btn-quiet" onClick={() => { set((s) => ({ properties: s.properties.filter((p) => !p.demo) })); toast(`Removed ${demoCount === 1 ? '1 sample listing' : `${demoCount} sample listings`}`, { undo: true }) }}>Remove samples</button></div>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className="inp min-w-0 flex-1 sm:max-w-xs" type="search" enterKeyHint="search" aria-label="Search listings" placeholder="Search by name or area" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="hscroll" role="group" aria-label="Show">{[['', 'All'], ['★', 'Starred'], ...[...TRACK, 'Rejected' as const].map((s) => [s, STAGE[s]])].map(([v, l]) => <button key={v} className="chip" aria-pressed={stat === v} onClick={() => setStat(v)}>{l}</button>)}</div>
      </div>
      <div className="mb-3"><WayToggle way={way} setWay={setWay} /></div>
      {list.length > 1 && <p className="mb-3 text-xs text-ink/50">Starred first, then best fit, then lowest price.</p>}
      {!list.length && <Empty icon="🔑">{st.properties.length ? 'Nothing matches. Try another search or show All.' : 'No listings yet. Copy a listing page or an agent’s message, press Add listing and paste it.'}</Empty>}
      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p, i) => {
          const c = costOf(p, st.settings, n), links = linksOf(p), photos = photosOf(p), rej = p.status === 'Rejected', step = TRACK.indexOf(p.status)
          const row = rows.get(p.id)!
          if (phone && !open.includes(p.id)) return <CompactRow key={p.id} p={p} row={row} way={way} hasPlaces={way === 'car' ? wps.length > 0 : plan.used.length > 0} onOpen={() => toggle(p.id)} onStar={() => upd(p.id, { favourite: !p.favourite })} />
          return (
            <article key={p.id} className={`card rise space-y-3 ${rej ? 'is-out' : ''}`} style={{ animationDelay: `${Math.min(i, 9) * 40}ms` }}>
              {photos.length > 0 && <div className="-mx-4 -mt-4 overflow-hidden rounded-t-[20px]"><Gallery photos={photos} name={p.name} credit={p.street && p.streetCredit} /></div>}
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-semibold leading-snug">{p.name}{p.demo && <span className="ml-2 align-middle"><Badge tone="amber">Sample</Badge></span>}</h3>
                  <div className="text-sm text-ink/55">{[p.area || p.address || 'No area yet', p.arrangement === 'room' ? 'Private room' : `${p.bedrooms} bed`, p.furnishing.replace('Fully furnished', 'Furnished').replace('Partially', 'Partly')].join(', ')}</div>
                </div>
                <button className={`star ${p.favourite ? 'on' : ''}`} aria-label={p.favourite ? `Remove star from ${p.name}` : `Star ${p.name}`} aria-pressed={p.favourite} onClick={() => upd(p.id, { favourite: !p.favourite })}>{p.favourite ? '★' : '☆'}</button>
              </div>
              <div className="flex items-baseline gap-2"><span className="stat-sm"><Count value={c.perTenant} format={rm0} /></span><span className="text-sm text-ink/55">each a month{p.arrangement === 'room' ? ' (own room)' : `, ${rm0(c.household)} in total`}</span></div>
              <div><Trips p={p} way={way} wps={wps} plan={plan} />{!rej && p.lat != null && row.legs && <FitLine fit={row.fit} />}</div>
              {rej ? <div className="flex items-center gap-2 text-sm text-ink/60">Rejected<button className="btn btn-quiet" onClick={() => upd(p.id, stage(p.contacted ? (p.viewed ? 'Viewed' : 'Contacted') : 'Considering'))}>Bring back</button></div>
                : <div className="track" role="radiogroup" aria-label={`How far ${p.name} has got`}>
                  {TRACK.map((s, k) => <button key={s} role="radio" aria-checked={s === p.status} data-done={k <= step || undefined} onClick={(e) => { upd(p.id, stage(s)); if (s === 'Selected') { const r = e.currentTarget.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top) } }}>{STAGE[s]}</button>)}
                </div>}
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn" onClick={() => setEdit(p)}>Edit</button>
                {phone && <button className="btn btn-quiet" onClick={() => toggle(p.id)}>Show less</button>}
                {links.map((l) => <a key={l} className="btn" href={l} target="_blank" rel="noreferrer">{links.length > 1 ? siteName(l) : 'Open listing'} ↗</a>)}
                <Menu label={`More for ${p.name}`} className="ml-auto">
                  <button onClick={() => report(p)}>Download a report</button>
                  {sync !== 'local' && (shared[p.id] ? <><button onClick={() => copy(shared[p.id], 'Link copied.')}>Copy share link</button><button onClick={() => unshare(p)}>Stop sharing</button></> : <button onClick={() => share(p)}>Share a read-only link</button>)}
                  {!rej && <button onClick={() => reject(p)}>Reject</button>}
                  <hr /><button className="text-red-600" onClick={() => remove(p)}>Delete</button>
                </Menu>
              </div>
            </article>)
        })}
      </div>
      {cmp && <Compare ids={cmp} setIds={setCmp} way={way} setWay={setWay} wps={wps} plan={plan} n={n} onClose={() => setCmp(null)} />}
      {edit && <ListingForm listing={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  )
}
