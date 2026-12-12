import { useEffect, useState } from 'react'
import { useApp, uid } from '../store'
import { PROP_STATUSES, type Property, type Furnishing } from '../types'
import { Badge, Check, confetti, CoordPaste, Count, Empty, Field, Modal, Num, Tags, Title, useBusy } from '../ui'
import { costOf, headcount, metres, nearestStations, rm0, safeUrl } from '../lib/calc'
import { geocode, reverseArea } from '../lib/geo'
import { LinkPrefill } from '../LinkPrefill'
import { api, shareUrl } from '../lib/api'
import { downloadReport } from '../lib/report'

const blank = (): Property => ({
  id: uid(), name: '', address: '', area: '', url: '', platform: '', rent: 0, type: 'Condominium', arrangement: 'whole', bedrooms: 3, bathrooms: 2,
  furnishing: 'Fully furnished', facilities: [], utilitiesIncluded: false, internetIncluded: false, depositSecurity: 0, depositAdvance: 0, depositUtility: 0,
  otherCharges: 0, minTenancy: 6, available: '', photos: [], notes: '', status: 'Considering', favourite: false, contacted: false, viewed: false, demo: false, updatedAt: '',
})

function shrink(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file)
    img.onload = () => {
      const k = Math.min(1, 640 / Math.max(img.width, img.height)), c = document.createElement('canvas')
      c.width = img.width * k; c.height = img.height * k
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.6))
    }
    img.onerror = () => rej(new Error('Not an image')); img.src = url
  })
}
const hue = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 11)
const Section = ({ children }: { children: string }) => <h3 className="sm:col-span-3 mt-2 border-b border-black/5 pb-1 text-xs font-semibold uppercase tracking-wide text-ink/45">{children}</h3>

export default function Properties() {
  const { st, set, toast, sync } = useApp()
  const report = (p: Property) => downloadReport(p, st).then(() => toast('Report saved. Open it, or print it to PDF to send around.'), () => toast('Could not make the report.', { tone: 'warn' }))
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
  const save = () => {
    if (!edit!.name.trim()) return toast('Give the property a name first.', { tone: 'warn' })
    if (edit!.url && !safeUrl(edit!.url)) return toast('The listing link must start with http:// or https://', { tone: 'warn' })
    const p = { ...edit!, url: edit!.url && safeUrl(edit!.url), updatedAt: new Date().toISOString() }
    const isNew = !st.properties.some((x) => x.id === p.id)
    set((s) => ({ properties: isNew ? [...s.properties, p] : s.properties.map((x) => (x.id === p.id ? p : x)) })); setEdit(null)
    toast(isNew ? 'Listing added' : 'Saved')
  }
  const remove = (p: Property) => { set((s) => ({ properties: s.properties.filter((x) => x.id !== p.id) })); toast(`Deleted ${p.name}`, { undo: true }) }
  const list = st.properties.filter((p) => (!stat || p.status === stat) && (p.name + p.area + p.address).toLowerCase().includes(q.toLowerCase()))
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
      <Title sub={`${st.properties.length} saved · splitting by ${n}`} right={<>
        {demoCount > 0 && <button className="btn btn-danger" onClick={() => { set((s) => ({ properties: s.properties.filter((p) => !p.demo) })); toast(`Removed ${demoCount} sample listings`, { undo: true }) }}>Delete {demoCount} sample</button>}
        <button className="btn btn-primary" onClick={() => { setEdit(blank()); setMsg('') }}>+ Add property</button></>}>Listings</Title>
      <div className="mb-4 flex flex-wrap gap-2"><input className="inp min-w-0 flex-1 sm:max-w-xs" type="search" enterKeyHint="search" aria-label="Search listings" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="inp !w-auto max-w-[11rem]" aria-label="Status" value={stat} onChange={(e) => setStat(e.target.value)}><option value="">All statuses</option>{PROP_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>
      {!list.length && <Empty icon="🔑">{st.properties.length ? 'Nothing matches that search.' : 'No properties yet. Add one by hand, or paste a PropertyGuru link to fill in what the listing shares.'}</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map((p, i) => {
          const c = costOf(p, st.settings, n), ns = nearestStations(p, st.stations, 1)[0], link = safeUrl(p.url)
          return (
            <div key={p.id} className={`card lift rise overflow-hidden !p-0 ${p.status === 'Rejected' ? 'opacity-60' : ''}`} style={{ animationDelay: `${Math.min(i, 9) * 50}ms` }}>
              <div className="relative h-28" style={p.photos[0] ? undefined : { background: `linear-gradient(135deg, hsl(${195 + (hue(p.area || p.name) % 50)} 85% 62%), hsl(${230 + (hue(p.area || p.name) % 50)} 65% 50%))` }}>
                {/* a real <img> (not a CSS background) so the browser can skip off-screen photos until you scroll to them */}
                {p.photos[0] ? <img src={p.photos[0]} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" /> : <div className="absolute inset-0 grid place-items-center text-4xl opacity-30">🏢</div>}
                <button className={`star absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-full bg-white/90 shadow ${p.favourite ? 'on' : ''}`} aria-label={p.favourite ? 'Remove star' : 'Star this listing'} onClick={() => upd(p.id, { favourite: !p.favourite })}>{p.favourite ? '★' : '☆'}</button>
                {p.demo && <span className="absolute left-3 top-3"><Badge tone="amber">Sample</Badge></span>}
              </div>
              <div className="space-y-1 p-4">
                <div className="flex items-baseline justify-between gap-2"><b className="leading-tight">{p.name}</b><span className="shrink-0 text-sm text-ink/60">{rm0(p.rent)}/mo</span></div>
                <div className="text-sm text-ink/50">{p.area || p.address || 'No area yet'} · {p.type} · {p.arrangement === 'room' ? 'private room' : `${p.bedrooms}BR/${p.bathrooms}BA`}</div>
                <div className="flex items-end justify-between pt-1"><div><div className="text-2xl font-semibold tabular-nums tracking-tight"><Count value={c.perTenant} format={rm0} /></div><div className="text-[11px] text-ink/45">per person · {p.arrangement === 'room' ? 'own room' : `${n} people`}</div></div>
                  {ns && <div className="flex items-center gap-1.5 text-xs text-ink/55"><Tags s={ns.s} />{metres(ns.d)}</div>}</div>
                {p.geo === 'auto' && <div className="text-xs text-amber-700">Location auto-found. Check it on the map.</div>}
                <div className="flex flex-wrap items-center gap-3 pt-2 text-xs">
                  <select className="inp !w-auto !rounded-full !py-1" value={p.status} onChange={(e) => { upd(p.id, { status: e.target.value as Property['status'] }); if (e.target.value === 'Selected') { const r = e.target.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top) } }}>{PROP_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                  <Check label="Contacted" checked={p.contacted} onChange={(b) => upd(p.id, { contacted: b })} />
                  <Check label="Viewed" checked={p.viewed} onChange={(b) => upd(p.id, { viewed: b })} />
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button className="btn" onClick={() => { setEdit(p); setMsg('') }}>Edit</button>
                  <button className="btn" onClick={() => report(p)}>Report</button>
                  {link ? <a className="btn" href={link} target="_blank" rel="noreferrer">Open listing ↗</a> : <span className="self-center text-xs text-amber-700">no listing link</span>}
                  {sync !== 'local' && (shared[p.id] ? <><button className="btn" onClick={() => copy(shared[p.id], 'Link copied.')}>Copy share link</button><button className="btn" onClick={() => unshare(p)}>Stop sharing</button></> : <button className="btn" onClick={() => share(p)}>Share</button>)}
                  <button className="btn btn-danger ml-auto" onClick={() => remove(p)}>Delete</button>
                </div>
              </div>
            </div>)
        })}
      </div>
      {edit && (
        <Modal sticky title={edit.demo ? 'Sample property' : st.properties.some((x) => x.id === edit.id) ? 'Edit property' : 'Add property'} onClose={() => setEdit(null)}
          footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
          <div className="grid gap-3 sm:grid-cols-3">
            <LinkPrefill edit={edit} setEdit={setEdit} defaults={st.properties.some((x) => x.id === edit.id) ? null : blank()} />
            <Section>Where</Section>
            <Field label="Name" className="sm:col-span-2"><input className="inp" autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Area (auto from location)"><input className="inp" value={edit.area} onChange={(e) => setEdit({ ...edit, area: e.target.value, areaAuto: false })} /></Field>
            <Field label="Full address" className="sm:col-span-3"><input className="inp" autoComplete="off" value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
            <CoordPaste className="sm:col-span-3" onSet={(lat, lng) => setEdit({ ...edit, lat, lng, geo: 'manual' })} />
            <Field label="Latitude"><Num step={0.00001} value={edit.lat} onChange={(n) => setEdit({ ...edit, lat: n })} /></Field>
            <Field label="Longitude"><Num step={0.00001} value={edit.lng} onChange={(n) => setEdit({ ...edit, lng: n })} /></Field>
            <div className="flex items-end"><button className="btn w-full justify-center" disabled={busy || !edit.address} onClick={() => run(async () => { const r = await geocode(edit.address); if (!r) setMsg('No match found. Enter coordinates manually.'); else { setEdit({ ...edit, lat: r.lat, lng: r.lng, geo: 'auto' }); setMsg('Found: ' + r.label + ' (verify)') } })}>{busy ? '…' : 'Find coordinates'}</button></div>
            <div className="text-xs text-ink/55 sm:col-span-3">{err || msg}{edit.lat != null && near.length > 0 && ' Nearest: ' + near.map((x) => `${x.s.name} ${metres(x.d)}`).join(' · ')}</div>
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
            <Field label="Type"><input className="inp" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value })} /></Field>
            <Field label="Bedrooms"><Num value={edit.bedrooms} onChange={(n) => setEdit({ ...edit, bedrooms: n ?? 0 })} /></Field>
            <Field label="Bathrooms"><Num value={edit.bathrooms} onChange={(n) => setEdit({ ...edit, bathrooms: n ?? 0 })} /></Field>
            <Field label="Furnishing"><select className="inp" value={edit.furnishing} onChange={(e) => setEdit({ ...edit, furnishing: e.target.value as Furnishing })}><option>Fully furnished</option><option>Partially furnished</option><option>Unfurnished</option></select></Field>
            <Field label="Facilities (comma separated)" className="sm:col-span-2"><input className="inp" value={edit.facilities.join(', ')} onChange={(e) => setEdit({ ...edit, facilities: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
            <Section>Listing</Section>
            <Field label="Platform"><input className="inp" placeholder="PropertyGuru, Mudah…" value={edit.platform} onChange={(e) => setEdit({ ...edit, platform: e.target.value })} /></Field>
            <Field label="Status"><select className="inp" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as Property['status'] })}>{PROP_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Private notes" className="sm:col-span-3"><textarea className="inp" rows={3} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            <div className="sm:col-span-3"><span className="lbl">Photos (resized and saved with the listing) or paste an image link</span>
              <div className="flex flex-wrap gap-2">{edit.photos.map((ph, i) => <div key={i} className="pop relative"><img src={ph} alt={`Photo ${i + 1}`} loading="lazy" decoding="async" className="h-20 rounded-xl" /><button className="tap absolute -right-1 -top-1 grid place-items-center rounded-full bg-white/95 px-2 text-xs shadow" aria-label={`Remove photo ${i + 1}`} onClick={() => setEdit({ ...edit, photos: edit.photos.filter((_, j) => j !== i) })}>✕</button></div>)}</div>
              {/* A styled label instead of the bare file input: a proper tap target, and on phones it offers camera or gallery. */}
              <label className={`btn mt-2 ${photoBusy ? 'pointer-events-none opacity-60' : ''}`}>{photoBusy ? 'Resizing…' : '📷 Add photos'}
                <input type="file" accept="image/*" multiple className="sr-only" onChange={async (e) => {
                  const files = [...(e.target.files ?? [])]; e.target.value = ''
                  if (!files.length) return
                  setPhotoBusy(true)
                  // One at a time: decoding several 12-megapixel phone photos at once can run a low-end phone out of memory.
                  const ph: string[] = []
                  for (const f of files) { try { ph.push(await shrink(f)) } catch { toast(`${f.name} is not an image this browser can read.`, { tone: 'warn' }) } }
                  setPhotoBusy(false); setEdit((cur) => (cur ? { ...cur, photos: [...cur.photos, ...ph] } : cur))
                }} /></label>
              <input className="inp mt-2" type="url" inputMode="url" enterKeyHint="done" autoCapitalize="off" autoCorrect="off" placeholder="https://… image link, press Enter" onKeyDown={(e) => { if (e.key === 'Enter' && safeUrl(e.currentTarget.value)) { setEdit({ ...edit, photos: [...edit.photos, e.currentTarget.value] }); e.currentTarget.value = '' } }} /></div>
          </div>
        </Modal>)}
    </div>
  )
}
