import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppState, Saved } from './types'
import { seed } from './lib/seed'
import { api, Conflict, Locked, setCode, takeInvite } from './lib/api'
import { byHand, merge3 } from './lib/merge'

const KEY = 'rentfriend-v1', OLD_KEY = 'rental-finder-v1'

const own = (o: unknown, k: string) => !!o && typeof o === 'object' && k in (o as object)
/** Turns anything loaded (server, browser, imported file) into a complete, clean state. */
export function normalize(raw: Partial<Saved> | null | undefined): AppState {
  const d = seed(), s = raw ?? {}
  const arr = <T,>(v: T[] | undefined, dflt: T[]) => (Array.isArray(v) ? v : dflt)
  const settings = Object.fromEntries(Object.entries(d.settings).map(([k, dv]) => [k, k === 'roomB' ? { ...d.settings.roomB, ...s.settings?.roomB } : own(s.settings, k) ? (s.settings as never)[k] : dv])) as unknown as AppState['settings']
  const properties = arr(s.properties, d.properties), workplaces = arr(s.workplaces, d.workplaces)
  const pid = new Set(properties.map((p) => p.id)), wid = new Set(workplaces.map((w) => w.id))
  const commutes = Object.fromEntries(Object.entries(s.commutes ?? {}).filter(([k]) => { const [p, w] = k.split('|'); return pid.has(p) && wid.has(w) })) // forget deleted listings
  const walk = Object.fromEntries(Object.entries(s.walk ?? {}).filter(([k]) => pid.has(k.split('|')[0])))
  return { tenants: arr(s.tenants, d.tenants), workplaces, properties, commutes, scenarios: arr(s.scenarios, d.scenarios), settings, walk, stations: d.stations }
}
const toSaved = ({ stations: _stations, ...rest }: AppState): Saved => rest

function loadLocal(): AppState {
  try { const raw = localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY); if (raw) return normalize(JSON.parse(raw)) } catch { /* fall through to sample data */ }
  return normalize(null)
}

export interface ToastItem { id: number; text: string; undo?: boolean; tone?: 'ok' | 'warn' }
export type Phase = 'loading' | 'locked' | 'ready'
export type Sync = 'saved' | 'saving' | 'offline' | 'local'

type Ctx = {
  st: AppState; get: () => AppState; phase: Phase; sync: Sync; saveError: string; canUndo: boolean; undo: () => void; reset: () => void
  /** silent = background automation: not undoable, so Undo never reverts fetched data. */
  set: (f: (s: AppState) => Partial<AppState>, silent?: boolean) => void
  unlock: (code: string) => Promise<string>
  lockNote: string
  toasts: ToastItem[]; toast: (text: string, o?: { undo?: boolean; tone?: 'ok' | 'warn' }) => void; dismiss: (id: number) => void
  exportJson: () => string; importJson: (text: string) => string; downloadCsv: (table: string) => Promise<void>
}
const C = createContext<Ctx>(null!)
// eslint-disable-next-line react-refresh/only-export-components
export const useApp = () => useContext(C)
// eslint-disable-next-line react-refresh/only-export-components
export const uid = () => Math.random().toString(36).slice(2, 10)

export function Provider({ children }: { children: ReactNode }) {
  const [st, setSt] = useState<AppState>(() => normalize(null))
  const [phase, setPhase] = useState<Phase>('loading')
  const [mode, setMode] = useState<'server' | 'local'>('local')
  const [sync, setSync] = useState<Sync>('local')
  const [saveError, setErr] = useState('')
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [tick, setTick] = useState(0)
  const [lockNote, setLockNote] = useState('')
  const invited = useRef(false)
  const [, bump] = useState(0)
  const cur = useRef(st), synced = useRef<AppState | null>(null), rev = useRef(0), saving = useRef(false)
  const hist = useRef<AppState[]>([]), last = useRef(0), tid = useRef(0)

  const apply = (next: AppState) => { cur.current = next; setSt(next) }
  const toast: Ctx['toast'] = (text, o = {}) => {
    const id = ++tid.current
    setToasts((t) => [...t.slice(-2), { id, text, ...o }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), o.undo ? 7000 : 4500)
  }
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id))

  // ---- load: server first, this browser as the fallback -------------------------------------
  const boot = async () => {
    const inv = takeInvite()
    if (inv) { setCode(inv); invited.current = true }
    try {
      await api.health()
      setMode('server')
      const r = await api.load()
      rev.current = r.rev
      if (r.state) { const s = normalize(r.state); apply(s); synced.current = s; setSync('saved') } // else: empty server, this browser's data is uploaded below
      else { apply(loadLocal()); setSync('saving') }
      setPhase('ready')
    } catch (e) {
      if (e instanceof Locked) { setMode('server'); if (invited.current) { setLockNote('That invite link is not valid any more. Enter the access code instead, or ask for a new link.'); invited.current = false } setPhase('locked') }
      else { setMode('local'); setSync('local'); apply(loadLocal()); setPhase('ready') }
    }
  }
  useEffect(() => { boot() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const unlock = async (code: string) => {
    setCode(code.trim()); setLockNote('')
    try { await api.load() } catch (e) { return e instanceof Locked ? e.message : 'Could not reach the server' }
    await boot(); return ''
  }

  /** Fetch what is on the server and put anything of ours that is not saved yet on top of it (see lib/merge.ts). Undo steps are carried over the same way. */
  const pull = async () => {
    const r = await api.load()
    if (!r.state) return
    const theirs = normalize(r.state), base = synced.current, over = (mine: AppState) => (base ? merge3(base, mine, theirs) : theirs)
    hist.current = base ? hist.current.map(over) : []
    rev.current = r.rev; synced.current = theirs; apply(over(cur.current)); bump((n) => n + 1)
    if (!base || byHand(base, theirs)) toast('A housemate made changes. Updated.')
    if (cur.current === theirs) setSync('saved') // otherwise ours is saved next
  }

  // ---- save: server in the background, this browser always as a cache -------------------------
  useEffect(() => {
    if (phase !== 'ready') return
    try { localStorage.setItem(KEY, JSON.stringify(toSaved(st))); setErr('') }
    catch { setErr(mode === 'local' ? 'Could not save: browser storage is full (large photos?). Remove some photos.' : '') }
    if (mode !== 'server' || st === synced.current) return
    const t = setTimeout(async () => {
      if (saving.current) return
      const snap = cur.current
      saving.current = true; setSync('saving')
      try { rev.current = await api.save(rev.current, toSaved(snap)); synced.current = snap; setSync('saved') }
      catch (e) {
        if (e instanceof Conflict) await pull().catch(() => setSync('offline'))
        else if (e instanceof Locked) setPhase('locked')
        else { setSync('offline'); setTimeout(() => setTick((n) => n + 1), 5000) }
      } finally { saving.current = false; if (cur.current !== synced.current) setTick((n) => n + 1) }
    }, 700)
    return () => clearTimeout(t)
  }, [st, mode, phase, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  // pick up housemates' changes while nothing of ours is waiting to be saved
  useEffect(() => {
    if (mode !== 'server' || phase !== 'ready') return
    const id = setInterval(async () => {
      if (saving.current || cur.current !== synced.current || document.hidden) return
      try { if ((await api.rev()) !== rev.current) await pull() } catch { /* try again next time */ }
    }, 15000)
    return () => clearInterval(id)
  }, [mode, phase]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- editing with undo ----------------------------------------------------------------------
  const pushHist = () => {
    const now = Date.now()
    if (now - last.current > 800) { hist.current.push(cur.current); if (hist.current.length > 50) hist.current.shift() } // bursts (typing) collapse into one step
    last.current = now; bump((n) => n + 1)
  }
  const set: Ctx['set'] = (f, silent) => { if (!silent) pushHist(); apply({ ...cur.current, ...f(cur.current) }) }
  const undo = () => {
    const prev = hist.current.pop(); if (!prev) return
    last.current = 0; bump((n) => n + 1)
    // routes and walks were fetched in the background: undo must not throw them away
    apply({ ...prev, walk: cur.current.walk, commutes: cur.current.commutes })
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) { e.preventDefault(); undo() }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const exportJson = () => JSON.stringify({ app: 'Serumah', exportedAt: new Date().toISOString(), ...toSaved(cur.current) }, null, 2)
  const importJson = (text: string) => {
    let o: Partial<Saved>
    try { o = JSON.parse(text) } catch { return 'That file is not valid JSON.' }
    if (!o || !Array.isArray(o.properties) || !Array.isArray(o.workplaces) || !Array.isArray(o.tenants)) return 'This does not look like a Serumah backup.'
    pushHist(); apply(normalize(o)); return ''
  }
  const downloadCsv = async (table: string) => {
    const blob = await api.csv(table), a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `serumah-${table}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  return (
    <C.Provider value={{ st, get: () => cur.current, phase, sync, saveError, set, undo, canUndo: hist.current.length > 0, unlock, lockNote, toasts, toast, dismiss, exportJson, importJson, downloadCsv,
      reset: () => { hist.current = []; apply(normalize(null)) } }}>{children}</C.Provider>
  )
}
