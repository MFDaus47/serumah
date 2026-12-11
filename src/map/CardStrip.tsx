import { useEffect, useLayoutEffect, useRef } from 'react'
import { rm0, mins } from '../lib/calc'
import { centredIndex, scrollToCentre, settleSelection } from '../lib/strip'
import { prefersReducedMotion } from '../lib/useLayout'
import type { Property } from '../types'

export interface StripItem { p: Property; per: number; longest?: number; peak?: boolean }

/**
 * A row of listing cards over the map. Swiping is plain CSS scroll-snap (the browser does the physics, so it feels
 * native and costs no JS per frame); we only look at where it came to rest.
 *
 * Two-way sync with the pins:
 * - swipe settles on a card → onSelect(that listing) → the map flies to its pin
 * - a pin is tapped → `selected` changes → we scroll that card to the middle
 * Selecting is idempotent (see settleSelection), so the scroll we cause ourselves can't bounce back as a new selection.
 */
export function CardStrip({ items, selected, onSelect, onOpen, onStar, hidden }: {
  items: StripItem[]; selected: string; onSelect: (id: string) => void; onOpen: (id: string) => void; onStar: (id: string) => void; hidden: boolean
}) {
  const box = useRef<HTMLUListElement>(null)
  const ids = items.map((x) => x.p.id)
  // the scroll listener is attached once, so it reads the latest values through refs
  const idsRef = useRef(ids), selRef = useRef(selected), pick = useRef(onSelect)
  useLayoutEffect(() => { idsRef.current = ids; selRef.current = selected; pick.current = onSelect })

  // Pin (or list) selection → bring its card to the middle.
  useEffect(() => {
    const ul = box.current, i = ids.indexOf(selected)
    if (!ul || i < 0) return
    const li = ul.children[i] as HTMLElement
    const left = scrollToCentre({ left: li.offsetLeft, width: li.offsetWidth }, ul.clientWidth, ul.scrollWidth)
    if (Math.abs(ul.scrollLeft - left) > 1) ul.scrollTo({ left, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [selected, ids.join()]) // eslint-disable-line react-hooks/exhaustive-deps

  // Swipe came to rest → select the card in the middle. 'scrollend' where supported, a short debounce elsewhere
  // (older Safari). Scroll events only fire when the strip actually moved, so just opening the page selects nothing.
  useEffect(() => {
    const ul = box.current; if (!ul) return
    let t = 0
    const settle = () => {
      const cards = [...ul.children].map((c) => ({ left: (c as HTMLElement).offsetLeft, width: (c as HTMLElement).offsetWidth }))
      const id = settleSelection(idsRef.current, centredIndex(cards, ul.scrollLeft, ul.clientWidth), selRef.current)
      if (id) pick.current(id)
    }
    const native = 'onscrollend' in window
    const onScroll = () => { clearTimeout(t); t = window.setTimeout(settle, 140) }
    if (native) ul.addEventListener('scrollend', settle); else ul.addEventListener('scroll', onScroll, { passive: true })
    return () => { clearTimeout(t); ul.removeEventListener('scrollend', settle); ul.removeEventListener('scroll', onScroll) }
  }, [items.length > 0]) // eslint-disable-line react-hooks/exhaustive-deps -- re-attach only when the list (re)appears

  if (!items.length) return null
  return (
    <ul ref={box} className="cstrip" aria-label="Listings on the map" data-hidden={hidden || undefined} inert={hidden}>
      {items.map(({ p, per, longest, peak }) => {
        const on = p.id === selected
        return (
          <li key={p.id} className="cstrip-card" data-on={on || undefined}>
            {/* Tap a card to select it; tap the selected card again for its details. */}
            <button type="button" className="cstrip-main" aria-pressed={on} onClick={() => (on ? onOpen(p.id) : onSelect(p.id))}>
              <b className="block truncate leading-tight">{p.name || 'Unnamed listing'}</b>
              <span className="block truncate text-xs text-ink/55">{p.area || p.address || 'No address'}{p.bedrooms ? ` · ${p.bedrooms} room${p.bedrooms > 1 ? 's' : ''}` : ''}</span>
              <span className="mt-1.5 flex items-end gap-3">
                <span><b className="text-lg tabular-nums">{rm0(per)}</b><span className="text-[11px] text-ink/50"> /person</span></span>
                <span className="text-xs text-ink/55 tabular-nums">{rm0(p.rent)}/mo</span>
                {longest != null && <span className="ml-auto text-xs text-ink/55">≤ {mins(longest)} drive{peak ? ' at rush hour' : ''}</span>}
              </span>
              {on && <span className="mt-1 block text-[11px] font-semibold text-signal">Tap again for details</span>}
            </button>
            <button type="button" className={`star ${p.favourite ? 'on' : ''}`} aria-label={`${p.favourite ? 'Remove star from' : 'Star'} ${p.name || 'this listing'}`} onClick={() => onStar(p.id)}>{p.favourite ? '★' : '☆'}</button>
          </li>)
      })}
    </ul>
  )
}
