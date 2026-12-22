// Web Mercator, the projection OpenStreetMap tiles use, and which tiles a map picture on the page needs.
export const TILE = 256
const MAX_LAT = 85.0511 // the tiles stop here
const MIN_ZOOM = 8, MAX_ZOOM = 16 // the app's tile route serves 8 to 17; stopping at 16 keeps a lone pin from being zoomed into a few streets

const world = (z: number) => TILE * 2 ** z
/** Pixels from the left / top edge of the whole world map at zoom `z`. */
export const worldX = (lng: number, z: number) => ((lng + 180) / 360) * world(z)
export const worldY = (lat: number, z: number) => {
  const s = Math.sin((Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180)
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world(z)
}
const latOf = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / world(z)))) * 180) / Math.PI

/** A tile to fetch, and where its top-left corner goes in the picture (in tile pixels). */
export interface Tile { x: number; y: number; z: number; px: number; py: number }
export interface MapView {
  z: number
  /** Page points covered by one tile pixel. */
  ppp: number
  /** The picture's size in tile pixels. */
  size: [number, number]
  tiles: Tile[]
  /** Where a position falls on the map, in points from its top-left corner. */
  at: (lat: number, lng: number) => [number, number]
  /** How far one point of the page is on the ground. */
  metresPerPt: number
}

/**
 * The tiles and the position maths for a map `box.w` by `box.h` points that shows every point with `pad` points to spare,
 * as large as it goes. Tiles come in zoom steps of two, so the picture itself is scaled in between: 0.45 to 0.9 points per tile pixel (160 to
 * 80 dots an inch), where street names are neither tiny nor blurred.
 */
export function mercatorView(points: readonly (readonly [number, number])[], box: { w: number; h: number }, pad: number): MapView {
  const lats = points.map((p) => p[0]), lngs = points.map((p) => p[1])
  const [minLat, maxLat, minLng, maxLng] = points.length ? [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)] : [3.1, 3.1, 101.7, 101.7]
  const most = (z: number) => Math.min((box.w - 2 * pad - 1) / (worldX(maxLng, z) - worldX(minLng, z)), (box.h - 2 * pad - 1) / (worldY(minLat, z) - worldY(maxLat, z))) // the points per pixel at which everything just fits
  let z = MAX_ZOOM
  while (z > MIN_ZOOM && most(z) < 0.45) z--
  const ppp = Math.min(most(z), z === MAX_ZOOM ? 0.6 : 0.9)
  const size: [number, number] = [box.w / ppp, box.h / ppp]
  const x0 = Math.round((worldX(minLng, z) + worldX(maxLng, z)) / 2 - size[0] / 2), y0 = Math.round((worldY(minLat, z) + worldY(maxLat, z)) / 2 - size[1] / 2) // whole pixels, so tiles meet without seams
  const last = 2 ** z - 1, tiles: Tile[] = []
  for (let y = Math.max(0, Math.floor(y0 / TILE)); y <= Math.min(last, Math.floor((y0 + size[1] - 1) / TILE)); y++)
    for (let x = Math.max(0, Math.floor(x0 / TILE)); x <= Math.min(last, Math.floor((x0 + size[0] - 1) / TILE)); x++) tiles.push({ x, y, z, px: x * TILE - x0, py: y * TILE - y0 })
  return {
    z, ppp, size, tiles,
    at: (lat, lng) => [(worldX(lng, z) - x0) * ppp, (worldY(lat, z) - y0) * ppp],
    metresPerPt: (40075016.686 * Math.cos((latOf(y0 + size[1] / 2, z) * Math.PI) / 180)) / world(z) / ppp,
  }
}
