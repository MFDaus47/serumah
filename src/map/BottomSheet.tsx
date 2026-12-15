import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cycleSnap, pickSnap, rubberBand, snapHeights, stepSnap, velocityOf, type Snap, type SnapHeights } from '../lib/sheet'

const SAY: Record<Snap, string> = { peek: 'collapsed', half: 'half open', full: 'fully open' }
const DRAG_SLOP = 6 // px a finger may wobble before a press becomes a drag (so taps on buttons still work)

/**
 * A bottom sheet with three resting heights, like the one in Apple Maps / Google Maps.
 *
 * How it avoids fighting the map and the list for the same finger:
 * - The sheet is a sibling of the map, not inside Leaflet, so Leaflet never sees these pointer events.
 * - touch-action: none on the sheet tells the browser "don't pan or zoom here, give me the raw pointer events".
 *   Without it the browser starts scrolling, fires pointercancel, and the drag dies halfway.
 * - Only when fully open does the list scroll (touch-action: pan-y + overscroll-behavior: contain, so reaching the end
 *   of the list never scrolls the page behind). In that state you drag the sheet by its header.
 *
 * While the finger is down the transform is written straight to the DOM (no React render per frame); React only hears
 * about the final snap. Keyboard and screen readers get a real <button> (press to cycle, arrow keys to step), which
 * is also the non-drag alternative WCAG 2.5.7 asks for.
 */
export function BottomSheet({ snap, onSnap, topReserve, onHeights, summary, label, children }: {
  snap: Snap; onSnap: (s: Snap) => void; topReserve: number; onHeights?: (h: SnapHeights) => void
  summary: ReactNode; label: string; children: ReactNode
}) {
  const el = useRef<HTMLElement>(null), head = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), handle = useRef<HTMLButtonElement>(null)
  const [h, setH] = useState<SnapHeights>({ peek: 96, half: 300, full: 600 })
  const [say, setSay] = useState('')
  const drag = useRef<{ id: number; y0: number; h0: number; on: boolean; samples: { t: number; y: number }[] } | null>(null)
  const swallowClick = useRef(false)

  // Measure the area the sheet lives in and its own header. ResizeObserver also catches rotation, the iOS toolbar
  // showing and hiding, and the header growing when a long listing name wraps.
  useLayoutEffect(() => {
    const area = el.current?.parentElement, hd = head.current
    if (!area || !hd) return
    const measure = () => setH(snapHeights(area.clientHeight, hd.offsetHeight, topReserve))
    measure()
    const ro = new ResizeObserver(measure); ro.observe(area); ro.observe(hd)
    return () => ro.disconnect()
  }, [topReserve])
  useEffect(() => { onHeights?.(h) }, [h]) // eslint-disable-line react-hooks/exhaustive-deps

  const place = (visible: number, animate: boolean) => {
    const s = el.current; if (!s) return
    s.dataset.dragging = animate ? '' : '1'
    s.style.transform = `translate3d(0, ${h.full - visible}px, 0)`
  }
  // After every render React state is the truth, except while a finger is down (a background re-render, such as a
  // route finishing loading, must not yank the sheet out from under the finger).
  useLayoutEffect(() => { if (!drag.current?.on) place(h[snap], true) })

  // Leaving "full": put the list back at the top (it cannot be scrolled in the smaller states).
  // Collapsing to peek makes the list inert, so pull focus out of it first or it would be lost to <body>.
  const prev = useRef(snap)
  useEffect(() => {
    if (prev.current === snap) return
    prev.current = snap
    setSay(`${label} ${SAY[snap]}`)
    if (snap !== 'full' && body.current) body.current.scrollTop = 0
    if (snap === 'peek' && body.current?.contains(document.activeElement)) handle.current?.focus()
  }, [snap, label])

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    // fully open: the list scrolls natively, so only the header drags
    if (snap === 'full' && !head.current?.contains(e.target as Node)) return
    drag.current = { id: e.pointerId, y0: e.clientY, h0: h[snap], on: false, samples: [{ t: e.timeStamp, y: e.clientY }] }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current; if (!d || d.id !== e.pointerId) return
    if (!d.on) {
      if (Math.abs(e.clientY - d.y0) < DRAG_SLOP) return
      d.on = true
      el.current?.setPointerCapture(e.pointerId) // keep getting moves even if the finger leaves the sheet
    }
    d.samples.push({ t: e.timeStamp, y: e.clientY }); if (d.samples.length > 12) d.samples.shift()
    place(rubberBand(d.h0 + d.y0 - e.clientY, h.peek, h.full), false)
  }
  const up = (e: PointerEvent) => {
    const d = drag.current; if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (!d.on) return
    swallowClick.current = true // the click that follows a drag must not also press a button under the finger
    const next = pickSnap(h, d.h0 + d.y0 - e.clientY, velocityOf(d.samples))
    if (next === snap) place(h[snap], true); else onSnap(next)
  }
  const cancel = () => { if (drag.current?.on) place(h[snap], true); drag.current = null }

  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    const to = e.key === 'ArrowUp' ? stepSnap(snap, 1) : e.key === 'ArrowDown' ? stepSnap(snap, -1) : e.key === 'Home' ? 'full' : e.key === 'End' ? 'peek' : null
    if (to) { e.preventDefault(); onSnap(to) }
  }

  return (
    <section ref={el} className="bsheet" data-snap={snap} aria-label={label} style={{ height: h.full }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
      onClickCapture={(e) => { if (swallowClick.current) { swallowClick.current = false; e.stopPropagation(); e.preventDefault() } }}
      onKeyDown={(e) => { if (e.key === 'Escape' && snap !== 'peek') { onSnap('peek'); handle.current?.focus() } }}>
      <div ref={head} className="bsheet-head">
        <button ref={handle} type="button" className="bsheet-handle" aria-expanded={snap !== 'peek'} aria-controls="bsheet-body"
          onClick={() => onSnap(cycleSnap(snap))} onKeyDown={key}>
          <i aria-hidden="true" />
          {summary}
          <span className="sr-only">. {snap === 'full' ? 'Press to collapse' : 'Press to expand'}; arrow keys also move the panel.</span>
        </button>
        {snap !== 'peek' && <button type="button" className="chip bsheet-min" onClick={() => { onSnap('peek'); handle.current?.focus() }}>Show map</button>}
      </div>
      {/* inert at peek: the list is off screen, so it must not be reachable with Tab or a screen reader either */}
      <div ref={body} id="bsheet-body" className="bsheet-body" inert={snap === 'peek'}>{children}</div>
      <span className="sr-only" aria-live="polite">{say}</span>
    </section>
  )
}
