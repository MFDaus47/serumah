import { useState } from 'react'
import { useApp, uid } from '../store'
import type { Workplace } from '../types'
import { Badge, Check, Empty, Field, Modal, Title, useBusy } from '../ui'
import { PinBlock } from '../map/PinPicker'
import { findHome } from '../lib/places'
import { liveWorkplaces } from '../lib/calc'
import { hoursOf, setHours } from '../lib/hours'

const blank = (): Workplace => ({ id: uid(), name: '', company: '', address: '', description: '', hours: '', active: true, color: '#34bbff' })

export default function Workplaces() {
  const { st, set, toast } = useApp()
  const [edit, setEdit] = useState<Workplace | null>(null)
  const { busy, err, run } = useBusy()
  const live = new Set(liveWorkplaces(st.workplaces, st.tenants, st.settings).map((w) => w.id))
  const [msg, setMsg] = useState('')
  const save = () => {
    if (!edit!.name.trim()) return toast('Give the workplace a name first.', { tone: 'warn' })
    set((s) => ({ workplaces: s.workplaces.some((w) => w.id === edit!.id) ? s.workplaces.map((w) => (w.id === edit!.id ? edit! : w)) : [...s.workplaces, edit!] }))
    setEdit(null); toast('Saved')
  }
  const patch = (id: string, p: Partial<Workplace>) => set((s) => ({ workplaces: s.workplaces.map((x) => (x.id === id ? { ...x, ...p } : x)) }))
  const assign = (wid: string, tid: string, on: boolean) => set((s) => ({ tenants: s.tenants.map((t) => (t.id === tid ? { ...t, workplaceId: on ? wid : t.workplaceId === wid ? '' : t.workplaceId } : t)) }))
  const remove = (w: Workplace) => { set((s) => ({ workplaces: s.workplaces.filter((x) => x.id !== w.id), tenants: s.tenants.map((t) => (t.workplaceId === w.id ? { ...t, workplaceId: '' } : t)) })); toast(`Deleted ${w.name}`, { undo: true }) }
  return (
    <div>
      <Title sub="Where each of you works. Every trip is timed to these spots and hours." right={<button className="btn btn-primary" onClick={() => { setEdit(blank()); setMsg('') }}>+ Add workplace</button>}>Workplaces</Title>
      {!st.workplaces.length && <Empty icon="🏢">No workplaces yet.</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {st.workplaces.map((w, i) => (
          <div key={w.id} className={`card lift rise relative overflow-hidden ${w.active ? '' : 'opacity-60'}`} style={{ animationDelay: `${i * 60}ms` }}>
            <div className="absolute inset-x-0 top-0 h-1.5" style={{ background: w.color }} />
            <div className="flex items-center justify-between pt-1"><b className="text-lg">{w.name}</b>{!w.active ? <Badge>inactive</Badge> : !live.has(w.id) && <Badge>nobody going</Badge>}</div>
            <div className="text-sm text-ink/50">{w.company}</div>
            <div className="mt-2 text-sm">{w.address}</div>
            <div className="mt-1 text-sm text-ink/70">{hoursOf(w).arrive} to {hoursOf(w).leave}{!Object.keys(setHours(w)).length && <button type="button" className="ml-1.5 cursor-pointer text-xs text-signal underline-offset-2 hover:underline" onClick={() => { setEdit(w); setMsg('') }}>a guess, set the real hours</button>}</div>
            <div className="mt-2 text-xs">{w.lat != null ? <span className="text-ink/60">📍 Pinned on the map</span> : /confirm/i.test(w.address) ? <Badge tone="amber">needs an exact address</Badge> : <Badge tone="amber"><span className="shimmer">locating…</span></Badge>} {w.geo === 'auto' && <Badge tone="amber">auto-located, check it</Badge>}</div>
            <div className="mt-2 text-sm text-ink/70">Housemates here: {st.tenants.filter((t) => t.workplaceId === w.id).map((t) => t.name + (st.settings.pool.includes(t.status) ? '' : ' (not in the group)')).join(', ') || '—'}</div>
            {w.active && !live.has(w.id) && <div className="mt-1 text-xs text-ink/50">Left off the map and routes until someone here is back in the group.</div>}
            <div className="mt-3 flex flex-wrap gap-2"><button className="btn" onClick={() => { setEdit(w); setMsg('') }}>Edit</button>
              {w.lat != null && <button className="btn" onClick={() => { patch(w.id, { lat: undefined, lng: undefined, geo: undefined }); toast(`Looking up ${w.name} again…`) }}>Re-locate</button>}
              <button className="btn" onClick={() => patch(w.id, { active: !w.active })}>{w.active ? 'Hide' : 'Show'}</button>
              <button className="btn btn-danger ml-auto" onClick={() => remove(w)}>Delete</button></div>
          </div>))}
      </div>
      {edit && (
        <Modal sticky title={st.workplaces.some((w) => w.id === edit.id) ? 'Edit workplace' : 'Add workplace'} onClose={() => setEdit(null)}
          footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name"><input className="inp" autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Company"><input className="inp" value={edit.company} onChange={(e) => setEdit({ ...edit, company: e.target.value })} /></Field>
            <Field label="Address" className="sm:col-span-2"><input className="inp" autoComplete="off" value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
            <div className="sm:col-span-2 text-sm">
              <button className="btn" disabled={busy || !edit.address} onClick={() => run(async () => { const r = await findHome(edit.name, edit.address); if (!r) setMsg('No match. Refine the address, or tap the map where it is.'); else { setEdit({ ...edit, lat: r.lat, lng: r.lng, geo: 'auto' }); setMsg('Found: ' + r.label + '. Drag the pin onto the right building if it is off.') } })}>{busy ? 'Searching…' : 'Find on map'}</button>
              <span className="ml-2 text-ink/55">{err || msg}</span>
            </div>
            <PinBlock className="sm:col-span-2" lat={edit.lat} lng={edit.lng} color={edit.color} set={(p) => setEdit({ ...edit, ...p })} />
            {(['arrive', 'leave'] as const).map((k) => <Field key={k} label={k === 'arrive' ? 'Work starts' : 'Work ends'}><input className="inp" type="time" value={hoursOf(edit)[k]} onChange={(e) => e.target.value && setEdit({ ...edit, [k]: e.target.value })} /></Field>)}
            <p className="-mt-1 text-xs text-ink/55 sm:col-span-2">Rush-hour drives, trains and the last train home are worked out for these times.{!Object.keys(setHours(edit)).length && ' 8 to 6 is a guess until you change it.'}</p>
            <Field label="Marker colour"><input type="color" className="h-11 w-full cursor-pointer rounded-xl" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></Field>
            <Field label="Notes" className="sm:col-span-2"><input className="inp" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Check label="Show on the map" checked={edit.active} onChange={(b) => setEdit({ ...edit, active: b })} />
            <div className="sm:col-span-2"><span className="lbl">Who works here (saved immediately; a housemate has one workplace)</span>
              <div className="flex flex-wrap gap-3">{st.tenants.map((t) => <Check key={t.id} label={t.name} checked={t.workplaceId === edit.id} onChange={(b) => assign(edit.id, t.id, b)} />)}</div></div>
          </div>
        </Modal>)}
    </div>
  )
}
