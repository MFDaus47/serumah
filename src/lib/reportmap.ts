// The street map for the report: fetched when the report is made, because it needs the browser (a canvas) and the network.
import { route } from './geo'
import { mercatorView, type MapView } from './mercator'
import { CW, MAP_H, mapPoints } from './reportdraw'
import { mapTrips, nearOf, tripsOf } from './reporttrips'
import type { AppState, Property } from '../types'

/** The map picture as a JPEG data URL, where positions fall on it, and the car route to each workplace (in the order of `tripsOf`; missing when it could not be fetched). */
export interface MapArt { jpeg: string; view: MapView; roads: (readonly [number, number][] | undefined)[] }

/** Stitches the tiles of a view into one picture and returns it as a JPEG, or null when none arrived or the browser will not let the picture be read back. */
export async function basemapJpeg(v: MapView, url: (z: number, x: number, y: number) => string, timeoutMs = 12000): Promise<string | null> {
  const c = document.createElement('canvas'), g = (c.width = Math.round(v.size[0]), c.height = Math.round(v.size[1]), c.getContext('2d'))
  if (!g) return null
  g.fillStyle = '#e8ebf5'; g.fillRect(0, 0, c.width, c.height) // a tile that does not arrive leaves this behind, not a hole
  let got = 0
  await Promise.all(v.tiles.map((t) => new Promise<void>((done) => {
    const img = new Image(), timer = setTimeout(done, timeoutMs)
    img.crossOrigin = 'anonymous' // so the canvas can be read back
    img.onload = () => { clearTimeout(timer); g.drawImage(img, t.px, t.py); got++; done() }
    img.onerror = () => { clearTimeout(timer); done() }
    img.src = url(t.z, t.x, t.y)
  })))
  try { return got ? c.toDataURL('image/jpeg', 0.85) : null } catch { return null }
}

/**
 * Fetches what the street map needs: the car route to each workplace (public OSRM, one at a time as the Map page does) and the map tiles
 * (the server's own tile route, or OpenStreetMap directly when the app runs without a server). Undefined when the tiles did not come:
 * the report then draws its schematic map.
 */
export async function mapArt(p: Property, st: AppState, local: boolean): Promise<MapArt | undefined> {
  const trips = tripsOf(p, st)
  if (!trips.length) return
  const pin: [number, number] = [p.lat!, p.lng!], roads: MapArt['roads'] = []
  for (const t of trips) roads.push(await route(pin, [t.w.lat!, t.w.lng!], 'car', true).then((r) => r.line, () => undefined))
  const view = mercatorView(mapPoints(pin, mapTrips(trips), nearOf(p, st).map((n) => n.s), roads), { w: CW, h: MAP_H }, 22)
  const jpeg = await basemapJpeg(view, (z, x, y) => (local ? `https://tile.openstreetmap.org/${z}/${x}/${y}.png` : `/tiles/${z}/${x}/${y}.png`))
  return jpeg ? { jpeg, view, roads } : undefined
}
