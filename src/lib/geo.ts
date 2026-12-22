import type { StationKind } from '../types'
import type { Place } from './places'

/** fetch with a time limit, so one stuck server cannot freeze the background work. */
async function getJson(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw new Error('Server error ' + r.status)
  return r.json()
}

/** The free OpenStreetMap search allows one request a second, so every lookup waits its turn, whoever asked: the background
 *  address search, a "Find on map" button and the area search all share it. */
let nextAt = 0
async function nominatim(url: string) {
  const at = Math.max(Date.now(), nextAt); nextAt = at + 1100
  if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now()))
  return getJson(url)
}

export async function geocode(q: string): Promise<{ lat: number; lng: number; label: string } | null> {
  const j = await nominatim(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=my&q=${encodeURIComponent(q)}`)
  return j[0] ? { lat: +j[0].lat, lng: +j[0].lon, label: j[0].display_name } : null
}

/** Up to five matches for a typed place, leaning towards the Klang Valley (a lean, not a wall: the page drops what falls outside). */
export async function searchOsm(q: string): Promise<Place[]> {
  const j = await nominatim(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=my&viewbox=101.2,3.7,102,2.6&q=${encodeURIComponent(q)}`)
  return j.map((x: { lat: string; lon: string; display_name: string }) => ({ lat: +x.lat, lng: +x.lon, label: x.display_name, from: 'osm' as const }))
}

/** "Suburb, City" from OSM address parts, e.g. "Bangsar, Kuala Lumpur". Null if OSM has no name for the spot. */
export function areaName(a: Record<string, string> | undefined) {
  if (!a) return null
  const local = a.suburb || a.neighbourhood || a.quarter || a.city_district || a.village || a.hamlet
  const city = a.city || a.town || a.municipality || a.county || a.state
  return [local, city].filter((x, i, l) => x && l.indexOf(x) === i).join(', ') || null
}
export async function reverseArea(lat: number, lng: number) {
  const j = await nominatim(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=16&addressdetails=1&lat=${lat}&lon=${lng}`)
  return areaName(j.address)
}

export interface Route { meters: number; seconds: number; line?: [number, number][] }
/** Real routing via public OSRM servers (foot: openstreetmap.de; car: project-osrm demo). Best-effort, no SLA. Car times assume empty roads. */
export async function route(a: [number, number], b: [number, number], mode: 'foot' | 'car', withLine = false): Promise<Route> {
  const base = mode === 'foot' ? 'https://routing.openstreetmap.de/routed-foot' : 'https://router.project-osrm.org'
  const j = await getJson(`${base}/route/v1/${mode === 'foot' ? 'foot' : 'driving'}/${a[1]},${a[0]};${b[1]},${b[0]}?overview=${withLine ? 'full&geometries=geojson' : 'false'}`)
  if (!j.routes?.[0]) throw new Error('No route found')
  const x = j.routes[0]
  // The foot server reports car-like durations on some builds; derive walking time from distance at 4.8 km/h.
  return { meters: x.distance, seconds: mode === 'foot' ? (x.distance / 4800) * 3600 : x.duration, line: withLine ? x.geometry.coordinates.map(([lng, lat]: number[]) => [lat, lng]) : undefined }
}

export const KINDS: Record<StationKind, string> = { LRT: '#f97316', MRT: '#16a34a', KTM: '#2563eb', Monorail: '#a855f7', ERL: '#0891b2', Other: '#64748b' }
export const TAG: Record<StationKind, string> = { LRT: 'LRT', MRT: 'MRT', KTM: 'KTM', Monorail: 'MONO', ERL: 'ERL', Other: 'RAIL' }

/** Google Maps coordinates from a pasted "3.09, 101.54", or from a full Google Maps link (…@lat,lng… or …!3dlat!4dlng…). */
export function parseCoords(v: string): [number, number] | null {
  const m = v.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ?? v.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/) ?? v.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/)
  if (!m) return null
  const lat = +m[1], lng = +m[2]
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null
}

/** Which system each Wikidata line belongs to (same table as scripts/build-stations.py). */
export const LINE_KIND: Record<string, StationKind> = {
  'Ampang line': 'LRT', 'Sri Petaling line': 'LRT', 'Kelana Jaya line': 'LRT', 'Shah Alam line': 'LRT', 'Kajang line': 'MRT', 'Putrajaya line': 'MRT', 'MRT Circle Line': 'MRT',
  'KL Monorail': 'Monorail', 'KTM ETS': 'KTM', 'KTM West Coast railway line': 'KTM', 'Seremban Line': 'KTM', 'Port Klang Line': 'KTM', 'Skypark Link': 'KTM', 'KLIA Ekspres': 'ERL', 'KLIA Transit': 'ERL',
}
