// Drawing pieces for the PDF report: the palette, dotted lines, text with bold names and tags, the journey timeline and the map.
import { KINDS, TAG } from './geo'
import { flowRuns, runWidth, type Run, type Step } from './journey'
import { niceScale, projector, type Box } from './schematic'
import type { MapView } from './mercator'
import { fitText, PAGE, textWidth, wrapText, type Doc, type Jpeg, type Page } from './pdf'
import type { TripTone } from './trips'
import type { StationKind, Way } from '../types'

export const M = 40, CW = PAGE.w - 2 * M, LIMIT = PAGE.h - 48, MAP_H = 212 // page margin, content width, where content must stop (above the footer), and the street map's height
export const INK = '#14204a', MUTED = '#667089', FAINT = '#98a0b8', RULE = '#e4e8f4', TINT = '#f3f5ff', BRAND = '#4148bc'
/** Each verdict's own colours: the strong one for marks, a pale one behind text, and a dark one to write with. */
export const TONES: Record<TripTone, { mark: string; pale: string; dark: string }> = {
  good: { mark: '#22a06b', pale: '#e5f5ed', dark: '#12603c' }, ok: { mark: '#e5a10f', pale: '#fdf2d8', dark: '#7a4f00' }, bad: { mark: '#e5484d', pale: '#fde9e9', dark: '#a3242a' }, none: { mark: '#98a0b8', pale: '#eef0f6', dark: '#4b5570' },
}
const ICON = { // on a 24 by 24 grid
  car: 'M4 16 L4 11.8 L6 7.2 C6.3 6.4 7 6 7.8 6 L16.2 6 C17 6 17.7 6.4 18 7.2 L20 11.8 L20 16 C20 16.6 19.6 17 19 17 L5 17 C4.4 17 4 16.6 4 16 Z M4.4 11.5 L19.6 11.5 M7 17 L7 18.8 M17 17 L17 18.8',
  train: 'M9 3.5 L15 3.5 C16.7 3.5 18 4.8 18 6.5 L18 13.5 C18 15.2 16.7 16.5 15 16.5 L9 16.5 C7.3 16.5 6 15.2 6 13.5 L6 6.5 C6 4.8 7.3 3.5 9 3.5 Z M6 10.5 L18 10.5 M8.5 16.5 L6.5 20 M15.5 16.5 L17.5 20',
  yes: 'M6 12.6 L10.4 17 L18.4 8', look: 'M12 6 L12 13 M12 17.6 L12 17.7',
}
/** How somebody travels, as a small picture whose left edge is x and whose middle is y. */
export const wayIcon = (pg: Page, way: Way, x: number, y: number, size: number, color = MUTED) => pg.icon(ICON[way], x, y - size / 2, size / 24, color, size / 12)
/** A tick or an exclamation mark in a filled circle. */
export function badge(pg: Page, x: number, y: number, r: number, tone: TripTone) { dot(pg, x, y, r, { fill: TONES[tone].mark }); pg.icon(ICON[tone === 'good' ? 'yes' : 'look'], x - r, y - r, r / 12, '#ffffff', r / 4.5) }

/** The page being written, and how far down it the next thing goes. */
export class Sheet {
  doc: Doc
  pg: Page
  y = M
  constructor(doc: Doc) { this.doc = doc; this.pg = doc.page() }
  next() { this.pg = this.doc.page(); this.y = M }
  /** Starts a new page when the next `h` points will not fit on this one. */
  need(h: number) { if (this.y + h <= LIMIT) return false; this.next(); return true }
  /** The heading of a part of the report, which stays on one page with the `h` points after it. */
  title(t: string, h: number, sub = '') {
    if (this.y > M) this.y += 24
    this.need(30 + h); this.pg.text(t, M, this.y + 16, { size: 20, bold: true }); if (sub) this.pg.text(sub, M + CW, this.y + 16, { size: 8.5, color: MUTED, align: 'right' })
    this.y += 32
  }
  head(t: string, h: number, sub = '') { this.need(20 + h); this.pg.text(t, M, this.y + 10, { size: 11.5, bold: true }); if (sub) this.pg.text(sub, M + CW, this.y + 10, { size: 8, color: MUTED, align: 'right' }); this.y += 20 }
  /** Small grey writing across the page. */
  note(t: string) { const h = para(undefined, t, 0, 0, CW, NOTE); this.need(h); para(this.pg, t, M, this.y, CW, NOTE); this.y += h }
}
const NOTE = { size: 7.5, color: MUTED }
/** Writes text in lines no wider than `w`, from the top edge y. Always returns the height, so it can be measured without a page. */
export function para(pg: Page | undefined, t: string, x: number, y: number, w: number, o: { size: number; color?: string; bold?: boolean }): number {
  const ls = wrapText(t, o.size, !!o.bold, w), lh = o.size * 1.4
  if (pg) ls.forEach((l, i) => pg.text(l, x, y + o.size + i * lh, o))
  return ls.length * lh
}

export const dot = (pg: Page, x: number, y: number, r: number, o: { fill?: string; stroke?: string; line?: number }) => pg.rect(x - r, y - r, 2 * r, 2 * r, { ...o, r })

/** A dotted line: small round dots every `gap` points. */
export function dotted(pg: Page, x1: number, y1: number, x2: number, y2: number, color: string, r = 0.9, gap = 4.2) {
  const k = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / gap))
  for (let i = 0; i <= k; i++) dot(pg, x1 + ((x2 - x1) * i) / k, y1 + ((y2 - y1) * i) / k, r, { fill: color })
}

/** A colour to write with: a pale one (a yellow train line) would not be read on a pale page, so its words are in ink and only its bar keeps the colour. */
const readable = (c: string) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 150 ? INK : c }

/** One line of runs, starting at x on the baseline `base`: plain, bold and coloured words, and tags as small coloured labels. */
export function drawRuns(pg: Page, runs: Run[], x: number, base: number, size: number) {
  const sp = textWidth(' ', size)
  for (const r of runs) {
    const w = runWidth(r, size)
    if (r.tag) { pg.rect(x, base - size + 0.3, w, size + 1.8, { fill: r.tag, r: 2.2 }); pg.text(r.t, x + 3.5, base - 0.4, { size: size * 0.85, bold: true, color: '#ffffff' }) }
    else pg.text(r.t, x, base, { size, bold: r.bold, color: r.color ? readable(r.color) : r.muted ? MUTED : INK })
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

/** A workplace on the map: marked by its colour only (the key under the map says which is which). */
export interface MapTrip { name: string; color: string; at: [number, number] }
/** A station marked on the map with its kind as a small badge. */
export interface MapStation { kind: StationKind; lat: number; lng: number }
/** A street map: the picture (OpenStreetMap tiles stitched together), where positions fall on it, and the car route to each workplace (by trip, when there is one). */
export interface Basemap { jpeg: Jpeg; view: MapView; roads: (readonly [number, number][] | undefined)[] }

/** Every position the map has to show: the listing, each workplace, the marked stations, and the roads. */
export const mapPoints = (pin: [number, number], trips: MapTrip[], stations: MapStation[], roads?: (readonly [number, number][] | undefined)[]): [number, number][] =>
  [pin, ...trips.map((t) => t.at), ...stations.map((s): [number, number] => [s.lat, s.lng]), ...(roads ?? []).flatMap((r) => r ?? [])]

/** Drops points closer than `gap` to the one before, so a long road is a few hundred points, not thousands. The last point stays. */
const thin = (pts: [number, number][], gap = 1.2) => {
  const out: [number, number][] = []
  pts.forEach((q, i) => { const l = out[out.length - 1]; if (!l || i === pts.length - 1 || Math.hypot(q[0] - l[0], q[1] - l[1]) >= gap) out.push(q) })
  return out
}

/**
 * The listing, the workplaces (a dot in each one's colour), the nearest stations (a badge with the kind) and, on a street map, the car route
 * to each workplace. No names and no train lines: the key under the map (drawKey) says what the colours are. With `base` it is drawn on a
 * street map; without, on a flat schematic map with real positions and scale and no streets.
 */
export function drawMap(pg: Page, box: Box, pin: [number, number], trips: MapTrip[], stations: MapStation[], base?: Basemap) {
  const flat = base ? undefined : projector(mapPoints(pin, trips, stations), box, 30)
  const at = base ? (la: number, ln: number): [number, number] => { const [x, y] = base.view.at(la, ln); return [box.x + x, box.y + y] } : flat!.at
  const scale = niceScale(base ? base.view.metresPerPt : flat!.metresPerPt, 90)
  const P = (q: readonly [number, number]) => at(q[0], q[1]), [px, py] = P(pin)
  if (base) pg.image(base.jpeg, box.x, box.y, box.w, box.h, 10)
  else {
    pg.rect(box.x, box.y, box.w, box.h, { fill: '#f7f9ff', stroke: RULE, line: 0.8, r: 10 })
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2 // a grid, one scale bar apart, so distances can be read off
    for (let k = -Math.floor(box.w / 2 / scale.pts); k <= Math.floor(box.w / 2 / scale.pts); k++) pg.line(cx + k * scale.pts, box.y + 6, cx + k * scale.pts, box.y + box.h - 6, '#e6eaf8', 0.5)
    for (let k = -Math.floor(box.h / 2 / scale.pts); k <= Math.floor(box.h / 2 / scale.pts); k++) pg.line(box.x + 6, cy + k * scale.pts, box.x + box.w - 6, cy + k * scale.pts, '#e6eaf8', 0.5)
  }

  const overlay = () => {
    trips.forEach((t, i) => { const road = base?.roads[i]; if (road?.length) { const pts = thin(road.map(P)); pg.polyline(pts, '#ffffff', 5); pg.polyline(pts, t.color, 2.6) } }) // a white edge, so a route shows on any street map
    for (const s of stations) { // a badge with the kind of station, centred on it
      const [x, y] = P([s.lat, s.lng]), tag = TAG[s.kind], w = textWidth(tag, 6.5, true) + 9
      pg.rect(x - w / 2, y - 5.5, w, 11, { fill: KINDS[s.kind], stroke: '#ffffff', line: 1.2, r: 3.5 }); pg.text(tag, x, y + 2.3, { size: 6.5, bold: true, color: '#ffffff', align: 'center' })
    }
    for (const t of trips) { const [x, y] = P(t.at); dot(pg, x, y, 6.2, { fill: '#ffffff' }); dot(pg, x, y, 4.6, { fill: t.color }) }
    dot(pg, px, py, 7.6, { fill: '#ffffff' }); dot(pg, px, py, 6, { fill: BRAND }); dot(pg, px, py, 2.2, { fill: '#ffffff' })
  }
  if (base) pg.clip(box.x, box.y, box.w, box.h, overlay, 10) // a route that wanders past the edge is cut off there
  else overlay()

  const bx = box.x + box.w - 12, by = box.y + box.h - (base ? 26 : 14), name = scale.km < 1 ? `${scale.km * 1000} m` : `${scale.km} km`
  if (base) pg.rect(bx - scale.pts - 8, by - 12, scale.pts + 16, 21, { fill: '#ffffff', r: 5 })
  pg.line(bx - scale.pts, by, bx, by, INK, 1.2); pg.line(bx - scale.pts, by - 2.5, bx - scale.pts, by + 2.5, INK, 1.2); pg.line(bx, by - 2.5, bx, by + 2.5, INK, 1.2)
  pg.text(name, bx - scale.pts / 2, by - 5, { size: 7, color: MUTED, align: 'center' })
  if (base) { // the credit OpenStreetMap asks for, on the map itself
    const credit = '© OpenStreetMap contributors', w = textWidth(credit, 6.5) + 10
    pg.rect(box.x + box.w - w - 5, box.y + box.h - 14, w, 11, { fill: '#ffffff', r: 4 }); pg.text(credit, box.x + box.w - w, box.y + box.h - 6, { size: 6.5, color: MUTED })
  }
}

/**
 * What the colours on the map are, in a row (or rows) under it: the listing, each workplace, and the car route when roads are drawn.
 * Returns the height used; with no page it only measures.
 */
export function drawKey(pg: Page | undefined, x: number, y: number, width: number, trips: MapTrip[], o: { roads: boolean }): number {
  const S = 7.5, text = (s: string) => fitText(s, S, false, 150)
  const items: { w: number; draw: (pg: Page, x: number, base: number) => void }[] = [
    { w: 12 + textWidth('This listing', S), draw: (g, ix, b) => { dot(g, ix + 3.5, b - 2.6, 3.8, { fill: BRAND }); dot(g, ix + 3.5, b - 2.6, 1.4, { fill: '#ffffff' }); g.text('This listing', ix + 12, b, { size: S, color: INK }) } },
    ...trips.map((t) => ({ w: 12 + textWidth(text(t.name), S), draw: (g: Page, ix: number, b: number) => { dot(g, ix + 3.5, b - 2.6, 3.5, { fill: t.color }); g.text(text(t.name), ix + 12, b, { size: S, color: INK }) } })),
    ...(o.roads ? [{ w: 20 + textWidth('car route', S), draw: (g: Page, ix: number, b: number) => { g.rect(ix, b - 4.2, 14, 2.8, { fill: INK, r: 1.4 }); g.text('car route', ix + 20, b, { size: S, color: MUTED }) } }] : []),
  ]
  let cx = 0, row = 0
  for (const it of items) {
    if (cx > 0 && cx + it.w > width) { row++; cx = 0 }
    if (pg) it.draw(pg, x + cx, y + 8 + row * 12)
    cx += it.w + 16
  }
  return (row + 1) * 12
}
