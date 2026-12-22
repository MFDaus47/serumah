import { useState } from 'react'
import { creditParts } from '../lib/streetphotos'

// no-referrer: some photo hosts refuse a picture when the request says which page is asking for it (the share page does the same)

/** A small photo on a list card. One that cannot load is simply left out. Give it key={src} so a new photo gets a fresh try. */
export function Thumb({ src, size = 'h-12 w-12' }: { src?: string; size?: string }) {
  const [bad, setBad] = useState(false)
  if (!src || bad) return null
  return <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad(true)} className={`${size} shrink-0 rounded-xl object-cover`} />
}

const arrow = 'absolute top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-xl leading-none shadow transition hover:bg-white active:scale-95'

/** `credit` belongs to the last photo, the street photo that was picked by itself; its licence asks for it wherever the photo shows.
 *  The listing's photos, one at a time. Buttons rather than a swipe strip: on a phone the bottom sheet owns sideways swipes (next listing). */
export function Gallery({ photos, name, credit }: { photos: string[]; name: string; credit?: string }) {
  const [i, setI] = useState(0), [bad, setBad] = useState<string[]>([])
  const k = Math.min(i, photos.length - 1), src = photos[k], n = photos.length
  return (
    <div role="group" aria-roledescription="carousel" aria-label={`Photos of ${name || 'this listing'}`} className="relative h-36 bg-black/5 sm:h-52">
      {bad.includes(src)
        ? <div className="grid h-full place-items-center px-8 text-center text-sm text-ink/55">This photo could not be loaded. The site that hosts it may not allow it to be shown here.</div>
        : <img key={src} src={src} alt={`Photo ${k + 1} of ${n}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad((b) => [...b, src])} className="swap h-full w-full object-cover" />}
      {credit && k === n - 1 && <a className="absolute bottom-2 left-2 max-w-[75%] truncate rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white" href={creditParts(credit).href} target="_blank" rel="noreferrer">{creditParts(credit).text}</a>}
      {n > 1 && <>
        <button type="button" className={`${arrow} left-2`} aria-label="Previous photo" onClick={() => setI((k + n - 1) % n)}>‹</button>
        <button type="button" className={`${arrow} right-2`} aria-label="Next photo" onClick={() => setI((k + 1) % n)}>›</button>
        <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-xs tabular-nums text-white" aria-live="polite">{k + 1} / {n}</span>
      </>}
    </div>)
}
