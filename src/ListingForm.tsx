import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { uid, useApp } from './store'
import type { Furnishing, Property } from './types'
import { Check, Field, Modal, Num } from './ui'
import { costOf, depositsOf, headcount, metres, nearestStations, rm0 } from './lib/calc'
import { api, Locked, type PreviewFields } from './lib/api'
import { reverseArea } from './lib/geo'
import { findHome } from './lib/places'
import { clipHtml, clipperCode, withPlace, type Clip } from './lib/clip'
import { cleanLink, linksOf, siteName, withLinks } from './lib/links'
import { readListing } from './lib/listingtext'
import { pastedImages } from './lib/paste'
import { isListingLink, listWords, mergePreview } from './lib/preview'
import { STAGE, TRACK, stage } from './lib/progress'
import { shrink } from './lib/shrink'
import { creditLine, withCredit, type StreetPhoto } from './lib/streetphotos'
import { PinBlock } from './map/PinPicker'
import { StreetPhotos } from './StreetPhotos'

const blank = (): Property => ({
  id: uid(), name: '', address: '', area: '', url: '', platform: '', rent: 0, type: 'Condominium', arrangement: 'whole', bedrooms: 3, bathrooms: 2,
  furnishing: 'Fully furnished', facilities: [], utilitiesIncluded: false, internetIncluded: false, depositSecurity: 0, depositAdvance: 0, depositUtility: 0,
  otherCharges: 0, minTenancy: 6, available: '', photos: [], notes: '', status: 'Considering', favourite: false, contacted: false, viewed: false, demo: false, updatedAt: '',
})

type Note = { tone: 'busy' | 'good' | 'warn'; text: string } | null
const TONE = { busy: 'text-ink/60', good: 'text-emerald-700', warn: 'text-amber-700' }
const touch = window.matchMedia('(pointer: coarse)').matches
const COPY_PAGE = `To fill in the rest, open the listing, ${touch ? 'hold a finger on some text, choose Select all, then Copy,' : 'select all (Ctrl+A), copy (Ctrl+C)'} and paste it here. The agent’s message works too.`
const DEPOSIT_KEYS = ['depositSecurity', 'depositAdvance', 'depositUtility', 'otherCharges'] as const // in the order depositsOf lists them

const Fold = ({ title, sub, open, onToggle, children }: { title: string; sub?: ReactNode; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) => (
  <details className="fold sm:col-span-3" open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
    <summary><b>{title}</b>{sub && <span>{sub}</span>}</summary>
    {open && <div className="grid gap-3 px-3 pb-3 pt-1 sm:grid-cols-3">{children}</div>}
  </details>
)

/** Whether a photo from another site can be shown here. */
const loads = (src: string) => new Promise<boolean>((done) => { const i = new Image(); i.referrerPolicy = 'no-referrer'; i.onload = () => done(true); i.onerror = () => done(false); setTimeout(() => done(false), 5000); i.src = src })

/** How to save a listing without copying anything: a bookmark on a computer, the Share menu on Android. */
function OneTap() {
  const { toast } = useApp(), [code] = useState(() => clipperCode(location.origin)), ios = /iPhone|iPad/.test(navigator.userAgent)
  // React refuses script addresses, and this one is only ever dragged or copied, so it is set by hand and a click on it does nothing here.
  const link = (el: HTMLAnchorElement | null) => el?.setAttribute('href', code)
  return (
    <details className="fold mt-3"><summary>Save listings in one tap</summary>
      {touch ? ios ? <p>iPhones don’t let web apps join the Share menu, so copy the listing’s page or the agent’s message and paste it above.</p>
        : <p>Add Serumah to your home screen from the browser’s menu. Then, in PropertyGuru, Mudah or any browser, press Share and choose Serumah.</p>
        : <>
          <p>Drag this button to your bookmarks bar. On any listing page, press it: Serumah reads the page, saves the place and says how good it is.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2"><a ref={link} className="btn btn-primary" onClick={(e) => { e.preventDefault(); toast('Drag it to the bookmarks bar instead. Press Ctrl+Shift+B if you don’t see the bar.') }}>Save to Serumah</a>
            <button type="button" className="btn btn-quiet" onClick={() => navigator.clipboard.writeText(code).then(() => toast('Copied. Make a new bookmark and paste this as its address.'), () => toast('Could not copy it.', { tone: 'warn' }))}>Copy it instead</button></div></>}
    </details>)
}

/** Add or edit a listing. Paste something at the top and it fills itself in; what is typed always wins over what is read. */
export function ListingForm({ listing, clip, onClose, onSaved }: { listing?: Property; clip?: Clip; onClose: () => void; onSaved: (id: string) => void }) {
  const { st, set, toast } = useApp()
  const [start] = useState(() => listing ?? blank()), [edit, setEdit] = useState(start)
  const latest = useRef(edit) // the form as it is NOW, for work that finishes after more typing
  useLayoutEffect(() => { latest.current = edit })
  const put = (p: Partial<Property>) => setEdit((cur) => ({ ...cur, ...p }))
  const [text, setText] = useState(''), [note, setNote] = useState<Note>(null), [where, setWhere] = useState<Note>(null)
  const [linkText, setLinkText] = useState(''), [photoBusy, setPhotoBusy] = useState(false), [lost, setLost] = useState(0)
  const [open, setOpen] = useState({ map: false, moveIn: false, more: false })
  const fold = (k: keyof typeof open) => ({ open: open[k], onToggle: (v: boolean) => setOpen((o) => (o[k] === v ? o : { ...o, [k]: v })) })
  const box = useRef<HTMLTextAreaElement>(null), ctl = useRef(new AbortController())
  useEffect(() => { const c = (ctl.current = new AbortController()); return () => c.abort() }, []) // closing the form drops work in progress

  /** Find the pin from the address or the name. `again`: the button was pressed, so it may move a pin that is already there. */
  const locate = async (again: boolean) => {
    const { name, address, lat: had } = latest.current, stop = ctl.current.signal
    if (!(address || name) || (had != null && !again)) return
    setWhere({ tone: 'busy', text: 'Finding it on the map…' })
    try {
      const hit = await findHome(name, address)
      if (stop.aborted || latest.current.lat !== had) return setWhere(null) // the pin was placed by hand meanwhile
      if (!hit) { setWhere({ tone: 'warn', text: 'Couldn’t find it. Tap the map where it is.' }); return setOpen((o) => ({ ...o, map: true })) }
      latest.current = { ...latest.current, lat: hit.lat, lng: hit.lng, geo: 'auto' }; setEdit(latest.current) // at once: a one-tap save reads it before the next drawing
      setWhere({ tone: 'good', text: `Found: ${hit.label}. Check the pin if you are not sure.` })
    } catch { if (!stop.aborted) setWhere({ tone: 'warn', text: 'The address search did not answer. Try again, or tap the map where it is.' }) }
  }

  const merge = (f: PreviewFields) => {
    const r = mergePreview(latest.current, f, listing ? null : start)
    latest.current = r.next; setEdit(r.next)
    return r.filled
  }
  const missing = () => { const p = latest.current; return [!p.name && 'name', !p.rent && 'rent', p.lat == null && !p.address && 'address'].filter((x): x is string => !!x) }
  const report = (filled: string[], extra = '') => {
    const need = missing()
    setNote({ tone: need.length ? 'warn' : 'good', text: `${filled.length ? `Filled in ${listWords(filled)}. Check them below.` : 'Nothing new in there: it is all filled in already.'}${need.length ? ` Still missing: ${listWords(need)}.` : ''}${extra}` })
  }
  /** Fill the form from pasted text (and its HTML, which carries a copied page's photos). */
  const read = async (plain: string, html = '', handed?: Clip) => {
    const found = readListing(plain, html), f = handed ? withPlace(found, handed) : found, from = handed?.url ?? '', page = cleanLink(from)
    if (page) { f.links = [...new Set([page, ...(f.links ?? [])])]; const site = siteName(page); if (!site.includes('.')) f.platform = site }
    if (!Object.keys(f).length) { setText(plain); return setNote({ tone: 'warn', text: 'Couldn’t find listing details in that. Try the whole page, or the agent’s message.' }) }
    setText('')
    const twin = f.links && st.properties.find((x) => x.id !== start.id && linksOf(x).map(cleanLink).some((l) => f.links!.includes(l)))
    if (twin) toast(`You already saved this link as ${twin.name}.`, { tone: 'warn' })
    const filled = merge(f), only = Object.keys(f).every((k) => k === 'links' || k === 'platform') // just a link
    if (!only) { report(filled); return locate(false) }
    if (!missing().length) return setNote({ tone: 'good', text: filled.length ? 'Link added.' : 'That link is already here.' })
    const link = f.links!.find(isListingLink)
    if (!link) return setNote({ tone: 'warn', text: `Link saved. ${COPY_PAGE}` })
    // PropertyGuru: ask for the page once, honestly. It usually says no; then the link is kept and copying the page is the way.
    setNote({ tone: 'busy', text: 'Link saved. Reading the listing…' })
    const stop = ctl.current.signal
    try {
      const r = await api.preview(link, stop)
      if (stop.aborted) return
      const more = 'fields' in r ? merge(r.fields) : []
      if (more.length) { report(more, 'note' in r && r.note ? ' ' + r.note : ''); return locate(false) }
      setNote({ tone: 'warn', text: `Link saved. ${'message' in r ? r.message : r.outcome === 'blocked' ? 'PropertyGuru doesn’t let Serumah read its pages.' : 'The page couldn’t be read.'} ${COPY_PAGE}` })
    } catch (e) { if (!stop.aborted) setNote({ tone: 'warn', text: `Link saved. ${e instanceof Locked ? e.message : 'The page couldn’t be read.'} ${COPY_PAGE}` }) }
  }

  // Handed over by the bookmark or the Share menu: read it like a paste. From this browser's own bookmark it also saves itself, once it
  // knows the name, the rent and the place; anything missing leaves the form open to finish by hand.
  useEffect(() => {
    if (!clip) return
    let live = true
    void (async () => {
      await read(clip.text, clipHtml(clip), clip)
      if (!clip.auto || missing().length || latest.current.lat == null) return
      const ok = await Promise.all(latest.current.photos.map(loads)) // the form drops photos its site will not lend; this closes too soon for that
      if (live) keep({ ...latest.current, photos: latest.current.photos.filter((_, i) => ok[i]) })
    })()
    return () => { live = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // One at a time: decoding several 12-megapixel phone photos at once can run a low-end phone out of memory.
  const addPhotos = async (files: File[]) => {
    setPhotoBusy(true)
    const ph: string[] = []
    for (const f of files) { try { ph.push(await shrink(f)) } catch { toast(`${f.name} is not an image this browser can read.`, { tone: 'warn' }) } }
    setPhotoBusy(false); setEdit((cur) => ({ ...cur, photos: [...cur.photos, ...ph] }))
    if (ph.length) toast(ph.length === 1 ? 'Photo added.' : `${ph.length} photos added.`)
  }
  // Some sites refuse to show their photos anywhere else. A pasted one that cannot load is left out; one saved earlier stays (it may only be the connection).
  const dropPhoto = (ph: string) => { if (start.photos.includes(ph)) return; setEdit((cur) => ({ ...cur, photos: cur.photos.filter((o) => o !== ph) })); setLost((k) => k + 1) }
  // A street photo picked by hand: resized like any photo, with its credit added to the notes (the licence asks for one).
  const addStreetPhoto = async (picture: Blob, p: StreetPhoto) => {
    const photo = await shrink(picture)
    setEdit((cur) => ({ ...cur, photos: [...cur.photos, photo], notes: withCredit(cur.notes, creditLine(p.by, p.id)) }))
  }
  // Paste works anywhere in the open form: pictures become photos, and text is read unless it was meant for the field it went into.
  const onPaste = useRef<(e: ClipboardEvent) => void>(() => {})
  useLayoutEffect(() => {
    onPaste.current = (e) => {
      const field = (e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')
      const files = pastedImages(e.clipboardData, !!field)
      if (files.length) { e.preventDefault(); return void addPhotos(files) }
      const plain = e.clipboardData?.getData('text/plain') ?? ''
      if ((field && field !== box.current) || !plain.trim()) return
      e.preventDefault(); void read(plain, e.clipboardData!.getData('text/html'))
    }
  })
  useEffect(() => { const h = (e: ClipboardEvent) => onPaste.current(e); document.addEventListener('paste', h); return () => document.removeEventListener('paste', h) }, [])

  // Fill the area from the coordinates unless the user typed one themselves.
  const sg = edit.lat != null && edit.lng != null ? `${edit.lat.toFixed(5)},${edit.lng.toFixed(5)}` : ''
  const wantArea = (!edit.area || !!edit.areaAuto) && edit.areaSig !== sg
  useEffect(() => {
    if (!sg || !wantArea) return
    const [lat, lng] = sg.split(',').map(Number)
    const t = setTimeout(() => reverseArea(lat, lng).then((area) => area && setEdit((e) => (!e.area || e.areaAuto ? { ...e, area, areaAuto: true, areaSig: sg } : e))).catch(() => {}), 700)
    return () => clearTimeout(t)
  }, [sg, wantArea])

  const links = linksOf(edit)
  const addLink = () => {
    if (!linkText.trim()) return
    const l = cleanLink(linkText); if (!l) return toast('Links start with http:// or https://', { tone: 'warn' })
    setLinkText(''); put(withLinks(edit, [...new Set([...links, l])]))
  }
  const keep = (e: Property) => {
    const p = { ...withLinks(e, linksOf(e)), updatedAt: new Date().toISOString() }
    set((s) => ({ properties: listing ? s.properties.map((x) => (x.id === p.id ? p : x)) : [...s.properties, p] }))
    if (listing) { onClose(); toast('Saved') } else onSaved(p.id)
  }
  const save = () => {
    if (!edit.name.trim()) return toast('Give the place a name first.', { tone: 'warn' })
    if (linkText.trim()) return addLink() // typed but not a link: the message says why
    keep(edit)
  }

  const n = headcount(st.tenants, st.settings), cost = costOf(edit, st.settings, n), deposits = depositsOf(edit), near = nearestStations(edit, st.stations)
  const cover = (i: number) => put({ photos: [edit.photos[i], ...edit.photos.filter((_, j) => j !== i)] })
  const x = 'tap absolute right-0 top-0 grid h-7 w-7 place-items-center rounded-bl-xl bg-white/95 text-xs shadow'
  const tag = 'pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-0.5 text-[10px] text-white'
  return (
    <Modal sticky title={edit.demo ? 'Sample place' : listing ? 'Edit place' : 'Add a place'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <datalist id="prop-types">{['Condominium', 'Apartment', 'Serviced Residence', 'Flat', 'Terrace house', 'Semi-detached house', 'Bungalow', 'Studio'].map((t) => <option key={t} value={t} />)}</datalist>
        <datalist id="prop-platforms">{['PropertyGuru', 'iProperty', 'Mudah', 'Facebook', 'Carousell', 'Agent / owner'].map((t) => <option key={t} value={t} />)}</datalist>

        <div className="start sm:col-span-3">
          <label className="text-sm font-semibold" htmlFor="paste-box">{listing ? 'Paste more about this place' : 'Paste what you have'}</label>
          <textarea id="paste-box" ref={box} className="inp mt-2" rows={2} autoFocus={!listing} placeholder="A copied listing page, the agent’s message, a link or a picture" value={text} onChange={(e) => setText(e.target.value)} />
          {text.trim() && <button type="button" className="btn btn-primary mt-2" onClick={() => read(text)}>Fill in from this</button>}
          {/* aria-live so screen readers hear the result without moving focus */}
          <p className={`mt-1.5 text-xs ${note ? TONE[note.tone] : 'text-ink/55'}`} aria-live="polite">{note?.text ?? 'Serumah fills in what it can read. It never changes what you typed.'}</p>
          {!listing && !clip && <OneTap />}
        </div>

        <div className="sm:col-span-3">
          <span className="lbl">Photos{edit.photos.length > 1 && ' (tap one to make it the cover)'}</span>
          <div className="flex flex-wrap items-start gap-2">
            {edit.photos.map((ph, i) => <div key={ph.slice(-80) + i} className="pop relative h-24 w-32 overflow-hidden rounded-xl bg-black/5">
              <button type="button" className="block h-full w-full cursor-pointer" aria-label={i ? `Make photo ${i + 1} the cover` : 'Photo 1, the cover'} onClick={() => i && cover(i)}><img src={ph} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => dropPhoto(ph)} className="h-full w-full object-cover" /></button>
              {i === 0 && <span className={tag}>Cover</span>}
              <button type="button" className={x} aria-label={`Remove photo ${i + 1}`} onClick={() => put({ photos: edit.photos.filter((_, j) => j !== i) })}>✕</button></div>)}
            {edit.street && <div className="relative h-24 w-32 overflow-hidden rounded-xl bg-black/5"><img src={edit.street} alt="Street photo of the building" className="h-full w-full object-cover" />
              <span className={tag} title={edit.streetCredit}>Street, automatic</span>
              <button type="button" className={x} aria-label="Remove the street photo" onClick={() => put({ street: undefined, streetCredit: undefined })}>✕</button></div>}
            {/* A styled label instead of the bare file input: a proper tap target, and on phones it offers camera or gallery. */}
            <label className={`grid h-24 w-32 cursor-pointer place-items-center rounded-xl border-2 border-dashed border-black/15 text-sm font-medium text-ink/65 hover:bg-black/5 has-focus-visible:border-signal ${photoBusy ? 'pointer-events-none opacity-60' : ''}`}>{photoBusy ? 'Resizing…' : '+ Add photos'}
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void addPhotos(files) }} /></label>
          </div>
          {lost > 0 && <p className="mt-2 text-xs text-amber-700" role="status">{lost === 1 ? '1 photo' : `${lost} photos`} from that page can’t be shown outside its site, so {lost === 1 ? 'it was' : 'they were'} left out. On the site, right-click a photo, choose Copy image, and paste it here.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {edit.lat != null && edit.lng != null && <StreetPhotos key={`${edit.lat},${edit.lng}`} lat={edit.lat} lng={edit.lng} onAdd={addStreetPhoto} />}
            {!edit.photos.length && !edit.street && edit.streetSig !== sg && <span className="text-xs text-ink/55">No photos? After you save, Serumah looks for a street photo of the building.</span>}
          </div>
        </div>

        <Field label="Name" className="sm:col-span-2"><input className="inp" value={edit.name} onChange={(e) => put({ name: e.target.value })} /></Field>
        <Field label="Monthly rent (RM)"><Num value={edit.rent || undefined} onChange={(v) => put({ rent: v ?? 0 })} /></Field>

        <Field label="Address" className="sm:col-span-2"><input className="inp" autoComplete="off" value={edit.address} onChange={(e) => put({ address: e.target.value })} /></Field>
        <div className="flex items-end"><button type="button" className="btn w-full justify-center" disabled={where?.tone === 'busy' || !(edit.address || edit.name)} onClick={() => locate(true)}>{where?.tone === 'busy' ? 'Looking…' : 'Find on map'}</button></div>
        <p className="text-xs text-ink/55 sm:col-span-3" aria-live="polite">{where && <span className={TONE[where.tone]}>{where.text} </span>}{edit.lat != null && near.length > 0 && 'Nearest stations: ' + near.map((s) => `${s.s.name} ${metres(s.d)}`).join(', ')}</p>
        <Fold title="Map" sub={edit.lat != null ? 'Pin placed' : 'No pin yet'} {...fold('map')}>
          <PinBlock className="sm:col-span-3" lat={edit.lat} lng={edit.lng} set={(p) => { put(p); setWhere(null) }} />
        </Fold>

        <Fold title="Move-in cost" sub={cost.moveInPerTenant > 0 ? `${cost.moveInEstimated ? 'about ' : ''}${rm0(cost.moveInPerTenant)} each${cost.moveInEstimated ? ', estimated from the rent' : ''}` : edit.rent || edit.depositsExact ? 'nothing up front' : 'shows once there is a rent'} {...fold('moveIn')}>
          {deposits.map((d, i) => <Field key={d.label} label={d.label}><Num placeholder={d.estimated ? `Est. ${Math.round(d.amount)}` : '0'} value={edit[DEPOSIT_KEYS[i]] || undefined} onChange={(v) => put({ [DEPOSIT_KEYS[i]]: v ?? 0 })} /></Field>)}
          <div className="flex items-end sm:col-span-2"><Check label="Blank ones really are RM0" checked={!!edit.depositsExact} onChange={(b) => put({ depositsExact: b })} /></div>
          <p className="text-xs text-ink/55 sm:col-span-3">Blank boxes use the usual 2 months’ deposit, 1 month in advance and half a month for utilities. It is a custom, not a rule, so ask the agent.</p>
        </Fold>

        <div className="sm:col-span-3">
          <label className="lbl" htmlFor="listing-link">Links</label>
          <div className="flex flex-wrap items-center gap-2">
            {links.map((l) => <span key={l} className="chip !cursor-default !pr-1"><a className="underline-offset-2 hover:underline" href={l} target="_blank" rel="noreferrer">{siteName(l)} ↗</a>
              <button type="button" className="tap grid h-6 w-6 cursor-pointer place-items-center rounded-full hover:bg-black/10" aria-label={`Remove the ${siteName(l)} link`} onClick={() => put(withLinks(edit, links.filter((o) => o !== l)))}>✕</button></span>)}
            <input id="listing-link" className="inp min-w-48 flex-1" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" enterKeyHint="done" placeholder={links.length ? 'Same place on another site? Add its link' : 'https://…'} value={linkText} onChange={(e) => setLinkText(e.target.value)} onBlur={addLink} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink() } }} />
          </div>
        </div>

        <Fold title="More details" sub={[edit.arrangement === 'room' ? 'private room' : `whole unit, ${edit.bedrooms} bed, ${edit.bathrooms} bath`, edit.furnishing.toLowerCase()].join(', ')} {...fold('more')}>
          <Field label="Arrangement" className="sm:col-span-2"><select className="inp" value={edit.arrangement} onChange={(e) => put({ arrangement: e.target.value as Property['arrangement'] })}><option value="whole">Whole unit (rent is split equally)</option><option value="room">Private room (rent is per person)</option></select></Field>
          <Field label="Area (from the pin)"><input className="inp" value={edit.area} onChange={(e) => put({ area: e.target.value, areaAuto: false })} /></Field>
          <Field label="Bedrooms"><Num value={edit.bedrooms} onChange={(v) => put({ bedrooms: v ?? 0 })} /></Field>
          <Field label="Bathrooms"><Num value={edit.bathrooms} onChange={(v) => put({ bathrooms: v ?? 0 })} /></Field>
          <Field label="Furnishing"><select className="inp" value={edit.furnishing} onChange={(e) => put({ furnishing: e.target.value as Furnishing })}><option>Fully furnished</option><option>Partially furnished</option><option>Unfurnished</option></select></Field>
          <div className="space-y-1"><Check label="Utilities included in rent" checked={edit.utilitiesIncluded} onChange={(b) => put({ utilitiesIncluded: b })} />
            {!edit.utilitiesIncluded && <Num placeholder={`Est. ${st.settings.utilities}`} value={edit.utilities} onChange={(v) => put({ utilities: v })} />}</div>
          <div className="space-y-1"><Check label="Internet included in rent" checked={edit.internetIncluded} onChange={(b) => put({ internetIncluded: b })} />
            {!edit.internetIncluded && <Num placeholder={`Est. ${st.settings.internet}`} value={edit.internet} onChange={(v) => put({ internet: v })} />}</div>
          <Field label="Type"><input className="inp" list="prop-types" placeholder="Condominium, Apartment…" value={edit.type} onChange={(e) => put({ type: e.target.value })} /></Field>
          <Field label="Minimum stay (months)"><Num value={edit.minTenancy} onChange={(v) => put({ minTenancy: v ?? 0 })} /></Field>
          <Field label="Available from"><input className="inp" type="date" value={edit.available} onChange={(e) => put({ available: e.target.value })} /></Field>
          <Field label="Platform"><input className="inp" list="prop-platforms" placeholder="PropertyGuru, Mudah…" value={edit.platform} onChange={(e) => put({ platform: e.target.value })} /></Field>
          <Field label="Facilities (comma separated)" className="sm:col-span-2"><input className="inp" value={edit.facilities.join(', ')} onChange={(e) => put({ facilities: e.target.value.split(',').map((f) => f.trim()).filter(Boolean) })} /></Field>
          <Field label="Status"><select className="inp" value={edit.status} onChange={(e) => put(stage(e.target.value as Property['status']))}>{[...TRACK, 'Rejected' as const].map((s) => <option key={s} value={s}>{STAGE[s]}</option>)}</select></Field>
          <Field label="Private notes" className="sm:col-span-3"><textarea className="inp" rows={3} value={edit.notes} onChange={(e) => put({ notes: e.target.value })} /></Field>
        </Fold>
      </div>
    </Modal>)
}
