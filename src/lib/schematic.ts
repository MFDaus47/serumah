// A flat little map for the PDF: real positions, true proportions (east-west shrunk by the cosine of the latitude), no basemap.
export interface Box { x: number; y: number; w: number; h: number }

const M_PER_DEG = 111320 // metres in one degree of latitude
const MIN_SPAN = 0.004 // about 440 m: the least a map shows, so one point, or two on top of each other, is not zoomed into the metres

/** `at(lat, lng)` is the [x, y] on the page; `metresPerPt` says how far one point of the page is on the ground. */
export function projector(points: readonly (readonly [number, number])[], box: Box, pad: number) {
  const lats = points.map((p) => p[0]), lngs = points.map((p) => p[1])
  const lat0 = points.length ? (Math.min(...lats) + Math.max(...lats)) / 2 : 0, lng0 = points.length ? (Math.min(...lngs) + Math.max(...lngs)) / 2 : 0
  const kx = Math.cos((lat0 * Math.PI) / 180)
  const dx = Math.max(points.length ? (Math.max(...lngs) - Math.min(...lngs)) * kx : 0, MIN_SPAN), dy = Math.max(points.length ? Math.max(...lats) - Math.min(...lats) : 0, MIN_SPAN)
  const s = Math.min((box.w - 2 * pad) / dx, (box.h - 2 * pad) / dy) // points of page per degree of latitude
  return {
    at: (lat: number, lng: number): [number, number] => [box.x + box.w / 2 + (lng - lng0) * kx * s, box.y + box.h / 2 - (lat - lat0) * s],
    metresPerPt: M_PER_DEG / s,
  }
}

/** The longest round distance (in km) whose bar fits in `maxPts`, and how long that bar is. */
export function niceScale(metresPerPt: number, maxPts: number) {
  const km = [0.25, 0.5, 1, 2, 5, 10, 20, 50].filter((k) => (k * 1000) / metresPerPt <= maxPts).pop() ?? 0.25
  return { km, pts: (km * 1000) / metresPerPt }
}
