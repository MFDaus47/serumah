import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { Property } from './types'
import { api, Locked, NoServer } from './lib/api'
import { isListingLink, listWords, mergePreview } from './lib/preview'

type Status = { tone: 'busy' | 'good' | 'warn' | 'bad'; text: string } | null
const TONE = { busy: 'text-ink/60', good: 'text-emerald-700', warn: 'text-amber-700', bad: 'text-rose-700' }

/**
 * The listing link field, with a "Fill from link" button for PropertyGuru links.
 * Every outcome keeps the link and leaves the whole form editable; the message says what happened in plain words.
 */
export function LinkPrefill({ edit, setEdit, defaults }: { edit: Property; setEdit: Dispatch<SetStateAction<Property | null>>; defaults: Property | null }) {
  const [status, setStatus] = useState<Status>(null)
  const ctl = useRef<AbortController | null>(null)
  const latest = useRef(edit) // the form as it is NOW, not as it was when the click started
  useLayoutEffect(() => { latest.current = edit })
  useEffect(() => () => ctl.current?.abort(), []) // closing the form cancels a read in progress
  const busy = status?.tone === 'busy', canRead = isListingLink(edit.url)

  async function fill() {
    ctl.current?.abort(); const c = (ctl.current = new AbortController())
    const id = edit.id
    setStatus({ tone: 'busy', text: 'Reading the listing…' })
    try {
      const r = await api.preview(edit.url.trim(), c.signal)
      if (c.signal.aborted) return
      if (!('fields' in r)) return setStatus({ tone: 'warn', text: r.message }) // our server said no (not a listing link, or too many tries)
      // Merge into the latest form (the person may have typed while we waited), and only if it is still the same listing.
      if (latest.current.id !== id) return
      const { next, filled } = mergePreview(latest.current, r.fields, defaults)
      setEdit((cur) => (cur && cur.id === id ? next : cur))
      const keep = 'The link is saved. Fill the rest by hand.'
      if (r.outcome === 'blocked') setStatus({ tone: 'warn', text: `PropertyGuru didn't let Serumah read this page right now. ${keep}` })
      else if (r.outcome === 'failed') setStatus({ tone: 'bad', text: `Couldn't read the listing: ${r.reason}. ${keep}` })
      else if (r.outcome === 'empty') setStatus({ tone: 'warn', text: `PropertyGuru didn't share any details for this link. ${keep}` })
      else if (!filled.length) setStatus({ tone: 'good', text: 'Read the listing. Everything it had is already filled in.' })
      else setStatus({ tone: r.outcome === 'ok' ? 'good' : 'warn', text: `Filled ${listWords(filled)}${r.outcome === 'partial' ? ' (the page did not have the rest)' : ''}. Check them before saving.${'note' in r && r.note ? ' ' + r.note : ''}` })
    } catch (e) {
      if (c.signal.aborted) return
      setStatus({ tone: 'bad', text: e instanceof NoServer ? 'Reading links needs the Serumah server. Fill the form by hand.' : e instanceof Locked ? e.message : "Couldn't reach the Serumah server. Try again, or fill the form by hand." })
    }
  }

  return (
    <div className="sm:col-span-3">
      <label className="lbl" htmlFor="listing-link">Listing link</label>
      <div className="flex gap-2">
        <input id="listing-link" className="inp min-w-0 flex-1" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" placeholder="https://www.propertyguru.com.my/property-listing/…"
          value={edit.url} onChange={(e) => { setEdit({ ...edit, url: e.target.value }); if (!busy) setStatus(null) }}
          onKeyDown={(e) => { if (e.key === 'Enter' && canRead && !busy) { e.preventDefault(); fill() } }} />
        <button type="button" className="btn shrink-0" disabled={!canRead || busy} aria-busy={busy} onClick={fill}>{busy ? 'Reading…' : 'Fill from link'}</button>
      </div>
      {/* aria-live so screen readers hear the result without moving focus */}
      <p className={`mt-1 min-h-[1rem] text-xs ${status ? TONE[status.tone] : 'text-ink/45'}`} aria-live="polite">
        {status?.text ?? (edit.url && !canRead ? 'Only PropertyGuru listing links can be read. Other links are still saved.' : 'Paste a PropertyGuru link to fill in what the listing shares. You can change everything.')}
      </p>
    </div>
  )
}
