import { lazy, Suspense, useCallback, useMemo, useState, type ReactNode } from 'react'
import { useApp } from './store'
import { Modal } from './ui'
import { BeatenLine, TripRows } from './Trips'
import { rm0 } from './lib/calc'
import type { Clip } from './lib/clip'
import { nth, ranked, useHomes } from './lib/homes'
import { cleanLink, linksOf } from './lib/links'
import { OpenCtx, mapLink } from './lib/open'
import { photosOf } from './lib/streetphotos'
import type { Property } from './types'

const ListingForm = lazy(() => import('./ListingForm').then((m) => ({ default: m.ListingForm }))) // brings the small map with it, so only when it opens

type Open = { k: 'form'; key: number; listing?: Property; clip?: Clip } | { k: 'saved'; id: string; already?: boolean } | null

/** The listing form and the answer shown after saving, over whatever page is open. `clip` is a listing handed over by the bookmark or the phone's share menu. */
export function Adder({ clip, children }: { clip: Clip | null; children: ReactNode }) {
  const { st } = useApp()
  const [open, setOpen] = useState<Open>(() => {
    if (!clip) return null
    const link = cleanLink(clip.url), had = link && st.properties.find((p) => linksOf(p).map(cleanLink).includes(link))
    return had ? { k: 'saved', id: had.id, already: true } : { k: 'form', key: 0, clip }
  })
  const close = useCallback(() => setOpen(null), []), add = useCallback(() => setOpen({ k: 'form', key: Date.now() }), [])
  const show = useCallback((id: string) => { setOpen(null); location.hash = mapLink(id) }, [])
  const api = useMemo(() => ({ add, show, edit: (listing: Property) => setOpen({ k: 'form', key: Date.now(), listing }) }), [add, show])
  return (
    <OpenCtx.Provider value={api}>{children}
      {open?.k === 'form' && <Suspense fallback={null}><ListingForm key={open.key} listing={open.listing} clip={open.clip} onClose={close} onSaved={(id) => setOpen({ k: 'saved', id })} /></Suspense>}
      {open?.k === 'saved' && <Saved key={open.id} id={open.id} already={open.already} onClose={close} onAdd={add} onShow={show} onEdit={api.edit} />}
    </OpenCtx.Provider>)
}

/** Right after saving: is this a good home for everybody? The trips fill in as they are looked up. */
function Saved({ id, already, onClose, onAdd, onShow, onEdit }: { id: string; already?: boolean; onClose: () => void; onAdd: () => void; onShow: (id: string) => void; onEdit: (p: Property) => void }) {
  const { st, set, toast } = useApp(), homes = useHomes('own'), p = st.properties.find((x) => x.id === id), home = homes.get(id)
  if (!p || !home) return null
  const { fit, trips, per, beaten } = home, wait = trips.some((t) => t.min == null && !t.none), known = fit.tone !== 'none', photo = photosOf(p)[0]
  const open = st.properties.filter((x) => x.status !== 'Rejected'), judged = ranked(st, homes)
  const rank = known && judged.length > 1 ? judged.findIndex((x) => x.id === id) + 1 : 0
  const beats = open.filter((x) => homes.get(x.id)!.beaten?.id === id).length
  const undo = () => { set((s) => ({ properties: s.properties.filter((x) => x.id !== id) })); onClose(); toast(`${p.name} is not saved.`, { undo: true }) }
  return (
    <Modal title={already ? 'Already saved' : 'Saved'} onClose={onClose}
      footer={<><button className="btn" onClick={onAdd}>Add another</button>{p.lat != null && <button className="btn" onClick={() => onShow(id)}>See on map</button>}<button className="btn btn-primary" onClick={onClose}>Done</button></>}>
      <div className="flex items-center gap-3">
        {photo && <img src={photo} alt="" referrerPolicy="no-referrer" className="h-14 w-[4.5rem] shrink-0 rounded-xl object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
        <div className="min-w-0"><b className="block leading-tight">{p.name}</b><span className="text-sm text-ink/60">{[p.area || p.address, `${rm0(p.rent)} a month`].filter(Boolean).join(', ')}</span></div>
      </div>
      <div className="answer" data-tone={wait && fit.tone !== 'bad' ? 'none' : fit.tone} aria-live="polite">
        <strong>{p.lat == null ? 'Where is it?' : wait && fit.tone !== 'bad' ? 'Working out everyone’s trip…' : fit.label}</strong>
        <span>{p.lat == null ? 'Without a pin there are no trips to judge. Press Edit and put it on the map.' : [`${rm0(per)} each a month`, ...(wait ? [] : fit.reasons.filter((r) => !/of allowance/.test(r)).slice(0, 2))].join('. ') + '.'}</span>
      </div>
      {trips.length > 0 && <TripRows trips={trips} />}
      {(rank > 0 || beats > 0) && !wait && <p className="mt-3 text-sm text-ink/70">{rank > 0 && <>It ranks <b className="text-ink">{nth(rank)} of {judged.length}</b> homes you have saved.</>}{beats > 0 && ` It beats ${beats === 1 ? 'one other' : `${beats} others`} all round.`}</p>}
      {beaten && !wait && <div className="mt-3"><BeatenLine b={beaten} action="Show it" onOpen={() => onShow(beaten.id)} /></div>}
      <div className="mt-3 flex gap-2"><button className="btn btn-quiet" onClick={() => onEdit(p)}>Edit</button>{!already && <button className="btn btn-quiet" onClick={undo}>Don’t keep it</button>}</div>
    </Modal>)
}
