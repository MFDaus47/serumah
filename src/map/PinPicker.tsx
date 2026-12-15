import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { useApp } from '../store'
import { PIN_BOX, listingPinHtml } from '../lib/pins'
import { CoordPaste, Field, Num } from '../ui'

const KL: [number, number] = [3.12, 101.66]
const BOUNDS: [[number, number], [number, number]] = [[2.6, 101.2], [3.7, 102.0]] // the Klang Valley, as on the Map page

// A listing gets the house pin people know from the Map; a workplace (it has a colour) gets its coloured square.
const iconFor = (color?: string) => color
  ? L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: `<div class="pin pin-w" style="background:${color}"></div>` })
  : L.divIcon({ className: 'lpin-wrap', iconSize: PIN_BOX.size, iconAnchor: PIN_BOX.anchor, html: listingPinHtml() })

/** Brings a pin into view when it was set from outside the map (a found address, pasted numbers), and keeps Leaflet's size right inside the dialog. */
function Follow({ at }: { at?: [number, number] }) {
  const map = useMap(), had = useRef(false)
  useEffect(() => { const ro = new ResizeObserver(() => map.invalidateSize()); ro.observe(map.getContainer()); return () => ro.disconnect() }, [map])
  useEffect(() => {
    if (!at) { had.current = false; return }
    if (!map.getBounds().contains(at) || (!had.current && map.getZoom() < 15)) map.flyTo(at, Math.max(map.getZoom(), 16), { duration: 0.6 })
    had.current = true
  }, [at?.[0], at?.[1]]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
function Tap({ on }: { on: (lat: number, lng: number) => void }) { useMapEvents({ click: (e) => on(e.latlng.lat, e.latlng.lng) }); return null }

/** A small map inside a dialog: tap it to drop the pin, drag the pin to adjust. No coordinates to type. */
function PinPicker({ lat, lng, color, onChange }: { lat?: number; lng?: number; color?: string; onChange: (lat: number, lng: number) => void }) {
  const { sync } = useApp()
  const at: [number, number] | undefined = lat != null && lng != null ? [lat, lng] : undefined
  const icon = useMemo(() => iconFor(color), [color])
  return (
    <div className="h-60 overflow-hidden rounded-2xl ring-1 ring-black/10" style={{ cursor: 'crosshair' }}>
      <MapContainer center={at ?? KL} zoom={at ? 16 : 11} minZoom={10} maxZoom={17} maxBounds={BOUNDS} maxBoundsViscosity={0.9} scrollWheelZoom={false} className="h-full w-full">
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors' maxZoom={17} url={sync === 'local' ? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' : '/tiles/{z}/{x}/{y}.png'} />
        <Follow at={at} />
        <Tap on={onChange} />
        {at && <Marker position={at} draggable icon={icon} eventHandlers={{ dragend: (e) => { const p = (e.target as L.Marker).getLatLng(); onChange(p.lat, p.lng) } }} />}
      </MapContainer>
    </div>
  )
}

type Where = { lat?: number; lng?: number; geo?: 'auto' | 'manual' }
/** The "where is it" part of the listing and workplace dialogs: the map comes first, and typed numbers hide behind a fold for the few who want them. */
export function PinBlock({ lat, lng, color, set, className = '' }: { lat?: number; lng?: number; color?: string; set: (p: Where) => void; className?: string }) {
  const put = (la: number, ln: number) => set({ lat: la, lng: ln, geo: 'manual' })
  return (
    <div className={`space-y-2 ${className}`}>
      <div className="text-xs text-ink/55">{lat != null ? 'Pin placed. Tap the map or drag the pin to move it.' : 'Tap the map where it is, or find the address above.'}</div>
      <PinPicker lat={lat} lng={lng} color={color} onChange={put} />
      <details className="text-sm">
        <summary className="cursor-pointer py-1 text-ink/55">Enter coordinates instead</summary>
        <div className="grid gap-3 pt-2 sm:grid-cols-2">
          <CoordPaste className="sm:col-span-2" onSet={put} />
          <Field label="Latitude"><Num step={0.00001} value={lat} onChange={(n) => set({ lat: n })} /></Field>
          <Field label="Longitude"><Num step={0.00001} value={lng} onChange={(n) => set({ lng: n })} /></Field>
        </div>
      </details>
    </div>
  )
}
