import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Provider, useApp } from './store'
import { inviteLink } from './lib/api'
import { AutoCtx, useAutomation } from './lib/auto'
import Backdrop from './Backdrop'

// Each page is its own chunk. The lock screen then downloads none of them, and Leaflet (the biggest dependency) is only
// fetched with the Map page. After unlocking, the rest are fetched in the background so switching tabs stays instant.
const LOAD = {
  Map: () => import('./pages/MapPage'),
  Listings: () => import('./pages/Properties'),
  Workplaces: () => import('./pages/Workplaces'),
  Housemates: () => import('./pages/Tenants'),
  Costs: () => import('./pages/Budget'),
}
type Page = keyof typeof LOAD
const PAGES: Record<Page, ReturnType<typeof lazy>> = { Map: lazy(LOAD.Map), Listings: lazy(LOAD.Listings), Workplaces: lazy(LOAD.Workplaces), Housemates: lazy(LOAD.Housemates), Costs: lazy(LOAD.Costs) }
const prefetchPages = () => { for (const f of Object.values(LOAD)) f().catch(() => {}) }

/** Small line icons for the phone tab bar (24px grid, drawn with the current text colour). */
const ICON: Record<Page, ReactNode> = {
  Map: <><path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z" /><path d="M9 4v13.5M15 6.5V20" /></>,
  Listings: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9v11h14V9" /><path d="M10 20v-6h4v6" /></>,
  Workplaces: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18" /></>,
  Housemates: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6" /></>,
  Costs: <><rect x="2.5" y="6" width="19" height="13" rx="2.5" /><path d="M2.5 10h19M16.5 15h1.5" /></>,
}
const Icon = ({ p }: { p: Page }) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICON[p]}</svg>
const fromHash = (): Page => { const h = decodeURIComponent(location.hash.slice(1)); return h in LOAD ? (h as Page) : 'Map' }

const Logo = ({ size = 30 }: { size?: number }) => <img src="/logo.png" width={size} height={size} alt="" decoding="async" className="rounded-[22%]" style={{ boxShadow: "0 1px 2px #1a24591a, 0 4px 14px -4px #3c5ac866" }} />

function Lock() {
  const { unlock, lockNote } = useApp()
  const [code, setCode] = useState(''), [err, setErr] = useState(''), [shake, setShake] = useState(0), [busy, setBusy] = useState(false), [show, setShow] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true)
    const m = await unlock(code); setBusy(false)
    if (m) { setErr(m); setShake((n) => n + 1) }
  }
  return (
    <div className="grid min-h-dvh place-items-center p-4 sm:p-6">
      <form onSubmit={submit} className="rise w-full max-w-md rounded-[32px] bg-white/75 px-6 pb-8 pt-10 sm:px-8 text-center shadow-xl ring-1 ring-white backdrop-blur-2xl">
        <div className="halo mx-auto mb-5 w-fit"><div className="float"><Logo size={92} /></div></div>
        <h1 className="text-3xl">Serumah</h1>
        <p className="mx-auto mt-2 max-w-[28ch] text-[15px] leading-snug text-ink/70">One shared map for finding a home together.</p>
        <div className="mt-4 flex flex-wrap justify-center gap-1.5 text-xs font-medium text-indigo-800">
          {['Commutes', 'Train routes', 'Split costs'].map((t, i) => <span key={t} className="rise rounded-full bg-indigo-50 px-2.5 py-1" style={{ animationDelay: `${300 + i * 90}ms` }}>{t}</span>)}
        </div>
        {lockNote && <div className="fade mt-5 rounded-xl bg-amber-50 p-3 text-left text-sm text-amber-800">{lockNote}</div>}
        <div key={shake} className={`mt-6 ${shake ? 'shake' : ''}`}>
          <label className="lbl text-left" htmlFor="code">Access code</label>
          <div className="relative">
            <input id="code" className="inp !py-3 pr-16 text-center text-base tracking-wide" type={show ? 'text' : 'password'} autoFocus enterKeyHint="go" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Type the group's code" value={code} onChange={(e) => { setCode(e.target.value); setErr('') }} autoComplete="current-password" />
            <button type="button" className="tap absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-ink/60 hover:bg-black/5" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
          </div>
        </div>
        <div className="mt-2 min-h-4 text-xs text-red-600" role="alert">{err}</div>
        <button className="btn btn-primary mt-2 w-full justify-center py-3 text-base" disabled={!code || busy}>{busy ? 'Checking…' : 'Open Serumah'}</button>
        <p className="mt-5 text-xs leading-relaxed text-ink/55">Got an invite link? Just open it and you are in. Otherwise ask whoever set up your group. This device stays signed in.</p>
      </form>
    </div>
  )
}

function DataMenu() {
  const { exportJson, importJson, downloadCsv, reset, toast, sync } = useApp()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    // pointerdown covers mouse, touch and pen in one listener
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k)
    return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k) }
  }, [open])
  const save = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportJson()], { type: 'application/json' }))
    a.download = `serumah-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); setOpen(false)
  }
  const csv = (t: string) => { setOpen(false); downloadCsv(t).catch(() => toast('Could not download that file.', { tone: 'warn' })) }
  return (
    <div className="relative" ref={box}>
      <button className="btn !px-3" onClick={() => setOpen(!open)} aria-label="Data and backup" aria-expanded={open}>⋯</button>
      {open && (
        <div className="menu">
          <button onClick={save}>Download backup (JSON)</button>
          <button onClick={() => file.current?.click()}>Restore from backup…</button>
          {sync !== 'local' && inviteLink() && <button onClick={() => { navigator.clipboard.writeText(inviteLink()).then(() => toast('Invite link copied. Anyone with it can open Serumah, so share it only with your group.'), () => window.prompt('Copy this invite link (Ctrl+C), then send it to your group:', inviteLink())); setOpen(false) }}>Copy invite link</button>}
          {sync !== 'local' && <><hr /><button onClick={() => csv('properties')}>Listings as spreadsheet (CSV)</button><button onClick={() => csv('tenants')}>Housemates (CSV)</button><button onClick={() => csv('workplaces')}>Workplaces (CSV)</button></>}
          <hr />
          <button className="text-red-600" onClick={() => { setOpen(false); if (confirm(`Replace ALL data with the sample setup?${sync === 'local' ? '' : ' This changes it for everyone in the group.'}`)) { reset(); toast('Back to the sample setup') } }}>Reset to sample data…</button>
        </div>)}
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''; setOpen(false)
        if (!f) return
        const m = importJson(await f.text()); toast(m || 'Backup restored', { undo: !m, tone: m ? 'warn' : 'ok' })
      }} />
    </div>
  )
}

const SYNC = { saved: ['#34c759', 'Saved'], saving: ['#3c5ac8', 'Saving…'], offline: ['#f59e0b', 'Offline: will sync'], local: ['#94a3b8', 'This browser only'] } as const

function Shell() {
  const [page, setPage] = useState<Page>(fromHash)
  const { saveError, undo, canUndo, sync, toasts, dismiss } = useApp()
  const auto = useAutomation(), { status, retry } = auto
  const go = (p: Page) => { setPage(p); location.hash = p; window.scrollTo({ top: 0 }) }
  useEffect(() => { const h = () => setPage(fromHash()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h) }, [])
  // fetch the other pages once the browser is idle (Safari has no requestIdleCallback, so fall back to a timer)
  useEffect(() => { const t = setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(prefetchPages) : prefetchPages()), 1500); return () => clearTimeout(t) }, [])
  // slide the white pill under the active tab; re-measure when the nav changes size (rotation, resize, fonts loading)
  const nav = useRef<HTMLElement>(null), [ind, setInd] = useState({ x: 0, w: 0 })
  useLayoutEffect(() => {
    const el = nav.current; if (!el) return
    const measure = () => { const b = el.querySelector<HTMLElement>('[aria-current="page"]'); if (b) setInd({ x: b.offsetLeft, w: b.offsetWidth }) }
    measure(); const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect()
  }, [page])
  // Publish the header's height as --hdr so the full-screen phone map can start right under it (it changes when a long
  // status line wraps or the device rotates, hence the observer rather than a hard-coded number).
  const hdr = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = hdr.current; if (!el) return
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--hdr', `${el.offsetHeight}px`)); ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [dot, label] = SYNC[sync]
  const Current = PAGES[page]
  return (
    <div className="enter min-h-dvh">
      <header ref={hdr} className="safe-top safe-x sticky top-0 z-[1500] flex items-center gap-x-3 gap-y-1 border-b border-black/5 bg-white/80 px-3 py-2 backdrop-blur-xl sm:flex-wrap sm:gap-x-5 sm:px-4">
        {/* on a phone a live status message needs the room more than the app name next to its logo */}
        <div className="flex shrink-0 items-center gap-2 text-[17px] font-semibold tracking-tight text-ink"><Logo size={30} /><span className={status ? 'max-sm:sr-only' : ''}>Serumah</span></div>
        {/* Tablets and desktops: pill tabs in the header. Phones get the tab bar at the bottom instead (see below). */}
        <nav ref={nav} className="relative hidden gap-0.5 rounded-full bg-black/5 p-0.5 sm:flex" aria-label="Pages">
          <i className="nav-ind" style={{ transform: `translateX(${ind.x}px)`, width: ind.w }} />
          {(Object.keys(LOAD) as Page[]).map((n) => <button key={n} onClick={() => go(n)} aria-current={page === n ? 'page' : undefined}
            className={`relative z-10 cursor-pointer rounded-full px-4 py-1 text-sm font-medium transition-colors ${page === n ? '' : 'text-ink/60 hover:text-ink'}`}>{n}</button>)}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2 text-xs text-ink/60">
          {status && <span className="fade flex min-w-0 max-w-[34ch] items-center gap-2 sm:max-w-none"><span className="dot shrink-0 animate-pulse bg-signal" /><span className="truncate" title={status}>{status}</span>{/paused|Couldn't/.test(status) && <button className="btn shrink-0 py-0.5" onClick={retry}>Retry</button>}</span>}
          <span className="hidden items-center gap-1.5 sm:flex" title={label}><span className="dot transition-colors" style={{ background: dot }} />{label}</span>
          <button className="btn shrink-0 py-1" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">↶<span className="hidden sm:inline"> Undo</span></button>
          <DataMenu />
        </div>
      </header>
      <main className="safe-x mx-auto max-w-[1600px] p-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:p-4">
        {saveError && <div className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{saveError}</div>}
        <AutoCtx.Provider value={auto}>
          <Suspense fallback={<div className="grid h-[50dvh] place-items-center"><div className="float"><Logo size={44} /></div></div>}>
            <div key={page} className="slide"><Current /></div>
          </Suspense>
        </AutoCtx.Provider>
      </main>
      {/* Phones: a bottom tab bar, where thumbs reach, like native apps. It sits above the home indicator via the safe-area inset. */}
      <nav className="tabbar" aria-label="Pages">
        {(Object.keys(LOAD) as Page[]).map((n) => <button key={n} onClick={() => go(n)} aria-current={page === n ? 'page' : undefined}><Icon p={n} /><span>{n}</span></button>)}
      </nav>
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.tone === 'warn' ? 'warn' : ''}`}>{t.text}{t.undo && <button onClick={() => { undo(); dismiss(t.id) }}>Undo</button>}<span className="w-1" /></div>)}
      </div>
    </div>
  )
}

function Gate() {
  const { phase } = useApp()
  if (phase === 'locked') return <Lock />
  if (phase === 'loading') return <div className="grid min-h-dvh place-items-center"><div className="float"><Logo size={56} /></div></div>
  return <Shell />
}
export default function App() { return <Provider><Backdrop /><Gate /></Provider> }
