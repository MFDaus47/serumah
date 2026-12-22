import { useEffect, useState } from 'react'
import { useApp, uid } from '../store'
import { Count, Empty, Field, Num, Title } from '../ui'
import { costOf, depositsOf, headcount, monthsBetween, rm, rm0, shareOf } from '../lib/calc'
import { comparePicks } from '../lib/progress'
import { DataTools } from '../DataTools'

/** Ring that fills to show how much of the allowance the rent takes. */
function Gauge({ used, allowance, per }: { used: number; allowance: number; per: number }) {
  const ratio = allowance > 0 ? Math.max(0, used / allowance) : 1, C = 2 * Math.PI * 70
  const [r, setR] = useState(0)
  useEffect(() => { const id = requestAnimationFrame(() => setR(Math.min(1, ratio))); return () => cancelAnimationFrame(id) }, [ratio])
  const col = ratio <= 0.7 ? '#34c759' : ratio <= 1 ? '#f59e0b' : '#ef4444'
  return (
    <div className="relative grid h-48 w-48 shrink-0 place-items-center max-sm:mx-auto">
      <svg viewBox="0 0 160 160" className="absolute inset-0 -rotate-90">
        <circle cx="80" cy="80" r="70" fill="none" stroke="#0000000d" strokeWidth="12" />
        <circle cx="80" cy="80" r="70" fill="none" stroke={col} strokeWidth="12" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - r)} style={{ transition: 'stroke-dashoffset 1.1s cubic-bezier(.2,.8,.2,1), stroke .4s' }} />
      </svg>
      <div className="text-center"><div className="text-3xl font-semibold tabular-nums tracking-tight"><Count value={per} format={rm0} /></div><div className="text-xs text-ink/50">per person / month</div>
        <div className="mt-1 text-xs font-medium" style={{ color: col }}>{allowance > 0 ? `${Math.round(ratio * 100)}% of allowance` : 'set an allowance'}</div></div>
    </div>)
}

export default function Budget() {
  const { st, set } = useApp()
  const s = st.settings
  const n = headcount(st.tenants, s)
  const [pid, setPid] = useState(comparePicks(st.properties)[0] ?? '') // starred or shortlisted first
  const [name, setName] = useState('')
  const setS = (p: Partial<typeof s>) => set((x) => ({ settings: { ...x.settings, ...p } }))
  const prop = st.properties.find((x) => x.id === pid)
  const A = prop && costOf(prop, s, n)
  const months = monthsBetween(s.start, s.end)
  const b = s.roomB
  const bMonthly = b.rent + b.utilities + b.internet, bMoveIn = b.deposit + b.advance
  const upB = (k: keyof typeof b, v?: number) => setS({ roomB: { ...b, [k]: v ?? 0 } })
  const counts = [...new Set([4, 5, 6, 7, 8, n, ...st.scenarios.map((x) => x.headcount)])].sort((a, b) => a - b)

  return (
    <div>
      <Title sub="What a place costs each of you, split equally.">Costs</Title>
      <div className="card mb-4">
        <div className="hscroll mb-4" role="group" aria-label="Place">{st.properties.filter((x) => x.status !== 'Rejected' || x.id === pid).map((x) => <button key={x.id} className="chip" aria-pressed={x.id === pid} onClick={() => setPid(x.id)}>{x.favourite && '★ '}{x.name}</button>)}</div>
        {A && prop ? (
          <div key={prop.id} className="rise flex flex-wrap items-center gap-8">
            <Gauge used={A.perTenant} allowance={s.allowance} per={A.perTenant} />
            <div className="min-w-[16rem] max-w-lg flex-1 text-sm">
              <table className="w-full">
                <thead><tr><th scope="col" className="py-1 text-left font-normal"><span className="sr-only">Item</span></th>
                  <th scope="col" className="py-1 pl-3 text-right text-xs font-medium text-ink/50">All {n} of you</th><th scope="col" className="py-1 pl-3 text-right text-xs font-semibold text-ink/70">Each</th></tr></thead>
                <tbody>
                  <Line k="Rent" all={rm(A.rentEach * n)} each={rm(A.rentEach)} />
                  <Line k="Utilities" all={prop.utilitiesIncluded ? 'included' : rm(A.utilitiesEach * n)} each={prop.utilitiesIncluded ? 'included' : rm(A.utilitiesEach)} />
                  <Line k="Internet" all={prop.internetIncluded ? 'included' : rm(A.internetEach * n)} each={prop.internetIncluded ? 'included' : rm(A.internetEach)} />
                  <Line k="A month" all={rm(A.household)} each={rm(A.perTenant)} bold />
                  <Line k="Left from allowance" each={rm(A.remaining)} bold bad={A.remaining < 0} gap />
                  <Line k={`Over ${A.months.toFixed(1)} months`} all={rm(A.total * n)} each={rm(A.total)} />
                  <tr><th scope="colgroup" colSpan={3} className="pb-1 pt-4 text-left text-xs font-medium text-ink/50">To pay when you move in</th></tr>
                  {depositsOf(prop).filter((d) => d.amount).map((d) => <Line key={d.label} k={d.estimated ? `${d.label} (estimate)` : d.label} all={rm0(shareOf(prop, n, d.amount) * n)} each={rm0(shareOf(prop, n, d.amount))} />)}
                  <Line k="Total move-in" all={rm(A.moveIn)} each={rm(A.moveInPerTenant)} bold />
                </tbody>
              </table>
              {A.moveInEstimated && <p className="mt-2 text-xs text-ink/50">Estimates use the usual 2 months’ deposit, 1 month’s rent in advance and half a month for utilities. It is a custom, not a rule, so ask. Type the real amounts in the listing.</p>}
              {prop.arrangement === 'room' && <p className="mt-2 text-xs text-ink/50">A private room is priced for one person, so nothing is divided.</p>}
              {A.months < prop.minTenancy && <div className="mt-2 rounded-xl bg-amber-50 p-2 text-amber-800">⚠ Your stay of {A.months.toFixed(1)} months is shorter than the {prop.minTenancy}-month minimum tenancy.</div>}
            </div>
          </div>) : <Empty icon="🧮">{st.properties.length ? 'Pick a place to see what it costs each of you.' : 'Add a listing first.'}</Empty>}
      </div>

      <details className="card mb-6">
        <summary><b>Assumptions</b><span className="text-ink/55">Allowance {rm0(s.allowance)}, {months > 0 ? `${months.toFixed(1)} months` : 'dates need fixing'}, split {n} ways, utilities {rm0(s.utilities)} and internet {rm0(s.internet)} a month unless a listing says otherwise</span></summary>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Allowance each (RM)"><Num value={s.allowance} onChange={(v) => setS({ allowance: v ?? 0 })} /></Field>
          <Field label="Stay starts"><input className="inp" type="date" value={s.start} onChange={(e) => setS({ start: e.target.value })} /></Field>
          <Field label="Stay ends"><input className="inp" type="date" value={s.end} onChange={(e) => setS({ end: e.target.value })} /></Field>
          <Field label="Utilities (RM a month)"><Num value={s.utilities} onChange={(v) => setS({ utilities: v ?? 0 })} /></Field>
          <Field label="Internet (RM a month)"><Num value={s.internet} onChange={(v) => setS({ internet: v ?? 0 })} /></Field>
          <Field label="Split by (blank = who counts)"><Num value={s.headcount ?? undefined} onChange={(v) => setS({ headcount: v ? Math.max(1, Math.floor(v)) : null })} /></Field>
          <Field label="Minutes to change trains" className="col-span-2 sm:col-span-1"><Num value={s.changeMin} onChange={(v) => setS({ changeMin: v ?? 0 })} /></Field>
          <p className="col-span-2 self-end text-xs text-ink/50 sm:col-span-2 lg:col-span-5">{months > 0 ? 'The minutes to change trains or buses are added to every trip that has a change; the timetable leaves out walking between platforms.' : <b className="text-red-600">The end date is before the start date.</b>}</p>
        </div>
      </details>

      <h2 className="mb-2">Whole unit vs a private room</h2>
      <div className="card mb-5">
        <div className="mb-1 text-sm text-ink/55">Quote for one private room in a shared flat (per person):</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Field label="Room rent"><Num value={b.rent} onChange={(v) => upB('rent', v)} /></Field><Field label="Utilities share"><Num value={b.utilities} onChange={(v) => upB('utilities', v)} /></Field>
          <Field label="Internet share"><Num value={b.internet} onChange={(v) => upB('internet', v)} /></Field><Field label="Deposit"><Num value={b.deposit} onChange={(v) => upB('deposit', v)} /></Field>
          <Field label="Advance rental"><Num value={b.advance} onChange={(v) => upB('advance', v)} /></Field></div>
        <p className="mt-1 text-xs text-ink/50">Enter what the room landlord quotes. No market rate is assumed.</p>
        <div className="mt-3 overflow-x-auto rounded-xl bg-black/[.03]"><table className="w-full"><thead><tr><th className="th">Per person</th><th className="th">Whole unit</th><th className="th">Private room</th><th className="th">Room minus unit</th></tr></thead><tbody>
          {A && ([['Monthly cost', A.perTenant, bMonthly], ['Left from allowance', A.remaining, s.allowance - bMonthly], ['Over the stay', A.total, bMonthly * months], ['Move-in payment', A.moveInPerTenant, bMoveIn]] as [string, number, number][]).map(([k, a, bb]) => (
            <tr key={k} className="border-t border-black/5"><td className="td">{k}</td><td className="td tabular-nums">{rm(a)}</td><td className="td tabular-nums">{rm(bb)}</td><td className="td tabular-nums">{rm(bb - a)}</td></tr>))}
          {!A && <tr><td className="td" colSpan={4}>Pick a place above to compare.</td></tr>}</tbody></table></div>
      </div>

      <h2 className="mb-2">What if the group is bigger or smaller? {prop ? <span className="text-base font-normal text-ink/50">· {prop.name}</span> : ''}</h2>
      {prop && (
        <div className="card overflow-x-auto !p-0"><table className="w-full"><thead><tr><th className="th">People</th><th className="th">Per person</th><th className="th w-48">Of allowance</th><th className="th">Total over stay</th><th className="th">Move-in each</th><th /></tr></thead><tbody>
          {counts.map((c) => { const x = costOf(prop, s, c), pct = s.allowance > 0 ? x.perTenant / s.allowance : 1; return (
            <tr key={c} className={`border-t border-black/5 transition-colors ${c === n ? 'bg-indigo-50' : 'hover:bg-black/[.02]'}`}><td className="td font-medium">{c}{c === n && <span className="ml-1 text-xs text-signal">now</span>}</td><td className="td tabular-nums">{rm(x.perTenant)}</td>
              <td className="td"><div className="bar"><i style={{ width: `${Math.min(100, pct * 100)}%`, background: pct <= 0.7 ? '#34c759' : pct <= 1 ? '#f59e0b' : '#ef4444' }} /></div></td>
              <td className="td tabular-nums">{rm(x.total)}</td><td className="td tabular-nums">{rm(x.moveInPerTenant)}</td>
              <td className="td"><button className="btn" onClick={() => setS({ headcount: c })}>Use</button></td></tr>) })}</tbody></table></div>)}
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm"><b>Saved scenarios:</b>
        {st.scenarios.map((x) => <span key={x.id} className="chip">{x.name} ({x.headcount}) <button onClick={() => setS({ headcount: x.headcount })} className="tap -my-2 px-1 text-signal">use</button> <button className="tap -my-2 px-1 text-red-600" aria-label={`Delete ${x.name}`} onClick={() => set((z) => ({ scenarios: z.scenarios.filter((y) => y.id !== x.id) }))}>✕</button></span>)}
        <input className="inp !w-40" placeholder="name" enterKeyHint="done" aria-label="Scenario name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" onClick={() => { set((z) => ({ scenarios: [...z.scenarios, { id: uid(), name: name || `${n} people`, headcount: n }] })); setName('') }}>Save current ({n})</button></div>
      {/* phones have no top bar, so backup and spreadsheets live here (tablets and desktops keep them in the header menu) */}
      <section id="your-data" className="mt-8 scroll-mt-4 sm:hidden"><h2 className="mb-2">Your data</h2><p className="mb-3 text-sm text-ink/55">Keep a copy of everything, or move it into a spreadsheet.</p><div className="data-tools"><DataTools withInvite={false} /></div></section>
    </div>
  )
}
/** One row of the cost table: the amount for all of you, and what each person pays. */
const Line = ({ k, all, each, bold, bad, gap }: { k: string; all?: string; each: string; bold?: boolean; bad?: boolean; gap?: boolean }) => (
  <tr className={`border-b border-black/5 ${bold ? 'font-semibold' : ''} ${bad ? 'text-red-600' : ''} ${gap ? '[&>*]:pt-4' : ''}`}>
    <th scope="row" className={`py-1 text-left ${bold ? 'font-semibold' : 'font-normal'}`}>{k}</th>
    <td className="py-1 pl-3 text-right tabular-nums text-ink/55">{all ?? ''}</td><td className="py-1 pl-3 text-right tabular-nums">{each}</td></tr>)
