import { useEffect, useState } from 'react'
import { useApp } from '../store'
import type { Property } from '../types'
import { Badge, confetti, Count, Empty, FitLine, Menu, Modal, Title } from '../ui'
import { costOf, headcount, metres, nearestStations, rm0 } from '../lib/calc'
import { STAGE, TRACK, compareSet, comparePicks, rejectedLast, stage } from '../lib/progress'
import { around, needsOf, useSnapshot } from '../lib/neighbourhood'
import { linksOf, siteName } from '../lib/links'
import { photosOf } from '../lib/streetphotos'
import { useOpen } from '../lib/open'
import { BARS_NOTE, BeatenLine, TripRows, WayToggle } from '../Trips'
import { useHomes, usePick, type Home } from '../lib/homes'
import { feels, goersOf, kmText, whoText, type WayPick } from '../lib/trips'
import { Gallery, Thumb } from '../map/Photos'
import { useLayout } from '../lib/useLayout'
import { bestFirst, longestOf } from '../lib/fit'
import { api, shareUrl } from '../lib/api'
import { downloadReport } from '../lib/report'

/** Phones: a short row per listing, so several fit on a screen: name, price each, a bar per workplace, and the fit label. Tap to open the full card. */
function CompactRow({ p, home, onOpen, onStar }: { p: Property; home: Home; onOpen: () => void; onStar: () => void }) {
  const rej = p.status === 'Rejected'
  return (
    <article className={`card rise flex min-w-0 items-start gap-1 !p-0 ${rej ? 'is-out' : ''}`}>
      <button className="crow min-w-0 flex-1 cursor-pointer rounded-2xl py-3 pl-4 pr-1 text-left" onClick={onOpen} aria-label={`Open ${p.name}`}>
        <span className="flex items-center gap-3">
          <Thumb key={photosOf(p)[0]} src={photosOf(p)[0]} size="h-16 w-20" />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-3">
              <b className="line-clamp-2 min-w-0 flex-1 text-[15px] leading-snug">{p.name}</b>
              <b className="shrink-0 tabular-nums">{rm0(home.per)}<span className="ml-0.5 text-[11px] font-medium text-ink/50">/mo</span></b>
            </span>
            <span className="mt-0.5 block truncate text-xs text-ink/55">{[p.area || p.address || 'No area yet', p.status !== 'Considering' && STAGE[p.status], p.demo && 'Sample'].filter(Boolean).join(', ')}</span>
          </span>
        </span>
        {!rej && (p.lat == null ? <span className="mt-2 block text-xs text-ink/50">Add its location to see everyone’s trip.</span>
          : <>{home.trips.length > 0 && <TripRows trips={home.trips} dense />}<FitLine fit={home.fit} />{home.beaten && <span className="mt-1.5 block truncate text-xs text-ink/60">Beaten by {home.beaten.name}</span>}</>)}
      </button>
      <button className={`star mr-1 ${p.favourite ? 'on' : ''}`} aria-label={p.favourite ? `Remove star from ${p.name}` : `Star ${p.name}`} aria-pressed={p.favourite} onClick={onStar}>{p.favourite ? '★' : '☆'}</button>
    </article>)
}

/** Two to four places side by side. The best value in each row is marked. */
function Compare({ ids, setIds, pick: way, setPick: setWay, homes, n, onClose }: { ids: string[]; setIds: (x: string[]) => void; pick: WayPick; setPick: (w: WayPick) => void; homes: Map<string, Home>; n: number; onClose: () => void }) {
  const { st } = useApp(), snap = useSnapshot()
  const open = st.properties.filter((p) => p.status !== 'Rejected')
  const cols = ids.flatMap((id) => st.properties.filter((p) => p.id === id)).map((p) => {
    const near = p.lat != null && p.lng != null && snap ? around(snap, p.lat, p.lng) : undefined
    return { p, c: costOf(p, st.settings, n), trips: homes.get(p.id)!.trips, near, need: near && needsOf(near), stn: nearestStations(p, st.stations, 1)[0] }
  })
  type Col = (typeof cols)[0]
  type Row = [string, (c: Col) => number | undefined, (v: number, c: Col) => string, 'low' | 'high' | '']
  const rows: Row[] = [
    ['Each a month', (c) => c.c.perTenant, (v) => rm0(v), 'low'],
    ['Left from the allowance', (c) => c.c.remaining, (v) => rm0(v), 'high'],
    ['Move-in, each', (c) => c.c.moveInPerTenant, (v, c) => (c.c.moveInEstimated ? 'about ' : '') + rm0(v), 'low'],
    ['Whole stay, each', (c) => c.c.total, (v) => rm0(v), 'low'],
    // judged by minutes and kilometres together, shown as both
    ...[...new Map(goersOf(st, way).map((g) => [`${g.w.id}|${g.way}`, g])).entries()].map(([key, g]) => { const of = (c: Col) => c.trips.find((t) => t.key === key); return [`${g.w.name}${g.name ? ` (${whoText({ w: g.w }, goersOf(st, way).filter((x) => x.w.id === g.w.id && x.way === g.way))}, ${g.way === 'car' ? 'driving' : 'train or bus'})` : ''}`, (c: Col) => { const t = of(c); return t?.min == null ? undefined : feels(t.min, t.km) }, (_: number, c: Col) => [`${Math.round(of(c)!.min!)} min`, kmText(of(c)!.km)].filter(Boolean).join(', '), 'low'] as Row }),
    ['Longest trip', (c) => longestOf(c.trips), (_, c) => `${Math.round(Math.max(...c.trips.map((t) => t.min!)))} min`, 'low'],
    ['Nearest station', (c) => c.stn?.d, (v, c) => `${c.stn!.s.name}, ${metres(v)}`, 'low'],
    ['Daily needs within a short walk', (c) => c.need?.have, (v, c) => `${v} of ${c.need!.of}`, 'high'],
    ['Food and cafes within 500 m', (c) => c.near?.food.count, (v) => String(v), 'high'],
    ['Bedrooms', (c) => (c.p.arrangement === 'room' ? undefined : c.p.bedrooms), (v) => String(v), ''],
  ]
  const pick = (id: string) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
  const quick = (['starred', 'shortlisted', 'all'] as const).map((k) => ({ k, ids: compareSet(st.properties, k) }))
  const same = (a: string[]) => a.length === ids.length && a.every((x) => ids.includes(x))
  return (
    <Modal title="Compare places" onClose={onClose}>
      <div className="mb-3"><WayToggle pick={way} setPick={setWay} /></div>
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
      <p className="mt-3 text-xs text-ink/50">The best value in each row is highlighted; for a drive that counts kilometres as well as minutes. Trains and buses follow the published timetable. Station distances are straight lines, and places nearby are the ones mapped in OpenStreetMap.</p>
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
  const opener = useOpen()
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
  const [pick, setPick] = usePick(), homes = useHomes(pick)
  // the list sorts itself: starred, then best fit, then cheapest (the fit label on each listing says why it sits where it does)
  const shown = bestFirst(list, (p) => { const h = homes.get(p.id)!; return { starred: p.favourite, rejected: p.status === 'Rejected', tone: h.fit.tone, over: h.fit.over, per: h.per } })
  const demoCount = st.properties.filter((p) => p.demo).length

  return (
    <div>
      <Title sub={`${st.properties.length} saved. Prices per person are split ${n} ways.`} right={<>
        {st.properties.filter((p) => p.status !== 'Rejected').length > 1 && <button className="btn" onClick={() => setCmp(comparePicks(st.properties))}>Compare</button>}
        <button className="btn btn-primary" onClick={opener.add}>+ Add listing</button></>}>Listings</Title>
      {demoCount > 0 && <div className="note mb-4">{demoCount === 1 ? '1 sample listing shows' : `${demoCount} sample listings show`} how things work.<button className="btn btn-quiet" onClick={() => { set((s) => ({ properties: s.properties.filter((p) => !p.demo) })); toast(`Removed ${demoCount === 1 ? '1 sample listing' : `${demoCount} sample listings`}`, { undo: true }) }}>Remove samples</button></div>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className="inp min-w-0 flex-1 sm:max-w-xs" type="search" enterKeyHint="search" aria-label="Search listings" placeholder="Search by name or area" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="hscroll" role="group" aria-label="Show">{[['', 'All'], ['★', 'Starred'], ...[...TRACK, 'Rejected' as const].map((s) => [s, STAGE[s]])].map(([v, l]) => <button key={v} className="chip" aria-pressed={stat === v} onClick={() => setStat(v)}>{l}</button>)}</div>
      </div>
      {list.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2"><WayToggle pick={pick} setPick={setPick} /><p className="text-xs text-ink/55">{BARS_NOTE}{list.length > 1 && ' Starred first, then best fit, then lowest price.'}</p></div>}
      {!list.length && <Empty icon="🔑">{st.properties.length ? 'Nothing matches. Try another search or show All.' : 'No listings yet. Copy a listing page or an agent’s message, press Add listing and paste it.'}</Empty>}
      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p, i) => {
          const c = costOf(p, st.settings, n), links = linksOf(p), photos = photosOf(p), rej = p.status === 'Rejected', step = TRACK.indexOf(p.status)
          const home = homes.get(p.id)!
          if (phone && !open.includes(p.id)) return <CompactRow key={p.id} p={p} home={home} onOpen={() => toggle(p.id)} onStar={() => upd(p.id, { favourite: !p.favourite })} />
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
              {p.lat == null ? <p className="text-xs text-ink/50">Add its location to see everyone’s trip.</p> : <div>{home.trips.length > 0 && <TripRows trips={home.trips} />}{!rej && <FitLine fit={home.fit} />}</div>}
              {!rej && <BeatenLine b={home.beaten} action="Compare" onOpen={() => setCmp([p.id, home.beaten!.id])} />}
              {rej ? <div className="flex items-center gap-2 text-sm text-ink/60">Rejected<button className="btn btn-quiet" onClick={() => upd(p.id, stage(p.contacted ? (p.viewed ? 'Viewed' : 'Contacted') : 'Considering'))}>Bring back</button></div>
                : <div className="track" role="radiogroup" aria-label={`How far ${p.name} has got`}>
                  {TRACK.map((s, k) => <button key={s} role="radio" aria-checked={s === p.status} data-done={k <= step || undefined} onClick={(e) => { upd(p.id, stage(s)); if (s === 'Selected') { const r = e.currentTarget.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top) } }}>{STAGE[s]}</button>)}
                </div>}
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn" onClick={() => opener.edit(p)}>Edit</button>
                {p.lat != null && <button className="btn" onClick={() => opener.show(p.id)}>Map</button>}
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
      {cmp && <Compare ids={cmp} setIds={setCmp} pick={pick} setPick={setPick} homes={homes} n={n} onClose={() => setCmp(null)} />}
    </div>
  )
}
