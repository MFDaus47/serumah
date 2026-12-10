import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, Marker, Pane, Popup, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import MarkerClusterGroup from 'react-leaflet-cluster'
import L from 'leaflet'
import 'react-leaflet-cluster/dist/assets/MarkerCluster.css'
import 'react-leaflet-cluster/dist/assets/MarkerCluster.Default.css'
import { useApp } from '../store'
import { useAuto } from '../lib/auto'
import { Count, CoordPaste, Switch, Tags } from '../ui'
import { ckey, costOf, driveTone, haversine, headcount, metres, mins, nearestStations, rm0, safeUrl, trainRoute, type TrainRoute } from '../lib/calc'
import { KINDS, LINE_KIND, TAG, route } from '../lib/geo'
import { HOUSE_PATH, PIN_BOX, listingClusterHtml, listingPinHtml, paintPin, pinView } from '../lib/pins'
import type { AppState, Property, Station, Workplace } from '../types'

// Icons are created once and never swapped, so their drop-in animation plays only when a pin first appears.
const icons = new Map<string, L.DivIcon>()
const cached = (k: string, make: () => L.DivIcon) => { let i = icons.get(k); if (!i) { i = make(); icons.set(k, i) } return i }
const propIcon = () => cached('p', () => L.divIcon({ className: 'lpin-wrap', iconSize: PIN_BOX.size, iconAnchor: PIN_BOX.anchor, tooltipAnchor: PIN_BOX.tooltip, html: listingPinHtml() }))
// Cluster icons depend on the count, so they are made per cluster (cheap: a few per zoom level).
const clusterIcon = (c: { getChildCount(): number }) => L.divIcon({ className: 'lpin-cluster-wrap', iconSize: [48, 48], html: listingClusterHtml(c.getChildCount()) })
const workIcon = (c: string) => cached('w' + c, () => L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: `<div class="pin pin-w" style="background:${c}"></div>` }))
const stationIcon = (s: Station) => {
  const ks = s.kinds?.length ? s.kinds : [s.kind]
  return cached('s' + ks.join(), () => L.divIcon({ className: '', iconSize: [ks.length * 36 + 4, 20], iconAnchor: [(ks.length * 36 + 4) / 2, 10], html: `<div class="stn">${ks.map((k) => `<span style="background:${KINDS[k]}">${TAG[k]}</span>`).join('')}</div>` }))
}

/** Route line that draws itself from start to end. Remount (change key) to replay. */
function Drawn({ positions, color, weight, opacity = 0.9 }: { positions: [number, number][]; color: string; weight: number; opacity?: number }) {
  const ref = useRef<L.Polyline>(null)
  useEffect(() => {
    const el = ref.current?.getElement() as SVGPathElement | undefined
    if (!el?.getTotalLength) return
    const len = el.getTotalLength()
    el.style.transition = 'none'; el.style.strokeDasharray = `${len}`; el.style.strokeDashoffset = `${len}`
    el.getBoundingClientRect()
    el.style.transition = 'stroke-dashoffset 1s ease-out'; el.style.strokeDashoffset = '0'
    const t = setTimeout(() => { el.style.strokeDasharray = ''; el.style.transition = '' }, 1100)
    return () => clearTimeout(t)
  }, [])
  return <Polyline ref={ref} positions={positions} pathOptions={{ color, weight, opacity, lineCap: 'round' }} />
}
type Leg = { line: [number, number][]; m: number; s: number }

function Picker({ on }: { on: (lat: number, lng: number) => void }) { useMapEvents({ click: (e) => on(e.latlng.lat, e.latlng.lng) }); return null }
/** Fits all pins when the number of pins changes (first load, a new listing, a workplace found), not when one is dragged. */
function View({ points, focus }: { points: [number, number][]; focus?: [number, number] }) {
  const map = useMap()
  useEffect(() => { if (points.length) map.fitBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 15 }) }, [points.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focus) return
    const z = Math.max(map.getZoom(), 14)
    // On phones the details panel covers the bottom of the map, so aim the selected pin at the upper quarter instead
    // of the centre (same breakpoint as the panel in Details). Done in pixels at the target zoom, then turned back into a place.
    const phone = matchMedia('(max-width: 39.99rem)').matches
    const c = phone ? map.unproject(map.project(focus, z).add([0, map.getSize().y * 0.25]), z) : focus
    map.flyTo(c, z, { duration: 0.7 })
  }, [focus?.[0], focus?.[1]]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

/** A listing pin. State (selected, hovered, starred, rejected) is CSS classes on the pin, so it animates instead of redrawing.
 *  It is painted after every render and again on 'add', because a pin leaving a cluster gets a brand-new element. */
function PropMarker({ p, selected, hot, onClick, onHover, onDrag }: { p: Property; selected: boolean; hot: boolean; onClick: () => void; onHover: (on: boolean) => void; onDrag: (lat: number, lng: number) => void }) {
  const ref = useRef<L.Marker>(null)
  const paint = () => { const el = ref.current?.getElement(); if (el) paintPin(el, pinView(p, selected, hot)) }
  useEffect(paint)
  return (
    <Marker ref={ref} draggable position={[p.lat!, p.lng!]} icon={propIcon()} zIndexOffset={selected ? 1000 : hot ? 500 : 0}
      eventHandlers={{ add: paint, click: onClick, mouseover: () => onHover(true), mouseout: () => onHover(false), dragend: (e) => { const { lat, lng } = (e.target as L.Marker).getLatLng(); onDrag(lat, lng) } }}>
      <Tooltip direction="top">{p.name}</Tooltip>
    </Marker>
  )
}

const SORTS = { near: 'Closest to workplaces', cheap: 'Cheapest per person', longest: 'Shortest longest drive', fair: 'Fairest drives' } as const
type Sort = keyof typeof SORTS
const gmaps = (a: [number, number], b: [number, number], mode: 'transit' | 'driving' | 'walking') => `https://www.google.com/maps/dir/?api=1&origin=${a[0]},${a[1]}&destination=${b[0]},${b[1]}&travelmode=${mode}`

export default function MapPage() {
  const { st, set, toast } = useApp()
  const [sel, setSel] = useState('')
  const [hot, setHot] = useState('')
  const [pick, setPick] = useState('')
  const [allStations, setAll] = useState(false)
  const [sort, setSort] = useState<Sort>('near')
  const [maxRent, setMaxRent] = useState('')
  const [starred, setStarred] = useState(false)
  const [rejected, setRejected] = useState(false)
  const [lines, setLines] = useState<Record<string, Leg | 'fail'>>({})
  const cache = useRef<typeof lines>({})
  const cardEls = useRef<Record<string, HTMLElement | null>>({})
  const { lost } = useAuto()
  const n = headcount(st.tenants, st.settings)

  const wps = st.workplaces.filter((w) => w.active && w.lat != null)
  const info = useMemo(() => st.properties.map((p) => {
    const here = p.lat != null
    const wd = wps.map((w) => ({ w, km: here ? haversine([p.lat!, p.lng!], [w.lat!, w.lng!]) / 1000 : undefined, drive: st.commutes[ckey(p.id, w.id, 'driving')] }))
    const drives = wd.flatMap((x) => (x.drive ? [x.drive.minutes] : []))
    return { p, here, near: nearestStations(p, st.stations, 3), wd, total: wd.reduce((a, x) => a + (x.km ?? 0), 0), per: costOf(p, st.settings, n).perTenant,
      longest: drives.length ? Math.max(...drives) : undefined, gap: drives.length > 1 ? Math.max(...drives) - Math.min(...drives) : undefined }
  }), [st.properties, st.workplaces, st.commutes, st.stations, st.settings, n]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = info.filter((r) => (rejected || r.p.status !== 'Rejected') && (!starred || r.p.favourite) && (!+maxRent || r.p.rent <= +maxRent))
  const groups = useMemo(() => {
    const by = (f: (r: (typeof info)[0]) => number | undefined) => (x: (typeof info)[0], y: (typeof info)[0]) => (f(x) ?? 1e9) - (f(y) ?? 1e9)
    if (sort !== 'near') return [['', [...shown].sort(by(sort === 'cheap' ? (r) => r.per : sort === 'longest' ? (r) => r.longest : (r) => r.gap))] as const]
    const m = new Map<string, typeof info>()
    for (const r of shown) { const a = !r.here ? 'Location not set yet' : r.p.area || 'No area'; m.set(a, [...(m.get(a) ?? []), r]) }
    return [...m.entries()].map(([a, rs]) => [a, rs.sort((x, y) => x.total - y.total)] as const).sort(([a], [b]) => (a.startsWith('Location') ? 1 : b.startsWith('Location') ? -1 : a.localeCompare(b)))
  }, [shown, sort])

  const cur = info.find((r) => r.p.id === sel)
  const points: [number, number][] = [...info.filter((r) => r.here).map((r) => [r.p.lat!, r.p.lng!] as [number, number]), ...wps.map((w) => [w.lat!, w.lng!] as [number, number])]
  const shownStations = allStations ? st.stations
    : cur ? cur.near.map((x) => x.s).concat(st.stations.filter((s) => cur.here && haversine([cur.p.lat!, cur.p.lng!], [s.lat, s.lng]) < 1500))
      : st.stations.filter((s) => info.some((r) => r.here && haversine([r.p.lat!, r.p.lng!], [s.lat, s.lng]) < 1200))
  const uniq = [...new Map(shownStations.map((s) => [s.id, s])).values()]

  // Street routes for the selected listing only (public OSRM servers, fetched one at a time).
  const sig = cur?.here ? `${cur.p.id}|${cur.p.lat},${cur.p.lng}|${wps.map((w) => `${w.id}:${w.lat},${w.lng}`)}` : ''
  useEffect(() => {
    if (!cur?.here) return
    let dead = false
    ;(async () => {
      const a: [number, number] = [cur.p.lat!, cur.p.lng!]
      const jobs = [...wps.map((w) => ({ k: `${sig}|w${w.id}`, b: [w.lat!, w.lng!] as [number, number], m: 'car' as const })), ...cur.near.map(({ s }) => ({ k: `${sig}|s${s.id}`, b: [s.lat, s.lng] as [number, number], m: 'foot' as const }))]
      const trains = wps.flatMap((w) => { const o = trainRoute(cur.p, w, st.stations); return o ? [{ k: `${sig}|b${w.id}`, b: [o.b.lat, o.b.lng] as [number, number], from: [w.lat!, w.lng!] as [number, number], m: 'foot' as const }] : [] })
      for (const j of [...jobs, ...trains] as { k: string; b: [number, number]; from?: [number, number]; m: 'car' | 'foot' }[]) {
        if (dead || cache.current[j.k]) continue
        try { const x = await route(j.from ?? a, j.b, j.m, true); cache.current[j.k] = { line: x.line!, m: x.meters, s: x.seconds } } catch { cache.current[j.k] = 'fail' }
        if (!dead) setLines({ ...cache.current })
        await new Promise((r) => setTimeout(r, 300))
      }
    })()
    return () => { dead = true }
  }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  const leg = (k: string) => { const l = lines[`${sig}|${k}`]; return typeof l === 'object' ? l : undefined }
  const line = (k: string) => leg(k)?.line

  const place2 = (k: 'p' | 'w', id: string, lat: number, lng: number) => {
    set((s) => k === 'p' ? { properties: s.properties.map((p) => (p.id === id ? { ...p, lat, lng, geo: 'manual' as const } : p)) } : { workplaces: s.workplaces.map((w) => (w.id === id ? { ...w, lat, lng, geo: 'manual' as const } : w)) })
    toast('Pin moved', { undo: true })
  }
  const place = (lat: number, lng: number) => { const [k, id] = pick.split(':'); place2(k as 'p' | 'w', id, lat, lng); setPick('') }
  const propMarker = (p: Property) => <PropMarker key={p.id} p={p} selected={sel === p.id} hot={hot === p.id} onClick={() => setSel(p.id)} onHover={(on) => hover(on ? p.id : '', true)} onDrag={(lat, lng) => place2('p', p.id, lat, lng)} />
  const star = (id: string) => set((s) => ({ properties: s.properties.map((p) => (p.id === id ? { ...p, favourite: !p.favourite } : p)) }))
  // Only with a real mouse: phones fire a fake mouseover on tap, and scrolling to the card there would yank the map off-screen.
  const hover = (id: string, fromMap = false) => { setHot(id); if (fromMap && id && matchMedia('(hover: hover)').matches) cardEls.current[id]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }

  // only ask for a spot when the automatic address search cannot do it (no address, an unconfirmed one, or not found)
  const missingW = st.workplaces.filter((w) => w.active && w.lat == null && (!w.address || /confirm/i.test(w.address) || lost.includes(w.name)))

  const card = ({ p, near, wd, per }: (typeof info)[0], i: number) => (
    <div key={p.id} ref={(el) => { cardEls.current[p.id] = el }} style={{ animationDelay: `${Math.min(i, 12) * 45}ms` }}
      onClick={() => setSel(sel === p.id ? '' : p.id)} onMouseEnter={() => hover(p.id)} onMouseLeave={() => hover('')}
      role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(sel === p.id ? '' : p.id)}
      className={`rise group cursor-pointer rounded-2xl bg-white p-4 transition duration-200 ${sel === p.id ? 'scale-[1.015] shadow-lg ring-2 ring-signal' : hot === p.id ? '-translate-y-0.5 shadow-md ring-1 ring-signal/30' : 'shadow-sm'} ${p.status === 'Rejected' ? 'opacity-55' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><b className="block leading-tight">{p.demo && <span className="mr-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">DEMO</span>}{p.name}</b>
          <span className="text-xs text-ink/50">{p.status !== 'Considering' && <>{p.status} · </>}{rm0(p.rent)}/mo{p.arrangement === 'room' ? ' · room' : ''}</span></div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="text-right leading-none"><div className="text-lg font-semibold tabular-nums">{rm0(per)}</div><div className="text-[10px] text-ink/45">per person</div></div>
          <button className={`star ${p.favourite ? 'on' : ''}`} aria-label={p.favourite ? 'Remove star' : 'Star this listing'} onClick={(e) => { e.stopPropagation(); star(p.id) }}>{p.favourite ? '★' : '☆'}</button>
        </div>
      </div>
      {p.lat == null ? (
        <div className="mt-2 text-sm text-ink/60">{p.address ? <span className="shimmer">Looking up this address…</span> : 'No address yet.'} <button className="underline" onClick={(e) => { e.stopPropagation(); setPick('p:' + p.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Set on map</button></div>
      ) : <>
        <div className="mt-3 space-y-2 text-sm">
          {wd.map(({ w, km, drive }) => (
            <div key={w.id}>
              <div className="flex items-center gap-2"><i className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: w.color }} /><span className="min-w-0 flex-1 truncate">{w.name}</span>
                <span className="shrink-0 tabular-nums">{drive ? <><b><Count value={drive.minutes} /></b> min · {drive.distKm?.toFixed(1)} km</> : <span className="text-ink/50">{km!.toFixed(1)} km straight</span>}</span></div>
              <div className="bar mt-1"><i style={{ width: `${drive ? Math.min(100, (drive.minutes / 60) * 100) : 0}%`, background: driveTone(drive?.minutes) }} /></div>
            </div>))}
          {!wd.length && <div className="text-ink/60">No workplace locations yet.</div>}
          {wd.some((x) => x.drive) && <div className="text-[10px] text-ink/40">Drive times assume no traffic.</div>}
        </div>
        <div className="mt-3 space-y-1.5 border-t border-ink/10 pt-2 text-sm">
          {near.map(({ s, d }) => { const w = st.walk[`${p.id}|${s.id}`]; return (
            <div key={s.id}><div className="flex items-center gap-2"><Tags s={s} /><span className="min-w-0 flex-1 truncate">{s.name}</span><span className="shrink-0 tabular-nums">{w ? `${metres(w.m)} walk` : `${metres(d)} straight`}</span></div>
              {s.lines?.length ? <div className="ml-1 text-xs text-ink/45">{s.lines.join(' · ')}</div> : null}</div>) })}
          {!near.length && <div className="text-ink/60">No stations found.</div>}
        </div>
        {p.geo === 'auto' && <div className="mt-2 text-xs text-amber-700">Location found from the address. Drag the pin if it's off.</div>}
      </>}
    </div>)

  return (
    <div className="grid gap-4 lg:grid-cols-[410px_1fr]">
      <div className="order-2 min-w-0 space-y-3 lg:order-1 lg:h-[calc(100dvh-6.5rem)] lg:overflow-y-auto lg:pr-1">
        <div className="card space-y-2.5 !p-3">
          <div className="flex items-center gap-2">
            <select className="inp min-w-0 !py-1.5" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <input className="inp !w-28 !py-1.5" type="number" inputMode="numeric" min={0} placeholder="Max rent" value={maxRent} onChange={(e) => setMaxRent(e.target.value)} aria-label="Maximum rent" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="chip" aria-pressed={starred} onClick={() => setStarred(!starred)}>★ Starred</button>
            <button className="chip" aria-pressed={rejected} onClick={() => setRejected(!rejected)}>Show rejected</button>
            <span className="ml-auto text-xs text-ink/45">{shown.length} of {info.length}</span>
          </div>
        </div>
        {!!missingW.length && (
          <div className="rise space-y-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
            <b>{missingW.map((w) => w.name).join(', ')}</b> {missingW.length > 1 ? "don't" : "doesn't"} have a location yet.
            {missingW.map((w) => <div key={w.id}><div className="mb-1 font-medium">{w.name}</div><CoordPaste onSet={(lat, lng) => place2('w', w.id, lat, lng)} />
              <button className="mt-1 py-2 text-xs underline" onClick={() => { setPick('w:' + w.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>or tap or click its spot on the map</button></div>)}
          </div>)}
        {!info.length && <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-ink/60">No listings yet. Add one under Listings.</div>}
        {!!info.length && !shown.length && <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-ink/60">Nothing matches these filters.</div>}
        {groups.map(([area, rs]) => (<section key={area}>{area && <h3 className="mb-2 px-1 text-sm font-semibold text-ink/50">{area} <span className="font-normal text-ink/35">{rs.length}</span></h3>}<div className="space-y-2.5">{rs.map((x, i) => card(x, i))}</div></section>))}
      </div>
      <div className="order-1 min-w-0 lg:sticky lg:top-[4.5rem] lg:order-2 lg:self-start">
        <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
          {pick ? <b className="fade text-indigo-700">Tap or click the map where it is.</b> : <span className="text-ink/55">Drag any pin to correct its location.</span>}
          {pick && <button className="btn py-0.5" onClick={() => setPick('')}>Cancel</button>}
          <span className="ml-auto"><Switch label="Show every station" checked={allStations} onChange={setAll} /></span>
        </div>
        <div className="relative">
          <div className="h-[58dvh] min-h-[300px] overflow-hidden rounded-3xl shadow-lg ring-1 ring-black/5 lg:h-[calc(100dvh-9.5rem)]" style={{ cursor: pick ? 'crosshair' : undefined }}>
            <MapContainer center={[3.12, 101.66]} zoom={12} className="h-full w-full">
              <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <View points={points} focus={cur?.here ? [cur.p.lat!, cur.p.lng!] : undefined} />
              {pick && <Picker on={place} />}
              {cur?.here && cur.near.map(({ s }) => { const l = line('s' + s.id); return l ? <Drawn key={sig + 's' + s.id} positions={l} color={KINDS[s.kind]} weight={4} opacity={0.85} /> : <Polyline key={'f' + s.id} positions={[[cur.p.lat!, cur.p.lng!], [s.lat, s.lng]]} pathOptions={{ color: KINDS[s.kind], weight: 2, opacity: 0.4, dashArray: '3 6' }} /> })}
              {cur?.here && wps.map((w) => { const l = line('w' + w.id); return l ? <Drawn key={sig + 'w' + w.id} positions={l} color={w.color} weight={5} opacity={0.85} /> : <Polyline key={'f' + w.id} positions={[[cur.p.lat!, cur.p.lng!], [w.lat!, w.lng!]]} pathOptions={{ color: w.color, weight: 3, opacity: 0.4, dashArray: '6 8' }} /> })}
              {cur?.here && wps.map((w) => { const l = line('b' + w.id); return l ? <Drawn key={sig + 'b' + w.id} positions={l} color={w.color} weight={3} opacity={0.6} /> : null })}
              {(allStations ? [] : uniq).map((s) => <Marker key={s.id} position={[s.lat, s.lng]} icon={stationIcon(s)} zIndexOffset={500}><Tooltip permanent={!!cur} direction="right" offset={[s.kinds && s.kinds.length > 1 ? 40 : 22, 0]}>{s.name}</Tooltip><Popup><b>{s.name}</b><br />{(s.kinds ?? [s.kind]).join(' + ')}{s.lines?.length ? ' · ' + s.lines.join(', ') : ''}</Popup></Marker>)}
              {allStations && <MarkerClusterGroup chunkedLoading disableClusteringAtZoom={15}>{st.stations.map((s) => <Marker key={s.id} position={[s.lat, s.lng]} icon={stationIcon(s)}><Popup><b>{s.name}</b><br />{(s.kinds ?? [s.kind]).join(' + ')}</Popup></Marker>)}</MarkerClusterGroup>}
              {wps.map((w) => (
                <Marker key={w.id} draggable position={[w.lat!, w.lng!]} icon={workIcon(w.color)} zIndexOffset={800} eventHandlers={{ dragend: (e) => { const { lat, lng } = (e.target as L.Marker).getLatLng(); place2('w', w.id, lat, lng) } }}>
                  <Tooltip permanent direction="top" offset={[0, -14]}>{w.name}</Tooltip>
                  <Popup><b>{w.name}</b><br />{w.company}<br /><span className="text-xs">{w.address}</span>{w.geo === 'auto' && <div className="text-xs text-amber-700">Found from the address. Drag if wrong.</div>}</Popup></Marker>))}
              {/* Listings are what you are choosing between, so they get their own layer above stations and workplaces
                  (Leaflet's marker pane is z-index 600, tooltips 650). Listings that would overlap merge into one numbered
                  house; clicking it zooms in, and pins at the exact same spot fan out. The selected listing stays outside
                  the group so it can never hide inside a cluster. */}
              <Pane name="listings" style={{ zIndex: 620 }}>
                <MarkerClusterGroup clusterPane="listings" maxClusterRadius={40} showCoverageOnHover={false} spiderfyOnMaxZoom iconCreateFunction={clusterIcon}>
                  {shown.filter((r) => r.here && r.p.id !== sel).map(({ p }) => propMarker(p))}
                </MarkerClusterGroup>
                {cur?.here && shown.includes(cur) && propMarker(cur.p)}
              </Pane>
            </MapContainer>
          </div>
          {cur?.here && <div key={cur.p.id}><Details p={cur.p} wps={wps} st={st} leg={leg} onClose={() => setSel('')} /></div>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink/70">
          {Object.entries(KINDS).filter(([k]) => k !== 'Other').map(([k, c]) => <span key={k} className="flex items-center gap-1"><span className="rounded px-1 text-[9px] font-extrabold text-white" style={{ background: c }}>{TAG[k as keyof typeof TAG]}</span>{k}</span>)}<span>■ workplace</span><span className="flex items-center gap-1"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" className="fill-signal"><path d={HOUSE_PATH} /></svg>listing</span>
          <span className="ml-auto">Stations: Wikidata snapshot, may miss new stations.</span>
        </div>
      </div>
    </div>
  )
}

/** The card over the map: drive, walk and train for each workplace. */
function Details({ p, wps, st, leg, onClose }: { p: Property; wps: Workplace[]; st: AppState; leg: (k: string) => Leg | undefined; onClose: () => void }) {
  const walkTxt = (k: string, straight: number) => { const l = leg(k); return l ? `${metres(l.m)} walk` : `${metres(straight)} straight` }
  const link = safeUrl(p.url)
  return (
    // Phones: a panel pinned above the tab bar (like a maps app), so the map stays visible above it and the list can still
    // scroll behind. From sm up it is the original card floating over the map's corner.
    <div className="rise fixed inset-x-2 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-[1450] max-h-[45dvh] overflow-y-auto overscroll-contain rounded-3xl bg-white/95 p-4 shadow-2xl ring-1 ring-black/5 backdrop-blur-xl sm:absolute sm:inset-x-auto sm:bottom-3 sm:left-3 sm:z-[1000] sm:max-h-[66%] sm:w-[400px] sm:ring-0">
      <div className="mb-3 flex items-start justify-between gap-2"><div className="min-w-0"><div className="font-semibold leading-tight">{p.name}</div><div className="text-xs text-ink/60">{p.area || p.address} · {rm0(p.rent)}/mo</div></div>
        <div className="flex shrink-0 gap-1.5">{link && <a className="btn py-0.5" href={link} target="_blank" rel="noreferrer">Listing ↗</a>}<button className="btn py-0.5" onClick={onClose} aria-label="Close details">✕</button></div></div>
      <div className="space-y-3">
        {wps.map((w, wi) => {
          const d = st.commutes[ckey(p.id, w.id, 'driving')], wk = st.commutes[ckey(p.id, w.id, 'walking')], o = trainRoute(p, w, st.stations)
          const who = st.tenants.filter((t) => t.workplaceId === w.id && st.settings.pool.includes(t.status)).map((t) => t.name).join(', ')
          const from: [number, number] = [p.lat!, p.lng!], to: [number, number] = [w.lat!, w.lng!]
          return (
            <div key={w.id} className="rise rounded-2xl bg-black/[.04] p-3 text-sm" style={{ animationDelay: `${wi * 80}ms` }}>
              <div className="mb-2 flex items-center gap-2 font-medium"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: w.color }} />{w.name}{who && <span className="text-xs font-normal text-ink/50">{who}</span>}</div>
              <div className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1">
                <span className="text-ink/55">Drive</span><span>{d ? <><b>{mins(d.minutes)}</b> · {d.distKm?.toFixed(1)} km <span className="text-xs text-ink/45">no traffic</span></> : <span className="shimmer">calculating…</span>}</span>
                {wk && wk.minutes <= 30 && <><span className="text-ink/55">Walk</span><span><b>{mins(wk.minutes)}</b> · {wk.distKm?.toFixed(1)} km</span></>}
                <span className="text-ink/55">Train</span>
                <span>{o === undefined ? <span className="text-ink/50">no station data</span> : o === null ? <span className="text-ink/60">No train route found within 2 changes of the nearest stations.</span> : <Steps o={o} w={w} walkTxt={walkTxt} />}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs [&>a]:py-1"><a className="text-signal hover:underline" href={gmaps(from, to, 'transit')} target="_blank" rel="noreferrer">Transit times in Google Maps ↗</a><a className="text-signal hover:underline" href={gmaps(from, to, 'driving')} target="_blank" rel="noreferrer">Traffic ↗</a></div>
            </div>)
        })}
        {!wps.length && <div className="text-sm text-ink/60">Add workplace locations to see routes.</div>}
      </div>
      <p className="mt-2 text-[11px] text-ink/50">Train routes use station lines only; no journey time is estimated. Drive times assume empty roads. “Straight” means the walking route hasn't loaded.</p>
    </div>)
}

/** The train route as a short timeline: walk, ride, change, ride, walk. */
function Steps({ o, w, walkTxt }: { o: TrainRoute; w: Workplace; walkTxt: (k: string, straight: number) => string }) {
  const col = (line: string) => KINDS[LINE_KIND[line] ?? 'Other']
  return (
    <div className="steps">
      <div className="step walk" style={{ '--i': 0, '--c': '#94a3b8' } as React.CSSProperties}><b className="node" /><span>Walk {walkTxt('s' + o.a.id, o.dA).replace(' walk', '')} to <b>{o.a.name}</b> <Tags s={o.a} /></span></div>
      {o.legs.map((l, k) => (
        <Fragment key={k}>
          <div className="step ride" style={{ '--i': 1 + 2 * k, '--c': col(l.line) } as React.CSSProperties}><b className="node" /><span className="text-xs text-ink/60">Ride the <b style={{ color: col(l.line) }}>{l.line}</b></span></div>
          <div className="step" style={{ '--i': 2 + 2 * k, '--c': k < o.legs.length - 1 ? col(o.legs[k + 1].line) : '#94a3b8' } as React.CSSProperties}><b className="node" style={{ borderColor: col(l.line) }} /><span>{k < o.legs.length - 1 ? <>Change at <b>{l.to.name}</b></> : <>Get off at <b>{l.to.name}</b></>}</span></div>
        </Fragment>))}
      <div className="step walk" style={{ '--i': 2 + 2 * o.legs.length, '--c': '#94a3b8' } as React.CSSProperties}><b className="node" style={{ borderColor: w.color }} /><span>Walk {walkTxt('b' + w.id, o.dB).replace(' walk', '')} to <b>{w.name}</b></span></div>
    </div>
  )
}
