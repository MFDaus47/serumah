import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Circle, CircleMarker, ImageOverlay, MapContainer, TileLayer, Marker, Pane, Popup, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import MarkerClusterGroup from 'react-leaflet-cluster'
import L from 'leaflet'
import 'react-leaflet-cluster/dist/assets/MarkerCluster.css'
import 'react-leaflet-cluster/dist/assets/MarkerCluster.Default.css'
import { useApp } from '../store'
import { sig as spotSig, useAuto } from '../lib/auto'
import { api, NoServer, TrafficOff } from '../lib/api'
import { shortLabel, type Place } from '../lib/places'
import { FitLine, Switch, Tags } from '../ui'
import { BARS_NOTE, BeatenLine, TripRows, WayToggle } from '../Trips'
import { bestFirst, longestOf } from '../lib/fit'
import { useHomes, usePick } from '../lib/homes'
import { setHours } from '../lib/hours'
import { mapTarget, useOpen } from '../lib/open'
import { endsOf, stepsOf, transitTo, useNet, type Transit } from '../lib/transit'
import { feels, goersOf } from '../lib/trips'
import { alongMap } from '../lib/along'
import { ckey, haversine, liveWorkplaces, metres, nearestStations, rm0 } from '../lib/calc'
import { KINDS, TAG, route } from '../lib/geo'
import { routeFrame } from '../lib/frame'
import { neighbour } from '../lib/swipe'
import { HOUSE_PATH, PIN_BOX, listingClusterHtml, listingPinHtml, paintPin, pinView } from '../lib/pins'
import { NO_FILTERS, matches, roomsLabel, type Filters } from '../lib/filters'
import { visibleCentreShift, type Snap, type SnapHeights } from '../lib/sheet'
import { prefersReducedMotion, useLayout } from '../lib/useLayout'
import { BottomSheet } from '../map/BottomSheet'
import { CardStrip } from '../map/CardStrip'
import { Details, FoundCard, type Leg } from '../map/Details'
import { getRush, offHours, putRush, useRush } from '../lib/rush'
import { FilterChips } from '../map/FilterChips'
import { StartList } from '../map/StartList'
import { STAGE, rejectedLast, stage } from '../lib/progress'
import { Thumb } from '../map/Photos'
import { photosOf } from '../lib/streetphotos'
import { BestCard, BestKey } from '../map/BestAreas'
import { SearchBox } from '../map/SearchBox'
import { useCarRanges } from '../lib/reach'
import { NEAR_M, planAreas, type Spot } from '../lib/areas'
import { heatUrl } from '../map/heat'
import type { Commute, Property, PropStatus, Station, Workplace } from '../types'

// Icons are created once and never swapped, so their drop-in animation plays only when a pin first appears.
const icons = new Map<string, L.DivIcon>()
const cached = (k: string, make: () => L.DivIcon) => { let i = icons.get(k); if (!i) { i = make(); icons.set(k, i) } return i }
const propIcon = () => cached('p', () => L.divIcon({ className: 'lpin-wrap', iconSize: PIN_BOX.size, iconAnchor: PIN_BOX.anchor, tooltipAnchor: PIN_BOX.tooltip, html: listingPinHtml() }))
// Cluster icons depend on the count, so they are made per cluster (cheap: a few per zoom level).
const clusterIcon = (c: { getChildCount(): number }) => L.divIcon({ className: 'lpin-cluster-wrap', iconSize: [48, 48], html: listingClusterHtml(c.getChildCount()) })
const bestIcon = (n: number) => cached('best' + n, () => L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [14, 14], html: `<div class="best-pin">${n}</div>` }))
const workIcon = (c: string) => cached('w' + c, () => L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: `<div class="pin pin-w" style="background:${c}"></div>` }))
const foundIcon = () => cached('found', () => L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], html: '<div class="found-pin"></div>' }))
const stationIcon = (s: Station) => {
  const ks = s.kinds?.length ? s.kinds : [s.kind]
  return cached('s' + ks.join(), () => L.divIcon({ className: '', iconSize: [ks.length * 36 + 4, 20], iconAnchor: [(ks.length * 36 + 4) / 2, 10], html: `<div class="stn">${ks.map((k) => `<span style="background:${KINDS[k]}">${TAG[k]}</span>`).join('')}</div>` }))
}

/** Route line that draws itself from start to end. Remount (change key) to replay. */
// the map stays within the Klang Valley (KL, PJ, Shah Alam, Klang, Putrajaya), so people do not wander into tiles nobody needs
const KLANG_VALLEY: [[number, number], [number, number]] = [[2.6, 101.2], [3.7, 102.0]]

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

function Picker({ on }: { on: (lat: number, lng: number) => void }) { useMapEvents({ click: (e) => on(e.latlng.lat, e.latlng.lng) }); return null }
type Cover = { top: number; bottom: number }
/** Moves the map so `ll` lands in the middle of the part of the map nothing covers (phones: under the chips, above
 *  the sheet). Done in pixels at the target zoom, then turned back into a place. */
function aim(map: L.Map, ll: [number, number], z: number, c: Cover) {
  const shift = visibleCentreShift(c.top, c.bottom)
  const target = shift ? map.unproject(map.project(ll, z).add([0, shift]), z) : L.latLng(ll)
  if (prefersReducedMotion()) map.setView(target, z, { animate: false }); else map.flyTo(target, z, { duration: 0.7 })
}
/** Phone: frame a listing so it sits in the middle of the part of the map you can see, with every workplace in view
 *  (never closer than street level 15, never further out than 12). Without workplaces it just centres the listing. */
function frame(map: L.Map, pin: [number, number], others: [number, number][], c: Cover) {
  if (!others.length) return aim(map, pin, Math.max(map.getZoom(), 14), c)
  const room = map.getSize().y - 120 // keep at least this much to fit into, even when the sheet is tall
  const pad = L.point(80, Math.max(0, Math.min(c.top + c.bottom + 60, room)))
  aim(map, pin, Math.min(15, Math.max(12, map.getBoundsZoom(L.latLngBounds(routeFrame(pin, others)), false, pad))), c)
}
/** Fits all pins when the number of pins changes (first load, a new listing, a workplace found), not when one is dragged.
 *  Also: flies to the selected listing, keeps Leaflet's size in step with its box, and reports pans made by a person. */
function View({ points, focus, route, coverRef, autoRef, onUserMove, onZoom }: { points: [number, number][]; focus?: [number, number]; route?: [number, number][]; coverRef: { current: Cover }; autoRef: { current: boolean }; onUserMove: () => void; onZoom: (z: number) => void }) {
  const map = useMap()
  useEffect(() => {
    if (!points.length) return
    const { top, bottom } = coverRef.current
    autoRef.current = true
    map.fitBounds(L.latLngBounds(points), top || bottom ? { paddingTopLeft: [40, top + 30], paddingBottomRight: [40, bottom + 30], maxZoom: 15 } : { padding: [50, 50], maxZoom: 15 })
  }, [points.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focus) return
    autoRef.current = true
    if (route) frame(map, focus, route, coverRef.current); else aim(map, focus, Math.max(map.getZoom(), 14), coverRef.current)
  }, [focus?.[0], focus?.[1]]) // eslint-disable-line react-hooks/exhaustive-deps
  // Leaflet only listens to window resizes; the split view can change the map's width without one.
  useEffect(() => { const ro = new ResizeObserver(() => map.invalidateSize()); ro.observe(map.getContainer()); return () => ro.disconnect() }, [map])
  useEffect(() => { // a hand on the map: whatever moves next is a person's doing, unless the app then moves it itself
    const el = map.getContainer(), hand = () => { autoRef.current = false }, on = ['pointerdown', 'wheel', 'keydown']
    on.forEach((e) => el.addEventListener(e, hand, true)); return () => on.forEach((e) => el.removeEventListener(e, hand, true))
  }, [map, autoRef])
  useMapEvents({
    autopanstart: () => { autoRef.current = true },
    moveend: () => { if (!autoRef.current) onUserMove() },
    zoomend: () => onZoom(map.getZoom()),
  })
  return null
}

/** A listing pin. State (selected, hovered, starred, rejected) is CSS classes on the pin, so it animates instead of redrawing.
 *  It is painted after every render and again on 'add', because a pin leaving a cluster gets a brand-new element. */
function PropMarker({ p, selected, hot, drag, onClick, onHover, onDrag }: { p: Property; selected: boolean; hot: boolean; drag: boolean; onClick: () => void; onHover: (on: boolean) => void; onDrag: (lat: number, lng: number) => void }) {
  const ref = useRef<L.Marker>(null)
  const paint = () => { const el = ref.current?.getElement(); if (el) paintPin(el, pinView(p, selected, hot)) }
  useEffect(paint)
  return (
    <Marker ref={ref} draggable={drag} position={[p.lat!, p.lng!]} icon={propIcon()} zIndexOffset={selected ? 1000 : hot ? 500 : 0}
      eventHandlers={{ add: paint, click: onClick, mouseover: () => onHover(true), mouseout: () => onHover(false), dragend: (e) => { const { lat, lng } = (e.target as L.Marker).getLatLng(); onDrag(lat, lng) } }}>
      <Tooltip direction="top">{p.name}</Tooltip>
    </Marker>
  )
}

const SORTS = { best: 'Best fit', walk: 'Along the map', near: 'Closest to workplaces', cheap: 'Cheapest per person', longest: 'Nobody too far', fair: 'Most even trips' } as const
type Sort = keyof typeof SORTS
/** Said under the sort menu where the order needs explaining. */
const HINT: Partial<Record<Sort, string>> = { best: 'Starred first, then best fit, then lowest price.', walk: 'Each one is the closest to the one before, so swiping walks across the map.', longest: 'By the longest trip anybody has, distance included.', fair: 'The smallest difference between the easiest and the longest trip.' }

export default function MapPage() {
  const { st, set, toast, sync } = useApp()
  const layout = useLayout()
  const phone = layout === 'phone', desk = layout === 'desktop'
  const [sel, setSelRaw] = useState('')
  const [best, setBestRaw] = useState(false) // the "Best areas" layer
  const [tap, setTap] = useState<{ lat: number; lng: number; spot: Spot | null; rank?: number } | null>(null) // the spot looked at on it
  const [found, setFound] = useState<(Place & { moved?: boolean }) | null>(null) // an area looked up by name: a temporary spot, saved nowhere
  const setBest = (b: boolean) => { setBestRaw(b); if (!b) setTap(null) }
  const setSel = (id: string) => { setSelRaw(id); if (id) { setTap(null); setFound(null) } } // one thing in focus at a time
  const [hot, setHot] = useState('')
  const [pick, setPick] = useState('')
  const [allStations, setAll] = useState(false)
  const [sort, setSort] = useState<Sort>('best')
  const [f, setF] = useState<Filters>(NO_FILTERS)
  const filter = (p: Partial<Filters>) => setF((x) => ({ ...x, ...p }))
  const [lines, setLines] = useState<Record<string, Leg | 'fail'>>({})
  const cache = useRef<typeof lines>({})
  const cardEls = useRef<Record<string, HTMLElement | null>>({})
  // phone: bottom sheet state and the sizes of what covers the map, so pins are aimed at the part you can see
  const [snap, setSnap] = useState<Snap>('peek')
  const [sh, setSh] = useState<SnapHeights>({ peek: 96, half: 300, full: 600 })
  const [topEl, topH] = useBottom<HTMLDivElement>()
  const [stripEl, stripH] = useHeight<HTMLDivElement>()
  // map tools (phone and tablet)
  const map = useRef<L.Map | null>(null)
  const autoRef = useRef(true) // true while the app itself is moving the map, so only a person's pan offers "Search this area"
  const [moved, setMoved] = useState(false)
  const [zoom, setZoom] = useState(12)
  const [me, setMe] = useState<{ lat: number; lng: number; acc: number } | null>(null)
  const [locating, setLocating] = useState(false)
  const { lost } = useAuto(), opener = useOpen()
  const net = useNet(), [way, setWay] = usePick(), homes = useHomes(way)
  useRush() // redraw when a typical rush-hour time arrives
  const introEl = useRef<HTMLDivElement>(null)
  useEffect(() => { const t = setTimeout(() => introEl.current?.classList.remove('intro'), 2400); return () => clearTimeout(t) }, []) // pins animate in once; see .intro in index.css

  const live = liveWorkplaces(st.workplaces, st.tenants, st.settings)
  const wps = live.filter((w) => w.lat != null)
  const goers = useMemo(() => goersOf(st, way), [st.tenants, st.workplaces, st.settings, way]) // eslint-disable-line react-hooks/exhaustive-deps
  const drivers = new Set(goers.filter((g) => g.way === 'car').map((g) => g.w.id)), riders = new Set(goers.filter((g) => g.way === 'train').map((g) => g.w.id))
  const info = useMemo(() => st.properties.map((p) => {
    const here = p.lat != null, home = homes.get(p.id)!, len = home.trips.flatMap((t) => (t.min == null ? [] : [feels(t.min, t.km)]))
    return { p, here, home, per: home.per, fit: home.fit, near: nearestStations(p, st.stations, 3), total: here ? wps.reduce((a, w) => a + haversine([p.lat!, p.lng!], [w.lat!, w.lng!]), 0) : 0, longest: longestOf(home.trips), gap: len.length > 1 ? Math.max(...len) - Math.min(...len) : undefined }
  }), [st.properties, st.workplaces, st.stations, homes]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = info.filter((r) => matches(r.p, f))
  const groups = ((): (readonly [string, typeof info])[] => { // not memoised: `shown` is a new array every render anyway
    const by = (g: (r: (typeof info)[0]) => number | undefined) => (x: (typeof info)[0], y: (typeof info)[0]) => (g(x) ?? 1e9) - (g(y) ?? 1e9)
    const out = (rs: typeof info) => rejectedLast(rs, (r) => r.p.status === 'Rejected') // rejected places sink to the end of their list
    if (sort === 'best') return [['', bestFirst(shown, (r) => ({ starred: r.p.favourite, rejected: r.p.status === 'Rejected', tone: r.fit.tone, over: r.fit.over, per: r.per }))] as const]
    if (sort === 'walk') return [['', alongMap(shown, (r) => ({ at: r.here ? ([r.p.lat!, r.p.lng!] as [number, number]) : undefined, rejected: r.p.status === 'Rejected' }))] as const]
    if (sort !== 'near') return [['', out([...shown].sort(by(sort === 'cheap' ? (r) => r.per : sort === 'longest' ? (r) => r.longest : (r) => r.gap)))] as const]
    const m = new Map<string, typeof info>()
    for (const r of shown) { const a = r.p.status === 'Rejected' ? 'Rejected' : !r.here ? 'Location not set yet' : r.p.area || 'No area'; m.set(a, [...(m.get(a) ?? []), r]) }
    const last = (a: string) => (a === 'Rejected' ? 2 : a.startsWith('Location') ? 1 : 0) // rejected places form the last group
    return [...m.entries()].map(([a, rs]) => [a, rs.sort((x, y) => x.total - y.total)] as const).sort(([a], [b]) => last(a) - last(b) || a.localeCompare(b))
  })()
  // the card strip follows the list's order, so swiping and scrolling the list walk through listings the same way
  const strip = groups.flatMap(([, rs]) => rs).filter((r) => r.here)

  const cur = info.find((r) => r.p.id === sel)
  // What the street routes, station lines and map framing follow: the open listing, else the area just looked up.
  const focus = cur?.here ? { id: cur.p.id, at: [cur.p.lat!, cur.p.lng!] as [number, number], near: cur.near }
    : found ? { id: 'found', at: [found.lat, found.lng] as [number, number], near: nearestStations(found, st.stations, 3) } : undefined
  // Phone: with the details open, swiping sideways walks through the listings in the list's order.
  const ids = strip.map((r) => r.p.id)
  const [slide, setSlide] = useState({ id: '', dir: 0 }) // which way the details slide in, only for the listing a swipe just opened
  const step = (dir: -1 | 1) => { const id = neighbour(ids, sel, dir); if (id) { setSlide({ id, dir }); setSel(id) } }
  const pos = cur?.here && ids.includes(sel) ? { n: ids.indexOf(sel) + 1, of: ids.length } : undefined
  // worked out only while the layer is on: about a tenth of a second, but no reason to do it every time the map is shown
  const driven = wps.filter((w) => drivers.has(w.id)), car = useCarRanges(driven, best && driven.length > 0) // asks TomTom only while the layer is on and somebody drives
  const waiting = best && driven.length > 0 && (car.loading || !!car.err) // half an answer would colour the wrong places
  const plan = useMemo(() => (best ? planAreas(st, { way, net, ranges: car.ranges, grid: !waiting }) : null), [best, way, net, waiting, car.ranges, st.workplaces, st.tenants, st.settings]) // eslint-disable-line react-hooks/exhaustive-deps
  const bestKey = plan && <BestKey plan={plan} pick={way} setPick={phone ? (w) => { setWay(w); setTap(null) } : undefined} car={driven.length ? car : null} />
  const heat = useMemo(() => (plan ? heatUrl(plan) : null), [plan])
  const spot = tap?.spot ?? null
  // The train and bus trips drawn on the map: from the open listing, the spot looked up, or the spot tapped on Best areas.
  const rides = useMemo((): { t: Transit; w: Workplace }[] => {
    if (spot) return spot.reach.flatMap((r) => (r.transit ? [{ t: r.transit, w: r.w }] : []))
    return focus ? wps.filter((w) => riders.has(w.id)).flatMap((w) => { const t = transitTo(net, { ...w, lat: w.lat!, lng: w.lng! }, st.settings.changeMin)(...focus.at); return t ? [{ t, w }] : [] }) : []
  }, [spot, focus?.at[0], focus?.at[1], goers, net, st.settings.changeMin]) // eslint-disable-line react-hooks/exhaustive-deps
  const legs = rides.flatMap(({ t, w }) => stepsOf(t, w.name).flatMap((s) => (s.kind === 'ride' ? [s] : [])))
  const ends = rides.flatMap(({ t }) => endsOf(t)), sids = new Set(ends.map((e) => e.sid))
  const spotStations = st.stations.filter((s) => sids.has(s.id)), busStops = [...new Map(ends.filter((e) => !spotStations.some((s) => s.id === e.sid)).map((e) => [`${e.lat},${e.lng}`, e])).values()]
  const tapPos = useMemo(() => tap && ([tap.lat, tap.lng] as [number, number]), [tap]) // a new array each render would reopen the popup
  const popRef = useRef<L.Popup>(null)
  const shownBest = useRef(false)
  useEffect(() => { // turned on: go to the best spots once, close enough to tell them apart
    if (!best) { shownBest.current = false; return }
    if (shownBest.current || !map.current || !plan?.spots.length) return
    shownBest.current = true; autoRef.current = true
    const { top, bottom } = coverRef.current
    map.current.fitBounds(L.latLngBounds(plan.spots.slice(0, 5).map((s) => [s.lat, s.lng])), { paddingTopLeft: [50, top + 50], paddingBottomRight: [50, bottom + 50], maxZoom: 13 })
  }, [best, plan])
  const look = (lat: number, lng: number, rank?: number, s?: Spot) => { if (!plan) return; setTap({ lat, lng, spot: s ?? plan.at(lat, lng), rank }); setSelRaw(''); setFound(null); if (phone) setSnap('peek') } // on a phone, get the sheet out of the way
  // set on the element directly: React owns this div's className, and the one-off 'intro' class is removed by hand (see above)
  useEffect(() => { introEl.current?.classList.toggle('has-sel', !!cur?.here) }, [cur?.here])
  const points: [number, number][] = [...info.filter((r) => r.here).map((r) => [r.p.lat!, r.p.lng!] as [number, number]), ...wps.map((w) => [w.lat!, w.lng!] as [number, number])]
  // Stations are the busiest thing on the map, so zoomed out only the picked listing's three nearest show; the rest appear as you zoom in.
  const close = zoom >= 14
  const shownStations = allStations ? st.stations
    : focus ? focus.near.map((x) => x.s).concat(close ? st.stations.filter((s) => haversine(focus.at, [s.lat, s.lng]) < 1500) : [])
      : close ? st.stations.filter((s) => info.some((r) => r.here && haversine([r.p.lat!, r.p.lng!], [s.lat, s.lng]) < 1200)) : []
  const uniq = [...new Map(shownStations.concat(spotStations).map((s) => [s.id, s])).values()]

  // What covers the map on a phone: chips at the top; sheet (plus the card strip while the sheet is collapsed) at the bottom.
  const stripShown = phone && snap === 'peek' && strip.length > 0
  const cover = { top: phone ? topH : 0, bottom: phone ? sh[snap] + (stripShown ? stripH : 0) : 0 }
  const coverRef = useRef(cover)
  useLayoutEffect(() => { coverRef.current = cover }) // handlers and effects read the latest, without re-running

  // Street routes for the selected listing only (public OSRM servers, fetched one at a time).
  const sig = focus ? `${focus.id}|${focus.at}|${wps.map((w) => `${w.id}:${w.lat},${w.lng}`)}` : ''
  type Walk = { k: string; from: [number, number]; to: [number, number]; color: string }
  const walks: Walk[] = !focus ? [] : rides.length
    ? [...new Map(rides.flatMap(({ t, w }): Walk[] => { const [a, b] = endsOf(t); return a ? [...(t.first?.mode === 'walk' ? [{ k: `t${a.lat},${a.lng}`, from: focus.at, to: [a.lat, a.lng] as [number, number], color: '#475569' }] : []), { k: `b${w.id}${b.lat},${b.lng}`, from: [b.lat, b.lng], to: [w.lat!, w.lng!], color: '#475569' }] : [] }).map((x) => [x.k, x])).values()]
    : focus.near.map(({ s }) => ({ k: 's' + s.id, from: focus.at, to: [s.lat, s.lng], color: KINDS[s.kind] }))
  const jobSig = sig && `${sig}|${way}|${[...drivers]}|${walks.map((x) => x.k)}`
  useEffect(() => {
    if (!focus) return
    let dead = false
    ;(async () => {
      const a = focus.at
      // drives first, for the people who drive; a looked-up spot needs them all, since nothing is saved for it. Then the walks: to the stops people use, or the nearest stations
      const jobs = [...wps.filter((w) => drivers.has(w.id) || focus.id === 'found').map((w) => ({ k: `${sig}|w${w.id}`, b: [w.lat!, w.lng!] as [number, number], m: 'car' as const })), ...walks.map((x) => ({ k: `${sig}|${x.k}`, b: x.to, from: x.from, m: 'foot' as const }))]
      for (const j of jobs as { k: string; b: [number, number]; from?: [number, number]; m: 'car' | 'foot' }[]) {
        if (dead || cache.current[j.k]) continue
        try { const x = await route(j.from ?? a, j.b, j.m, true); cache.current[j.k] = { line: x.line!, m: x.meters, s: x.seconds } } catch { cache.current[j.k] = 'fail' }
        if (!dead) setLines({ ...cache.current })
        await new Promise((r) => setTimeout(r, 300))
      }
    })()
    return () => { dead = true }
  }, [jobSig]) // eslint-disable-line react-hooks/exhaustive-deps
  const leg = (k: string) => { const l = lines[`${sig}|${k}`]; return typeof l === 'object' ? l : undefined }
  const line = (k: string) => leg(k)?.line
  // Typical rush-hour times for a looked-up area, asked like a saved listing's (see lib/rush.ts). It waits
  // a moment first, so dragging the pin around does not ask for every place it passes.
  useEffect(() => {
    if (!found) return
    let dead = false
    ;(async () => {
      await new Promise((r) => setTimeout(r, 700))
      for (const w of wps) {
        const k = ckey('found', w.id, 'driving'), sg = spotSig(found.lat, found.lng, w.lat, w.lng)
        if (dead) return
        const had = getRush(k, sg)
        if (had && !offHours(had, w)) continue
        try { putRush(k, sg, await api.traffic({ lat: found.lat, lng: found.lng }, { lat: w.lat!, lng: w.lng! }, setHours(w))) }
        catch (e) { if (e instanceof NoServer || e instanceof TrafficOff) return } // no key, or TomTom out of reach: the card keeps the empty-road time
      }
    })().catch(() => {}) // a failed time is just a missing time
    return () => { dead = true }
  }, [found?.lat, found?.lng, wps.map((w) => `${w.id}${w.lat}${w.lng}${Object.values(setHours(w))}`).join()]) // eslint-disable-line react-hooks/exhaustive-deps

  // Phone: when the sheet grows or shrinks, frame the selected listing again in the part of the map that is still visible.
  useEffect(() => {
    const m = map.current
    if (!phone || !m || !focus || snap === 'full') return
    autoRef.current = true
    frame(m, focus.at, wps.map((w): [number, number] => [w.lat!, w.lng!]), coverRef.current)
  }, [snap]) // eslint-disable-line react-hooks/exhaustive-deps

  // "See on map" from another page, or from the answer after saving: open that listing here, then forget it.
  useEffect(() => {
    const go = () => { const id = mapTarget(location.hash); if (!id) return; history.replaceState(null, '', '#Map'); setSel(id); if (phone) setSnap('half') }
    go(); window.addEventListener('hashchange', go); return () => window.removeEventListener('hashchange', go)
  }, [phone])

  // Clicking a pin or a card brings its card into view in the list (the details open over it on a computer, under it on a tablet).
  // Only a click does this: moving the mouse over a pin must never scroll the list.
  useEffect(() => { if (layout !== 'phone' && sel) cardEls.current[sel]?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }) }, [sel, layout])

  const place2 = (k: 'p' | 'w', id: string, lat: number, lng: number) => {
    set((s) => k === 'p' ? { properties: s.properties.map((p) => (p.id === id ? { ...p, lat, lng, geo: 'manual' as const } : p)) } : { workplaces: s.workplaces.map((w) => (w.id === id ? { ...w, lat, lng, geo: 'manual' as const } : w)) })
    toast('Pin moved', { undo: true })
  }
  const place = (lat: number, lng: number) => { const [k, id] = pick.split(':'); place2(k as 'p' | 'w', id, lat, lng); setPick('') }
  const startPick = (what: string) => { setPick(what); if (phone) setSnap('peek'); else window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const select = (id: string) => setSel(id)
  const spotName = (lat: number, lng: number) => { const s = nearestStations({ lat, lng }, st.stations, 1)[0]; return s ? `Spot near ${s.s.name}` : 'This spot' }
  const pickFound = (p: Place) => { setFound(p); setSelRaw(''); setTap(null); if (phone) setSnap('half') } // on a phone, open the sheet so the card shows
  const propMarker = (p: Property) => <PropMarker key={p.id} p={p} drag={!phone} selected={sel === p.id} hot={hot === p.id} onClick={() => setSel(p.id)} onHover={(on) => hover(on ? p.id : '')} onDrag={(lat, lng) => place2('p', p.id, lat, lng)} />
  const star = (id: string) => set((s) => ({ properties: s.properties.map((p) => (p.id === id ? { ...p, favourite: !p.favourite } : p)) }))
  const stageTo = (p: Property, to: PropStatus) => {
    set((s) => ({ properties: s.properties.map((x) => (x.id === p.id ? { ...x, ...stage(to), updatedAt: new Date().toISOString() } : x)) }))
    if (to === 'Rejected') toast(`Rejected ${p.name}. It moves to the end of the list.`, { undo: true })
  }
  // Desktop: the list is inert while the details cover it, so give focus back to the card that opened them.
  const closeDetails = () => { const id = sel; setSel(''); if (desk) requestAnimationFrame(() => cardEls.current[id]?.focus()) }
  const hover = (id: string) => setHot(id) // lights up the matching card or pin, nothing more

  const locate = () => {
    if (!('geolocation' in navigator)) { toast('This browser cannot share your location.', { tone: 'warn' }); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition((pos) => {
      setLocating(false)
      const m = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }
      setMe(m)
      if (map.current) { autoRef.current = true; aim(map.current, [m.lat, m.lng], Math.max(map.current.getZoom(), 15), coverRef.current) }
    }, (e) => {
      setLocating(false)
      toast(e.code === e.PERMISSION_DENIED ? 'Location is blocked for this site. Allow it in your browser settings.' : 'Could not find your location. Try again outside or near a window.', { tone: 'warn' })
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 })
  }
  // "Search this area" uses the part of the map you can actually see, not the strip hidden under the sheet.
  const searchArea = () => {
    const m = map.current; if (!m) return
    const { x, y } = m.getSize(), c = coverRef.current
    const nw = m.containerPointToLatLng([0, c.top]), se = m.containerPointToLatLng([x, y - c.bottom])
    filter({ area: [se.lat, nw.lng, nw.lat, se.lng] }); setMoved(false)
  }

  // only ask for a spot when the automatic address search cannot do it (no address, an unconfirmed one, or not found)
  const missingW = live.filter((w) => w.lat == null && (!w.address || /confirm/i.test(w.address) || lost.includes(w.name)))

  const details = cur?.here && <Details key={cur.p.id} p={cur.p} home={cur.home} onSelect={setSel} onEdit={() => opener.edit(cur.p)} wps={wps} st={st} leg={leg} onClose={closeDetails} pane={desk} onStar={() => star(cur.p.id)} onStage={(to) => stageTo(cur.p, to)} onMove={phone ? () => startPick('p:' + cur.p.id) : undefined}
    pager={(phone || desk) && pos ? { ...pos, step, dir: slide.id === cur.p.id ? slide.dir : 0 } : undefined} />
  /** The street route the map fetched for a looked-up spot, as a drive with its rush-hour time. */
  const foundDrive = (w: Workplace) => {
    const l = leg('w' + w.id), sg = found ? spotSig(found.lat, found.lng, w.lat, w.lng) : ''
    const d: Commute | undefined = l && { minutes: Math.round(l.s / 60), distKm: l.m / 1000, sig: sg, source: 'routing', updatedAt: '' }
    return { d, rush: d && getRush(ckey('found', w.id, 'driving'), sg) }
  }
  const foundCard = found && !cur?.here && <FoundCard place={found} wps={wps} st={st} pick={way} driveTo={foundDrive} leg={leg} onClose={() => setFound(null)} pane={desk} />
  const over = details || foundCard // whatever is open over the list
  const card = ({ p, near, home, per, fit }: (typeof info)[0], i: number) => (
    <Fragment key={p.id}>
    <div ref={(el) => { cardEls.current[p.id] = el }} style={{ animationDelay: `${Math.min(i, 12) * 45}ms` }}
      onClick={() => { const on = sel !== p.id; setSel(on ? p.id : ''); if (on && phone) setSnap('half') }} onMouseEnter={() => hover(p.id)} onMouseLeave={() => hover('')}
      role="button" tabIndex={0} aria-pressed={sel === p.id} onKeyDown={(e) => e.key === 'Enter' && setSel(sel === p.id ? '' : p.id)}
      className={`rise group cursor-pointer rounded-2xl bg-white p-4 transition duration-200 ${sel === p.id ? 'scale-[1.015] shadow-lg ring-2 ring-signal' : hot === p.id ? '-translate-y-0.5 shadow-md ring-1 ring-signal/30' : 'shadow-sm'} ${p.status === 'Rejected' ? 'opacity-55' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">{layout !== 'split' && <Thumb key={photosOf(p)[0]} src={photosOf(p)[0]} />}<div className="min-w-0"><b className="block leading-tight">{p.demo &&<span className="mr-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">DEMO</span>}{p.name}</b>
          <span className="text-xs text-ink/55">{[p.status !== 'Considering' && STAGE[p.status], `${rm0(p.rent)} a month`, p.arrangement === 'room' ? 'private room' : p.bedrooms ? `${p.bedrooms} bed` : ''].filter(Boolean).join(', ')}</span></div></div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="text-right leading-none"><div className="text-lg font-semibold tabular-nums">{rm0(per)}</div><div className="text-[10px] text-ink/45">per person</div></div>
          <button className={`star ${p.favourite ? 'on' : ''}`} aria-label={p.favourite ? 'Remove star' : 'Star this listing'} onClick={(e) => { e.stopPropagation(); star(p.id) }}>{p.favourite ? '★' : '☆'}</button>
        </div>
      </div>
      {p.lat == null ? (
        <div className="mt-2 text-sm text-ink/60">{p.address ? <span className="shimmer">Looking up this address…</span> : 'No address yet.'} <button className="underline" onClick={(e) => { e.stopPropagation(); startPick('p:' + p.id) }}>Set on map</button></div>
      ) : <>
        <div className="mt-3">
          {home.trips.length ? <TripRows trips={home.trips} /> : <div className="text-sm text-ink/60">No workplace locations yet.</div>}
          {home.trips.length > 0 && p.status !== 'Rejected' && <FitLine fit={fit} />}
          {p.status !== 'Rejected' && home.beaten && <div className="mt-2"><BeatenLine b={home.beaten} action="Show it" onOpen={() => setSel(home.beaten!.id)} /></div>}
        </div>
        <div className="mt-3 space-y-1.5 border-t border-ink/10 pt-2 text-sm">
          {near.map(({ s, d }) => { const w = st.walk[`${p.id}|${s.id}`]; return (
            <div key={s.id}><div className="flex items-center gap-2"><Tags s={s} /><span className="min-w-0 flex-1 truncate">{s.name}</span><span className="shrink-0 tabular-nums">{w ? `${metres(w.m)} walk` : `${metres(d)} straight`}</span></div>
              </div>) })}
          {!near.length && <div className="text-ink/60">No stations found.</div>}
        </div>
        {p.geo === 'auto' && <div className="mt-2 text-xs text-amber-700">Location found from the address. Drag the pin if it's off.</div>}
      </>}
    </div>
    {/* tablet split: the details open right under the selected card instead of covering half the (narrower) map */}
    {layout === 'split' && sel === p.id && details}
    </Fragment>)

  const legend = (
    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink/70">
      {Object.entries(KINDS).filter(([k]) => k !== 'Other').map(([k, c]) => <span key={k} className="flex items-center gap-1"><span className="rounded px-1 text-[9px] font-extrabold text-white" style={{ background: c }}>{TAG[k as keyof typeof TAG]}</span>{k}</span>)}<span>■ workplace</span><span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full border-[3px] border-[#0a7d5a] bg-white" />bus stop</span><span className="flex items-center gap-1"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" className="fill-signal"><path d={HOUSE_PATH} /></svg>listing</span>
      <span className="ml-auto">Stations: Wikidata snapshot, may miss new stations.</span>
    </div>)
  const stationSwitch = <Switch label="Show every station" checked={allStations} onChange={setAll} />
  const bestSwitch = <Switch label="Best areas" checked={best} onChange={setBest} />

  const list = <>
    {phone && over}
    {layout === 'split' && foundCard}
    <StartList />
    <div className="card space-y-2.5 !p-3">
      <div className="flex items-center gap-2">
        <select className="inp min-w-0 !py-1.5" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input className="inp !w-28 !py-1.5" type="number" inputMode="numeric" min={0} placeholder="Max rent" value={f.maxRent} onChange={(e) => filter({ maxRent: e.target.value })} aria-label="Maximum rent" />
      </div>
      <WayToggle pick={way} setPick={(w) => { setWay(w); setTap(null) }} />
      <p className="px-1 text-xs text-ink/55">{BARS_NOTE} {HINT[sort]}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="chip chip-sel" data-on={f.minRooms > 0 || undefined}><span aria-hidden="true">{roomsLabel(f.minRooms)}</span>
          <select aria-label="Bedrooms" value={f.minRooms} onChange={(e) => filter({ minRooms: +e.target.value })}>{[0, 1, 2, 3, 4].map((r) => <option key={r} value={r}>{roomsLabel(r)}</option>)}</select></label>
        <button className="chip" aria-pressed={f.starred} onClick={() => filter({ starred: !f.starred })}>★ Starred</button>
        <button className="chip" aria-pressed={f.rejected} onClick={() => filter({ rejected: !f.rejected })}>Show rejected</button>
        {f.area && <button className="chip" aria-pressed="true" onClick={() => filter({ area: null })} aria-label="In this map area only. Press to show all areas">This area ✕</button>}
        <span className="ml-auto text-xs text-ink/45">{shown.length} of {info.length}</span>
      </div>
    </div>
    {!!missingW.length && (
      <div className="rise space-y-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
        <b>{missingW.map((w) => w.name).join(', ')}</b> {missingW.length > 1 ? "don't" : "doesn't"} have a location yet.
        {missingW.map((w) => <div key={w.id} className="flex items-center justify-between gap-2"><span className="font-medium">{w.name}</span><button className="btn" onClick={() => startPick('w:' + w.id)}>Tap its spot on the map</button></div>)}
      </div>)}
    {!info.length && <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-ink/60">No listings yet.<div className="mt-3"><button className="btn btn-primary" onClick={opener.add}>+ Add a listing</button></div></div>}
    {!!info.length && !shown.length && <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-ink/60">Nothing matches these filters.</div>}
    {groups.map(([area, rs]) => (<section key={area}>{area && <h3 className="mb-2 px-1 text-sm font-semibold text-ink/50">{area} <span className="font-normal text-ink/35">{rs.length}</span></h3>}<div className="space-y-2.5">{rs.map((x, i) => card(x, i))}</div></section>))}
    {!desk && <div className="space-y-2 pt-2">{bestSwitch}{stationSwitch}{legend}</div>}
  </>

  const pickNote = pick && <div className="pick-note fade"><b>Tap the map where it is.</b><button className="btn py-0.5" onClick={() => setPick('')}>Cancel</button></div>
  const areaBtn = moved && !pick && !tap && <button type="button" className="area-btn fade" onClick={searchArea}>Search this area</button>

  return (
    <div className="mx grid gap-4 lg:grid-cols-[410px_1fr]" data-layout={layout} data-snap={phone ? snap : undefined}
      style={{ '--peek': `${sh.peek}px`, '--cover': `${cover.bottom}px` } as React.CSSProperties}>
      {/* desktop: the details open in this column, on top of the list (which stays put underneath), so they never cover the map */}
      {!phone && (desk
        ? <div className="relative order-1 min-w-0 h-[calc(100dvh-6.5rem)]">
          <div className="mx-list h-full min-w-0 space-y-3 overflow-y-auto pr-1" inert={!!over}>{list}</div>
          {over}
        </div>
        : <div className="mx-list order-2 min-w-0 space-y-3">{list}</div>)}
      <div className="mx-mapcol order-1 min-w-0 lg:sticky lg:top-[4.5rem] lg:order-2 lg:self-start">
        {desk && <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
          <SearchBox className="w-64" onPick={pickFound} />
          {pick ? <b className="fade text-indigo-700">Tap or click the map where it is.</b> : plan ? bestKey : <span className="text-ink/55">Drag any pin to correct its location.</span>}
          {pick && <button className="btn py-0.5" onClick={() => setPick('')}>Cancel</button>}
          <span className="ml-auto flex items-center gap-4">{bestSwitch}{stationSwitch}</span>
        </div>}
        <div className="mx-stage relative">
          <div ref={introEl} className="intro mx-mapbox h-[58dvh] min-h-[300px] overflow-hidden rounded-3xl shadow-lg ring-1 ring-black/5 lg:h-[calc(100dvh-9.5rem)]" style={{ cursor: pick ? 'crosshair' : undefined }}>
            <MapContainer ref={map} center={[3.12, 101.66]} zoom={12} minZoom={10} maxZoom={17} maxBounds={KLANG_VALLEY} maxBoundsViscosity={0.9} className="h-full w-full">
              <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors' keepBuffer={4} maxZoom={17} url={sync === 'local' ? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' : '/tiles/{z}/{x}/{y}.png'} />
              <View points={points} focus={focus?.at} route={phone ? wps.map((w): [number, number] => [w.lat!, w.lng!]) : undefined} coverRef={coverRef} autoRef={autoRef} onUserMove={() => !desk && setMoved(true)} onZoom={setZoom} />
              {pick ? <Picker on={place} /> : plan && <Picker on={look} />}
              {walks.map((x) => { const l = line(x.k); return l ? <Drawn key={sig + x.k} positions={l} color={x.color} weight={4} opacity={0.85} /> : <Polyline key={'f' + x.k} positions={[x.from, x.to]} pathOptions={{ color: x.color, weight: 2, opacity: 0.5, dashArray: '3 6' }} /> })}
              {legs.map((s, i) => <Drawn key={`${s.line}${s.path[0]}${s.path[s.path.length - 1]}${i}`} positions={s.path} color={s.color} weight={s.mode === 'Bus' ? 4 : 6} opacity={0.9} />)}
              {busStops.map((x) => <CircleMarker key={`${x.lat},${x.lng}`} center={[x.lat, x.lng]} radius={6} pathOptions={{ color: '#0a7d5a', weight: 3, fillColor: '#fff', fillOpacity: 1 }}><Tooltip>{x.name}</Tooltip></CircleMarker>)}
              {focus && driven.map((w) => { const l = line('w' + w.id); return l ? <Drawn key={sig + 'w' + w.id} positions={l} color={w.color} weight={5} opacity={0.85} /> : <Polyline key={'f' + w.id} positions={[focus.at, [w.lat!, w.lng!]]} pathOptions={{ color: w.color, weight: 3, opacity: 0.4, dashArray: '6 8' }} /> })}
              {(allStations ? [] : uniq).map((s) => <Marker key={s.id + (spotStations.includes(s) ? '*' : '')} position={[s.lat, s.lng]} icon={stationIcon(s)} zIndexOffset={500}><Tooltip permanent={(!!focus && (close || focus.near.some((x) => x.s.id === s.id))) || spotStations.some((x) => x.id === s.id)} direction="right" offset={[s.kinds && s.kinds.length > 1 ? 40 : 22, 0]}>{s.name}</Tooltip><Popup><b>{s.name}</b><br />{(s.kinds ?? [s.kind]).join(' + ')}{s.lines?.length ? ' · ' + s.lines.join(', ') : ''}</Popup></Marker>)}
              {plan && heat && <ImageOverlay url={heat} bounds={[[plan.grid.south, plan.grid.west], [plan.grid.north, plan.grid.east]]} opacity={0.7} interactive={false} />}
              {plan && <Pane name="best" style={{ zIndex: 640 }}>{plan.spots.slice(0, 5).map((s, i) => <Marker key={'best' + i} position={[s.lat, s.lng]} icon={bestIcon(i + 1)} title={`Best spot ${i + 1}`} alt={`Best spot ${i + 1}`} zIndexOffset={900} eventHandlers={{ click: () => look(s.lat, s.lng, i + 1, s) }} />)}</Pane>} {/* above the listings: a best spot right by a saved home must stay tappable */}
              {tap && tapPos && <Popup ref={popRef} position={tapPos} minWidth={270} maxWidth={310} autoPanPaddingTopLeft={phone ? [12, 120] : undefined} autoPanPaddingBottomRight={phone ? [12, cover.bottom + 12] : undefined}
                eventHandlers={{ remove: (e) => { const ll = (e.target as L.Popup).getLatLng(); setTap((t) => (t && ll && t.lat === ll.lat && t.lng === ll.lng ? null : t)) } }}>
                <BestCard onSize={() => popRef.current?.update()} spot={tap.spot} rank={tap.rank} properties={st.properties} stations={st.stations} onOpen={() => pickFound({ lat: tap.lat, lng: tap.lng, label: spotName(tap.lat, tap.lng), from: 'osm' })} /></Popup>}
              {spot && <><Circle center={[spot.lat, spot.lng]} radius={NEAR_M} interactive={false} pathOptions={{ color: '#4148bc', weight: 2, dashArray: '6 6', fillOpacity: 0.05 }} /><CircleMarker center={[spot.lat, spot.lng]} radius={5} interactive={false} pathOptions={{ color: '#fff', weight: 2, fillColor: '#4148bc', fillOpacity: 1 }} /></>}
              {allStations && spotStations.map((x) => <Marker key={'sp' + x.id} position={[x.lat, x.lng]} icon={stationIcon(x)} zIndexOffset={500}><Tooltip permanent direction="right" offset={[x.kinds && x.kinds.length > 1 ? 40 : 22, 0]}>{x.name}</Tooltip></Marker>)}
              {allStations && <MarkerClusterGroup chunkedLoading disableClusteringAtZoom={15}>{st.stations.map((s) => <Marker key={s.id} position={[s.lat, s.lng]} icon={stationIcon(s)}><Popup><b>{s.name}</b><br />{(s.kinds ?? [s.kind]).join(' + ')}</Popup></Marker>)}</MarkerClusterGroup>}
              {wps.map((w) => (
                <Marker key={w.id} draggable={!phone} position={[w.lat!, w.lng!]} icon={workIcon(w.color)} zIndexOffset={800} eventHandlers={{ dragend: (e) => { const { lat, lng } = (e.target as L.Marker).getLatLng(); place2('w', w.id, lat, lng) } }}>
                  <Tooltip permanent direction="top" offset={[0, -14]}>{w.name}</Tooltip>
                  <Popup><b>{w.name}</b><br />{w.company}<br /><span className="text-xs">{w.address}</span>{w.geo === 'auto' && <div className="text-xs text-amber-700">Found from the address. Drag if wrong.</div>}</Popup></Marker>))}
              {found && <Marker position={[found.lat, found.lng]} icon={foundIcon()} draggable zIndexOffset={950} eventHandlers={{ dragend: (e) => { const { lat, lng } = (e.target as L.Marker).getLatLng(); setFound((f) => f && { ...f, lat, lng, moved: true }) } }}>
                <Tooltip permanent direction="top" offset={[0, -16]}>{found.moved ? 'Near ' : ''}{shortLabel(found.label)}</Tooltip></Marker>}
              {me && <><Circle center={[me.lat, me.lng]} radius={me.acc} interactive={false} pathOptions={{ color: '#2f7cf6', weight: 1, fillOpacity: 0.12 }} />
                <CircleMarker center={[me.lat, me.lng]} radius={7} pathOptions={{ color: '#fff', weight: 3, fillColor: '#2f7cf6', fillOpacity: 1 }}><Tooltip>You are here</Tooltip></CircleMarker></>}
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
          {/* desktop details live in the left column (see mx-list above), so nothing floats over the map */}
          {!desk && <div ref={topEl} className="mx-top">
            <SearchBox className={phone ? 'ml-3 w-[calc(100%-4.6rem)] self-start' : 'w-[min(92vw,22rem)]'} onPick={pickFound} />
            {phone && <FilterChips f={f} set={filter} rents={info.map((r) => r.p.rent)} shown={shown.length} total={info.length}
              extra={<button type="button" className="chip" aria-pressed={best} onClick={() => setBest(!best)}>Best areas</button>} />}
            {!tap && !(phone && found) && bestKey}
            {pickNote}
            {areaBtn}
          </div>}
          {!desk && <button type="button" className="map-fab" onClick={locate} disabled={locating} aria-busy={locating} aria-label="Show my location">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={locating ? 'animate-pulse' : ''}><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" /></svg>
          </button>}
          {phone && <div ref={stripEl} className="cstrip-wrap">
            <CardStrip items={strip} selected={sel} onSelect={select} onOpen={() => setSnap('half')} onStar={star} hidden={!stripShown} />
          </div>}
          {phone && <BottomSheet snap={snap} onSnap={setSnap} topReserve={topH} onHeights={setSh} onSwipe={cur?.here ? step : undefined} label="Listings"
            summary={<SheetSummary count={shown.length} total={info.length} cur={cur?.p} per={cur?.per} />}>
            <div className="space-y-3">{list}</div>
          </BottomSheet>}
        </div>
        {desk && legend}
      </div>
    </div>
  )
}

/** The always-visible strip of the phone's bottom sheet: how many listings, and which one is picked. */
function SheetSummary({ count, total, cur, per }: { count: number; total: number; cur?: Property; per?: number }) {
  return (
    <span className="flex items-baseline gap-2">
      <b className="shrink-0">{count} {count === 1 ? 'listing' : 'listings'}</b>
      {count !== total && <span className="shrink-0 text-xs text-ink/50">of {total}</span>}
      {cur && <span className="min-w-0 truncate text-sm text-ink/70"><span aria-hidden="true">· </span><span className="sr-only">, selected: </span>{cur.name} · <b className="tabular-nums">{rm0(cur.rent)}</b>/mo{per != null && <span className="text-ink/50"> ({rm0(per)} each)</span>}</span>}
    </span>)
}

/** Height of an element, kept up to date (rotation, wrapping text, fonts loading). */
function useHeight<T extends HTMLElement>() {
  const [h, setH] = useState(0), ro = useRef<ResizeObserver | null>(null)
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect(); if (!el) return
    ro.current = new ResizeObserver(() => setH(el.offsetHeight)); ro.current.observe(el)
  }, [])
  return [ref, h] as const
}
/** Distance from the top of the map to the bottom of an element on top of it (the chip bar). */
function useBottom<T extends HTMLElement>() {
  const [h, setH] = useState(0), ro = useRef<ResizeObserver | null>(null)
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect(); if (!el) return
    ro.current = new ResizeObserver(() => setH(el.offsetTop + el.offsetHeight)); ro.current.observe(el)
  }, [])
  return [ref, h] as const
}
