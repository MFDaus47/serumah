// Drawing pieces for the PDF report: the palette, dotted lines, text with bold names and tags, the journey timeline and the schematic map.
import { flowRuns, GREY, runWidth, type Run, type Step } from './journey'
import { niceScale, projector, type Box } from './schematic'
import type { MapView } from './mercator'
import { fitText, PAGE, textWidth, type Jpeg, type Page } from './pdf'
import type { TrainRoute } from './calc'

export const M = 36, CW = PAGE.w - 2 * M, LIMIT = PAGE.h - 46, MAP_H = 170 // page margin, content width, where content must stop (above the footer), and the street map's height
export const INK = '#14204a', MUTED = '#667089', FAINT = '#98a0b8', RULE = '#e4e8f4', TINT = '#f3f5ff', BRAND = '#4148bc'

export const dot = (pg: Page, x: number, y: number, r: number, o: { fill?: string; stroke?: string; line?: number }) => pg.rect(x - r, y - r, 2 * r, 2 * r, { ...o, r })

/** A dotted line: small round dots every `gap` points. */
export function dotted(pg: Page, x1: number, y1: number, x2: number, y2: number, color: string, r = 0.9, gap = 4.2) {
  const k = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / gap))
  for (let i = 0; i <= k; i++) dot(pg, x1 + ((x2 - x1) * i) / k, y1 + ((y2 - y1) * i) / k, r, { fill: color })
}

/** One line of runs, starting at x on the baseline `base`: plain, bold and coloured words, and tags as small coloured labels. */
export function drawRuns(pg: Page, runs: Run[], x: number, base: number, size: number) {
  const sp = textWidth(' ', size)
  for (const r of runs) {
    const w = runWidth(r, size)
    if (r.tag) { pg.rect(x, base - size + 0.3, w, size + 1.8, { fill: r.tag, r: 2.2 }); pg.text(r.t, x + 3.5, base - 0.4, { size: size * 0.85, bold: true, color: '#ffffff' }) }
    else pg.text(r.t, x, base, { size, bold: r.bold, color: r.color ?? (r.muted ? MUTED : INK) })
    x += w + sp
  }
}

const LINE_H = 9.6, GAP = 5, TEXT_X = 14
/**
 * The journey as a vertical timeline, like the Map card: a ring at each stop, a coloured bar for each ride, dots for a walk.
 * Draws it at (x, y) when `pg` is given. Always returns its height, so cards can be sized before anything is drawn.
 */
export function timeline(pg: Page | undefined, steps: Step[], x: number, y: number, width: number): number {
  const size = 7.5, lines = steps.map((s) => flowRuns(s.runs, width - TEXT_X, size)), hs = lines.map((l) => l.length * LINE_H + GAP)
  if (pg) {
    const cx = x + 4
    let yy = y
    steps.forEach((s, i) => { // the connectors first, so the rings sit on top of them
      if (s.ride) pg.rect(cx - 1.6, yy, 3.2, hs[i], { fill: s.color, r: 1.6 })
      else if (s.below && i < steps.length - 1) { if (s.below.dotted) dotted(pg, cx, yy + 9, cx, yy + hs[i] + 1, s.below.color, 0.8, 4); else pg.rect(cx - 1.6, yy + 5, 3.2, hs[i] - 4, { fill: s.below.color }) }
      yy += hs[i]
    })
    yy = y
    steps.forEach((s, i) => {
      if (!s.ride) dot(pg, cx, yy + 4.6, 3.4, { fill: '#ffffff', stroke: s.color, line: 1.6 })
      lines[i].forEach((l, j) => drawRuns(pg, l, x + TEXT_X, yy + 7 + j * LINE_H, size))
      yy += hs[i]
    })
  }
  return hs.reduce((a, b) => a + b, 0)
}

export interface MapTrip { name: string; color: string; at: [number, number]; o?: TrainRoute | null; rides: string[] }
/** A street map: the picture (OpenStreetMap tiles stitched together), where positions fall on it, and the car route to each workplace (by trip, when there is one). */
export interface Basemap { jpeg: Jpeg; view: MapView; roads: (readonly [number, number][] | undefined)[] }

/** Every position the map has to show: the listing, each workplace, the stations on the way, and the roads. */
export const mapPoints = (pin: [number, number], trips: { at: [number, number]; o?: TrainRoute | null }[], roads?: (readonly [number, number][] | undefined)[]): [number, number][] =>
  [pin, ...trips.flatMap((t, i) => [t.at, ...(t.o ? [[t.o.a.lat, t.o.a.lng], ...t.o.legs.map((l) => [l.to.lat, l.to.lng])] : []), ...(roads?.[i] ?? [])] as [number, number][])]

/** Drops points closer than `gap` to the one before, so a long road is a few hundred points, not thousands. The last point stays. */
const thin = (pts: [number, number][], gap = 1.2) => {
  const out: [number, number][] = []
  pts.forEach((q, i) => { const l = out[out.length - 1]; if (!l || i === pts.length - 1 || Math.hypot(q[0] - l[0], q[1] - l[1]) >= gap) out.push(q) })
  return out
}

/**
 * The listing, the workplaces and the train chords between stations. With `base` it is drawn on a street map, with the car routes;
 * without, on a flat schematic map with real positions and scale and no streets.
 */
export function drawMap(pg: Page, box: Box, pin: [number, number], trips: MapTrip[], base?: Basemap) {
  const ll = (s: { lat: number; lng: number }): [number, number] => [s.lat, s.lng]
  const flat = base ? undefined : projector(mapPoints(pin, trips), box, 30)
  const at = base ? (la: number, ln: number): [number, number] => { const [x, y] = base.view.at(la, ln); return [box.x + x, box.y + y] } : flat!.at
  const scale = niceScale(base ? base.view.metresPerPt : flat!.metresPerPt, 90)
  const P = (q: readonly [number, number]) => at(q[0], q[1]), [px, py] = P(pin)
  if (base) { pg.image(base.jpeg, box.x, box.y, box.w, box.h); pg.rect(box.x, box.y, box.w, box.h, { stroke: RULE, line: 0.8 }) }
  else {
    pg.rect(box.x, box.y, box.w, box.h, { fill: '#f7f9ff', stroke: RULE, line: 0.8, r: 10 })
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2 // a grid, one scale bar apart, so distances can be read off
    for (let k = -Math.floor(box.w / 2 / scale.pts); k <= Math.floor(box.w / 2 / scale.pts); k++) pg.line(cx + k * scale.pts, box.y + 6, cx + k * scale.pts, box.y + box.h - 6, '#e6eaf8', 0.5)
    for (let k = -Math.floor(box.h / 2 / scale.pts); k <= Math.floor(box.h / 2 / scale.pts); k++) pg.line(box.x + 6, cy + k * scale.pts, box.x + box.w - 6, cy + k * scale.pts, '#e6eaf8', 0.5)
  }

  const overlay = () => {
    trips.forEach((t, i) => { const road = base?.roads[i]; if (road?.length) { const pts = thin(road.map(P)); pg.polyline(pts, '#ffffff', 5); pg.polyline(pts, t.color, 2.6) } }) // a white edge, so a route shows on any street map
    const walk = (x1: number, y1: number, x2: number, y2: number, color: string) => { // dotted; on a street map with a white edge and a darker grey, or it vanishes into the streets
      if (base) { pg.line(x1, y1, x2, y2, '#ffffff', 3.4); color = color === GREY ? '#475569' : color }
      dotted(pg, x1, y1, x2, y2, color, base ? 1.1 : 0.9)
    }
    trips.forEach((t, i) => { // walking, or the straight line when there is no train route (and no road)
      const [wx, wy] = P(t.at)
      if (!t.o) { if (!base?.roads[i]?.length) walk(px, py, wx, wy, t.color); return }
      const [ax, ay] = P(ll(t.o.a)), [bx, by] = P(ll(t.o.b))
      walk(px, py, ax, ay, GREY); walk(bx, by, wx, wy, GREY)
    })
    for (const t of trips) t.o?.legs.forEach((l, k) => {
      const [x1, y1] = P(ll(l.from)), [x2, y2] = P(ll(l.to))
      if (base) pg.line(x1, y1, x2, y2, '#ffffff', 5)
      pg.line(x1, y1, x2, y2, t.rides[k] ?? t.rides[t.rides.length - 1] ?? GREY, 2.8)
    })
    for (const t of trips) if (t.o) for (const s of [t.o.a, ...t.o.legs.map((l) => l.to)]) { const [x, y] = P(ll(s)); dot(pg, x, y, 2.6, { fill: '#ffffff', stroke: INK, line: 1 }) }
    for (const t of trips) { const [x, y] = P(t.at); dot(pg, x, y, 6.2, { fill: '#ffffff' }); dot(pg, x, y, 4.6, { fill: t.color }) }
    dot(pg, px, py, 7.6, { fill: '#ffffff' }); dot(pg, px, py, 6, { fill: BRAND }); dot(pg, px, py, 2.2, { fill: '#ffffff' })

    // labels in small white pills, moved to the first side that stays in the box and does not cover another label
    const placed: Box[] = [], inBox = (b: Box) => b.x >= box.x + 4 && b.y >= box.y + 4 && b.x + b.w <= box.x + box.w - 4 && b.y + b.h <= box.y + box.h - 4
    const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    const label = (text: string, x: number, y: number, color: string) => {
      const t = fitText(text, 7, true, 110), w = textWidth(t, 7, true) + 17, h = 12
      const spots: Box[] = [[x + 9, y - 6], [x - 9 - w, y - 6], [x - w / 2, y - 21], [x - w / 2, y + 10], [x + 9, y - 19], [x + 9, y + 7]].map(([lx, ly]) => ({ x: lx, y: ly, w, h }))
      const b = spots.find((s) => inBox(s) && !placed.some((q) => hit(s, q))) ?? spots.find(inBox) ?? spots[0]
      placed.push(b)
      pg.rect(b.x, b.y, b.w, b.h, { fill: '#ffffff', stroke: RULE, line: 0.6, r: 6 }); dot(pg, b.x + 7, b.y + 6, 2.4, { fill: color }); pg.text(t, b.x + 12, b.y + 8.7, { size: 7, bold: true })
    }
    label('This listing', px, py, BRAND)
    for (const t of trips) { const [x, y] = P(t.at); label(t.name, x, y, t.color) }
  }
  if (base) pg.clip(box.x, box.y, box.w, box.h, overlay) // a route that wanders past the edge is cut off there
  else overlay()

  const bx = box.x + box.w - 12, by = box.y + box.h - (base ? 26 : 14), name = scale.km < 1 ? `${scale.km * 1000} m` : `${scale.km} km`
  if (base) pg.rect(bx - scale.pts - 8, by - 12, scale.pts + 16, 21, { fill: '#ffffff', r: 5 })
  pg.line(bx - scale.pts, by, bx, by, INK, 1.2); pg.line(bx - scale.pts, by - 2.5, bx - scale.pts, by + 2.5, INK, 1.2); pg.line(bx, by - 2.5, bx, by + 2.5, INK, 1.2)
  pg.text(name, bx - scale.pts / 2, by - 5, { size: 7, color: MUTED, align: 'center' })

  const ly = box.y + box.h - 11, legend: { text: string; sample: (x: number, y: number) => void }[] = [
    { text: base ? 'train, straight between stations' : 'train ride, in the line colour', sample: (x, y) => { pg.rect(x, y - 4.2, 7, 2.8, { fill: '#f97316', r: 1.4 }); pg.rect(x + 7, y - 4.2, 7, 2.8, { fill: '#2563eb', r: 1.4 }) } },
    { text: 'walk, or a straight line', sample: (x, y) => dotted(pg, x, y - 2.8, x + 14, y - 2.8, GREY, 0.9, 3.5) },
    ...(base?.roads.some((r) => r?.length) ? [{ text: 'car route, in the workplace colour', sample: (x: number, y: number) => pg.rect(x, y - 4.2, 14, 2.8, { fill: INK, r: 1.4 }) }] : []),
  ]
  if (base) pg.rect(box.x + 6, ly - 9, legend.reduce((a, l) => a + 32 + textWidth(l.text, 7), 0) - 2, 13, { fill: '#ffffff', r: 5 })
  let lx = box.x + 12
  for (const l of legend) { l.sample(lx, ly); pg.text(l.text, lx + 18, ly, { size: 7, color: MUTED }); lx += 18 + textWidth(l.text, 7) + 14 }
  if (base) { // the credit OpenStreetMap asks for, on the map itself
    const credit = '© OpenStreetMap contributors', w = textWidth(credit, 6.5) + 10
    pg.rect(box.x + box.w - w - 5, box.y + box.h - 14, w, 11, { fill: '#ffffff', r: 4 }); pg.text(credit, box.x + box.w - w, box.y + box.h - 6, { size: 6.5, color: MUTED })
  }
}
