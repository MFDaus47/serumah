import { useEffect, useRef, useState, type ReactNode } from 'react'
import { parseCoords, KINDS, TAG } from './lib/geo'
import type { Station, StationKind } from './types'
import type { Fit } from './lib/fit'

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export const Field = ({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) => (
  <label className={className}><span className="lbl">{label}</span>{children}</label>
)

/** Number box that keeps what you type. Callers store blank as 0, so an empty box must stay empty instead of snapping back to "0". */
export function Num({ value, onChange, ...r }: { value: number | undefined; onChange: (n: number | undefined) => void; step?: number; min?: number; placeholder?: string }) {
  const [t, setT] = useState(value == null ? '' : String(value))
  useEffect(() => { setT((p) => ((p === '' ? !value : +p === value) ? p : String(value ?? ''))) }, [value])
  return (
    // inputMode="decimal" asks phones for the number pad with a decimal point instead of the full keyboard
    <input className="inp" type="number" inputMode="decimal" enterKeyHint="next" placeholder={r.step ? '' : '0'} {...r} value={t}
      onFocus={(e) => e.target.select()} onWheel={(e) => e.currentTarget.blur()}
      onChange={(e) => { setT(e.target.value); onChange(e.target.value === '' ? undefined : +e.target.value) }} />
  )
}

export const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (b: boolean) => void }) => (
  <label className="check flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="accent-[#3c5ac8]" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
)

/** iOS-style switch. */
export const Switch = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (b: boolean) => void }) => (
  <label className="check flex cursor-pointer items-center gap-2 text-sm text-ink/70 select-none">
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={`sw ${checked ? 'on' : ''}`}><i /></button>{label}
  </label>
)

export const Badge = ({ children, tone = 'slate' }: { children: ReactNode; tone?: string }) => {
  const t: Record<string, string> = { slate: 'bg-black/5 text-ink/70', green: 'bg-emerald-100 text-emerald-800', amber: 'bg-amber-100 text-amber-800', red: 'bg-red-100 text-red-700', indigo: 'bg-indigo-100 text-indigo-800' }
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${t[tone]}`}>{children}</span>
}

/** The fit label with the first two reasons behind it. */
export const FitLine = ({ fit }: { fit: Fit }) => <span className="fit" data-tone={fit.tone}><b>{fit.label}</b><span className="truncate">{fit.reasons.slice(0, 2).join(' · ')}</span></span>

/** One coloured tag per system the station serves (LRT, MRT, …). */
export const Tags = ({ s }: { s: Pick<Station, 'kind' | 'kinds'> }) => (
  <span className="inline-flex shrink-0 overflow-hidden rounded-md text-[10px] font-extrabold tracking-wide text-white">
    {(s.kinds?.length ? s.kinds : [s.kind]).map((k: StationKind) => <span key={k} className="px-1.5 py-0.5" style={{ background: KINDS[k] }}>{TAG[k]}</span>)}
  </span>
)

export const Empty = ({ children, icon = '🏠' }: { children: ReactNode; icon?: string }) => (
  <div className="rise grid place-items-center rounded-3xl border border-dashed border-black/15 bg-white/60 px-6 py-12 text-center text-sm text-ink/60">
    <div className="float mb-2 text-4xl">{icon}</div>{children}
  </div>
)

export const Title = ({ children, sub, right }: { children: ReactNode; sub?: ReactNode; right?: ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3 max-sm:pr-12">
    <div><h1>{children}</h1>{sub && <p className="mt-0.5 text-sm text-ink/55">{sub}</p>}</div><div className="flex flex-wrap gap-2">{right}</div>
  </div>
)

/** A number that rolls up to its value. */
export function useCountUp(v: number, ms = 700) {
  const [x, setX] = useState(v), from = useRef(v)
  useEffect(() => {
    if (reduced() || !isFinite(v)) { setX(v); from.current = v; return }
    const a = from.current, t0 = performance.now(); let raf = 0
    const f = (t: number) => { const k = Math.min(1, (t - t0) / ms), val = a + (v - a) * (1 - (1 - k) ** 3); setX(val); from.current = val; if (k < 1) raf = requestAnimationFrame(f) }
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf)
  }, [v, ms])
  return x
}
export const Count = ({ value, format = (n: number) => String(Math.round(n)) }: { value: number; format?: (n: number) => string }) => <>{format(useCountUp(value))}</>

export const Avatar = ({ name, size = 36 }: { name: string; size?: number }) => {
  const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7)
  return <span className="grid shrink-0 place-items-center rounded-full font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, hsl(${200 + (h % 80)} 75% 58%), hsl(${225 + (h % 70)} 70% 46%))` }}>{name.trim()[0]?.toUpperCase() ?? '?'}</span>
}

/** Bottom sheet on phones, centred card on desktop. Esc and the dark backdrop close it. */
export function Modal({ title, onClose, children, footer, sticky }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; sticky?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  // Stop the page behind the sheet from scrolling while it is open (on phones a swipe would otherwise move both).
  useEffect(() => { const h = document.documentElement, was = h.style.overflow; h.style.overflow = 'hidden'; return () => { h.style.overflow = was } }, [])
  return (
    <div className="backdrop fixed inset-0 z-[2000] flex items-end justify-center bg-black/35 backdrop-blur-sm sm:items-center sm:p-6" onMouseDown={(e) => !sticky && e.target === e.currentTarget && onClose()}>
      {/* dvh, not vh: on phones 100vh is taller than the visible area while the address bar shows, which pushed the footer off-screen */}
      <div className="sheet flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl" role="dialog" aria-modal="true" aria-label={title}>
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-black/15 sm:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3 sm:px-6 sm:pt-5"><h2>{title}</h2><button className="btn shrink-0 !px-3" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="overflow-y-auto overscroll-contain px-4 pb-4 pt-2 sm:px-6">{children}</div>
        {footer && <div className="sheet-foot flex justify-end gap-2 border-t border-black/5 px-4 pt-3 max-sm:[&>.btn]:flex-1 max-sm:[&>.btn]:justify-center sm:px-6">{footer}</div>}
      </div>
    </div>
  )
}

/** A ⋯ button with a drop-down of actions. A click on any item, outside, or Esc closes it. */
export function Menu({ label, children, className = '', trigger }: { label: string; children: ReactNode; className?: string; trigger?: ReactNode }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    // pointerdown covers mouse, touch and pen in one listener
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k)
    return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k) }
  }, [open])
  return (
    <div className={`relative ${className}`} ref={box}>
      <button className={trigger ? 'menu-trigger' : 'btn !px-3'} onClick={() => setOpen(!open)} aria-label={label} aria-expanded={open}>{trigger ?? '⋯'}</button>
      {open && <div className="menu" onClick={(e) => (e.target as HTMLElement).closest('button') && setOpen(false)}>{children}</div>}
    </div>
  )
}

export function useBusy() {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(''); try { await f() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) } }
  return { busy, err, run }
}

/** Accepts "lat, lng" as copied from Google Maps, or a full Google Maps link. */
export function CoordPaste({ onSet, className = '' }: { onSet: (lat: number, lng: number) => void; className?: string }) {
  const [v, setV] = useState('')
  const c = parseCoords(v)
  const go = () => { if (c) { onSet(c[0], c[1]); setV('') } }
  return (
    <div className={className}>
      <span className="lbl">Paste coordinates or a Google Maps link</span>
      <div className="flex gap-2">
        <input className="inp" placeholder="3.092228, 101.544640" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} />
        <button className="btn" disabled={!c} onClick={go}>Use</button>
      </div>
      {v && !c && <div className="mt-1 text-xs text-red-600">Expected two numbers like 3.0922, 101.5446, or a link with them in it. (Short maps.app.goo.gl links hide the numbers; open the link first.)</div>}
    </div>
  )
}

/** A short burst of confetti from a point. Skipped for people who ask for less motion. */
export function confetti(x: number, y: number) {
  if (reduced()) return
  const colors = ['#4148bc', '#34bbff', '#8b5cf6', '#3c5ac8', '#f97316', '#facc15']
  for (let i = 0; i < 36; i++) {
    const el = document.createElement('i'), a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 110
    Object.assign(el.style, { position: 'fixed', left: x + 'px', top: y + 'px', width: '7px', height: '11px', borderRadius: '2px', background: colors[i % colors.length], zIndex: '3000', pointerEvents: 'none' })
    document.body.appendChild(el)
    el.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d + 90}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => el.remove()
  }
}
