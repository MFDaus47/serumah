import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Provider, useApp } from './store'
import { inviteLink } from './lib/api'
import { AutoCtx, useAutomation } from './lib/auto'
import MapPage from './pages/MapPage'
import Properties from './pages/Properties'
import Workplaces from './pages/Workplaces'
import Tenants from './pages/Tenants'
import Budget from './pages/Budget'
import Backdrop from './Backdrop'

const PAGES = { Map: <MapPage />, Listings: <Properties />, Workplaces: <Workplaces />, Housemates: <Tenants />, Costs: <Budget /> }
type Page = keyof typeof PAGES
const fromHash = (): Page => { const h = decodeURIComponent(location.hash.slice(1)); return h in PAGES ? (h as Page) : 'Map' }

const Logo = ({ size = 30 }: { size?: number }) => <img src="/logo.png" width={size} height={size} alt="" className="rounded-[22%]" style={{ boxShadow: "0 1px 2px #1a24591a, 0 4px 14px -4px #3c5ac866" }} />

function Lock() {
  const { unlock, lockNote } = useApp()
  const [code, setCode] = useState(''), [err, setErr] = useState(''), [shake, setShake] = useState(0), [busy, setBusy] = useState(false), [show, setShow] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true)
    const m = await unlock(code); setBusy(false)
    if (m) { setErr(m); setShake((n) => n + 1) }
  }
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <form onSubmit={submit} className="rise w-full max-w-md rounded-[32px] bg-white/75 px-8 pb-8 pt-10 text-center shadow-xl ring-1 ring-white backdrop-blur-2xl">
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
            <input id="code" className="inp !py-3 pr-16 text-center text-base tracking-wide" type={show ? 'text' : 'password'} autoFocus placeholder="Type the group's code" value={code} onChange={(e) => { setCode(e.target.value); setErr('') }} autoComplete="current-password" />
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium text-ink/60 hover:bg-black/5" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
          </div>
        </div>
        <div className="mt-2 h-4 text-xs text-red-600" role="alert">{err}</div>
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
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', h); return () => window.removeEventListener('mousedown', h)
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
  const go = (p: Page) => { setPage(p); location.hash = p }
  useEffect(() => { const h = () => setPage(fromHash()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h) }, [])
  // slide the white pill under the active tab
  const nav = useRef<HTMLElement>(null), [ind, setInd] = useState({ x: 0, w: 0 })
  useLayoutEffect(() => { const b = nav.current?.querySelector<HTMLElement>('[aria-current="page"]'); if (b) setInd({ x: b.offsetLeft, w: b.offsetWidth }) }, [page])
  const [dot, label] = SYNC[sync]
  return (
    <div className="enter min-h-screen">
      <header className="sticky top-0 z-[1500] flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-black/5 bg-white/70 px-4 py-2 backdrop-blur-xl">
        <div className="flex items-center gap-2 text-[17px] font-semibold tracking-tight text-ink"><Logo size={30} />Serumah</div>
        <nav ref={nav} className="relative flex gap-0.5 rounded-full bg-black/5 p-0.5" aria-label="Pages">
          <i className="nav-ind" style={{ transform: `translateX(${ind.x}px)`, width: ind.w }} />
          {(Object.keys(PAGES) as Page[]).map((n) => <button key={n} onClick={() => go(n)} aria-current={page === n ? 'page' : undefined}
            className={`relative z-10 cursor-pointer rounded-full px-4 py-1 text-sm font-medium transition-colors ${page === n ? '' : 'text-ink/60 hover:text-ink'}`}>{n}</button>)}
        </nav>
        <div className="ml-auto flex items-center gap-2 text-xs text-ink/60">
          {status && <span className="fade flex max-w-[34ch] items-center gap-2 truncate sm:max-w-none"><span className="dot animate-pulse bg-signal" /><span className="truncate">{status}</span>{/paused|Couldn't/.test(status) && <button className="btn py-0.5" onClick={retry}>Retry</button>}</span>}
          <span className="hidden items-center gap-1.5 sm:flex" title={label}><span className="dot transition-colors" style={{ background: dot }} />{label}</span>
          <button className="btn py-1" disabled={!canUndo} onClick={undo} title="Ctrl+Z">↶ Undo</button>
          <DataMenu />
        </div>
      </header>
      <main className="mx-auto max-w-[1600px] p-4">
        {saveError && <div className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{saveError}</div>}
        <AutoCtx.Provider value={auto}><div key={page} className="slide">{PAGES[page]}</div></AutoCtx.Provider>
      </main>
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.tone === 'warn' ? 'warn' : ''}`}>{t.text}{t.undo && <button onClick={() => { undo(); dismiss(t.id) }}>Undo</button>}<span className="w-1" /></div>)}
      </div>
    </div>
  )
}

function Gate() {
  const { phase } = useApp()
  if (phase === 'locked') return <Lock />
  if (phase === 'loading') return <div className="grid min-h-screen place-items-center"><div className="float"><Logo size={56} /></div></div>
  return <Shell />
}
export default function App() { return <Provider><Backdrop /><Gate /></Provider> }
