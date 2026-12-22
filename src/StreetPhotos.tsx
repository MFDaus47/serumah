import { useEffect, useRef, useState } from 'react'
import { api, TrafficOff } from './lib/api'
import { type StreetPhoto } from './lib/streetphotos'

/** "Find street photos" in the listing form (a button, then a row of photos that fills the line below it; put it inside a wrapping flex row): pictures other people took near this spot, ones facing it first. Tap one to save it with the listing.
 *  Needs a free Mapillary token on the server; without one it says so. Start over by changing the pin: the form re-mounts this with a new spot. */
export function StreetPhotos({ lat, lng, onAdd }: { lat: number; lng: number; onAdd: (picture: Blob, photo: StreetPhoto) => Promise<void> }) {
  const [list, setList] = useState<StreetPhoto[] | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState('')
  const [adding, setAdding] = useState(''), [added, setAdded] = useState<string[]>([])
  const shown = useRef<HTMLDivElement>(null)
  useEffect(() => { shown.current?.scrollIntoView({ block: 'nearest' }) }, [list]) // the form is tall: bring the photos into view when they arrive
  const find = async () => {
    setBusy(true); setMsg(''); setList(null)
    try { setList(await api.streetPhotos(lat, lng)) }
    catch (e) {
      setMsg(e instanceof TrafficOff && e.code === 'off' ? 'Street photos need a free Mapillary token on the server. The README shows how to add one.'
        : e instanceof TrafficOff ? e.message : 'Street photos could not be loaded. Try again in a moment.')
    }
    finally { setBusy(false) }
  }
  const add = async (p: StreetPhoto) => {
    if (adding || added.includes(p.id)) return
    setAdding(p.id); setMsg('')
    try { await onAdd(await api.streetPhoto(p.id), p); setAdded((a) => [...a, p.id]) }
    catch (e) { setMsg(e instanceof Error ? e.message : 'That photo could not be saved.') }
    finally { setAdding('') }
  }
  return (
    <>
      <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={find}>{busy ? 'Looking…' : '🏠 Find street photos'}</button>
      {msg && <p role="status" className="basis-full text-xs text-ink/65">{msg}</p>}
      {list && !list.length && <p role="status" className="basis-full text-xs text-ink/65">Mapillary has no photos within 150 m of this pin. Check that the pin is on the building; if it is, nobody has uploaded this street yet.</p>}
      {list && list.length > 0 && <div ref={shown} className="basis-full">
        <ul className="flex flex-wrap gap-2">{list.map((p) => (
          <li key={p.id}><button type="button" className="tap relative block overflow-hidden rounded-xl ring-1 ring-black/10 disabled:opacity-60" disabled={!!adding || added.includes(p.id)} onClick={() => add(p)}
            aria-label={`${added.includes(p.id) ? 'Added: ' : 'Add '}street photo taken ${p.m} m away${p.year ? ` in ${p.year}` : ''}`}>
            <img src={p.thumb} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-20 w-28 object-cover" />
            <span className="absolute inset-x-0 bottom-0 bg-black/55 px-1.5 py-0.5 text-[10px] text-white">{added.includes(p.id) ? 'Added ✓' : adding === p.id ? 'Saving…' : `${p.m} m${p.year ? ` · ${p.year}` : ''}${p.pano ? ' · 360°' : ''}`}</span>
          </button></li>))}</ul>
        <p className="mt-1.5 text-[11px] text-ink/55">Tap a photo to save it with this listing. Photos by <a className="underline" href="https://www.mapillary.com" target="_blank" rel="noreferrer">Mapillary</a> contributors, CC BY-SA 4.0; the credit is added to your notes.</p>
      </div>}
    </>)
}
