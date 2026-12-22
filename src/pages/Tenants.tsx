import { useApp, uid } from '../store'
import { TENANT_STATUSES, type Tenant, type TenantStatus } from '../types'
import { Avatar, Count, Empty, Title } from '../ui'
import { headcount, pool } from '../lib/calc'
import { MAX_KM, WAY_MAX } from '../lib/trips'

const tone: Record<TenantStatus, string> = { Confirmed: '#34c759', Likely: '#30b0c7', Conditional: '#f59e0b', Unlikely: '#ef4444', 'Not Participating': '#94a3b8' }

export default function Tenants() {
  const { st, set, toast } = useApp()
  const upd = (id: string, p: Partial<Tenant>) => set((s) => ({ tenants: s.tenants.map((t) => (t.id === id ? { ...t, ...p } : t)) }))
  const inPool = pool(st.tenants, st.settings)
  const n = headcount(st.tenants, st.settings)
  const toggle = (x: TenantStatus) => set((s) => ({ settings: { ...s.settings, pool: s.settings.pool.includes(x) ? s.settings.pool.filter((y) => y !== x) : [...s.settings.pool, x] } }))
  const remove = (t: Tenant) => { set((s) => ({ tenants: s.tenants.filter((x) => x.id !== t.id) })); toast(`Removed ${t.name}`, { undo: true }) }
  const row = (t: Tenant, i: number) => (
    <div key={t.id} className="card lift rise flex flex-wrap items-center gap-3" style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
      <Avatar name={t.name} size={42} />
      <div className="min-w-[8rem] flex-1">
        <input className="w-full rounded-lg bg-transparent px-1 py-1 text-base font-semibold outline-none sm:py-0 transition focus:bg-black/5" enterKeyHint="done" aria-label="Name" value={t.name} onChange={(e) => upd(t.id, { name: e.target.value })} />
        <input className="w-full rounded-lg bg-transparent px-1 py-1 text-xs text-ink/55 outline-none sm:py-0 transition focus:bg-black/5" aria-label="Notes" placeholder="Notes" value={t.notes} onChange={(e) => upd(t.id, { notes: e.target.value })} />
      </div>
      <label className="flex items-center gap-1.5"><span className="dot" style={{ background: tone[t.status] }} />
        <select className="inp !w-auto !rounded-full !py-1" aria-label="Status" value={t.status} onChange={(e) => upd(t.id, { status: e.target.value as TenantStatus })}>{TENANT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
      <select className="inp !w-auto !rounded-full !py-1" aria-label="Workplace" value={t.workplaceId} onChange={(e) => upd(t.id, { workplaceId: e.target.value })}>
        <option value="">No workplace</option>{st.workplaces.map((w) => <option key={w.id} value={w.id}>{w.name}{w.active ? '' : ' (hidden)'}</option>)}</select>
      <button className="btn btn-danger" onClick={() => remove(t)}>Remove</button>
      {/* how this person gets to work, and how long and how far is too much: every fit label is worked out from these */}
      {t.workplaceId && inPool.includes(t) && <div className="goes">
        <div className="seg" role="radiogroup" aria-label={`How ${t.name} gets to work`}>{(['car', 'train'] as const).map((x) => <button key={x} type="button" role="radio" aria-checked={(t.way ?? 'car') === x} onClick={() => upd(t.id, { way: x })}>{x === 'car' ? 'Drives' : 'Train or bus'}</button>)}</div>
        <label className="flex items-center gap-2 text-sm text-ink/60">up to
          <input className="inp !w-[4.5rem] !py-1 text-center tabular-nums" type="number" inputMode="numeric" min={5} max={240} step={5} aria-label={`Longest trip ${t.name} accepts, in minutes`} placeholder={String(WAY_MAX[t.way ?? 'car'])} value={t.maxMin ?? ''} onFocus={(e) => e.target.select()} onChange={(e) => upd(t.id, { maxMin: e.target.value ? Math.min(240, Math.max(1, Math.floor(+e.target.value))) : undefined })} /> min{t.way === 'train' && ' each way'}</label>
        {t.way !== 'train' && <label className="flex items-center gap-2 text-sm text-ink/60">and
          <input className="inp !w-[4.5rem] !py-1 text-center tabular-nums" type="number" inputMode="numeric" min={1} max={200} step={5} aria-label={`Farthest drive ${t.name} accepts, in kilometres`} placeholder={String(MAX_KM)} value={t.maxKm ?? ''} onFocus={(e) => e.target.select()} onChange={(e) => upd(t.id, { maxKm: e.target.value ? Math.min(200, Math.max(1, Math.floor(+e.target.value))) : undefined })} /> km each way</label>}
      </div>}
    </div>)
  const mine = st.tenants.filter((t) => inPool.includes(t)), others = st.tenants.filter((t) => !inPool.includes(t))
  return (
    <div>
      <Title sub="Who shares the place, how each of you gets to work, and how long is too long." right={<button className="btn btn-primary" onClick={() => set((s) => ({ tenants: [...s.tenants, { id: uid(), name: 'New housemate', status: 'Conditional', workplaceId: '', notes: '' }] }))}>+ Add housemate</button>}>Housemates</Title>
      <div className="card mb-5 flex flex-wrap items-center gap-6">
        <div className="text-center"><div className="text-5xl font-semibold tabular-nums tracking-tight text-signal"><Count value={n} /></div><div className="text-xs text-ink/50">splitting by</div></div>
        <div className="min-w-[16rem] flex-1 text-sm">
          <div className="mb-2 font-medium">Who counts?</div>
          <div className="flex flex-wrap gap-2">{TENANT_STATUSES.map((x) => <button key={x} className="chip" aria-pressed={st.settings.pool.includes(x)} onClick={() => toggle(x)}><span className="dot" style={{ background: tone[x] }} />{x}</button>)}</div>
          <p className="mt-2 text-ink/55">{inPool.length} {inPool.length === 1 ? 'person counts' : 'people count'}.{' '}
            {n === inPool.length ? 'Costs are split equally between them.' : <>You set the split to {n}, so costs are shared {n} ways. <button className="underline" onClick={() => set((s) => ({ settings: { ...s.settings, headcount: null } }))}>Use {inPool.length} instead</button>.</>}</p>
          <label className="mt-2 flex items-center gap-2 text-ink/55">Plan for a different number
            <input className="inp !inline !w-20 !py-0.5" type="number" inputMode="numeric" min={1} placeholder="auto" aria-label="Split costs between this many people" value={st.settings.headcount ?? ''} onChange={(e) => set((s) => ({ settings: { ...s.settings, headcount: e.target.value ? Math.max(1, Math.floor(+e.target.value)) : null } }))} /></label>
        </div>
      </div>
      <h2 className="mb-2">Counting in ({mine.length})</h2>
      {mine.length ? <div className="mb-6 space-y-2">{mine.map(row)}</div> : <div className="mb-6"><Empty icon="👋">Nobody counts yet. Pick a status above.</Empty></div>}
      <h2 className="mb-2">Not counted ({others.length})</h2>
      <div className="space-y-2">{others.map(row)}</div>
    </div>
  )
}
