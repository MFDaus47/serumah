import { useState } from 'react'
import { searchPlaces, shortLabel, type Place } from '../lib/places'

/** "Search an area" on the Map: type a place, press Enter, pick one of up to five matches. Not as you type: the free
 *  OpenStreetMap search does not allow that. One match opens straight away. */
export function SearchBox({ onPick, className = '' }: { onPick: (p: Place) => void; className?: string }) {
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [matches, setMatches] = useState<Place[] | null>(null), [msg, setMsg] = useState('')
  const go = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!q.trim() || busy) return
    setBusy(true); setMsg(''); setMatches(null)
    try {
      const r = await searchPlaces(q)
      if (!r.length) setMsg('No match. Try only the building or area name, or a road nearby.')
      else if (r.length === 1) onPick(r[0])
      else setMatches(r)
    } catch { setMsg('The place search did not answer. Try again in a moment.') }
    finally { setBusy(false) }
  }
  return (
    <form role="search" onSubmit={go} className={`relative ${className}`} onKeyDown={(e) => { if (e.key === 'Escape') { setMatches(null); setMsg('') } }}>
      <div className="flex items-center gap-1.5 rounded-full bg-white py-1 pl-3 pr-1 shadow-sm ring-1 ring-black/10">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="shrink-0 text-ink/45"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
        <input type="search" enterKeyHint="search" autoComplete="off" className="min-w-0 flex-1 bg-transparent py-0.5 text-sm outline-none" placeholder="Search an area" aria-label="Search an area" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className="btn py-0.5" disabled={busy || !q.trim()}>{busy ? '…' : 'Go'}</button>
      </div>
      {(matches || msg) && <div className="absolute left-0 right-0 top-full z-[1100] mt-1.5 rounded-2xl bg-white p-1 text-sm shadow-lg ring-1 ring-black/10" role={msg ? 'status' : undefined}>
        {msg ? <p className="px-3 py-2 text-ink/70">{msg}</p>
          : <ul>{matches!.map((m, i) => <li key={i}><button type="button" className="block w-full rounded-xl px-3 py-2 text-left hover:bg-black/5" onClick={() => { setMatches(null); onPick(m) }}>
            <span className="font-medium">{shortLabel(m.label)}</span><span className="block truncate text-xs text-ink/55">{m.label}{m.from === 'tomtom' ? ' · found by TomTom' : ''}</span></button></li>)}</ul>}
      </div>}
    </form>)
}
