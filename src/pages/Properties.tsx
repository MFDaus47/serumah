import { useEffect, useMemo, useState } from 'react'
import { useApp, uid } from '../store'
import { type Commutes, type Property, type Furnishing, type Settings, type Workplace } from '../types'
import { Badge, Check, confetti, Count, Empty, Field, FitLine, Menu, Modal, Num, Title, useBusy } from '../ui'
import { ckey, costOf, driveTone, headcount, liveWorkplaces, metres, nearestStations, rm0, safeUrl } from '../lib/calc'
import { getRush, range, typicalMin, useRush } from '../lib/rush'
import { planAreas, type Plan } from '../lib/areas'
import { STAGE, TRACK, compareSet, comparePicks, rejectedLast, stage } from '../lib/progress'
import { around, useSnapshot } from '../lib/neighbourhood'
import { geocode, reverseArea } from '../lib/geo'
import { LinkPrefill } from '../LinkPrefill'
import { StreetPhotos } from '../StreetPhotos'
import { creditLine, withCredit, type StreetPhoto } from '../lib/streetphotos'
import { PinBlock } from '../map/PinPicker'
import { useLayout } from '../lib/useLayout'
import { pastedImages } from '../lib/paste'
import { bestFirst, fitsOf, type Fit } from '../lib/fit'
import { api, shareUrl } from '../lib/api'
import { downloadReport } from '../lib/report'

const blank = (): Property => ({
  id: uid(), name: '', address: '', area: '', url: '', platform: '', rent: 0, type: 'Condominium', arrangement: 'whole', bedrooms: 3, bathrooms: 2,
  furnishing: 'Fully furnished', facilities: [], utilitiesIncluded: false, internetIncluded: false, depositSecurity: 0, depositAdvance: 0, depositUtility: 0,
  otherCharges: 0, minTenancy: 6, available: '', photos: [], notes: '', status: 'Considering', favourite: false, contacted: false, viewed: false, demo: false, updatedAt: '',
})

function shrink(file: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file)
    img.onload = () => {
      const k = Math.min(1, 640 / Math.max(img.width, img.height)), c = document.createElement('canvas')
      c.width = img.width * k; c.height = img.height * k
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
      g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.6))
    }
    img.onerror = () => rej(new Error('Not an image')); img.src = url
  })
}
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
        <span className="flex items-baseline gap-3">
          <b className="min-w-0 flex-1 truncate text-[15px] leading-snug">{p.name}</b>
          <b className="shrink-0 tabular-nums">{rm0(row.per)}<span className="ml-0.5 text-[11px] font-medium text-ink/50">/mo</span></b>
        </span>
        <span className="mt-0.5 block truncate text-xs text-ink/55">{[p.area || p.address || 'No area yet', STAGE[p.status], p.demo && 'Sample'].filter(Boolean).join(' · ')}</span>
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
    ['Move-in, each', (c) => c.c.moveInPerTenant, (v) => rm0(v), 'low'],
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
const Section = ({ children }: { children: string }) => <h3 className="sm:col-span-3 mt-2 border-b border-black/5 pb-1 text-xs font-semibold uppercase tracking-wide text-ink/45">{children}</h3>

export default function Properties() {
  const { st, set, toast, sync } = useApp()
  const report = (p: Property) => { toast('Making the report…'); return downloadReport(p, st, sync === 'local').then(() => toast('Report saved as a PDF.'), () => toast('Could not make the report.', { tone: 'warn' })) }
  const [shared, setShared] = useState<Record<string, string>>({}) // listing id -> share token
  useEffect(() => { if (sync !== 'local') api.shares().then(setShared).catch(() => {}) }, [sync === 'local']) // eslint-disable-line react-hooks/exhaustive-deps
  const copy = (t: string, what: string) => navigator.clipboard.writeText(shareUrl(t)).then(() => toast(what), () => window.prompt('Copy this link', shareUrl(t)))
  const share = (p: Property) => api.share(p.id).then((t) => { setShared((s) => ({ ...s, [p.id]: t })); return copy(t, 'Link copied. Anyone who has it can see this listing’s details, but not your notes or housemates.') }).catch((e) => toast(e.message, { tone: 'warn' }))
  const unshare = (p: Property) => api.unshare(p.id).then(() => { setShared((s) => { const { [p.id]: _, ...rest } = s; return rest }); toast('Stopped sharing. The old link no longer works.') }).catch((e) => toast(e.message, { tone: 'warn' }))
  const [edit, setEdit] = useState<Property | null>(null)
  const [q, setQ] = useState(''); const [stat, setStat] = useState('')
  const { busy, err, run } = useBusy(); const [msg, setMsg] = useState(''); const [photoBusy, setPhotoBusy] = useState(false)
  const n = headcount(st.tenants, st.settings)
  const upd = (id: string, p: Partial<Property>) => set((s) => ({ properties: s.properties.map((x) => (x.id === id ? { ...x, ...p, updatedAt: new Date().toISOString() } : x)) }))
  // One at a time: decoding several 12-megapixel phone photos at once can run a low-end phone out of memory.
  // Photos land after the ones already in the form, so adding (or pasting) again adds up. Returns how many were added.
  const addPhotos = async (files: File[]) => {
    setPhotoBusy(true)
    const ph: string[] = []
    for (const f of files) { try { ph.push(await shrink(f)) } catch { toast(`${f.name} is not an image this browser can read.`, { tone: 'warn' }) } }
    setPhotoBusy(false); setEdit((cur) => (cur ? { ...cur, photos: [...cur.photos, ...ph] } : cur))
    return ph.length
  }
  // A street photo picked from Mapillary: resized like any photo, with its credit added to the notes (the licence asks for one).
  const addStreetPhoto = async (picture: Blob, p: StreetPhoto) => {
    const photo = await shrink(picture)
    setEdit((cur) => (cur ? { ...cur, photos: [...cur.photos, photo], notes: withCredit(cur.notes, creditLine(p.by, p.id)) } : cur))
  }
  // Ctrl+V anywhere in the open form: right-click "Copy image" on a listing site, then paste here. Paste again for the next one.
  useEffect(() => {
    if (!edit) return
    const onPaste = (e: ClipboardEvent) => {
      const files = pastedImages(e.clipboardData, !!(e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]'))
      if (!files.length) return
      e.preventDefault()
      addPhotos(files).then((n) => { if (n) toast(n === 1 ? 'Photo added.' : `${n} photos added.`) })
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [edit === null]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!edit!.name.trim()) return toast('Give the property a name first.', { tone: 'warn' })
    if (edit!.url && !safeUrl(edit!.url)) return toast('The listing link must start with http:// or https://', { tone: 'warn' })
    const p = { ...edit!, url: edit!.url && safeUrl(edit!.url), updatedAt: new Date().toISOString() }
    const isNew = !st.properties.some((x) => x.id === p.id)
    set((s) => ({ properties: isNew ? [...s.properties, p] : s.properties.map((x) => (x.id === p.id ? p : x)) })); setEdit(null)
    toast(isNew ? 'Listing added' : 'Saved')
  }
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
  const near = edit ? nearestStations(edit, st.stations) : []

  // Fill the area from the coordinates unless the user typed one themselves.
  const sg = edit?.lat != null && edit.lng != null ? `${edit.lat.toFixed(5)},${edit.lng.toFixed(5)}` : ''
  const wantArea = !!edit && (!edit.area || !!edit.areaAuto) && edit.areaSig !== sg
  useEffect(() => {
    if (!sg || !wantArea) return
    const [lat, lng] = sg.split(',').map(Number)
    const t = setTimeout(() => reverseArea(lat, lng).then((area) => area && setEdit((e) => (e && (!e.area || e.areaAuto) ? { ...e, area, areaAuto: true, areaSig: sg } : e))).catch(() => {}), 700)
    return () => clearTimeout(t)
  }, [sg, wantArea])

  return (
    <div>
      <Title sub={`${st.properties.length} saved. Prices per person are split ${n} ways.`} right={<>
        {st.properties.filter((p) => p.status !== 'Rejected').length > 1 && <button className="btn" onClick={() => setCmp(comparePicks(st.properties))}>Compare</button>}
        <button className="btn btn-primary" onClick={() => { setEdit(blank()); setMsg('') }}>+ Add listing</button></>}>Listings</Title>
      {demoCount > 0 && <div className="note mb-4">{demoCount === 1 ? '1 sample listing shows' : `${demoCount} sample listings show`} how things work.<button className="btn btn-quiet" onClick={() => { set((s) => ({ properties: s.properties.filter((p) => !p.demo) })); toast(`Removed ${demoCount === 1 ? '1 sample listing' : `${demoCount} sample listings`}`, { undo: true }) }}>Remove samples</button></div>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className="inp min-w-0 flex-1 sm:max-w-xs" type="search" enterKeyHint="search" aria-label="Search listings" placeholder="Search by name or area" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="hscroll" role="group" aria-label="Show">{[['', 'All'], ['★', 'Starred'], ...[...TRACK, 'Rejected' as const].map((s) => [s, STAGE[s]])].map(([v, l]) => <button key={v} className="chip" aria-pressed={stat === v} onClick={() => setStat(v)}>{l}</button>)}</div>
      </div>
      <div className="mb-3"><WayToggle way={way} setWay={setWay} /></div>
      {list.length > 1 && <p className="mb-3 text-xs text-ink/50">Starred first, then best fit, then lowest price.</p>}
      {!list.length && <Empty icon="🔑">{st.properties.length ? 'Nothing matches. Try another search or show All.' : 'No listings yet. Add one by hand, or paste a PropertyGuru link to fill in what the listing shares.'}</Empty>}
      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p, i) => {
          const c = costOf(p, st.settings, n), link = safeUrl(p.url), rej = p.status === 'Rejected', step = TRACK.indexOf(p.status)
          const row = rows.get(p.id)!
          if (phone && !open.includes(p.id)) return <CompactRow key={p.id} p={p} row={row} way={way} hasPlaces={way === 'car' ? wps.length > 0 : plan.used.length > 0} onOpen={() => toggle(p.id)} onStar={() => upd(p.id, { favourite: !p.favourite })} />
          return (
            <article key={p.id} className={`card rise space-y-3 ${rej ? 'is-out' : ''}`} style={{ animationDelay: `${Math.min(i, 9) * 40}ms` }}>
              <div className="flex items-start gap-3">
                {/* a real <img> so the browser can skip off-screen photos until you scroll to them */}
                {p.photos[0] && <img src={p.photos[0]} alt="" loading="lazy" decoding="async" className="h-14 w-14 shrink-0 rounded-xl object-cover" />}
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
              <div className="flex items-center gap-2">
                <button className="btn" onClick={() => { setEdit(p); setMsg('') }}>Edit</button>
                {phone && <button className="btn btn-quiet" onClick={() => toggle(p.id)}>Show less</button>}
                {link && <a className="btn" href={link} target="_blank" rel="noreferrer">Open listing ↗</a>}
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
      {edit && (
        <Modal sticky title={edit.demo ? 'Sample property' : st.properties.some((x) => x.id === edit.id) ? 'Edit property' : 'Add property'} onClose={() => setEdit(null)}
          footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
          <div className="grid gap-3 sm:grid-cols-3">
            <datalist id="prop-types">{['Condominium', 'Apartment', 'Service residence', 'Flat', 'Terrace house', 'Semi-detached house', 'Bungalow', 'Studio'].map((t) => <option key={t} value={t} />)}</datalist>
            <datalist id="prop-platforms">{['PropertyGuru', 'iProperty', 'Mudah', 'Facebook', 'Carousell', 'Agent / owner'].map((t) => <option key={t} value={t} />)}</datalist>
            <LinkPrefill edit={edit} setEdit={setEdit} defaults={st.properties.some((x) => x.id === edit.id) ? null : blank()} />
            <Section>Where</Section>
            <Field label="Name" className="sm:col-span-2"><input className="inp" autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Area (auto from location)"><input className="inp" value={edit.area} onChange={(e) => setEdit({ ...edit, area: e.target.value, areaAuto: false })} /></Field>
            <Field label="Full address" className="sm:col-span-2"><input className="inp" autoComplete="off" value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
            <div className="flex items-end"><button className="btn w-full justify-center" disabled={busy || !edit.address} onClick={() => run(async () => { const r = await geocode(edit.address); if (!r) setMsg('No match found. Tap the map to place the pin instead.'); else { setEdit({ ...edit, lat: r.lat, lng: r.lng, geo: 'auto' }); setMsg('Found: ' + r.label + '. Drag the pin if it is not exactly right.') } })}>{busy ? '…' : 'Find on map'}</button></div>
            <div className="text-xs text-ink/55 sm:col-span-3">{err || msg}{edit.lat != null && near.length > 0 && ' Nearest: ' + near.map((x) => `${x.s.name} ${metres(x.d)}`).join(' · ')}</div>
            <PinBlock className="sm:col-span-3" lat={edit.lat} lng={edit.lng} set={(p) => setEdit({ ...edit, ...p })} />
            <Section>Price</Section>
            <Field label="Monthly rent (RM)"><Num value={edit.rent} onChange={(n) => setEdit({ ...edit, rent: n ?? 0 })} /></Field>
            <Field label="Arrangement" className="sm:col-span-2"><select className="inp" value={edit.arrangement} onChange={(e) => setEdit({ ...edit, arrangement: e.target.value as Property['arrangement'] })}><option value="whole">Entire unit (split equally)</option><option value="room">Individual room (rent is per tenant)</option></select></Field>
            <div className="space-y-1"><Check label="Utilities included in rent" checked={edit.utilitiesIncluded} onChange={(b) => setEdit({ ...edit, utilitiesIncluded: b })} />
              {!edit.utilitiesIncluded && <Num placeholder={`Est. ${st.settings.utilities}`} value={edit.utilities} onChange={(n) => setEdit({ ...edit, utilities: n })} />}</div>
            <div className="space-y-1"><Check label="Internet included in rent" checked={edit.internetIncluded} onChange={(b) => setEdit({ ...edit, internetIncluded: b })} />
              {!edit.internetIncluded && <Num placeholder={`Est. ${st.settings.internet}`} value={edit.internet} onChange={(n) => setEdit({ ...edit, internet: n })} />}</div>
            <Field label="Minimum tenancy (months)"><Num value={edit.minTenancy} onChange={(n) => setEdit({ ...edit, minTenancy: n ?? 0 })} /></Field>
            <Field label="Security deposit"><Num value={edit.depositSecurity} onChange={(n) => setEdit({ ...edit, depositSecurity: n ?? 0 })} /></Field>
            <Field label="Advance rental"><Num value={edit.depositAdvance} onChange={(n) => setEdit({ ...edit, depositAdvance: n ?? 0 })} /></Field>
            <Field label="Utility deposit"><Num value={edit.depositUtility} onChange={(n) => setEdit({ ...edit, depositUtility: n ?? 0 })} /></Field>
            <Field label="Other one-off charges"><Num value={edit.otherCharges} onChange={(n) => setEdit({ ...edit, otherCharges: n ?? 0 })} /></Field>
            <Field label="Available from"><input className="inp" type="date" value={edit.available} onChange={(e) => setEdit({ ...edit, available: e.target.value })} /></Field>
            <Section>The place</Section>
            <Field label="Type"><input className="inp" list="prop-types" placeholder="Condominium, Apartment…" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value })} /></Field>
            <Field label="Bedrooms"><Num value={edit.bedrooms} onChange={(n) => setEdit({ ...edit, bedrooms: n ?? 0 })} /></Field>
            <Field label="Bathrooms"><Num value={edit.bathrooms} onChange={(n) => setEdit({ ...edit, bathrooms: n ?? 0 })} /></Field>
            <Field label="Furnishing"><select className="inp" value={edit.furnishing} onChange={(e) => setEdit({ ...edit, furnishing: e.target.value as Furnishing })}><option>Fully furnished</option><option>Partially furnished</option><option>Unfurnished</option></select></Field>
            <Field label="Facilities (comma separated)" className="sm:col-span-2"><input className="inp" value={edit.facilities.join(', ')} onChange={(e) => setEdit({ ...edit, facilities: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
            <Section>Listing</Section>
            <Field label="Platform"><input className="inp" list="prop-platforms" placeholder="PropertyGuru, Mudah…" value={edit.platform} onChange={(e) => setEdit({ ...edit, platform: e.target.value })} /></Field>
            <Field label="Status"><select className="inp" value={edit.status} onChange={(e) => setEdit({ ...edit, ...stage(e.target.value as Property['status']) })}>{[...TRACK, 'Rejected' as const].map((s) => <option key={s} value={s}>{STAGE[s]}</option>)}</select></Field>
            <Field label="Private notes" className="sm:col-span-3"><textarea className="inp" rows={3} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            <div className="sm:col-span-3"><span className="lbl">Photos (resized and saved with the listing): add files, paste an image with Ctrl+V, or paste an image link</span>
              <div className="flex flex-wrap gap-2">{edit.photos.map((ph, i) => <div key={i} className="pop relative"><img src={ph} alt={`Photo ${i + 1}`} loading="lazy" decoding="async" className="h-20 rounded-xl" /><button className="tap absolute -right-1 -top-1 grid place-items-center rounded-full bg-white/95 px-2 text-xs shadow" aria-label={`Remove photo ${i + 1}`} onClick={() => setEdit({ ...edit, photos: edit.photos.filter((_, j) => j !== i) })}>✕</button></div>)}</div>
              {/* A styled label instead of the bare file input: a proper tap target, and on phones it offers camera or gallery. */}
              <div className="mt-2 flex flex-wrap items-start gap-2"><label className={`btn ${photoBusy ? 'pointer-events-none opacity-60' : ''}`}>{photoBusy ? 'Resizing…' : '📷 Add photos'}
                <input type="file" accept="image/*" multiple className="sr-only" onChange={async (e) => {
                  const files = [...(e.target.files ?? [])]; e.target.value = ''
                  if (!files.length) return
                  await addPhotos(files)
                }} /></label>
              {edit.lat != null && edit.lng != null ? <StreetPhotos key={`${edit.lat},${edit.lng}`} lat={edit.lat} lng={edit.lng} onAdd={addStreetPhoto} /> : <p className="basis-full text-xs text-ink/55">Street photos need the listing on the map first: use Find on map or drop the pin above.</p>}</div>
              <input className="inp mt-2" type="url" inputMode="url" enterKeyHint="done" autoCapitalize="off" autoCorrect="off" placeholder="https://… image link, press Enter" onKeyDown={(e) => { if (e.key === 'Enter' && safeUrl(e.currentTarget.value)) { setEdit({ ...edit, photos: [...edit.photos, e.currentTarget.value] }); e.currentTarget.value = '' } }} /></div>
          </div>
        </Modal>)}
    </div>
  )
}
