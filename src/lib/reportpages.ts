// The parts of the report, one function each, in reading order. Each draws where the sheet is and moves it down. Only numbers the app already
// has are used, and what is not known is said to be unknown.
import { CATS, NEED_WORD, needsOf, type Around, type Cat, type Snapshot } from './neighbourhood'
import { ckey, costOf, depositsOf, metres, rm0, shareOf, type Cost } from './calc'
import { longestOf } from './fit'
import { KINDS, TAG } from './geo'
import { day, facts } from './glance'
import type { Home } from './homes'
import { clock, hoursOf, toMin } from './hours'
import { flowRuns, hex, type Run } from './journey'
import { linksOf, siteName } from './links'
import { fitText, PAGE, textWidth, writable, type Jpeg, type Page } from './pdf'
import { badge, BRAND, CW, dot, drawKey, drawMap, drawRuns, FAINT, INK, M, MUTED, para, RULE, timeline, TINT, TONES, wayIcon, type Basemap, type Sheet } from './reportdraw'
import { mapTrips, type nearOf, type Trip as Route } from './reporttrips'
import { range, typicalMin } from './rush'
import { creditParts } from './streetphotos'
import { CLOSE_KM, isOver, kmText, overText, toneOf, type Goer, type Trip, type TripTone } from './trips'
import type { AppState, Property, Way } from '../types'

const TEAL = '#2bb3a3', GOLD = '#f2a516', LILAC = '#7a82e0'
const mins = (n: number) => `${Math.round(n)} min`
const moneyTone = (ratio: number): TripTone => (ratio <= 0.75 ? 'good' : ratio <= 1 ? 'ok' : 'bad') // the same steps as the verdict (lib/fit.ts)
const nameOf = (g: Pick<Goer, 'name'>) => (writable(g.name) ? g.name : '')
const WAY_WORD: Record<Way, string> = { car: 'by car', train: 'by train or bus' }
/** The biggest size, down from `size`, at which the text fits. */
const fitSize = (t: string, size: number, min: number, w: number) => { while (size > min && textWidth(t, size, true) > w) size--; return size }
const right = (pg: Page, t: string, x: number, y: number, size: number, color = INK, bold = false) => pg.text(t, x, y, { size, color, bold, align: 'right' })

// ---- page one: the answer ---------------------------------------------------------------------------------------------------
/** The coloured top: the name, where it is, its links, and up to three photos. */
export function top(R: Sheet, p: Property, photos: Jpeg[], made: string, credit?: string) {
  const { pg } = R, H = photos.length ? 212 : 176, PW = photos.length ? 250 : 0, px = PAGE.w - PW, w = px - M - (PW ? 20 : M), G = 1.5
  pg.rect(0, 0, PAGE.w, H, { fill: BRAND })
  if (photos.length === 1) pg.image(photos[0], px, 0, PW, H)
  else if (photos.length === 2) photos.forEach((j, i) => pg.image(j, px, i * (H / 2 + G / 2), PW, H / 2 - G / 2))
  else if (photos.length) { const big = 136; pg.image(photos[0], px, 0, PW, big); for (const i of [0, 1]) pg.image(photos[i + 1], px + i * (PW / 2 + G / 2), big + G, PW / 2 - G / 2, H - big - G) }
  if (credit && photos.length) { // the automatic street photo: its licence asks for the credit
    const { text, href } = creditParts(credit)
    pg.rect(px, H - 12, PW, 12, { fill: INK }); pg.text(fitText(text, 6.5, false, PW - 8), px + 4, H - 3.7, { size: 6.5, color: '#ffffff' }); if (href) pg.link(px, H - 12, PW, 12, href)
  }
  pg.text('Serumah', M, 38, { size: 10, bold: true, color: '#ffffff' }); pg.text(`Home report, ${made}`, M + textWidth('Serumah', 10, true) + 7, 38, { size: 10, color: '#c9ceff' })
  const name = p.name || 'Listing'
  let size = 27; const lines = () => { const words = name.split(/\s+/), out: string[] = []; for (const x of words) { const l = out.length - 1; if (l >= 0 && textWidth(`${out[l]} ${x}`, size, true) <= w) out[l] += ` ${x}`; else out.push(x) } return out }
  while (size > 17 && (lines().length > 2 || lines().some((l) => textWidth(l, size, true) > w))) size--
  const ls = lines(), title = ls.length > 2 ? [ls[0], ls.slice(1).join(' ')] : ls
  let y = 56 + size
  title.forEach((l, i) => pg.text(fitText(l, size, true, w), M, y + i * size * 1.1, { size, bold: true, color: '#ffffff' })); y += (title.length - 1) * size * 1.1 + 11
  const place = [p.address, p.address.toLowerCase().includes(p.area.toLowerCase()) ? '' : p.area].filter(Boolean).join(', ')
  if (place) y += para(pg, place, M, y, w, { size: 9.5, color: '#dfe2ff' }) + 3
  para(pg, facts(p).slice(0, 4).join(', '), M, y, w, { size: 9.5, color: '#dfe2ff' })
  const links = linksOf(p); let x = M
  for (const l of links) { // one row, at the foot of the block
    const label = links.length > 1 ? siteName(l) : 'Open the listing', lw = textWidth(label, 9, true)
    if (x + lw > M + w) break
    pg.text(label, x, H - 18, { size: 9, bold: true, color: '#ffffff' }); pg.line(x, H - 15.5, x + lw, H - 15.5, '#ffffff', 0.7); pg.link(x, H - 30, lw, 18, l); x += lw + 16
  }
  R.y = H + 20
}

/** The verdict in one coloured panel, with its place among the saved homes, then the four amounts people ask for first. */
export function answer(R: Sheet, home: Home, c: Cost, allowance: number, rank?: { at: string; of: number }) {
  const { fit, trips } = home, tone = TONES[fit.tone], tx = M + 54, tw = CW - 54 - (rank ? 128 : 18)
  const why = fit.tone === 'none' ? (trips.length ? 'Some trips are not worked out yet, so there is no verdict.' : `${fit.reasons.join('. ')}.`) : `${fit.reasons.join('. ')}.`
  const wh = para(undefined, why, 0, 0, tw, { size: 9 }), h = 44 + wh, pg = R.pg
  pg.rect(M, R.y, CW, h, { fill: tone.pale, r: 12 }); badge(pg, M + 28, R.y + h / 2, 13, fit.tone)
  pg.text(fit.label, tx, R.y + 28, { size: 19, bold: true, color: tone.dark }); para(pg, why, tx, R.y + 35, tw, { size: 9, color: tone.dark })
  if (rank) { right(pg, rank.at, M + CW - 18, R.y + h / 2 + 4, 25, tone.dark, true); right(pg, `of your ${rank.of} homes`, M + CW - 18, R.y + h / 2 + 17, 8.5, tone.dark) }
  R.y += h + 24

  const ratio = allowance > 0 ? c.perTenant / allowance : undefined, cw = CW / 4
  const four: [string, string, string, TripTone?][] = [
    ['A month, each', rm0(c.perTenant), ratio == null ? 'no allowance set' : `${Math.round(ratio * 100)}% of the allowance`, ratio == null ? undefined : moneyTone(ratio)],
    ['Left of the allowance', ratio == null ? '—' : rm0(c.remaining), 'each, a month', c.remaining < 0 && ratio != null ? 'bad' : undefined],
    ['Move-in, each', rm0(c.moveInPerTenant), c.moveInEstimated ? 'partly estimated' : c.moveInPerTenant > 0 ? 'deposits and advance' : 'none listed'],
    ['Whole stay, each', rm0(c.total), `${c.months.toFixed(1)} months of rent and bills`],
  ]
  four.forEach(([label, value, sub, t], i) => {
    const x = M + i * cw + (i ? 14 : 0)
    if (i) pg.line(M + i * cw, R.y + 2, M + i * cw, R.y + 48, RULE, 1)
    pg.text(label, x, R.y + 9, { size: 8.5, color: MUTED }); pg.text(value, x, R.y + 33, { size: fitSize(value, 23, 12, cw - 22), bold: true }); pg.text(sub, x, R.y + 47, { size: 8, color: t ? TONES[t].dark : MUTED, bold: !!t })
  })
  R.y += 76
}

/** Every housemate against their own limits: who, how, a line as long as the trip, the kilometres and what that means. */
export function everyone(R: Sheet, trips: Trip[], empty: string) {
  const people = trips.flatMap((t) => t.who.map((g) => ({ t, g }))), H = people.length > 8 ? 21 : 27
  R.head('Everyone’s trip to work', Math.min(people.length, 6) * H + 18, people.length ? 'one way, arriving when work starts' : '')
  if (!people.length) { R.pg.text(empty, M, R.y + 8, { size: 9.5, color: MUTED }); R.y += 26; return }
  const long = Math.max(60, ...people.map(({ t, g }) => Math.max(t.min ?? 0, g.max))), scale = Math.ceil(long / 15) * 15, x0 = M + 166, W = 180, at = (m: number) => x0 + (Math.min(m, scale) / scale) * W
  const axis = () => { for (let m = 0; m <= scale; m += scale > 90 ? 30 : 15) R.pg.text(m ? String(m) : '0 min', at(m), R.y + 6, { size: 7, color: FAINT, align: 'center' }); R.y += 11 }
  axis()
  for (const { t, g } of people) {
    if (R.need(H)) axis()
    const { pg, y } = R, mid = y + H / 2, tone = toneOf({ ...t, who: [g] }), name = nameOf(g) || (t.none || t.min != null ? 'Whoever works here' : 'Nobody yet'), color = hex(t.w.color)
    pg.line(M, y, M + CW, y, RULE, 0.6)
    dot(pg, M + 9, mid, 9, { fill: color }); pg.text((nameOf(g) || t.w.name).slice(0, 1).toUpperCase(), M + 9, mid + 3.3, { size: 9.5, bold: true, color: '#ffffff', align: 'center' })
    pg.text(fitText(name, 9.5, true, 104), M + 25, mid - (H > 24 ? 1.5 : -0.5) - (H > 24 ? 0 : 3), { size: 9.5, bold: true }); pg.text(fitText(t.w.name, 7.5, false, 104), M + 25, mid + (H > 24 ? 9 : 7), { size: 7.5, color: MUTED })
    wayIcon(pg, g.way, M + 137, mid, 15)
    pg.rect(x0, mid - 2.5, W, 5, { fill: RULE, r: 2.5 })
    if (t.min != null) { pg.rect(x0, mid - 2.5, Math.max(5, at(t.min) - x0), 5, { fill: TONES[tone].mark, r: 2.5 }); dot(pg, Math.max(x0 + 3, at(t.min)), mid, 5.4, { fill: '#ffffff' }); dot(pg, Math.max(x0 + 3, at(t.min)), mid, 4, { fill: TONES[tone].mark }) }
    pg.line(at(g.max), mid - 7.5, at(g.max), mid + 7.5, INK, 1.3) // the longest they accept
    const farther = t.min != null && t.km != null && isOver({ min: 0, km: t.km }, g)
    if (t.min != null) right(pg, mins(t.min), M + CW - 116, mid + 3.5, 10.5, INK, true)
    if (t.km != null) right(pg, kmText(t.km), M + CW - 78, mid + 3.3, 8.5, farther ? TONES.bad.dark : MUTED, farther)
    const say = t.none ? 'No route' : t.min == null ? 'Not known yet' : overText(t, g) || (tone === 'good' ? 'Easy' : 'Fine'), said = say.includes(' and ') ? say.replace(' and ', ' and\n').split('\n') : [say] // over on both: one above the other
    said.forEach((l, i) => pg.text(l, M + CW - 68, mid + 3.2 + (said.length > 1 ? i * 9 - 4 : 0), { size: fitSize(l, said.length > 1 ? 7.5 : 8.5, 6, 66), bold: true, color: TONES[tone].dark }))
    R.y += H
  }
  const { pg } = R; pg.line(M, R.y, M + CW, R.y, RULE, 0.6); pg.line(M + 1, R.y + 7, M + 1, R.y + 15, INK, 1.3)
  pg.text('The longest trip that person accepts. A drive can also be too far in kilometres, however quick it is.', M + 7, R.y + 13.5, { size: 7.5, color: MUTED }); R.y += 36
}

/** What is good and what to know, side by side. */
export function points(R: Sheet, good: string[], watch: string[]) {
  const G = 26, w = (CW - G) / 2, cols = ([['What’s good about it', good, 'good'], ['Worth knowing', watch, 'ok']] as [string, string[], TripTone][]).filter(([, xs]) => xs.length)
  if (!cols.length) return
  const each = (t: string) => para(undefined, t, 0, 0, w - 18, { size: 9 }) + 5, tall = Math.max(...cols.map(([, xs]) => xs.reduce((a, t) => a + each(t), 0)))
  R.need(20 + tall)
  cols.forEach(([t, xs, tone], i) => {
    const x = M + i * (w + G); let y = R.y + 20
    R.pg.text(t, x, R.y + 10, { size: 11.5, bold: true })
    for (const s of xs) { badge(R.pg, x + 5.5, y + 6, 5.5, tone); para(R.pg, s, x + 18, y, w - 18, { size: 9 }); y += each(s) }
  })
  R.y += 20 + tall
}

// ---- getting to work --------------------------------------------------------------------------------------------------------
export interface Going { p: Property; st: AppState; trips: Trip[]; routes: Route[]; near: ReturnType<typeof nearOf>; real?: Basemap; empty: string }
export function going(R: Sheet, { p, st, trips, routes, near, real, empty }: Going) {
  if (!routes.length) { R.title('Getting to work', 30); R.pg.text(empty, M, R.y + 8, { size: 9.5, color: MUTED }); R.y += 24; return }
  const maps = mapTrips(routes), roads = !!real?.roads.some((r) => r?.length), h = real ? real.view.size[1] * real.view.ppp : 200
  R.title('Getting to work', h + 60); drawMap(R.pg, { x: M, y: R.y, w: CW, h }, [p.lat!, p.lng!], maps, near.map((n) => n.s), real)
  R.y += h + 6; R.y += drawKey(R.pg, M, R.y, CW, maps, { roads }) + 4
  const badges = near.length ? ' Badges mark the nearest stations, in a straight line.' : ''
  R.note(real ? `Street map © OpenStreetMap contributors.${roads ? ' Coloured roads are the drives (public OSRM server).' : ''}${badges}` : `Schematic map: real positions and scale, with no streets or routes.${badges}`)
  R.y += 13; morning(R, trips); routeCards(R, p, st, trips, routes)
}

/** Who leaves home when, on one clock. */
function morning(R: Sheet, trips: Trip[]) {
  const rows = trips.flatMap((t) => { if (t.min == null) return []; const end = toMin(t.rush?.arrive ?? hoursOf(t.w).arrive); return [{ t, end, start: t.transit?.leave ?? end - t.min }] }).sort((a, b) => a.start - b.start)
  if (!rows.length) return
  const H = 21, from = Math.floor(Math.min(...rows.map((r) => r.start)) / 30) * 30, to = Math.ceil(Math.max(...rows.map((r) => r.end)) / 30) * 30, span = Math.max(30, to - from)
  const step = [15, 30, 60, 120, 240].find((s) => span / s <= 7) ?? 240, x0 = M + 176, W = CW - 176 - 34, at = (m: number) => x0 + ((m - from) / span) * W
  R.head('A normal morning', 14 + rows.length * H + 10, 'leaving home, and starting work')
  const { pg } = R, y0 = R.y + 11, end = y0 + rows.length * H
  for (let m = from; m <= to; m += step) { pg.line(at(m), y0, at(m), end, RULE, 0.7); pg.text(clock(m), at(m), R.y + 6, { size: 7, color: FAINT, align: 'center' }) }
  rows.forEach(({ t, start, end }, i) => {
    const mid = y0 + i * H + H / 2, who = t.who.map(nameOf).filter(Boolean).join(', ') || t.w.name, color = hex(t.w.color)
    wayIcon(pg, t.way, M, mid, 14); pg.text(fitText(who, 9.5, true, 112), M + 20, mid + 3.4, { size: 9.5, bold: true })
    pg.rect(at(start), mid - 4.5, Math.max(9, at(end) - at(start)), 9, { fill: color, r: 4.5 })
    const late = at(start) - 5; pg.rect(late - 26, mid - 6, 27, 12, { fill: '#ffffff' }); right(pg, clock(start), late, mid + 3.2, 9, INK, true); pg.text(clock(end), Math.max(at(start) + 9, at(end)) + 5, mid + 3.2, { size: 8.5, color: MUTED })
  })
  R.y = end + 14
}

/** A card for each workplace: the drive, and the train and bus trip step by step. The way its people travel comes first and biggest. */
function routeCards(R: Sheet, p: Property, st: AppState, trips: Trip[], routes: Route[]) {
  const n = routes.length, cols = n === 4 ? 2 : Math.min(3, n), G = 12, P = 12, W = n === 1 ? CW / 2 : (CW - G * (cols - 1)) / cols, IW = W - 2 * P
  const card = (r: Route) => {
    const mine = trips.filter((t) => t.w.id === r.w.id), h = hoursOf(r.w), walk = st.commutes[ckey(p.id, r.w.id, 'walking')], used = new Set(mine.map((t) => t.way))
    const who = mine.map((t) => [t.who.map(nameOf).filter(Boolean).join(' and '), WAY_WORD[t.way]].filter(Boolean).join(' ')).join(', ')
    const pair = (pg: Page | undefined, a: string, b: string, x: number, y: number, color = INK) => { if (pg) { pg.text(a, x, y + 8, { size: 8, color: MUTED }); right(pg, b, x + IW, y + 8, 8, color, true) } return 13 }
    /** One way of getting there; returns its height, and draws it when there is a page. */
    const way = (pg: Page | undefined, w: Way, x: number, y0: number) => {
      const big = used.has(w), size = big ? 16 : 11, m = w === 'car' ? r.d && typicalMin(r.d, r.r) : r.transit?.min, head = m != null ? mins(m) : w === 'car' ? 'Not worked out yet' : 'No route', s = m == null ? 10 : size
      let y = y0
      if (pg) {
        wayIcon(pg, w, x - 1, y + size / 2 + 1, big ? 17 : 13, big ? INK : MUTED); pg.text(head, x + (big ? 21 : 17), y + size - 1, { size: s, bold: true, color: big ? INK : MUTED })
        if (w === 'car' && r.d?.distKm) right(pg, kmText(r.d.distKm), x + IW, y + size - 1, big ? 10 : 8.5, MUTED)
      }
      y += size + 7
      if (w === 'car' && r.d) {
        if (r.r) { y += pair(pg, `There by ${r.r.arrive}`, `${range(r.r.free, r.r.toWork)} min`, x, y); y += pair(pg, `Home from ${r.r.leave}`, `${range(r.r.homeFree, r.r.home)} min`, x, y) }
        else y += pair(pg, 'Empty road, no rush-hour time yet', '', x, y)
      }
      if (w === 'train' && r.transit) {
        y += pair(pg, 'Leave home by', clock(r.transit.leave), x, y); if (r.last?.hop) y += pair(pg, 'Last way home, leaving work by', clock(r.last.leave - 0.5), x, y, r.last.leave < toMin(h.leave) ? TONES.bad.dark : INK)
        else if (r.last !== undefined) y += pair(pg, 'Last way home', 'none at night', x, y, TONES.bad.dark)
        y += 4; y += timeline(pg, r.steps, x, y, IW) - 4
      }
      return y - y0
    }
    const order: Way[] = used.has('train') && !used.has('car') ? ['train', 'car'] : ['car', 'train'], foot = walk && walk.minutes <= 40
    const draw = (pg: Page | undefined, x: number, y0: number, full = 0) => {
      let y = y0 + P
      if (pg) { pg.rect(x, y0, W, full, { fill: TINT, r: 12 }); dot(pg, x + P + 4, y + 5, 4, { fill: hex(r.w.color) }); pg.text(fitText(r.w.name, 10.5, true, IW - 14), x + P + 14, y + 8.6, { size: 10.5, bold: true }) }
      y += 14; y += para(pg, `${h.arrive} to ${h.leave}${who ? `. ${who[0].toUpperCase()}${who.slice(1)}` : ''}`, x + P + 14, y, IW - 14, { size: 7.5, color: MUTED }) + 9
      order.forEach((w, i) => { if (i) { y += 5; if (pg) pg.line(x + P, y, x + P + IW, y, '#dde2f2', 0.7); y += 9 } y += way(pg, w, x + P, y) })
      if (foot) { y += 3; y += pair(pg, 'Or walk', `${mins(walk.minutes)}${walk.distKm ? `, ${kmText(walk.distKm)}` : ''}`, x + P, y) }
      return y - y0 + P - 3
    }
    return { h: draw(undefined, 0, 0), draw }
  }
  for (let i = 0; i < n; i += cols) {
    const row = routes.slice(i, i + cols).map(card), h = Math.max(...row.map((c) => c.h))
    if (i) R.need(h); else R.head('Every route', h, 'typical weekday')
    row.forEach((c, k) => c.draw(R.pg, M + k * (W + G), R.y, h)); R.y += h + G
  }
}

// ---- money ------------------------------------------------------------------------------------------------------------------
export function money(R: Sheet, p: Property, st: AppState, c: Cost, n: number) {
  const s = st.settings, room = p.arrangement === 'room', ratio = s.allowance > 0 ? c.perTenant / s.allowance : undefined
  R.title('What it costs', 140); let { pg } = R, { y } = R
  const parts: [string, number, string, boolean][] = [['Rent', c.rentEach, BRAND, true], ['Utilities', c.utilitiesEach, TEAL, !p.utilitiesIncluded], ['Internet', c.internetEach, GOLD, !p.internetIncluded]]
  const cx = M + 58, cy = y + 60, drawn = parts.filter(([, v]) => v > 0)
  if (c.perTenant <= 0) pg.arc(cx, cy, 48, 0, 360, 15, RULE)
  else { let a = 0; for (const [, v, color] of drawn) { const sweep = (v / c.perTenant) * 360, gap = drawn.length > 1 ? 3 : 0; pg.arc(cx, cy, 48, a + gap / 2, a + sweep - gap / 2, 15, color); a += sweep } }
  const per = rm0(c.perTenant)
  pg.text(per, cx, cy + 3, { size: fitSize(per, 18, 9, 70), bold: true, align: 'center' }); pg.text('a month, each', cx, cy + 15, { size: 7.5, color: MUTED, align: 'center' })
  const lx = M + 150, e = M + CW - 120, f = M + CW
  right(pg, 'Each', e, y + 10, 8, MUTED); right(pg, `All ${n}`, f, y + 10, 8, MUTED)
  parts.forEach(([label, each, color, counted], i) => {
    const by = y + 32 + i * 22
    pg.rect(lx, by - 8, 9, 9, counted ? { fill: color, r: 2.5 } : { stroke: FAINT, line: 0.8, r: 2.5 }); pg.text(label, lx + 17, by, { size: 10.5 })
    right(pg, counted ? rm0(each) : 'included', e, by, 10.5, counted ? INK : MUTED, counted); right(pg, counted ? rm0(each * n) : 'included', f, by, 10, MUTED)
  })
  pg.line(lx, y + 85, f, y + 85, RULE, 0.8)
  pg.text('A month', lx + 17, y + 102, { size: 10.5, bold: true }); right(pg, per, e, y + 102, 10.5, INK, true); right(pg, rm0(c.household), f, y + 102, 10, MUTED, true)
  pg.text(room ? 'A private room is priced per person and is not divided.' : n > 1 ? `Split equally between ${n} people.` : 'For one person.', lx + 17, y + 117, { size: 8, color: MUTED })
  y += 142
  if (ratio != null) {
    const t = TONES[moneyTone(ratio)]
    pg.text(`Allowance, ${rm0(s.allowance)} a month each`, M, y + 8, { size: 9.5, bold: true }); right(pg, c.remaining >= 0 ? `${Math.round(ratio * 100)}% used, ${rm0(c.remaining)} left` : `${rm0(-c.remaining)} over`, f, y + 8, 9.5, t.dark, true)
    pg.rect(M, y + 15, CW, 9, { fill: RULE, r: 4.5 }); pg.rect(M, y + 15, Math.max(9, CW * Math.min(1, ratio)), 9, { fill: t.mark, r: 4.5 }); y += 42
  }
  const dep = depositsOf(p).map((d, i) => ({ l: d.label + (d.estimated ? ' (estimate)' : ''), each: shareOf(p, n, d.amount), col: [BRAND, LILAC, TEAL, GOLD][i] })).filter((d) => d.each > 0)
  R.y = y; if (R.need(60)) { pg = R.pg; y = R.y }
  pg.text('To move in, each', M, y + 8, { size: 9.5, bold: true }); right(pg, rm0(c.moveInPerTenant), f, y + 8, 9.5, INK, true)
  if (!dep.length) { pg.text('No deposits or advance listed.', M, y + 24, { size: 8.5, color: MUTED }); y += 42 }
  else {
    let bx = M; const sum = dep.reduce((a, d) => a + d.each, 0)
    dep.forEach((d, i) => { const w = (d.each / sum) * CW; pg.rect(bx, y + 15, Math.max(0, w - (i < dep.length - 1 ? 2 : 0)), 12, { fill: d.col, r: 2 }); bx += w })
    let ly = y + 41, x = M
    for (const d of dep) {
      const label = `${d.l} ${rm0(d.each)}`, w = textWidth(label, 8.5) + 26
      if (x + w > f) { x = M; ly += 14 }
      pg.rect(x, ly - 7.5, 8, 8, { fill: d.col, r: 2 }); pg.text(label, x + 12, ly, { size: 8.5 }); x += w
    }
    y = ly + 20
  }
  R.y = y
  if (!room) split(R, p, st, n)
}

/** What each person pays with one or two people more or fewer. */
function split(R: Sheet, p: Property, st: AppState, n: number) {
  const s = st.settings, rows = [-2, -1, 0, 1, 2].map((d) => n + d).filter((k) => k > 0).map((k) => ({ k, c: costOf(p, s, k) })), H = 20, most = Math.max(...rows.map((r) => r.c.perTenant), s.allowance, 1)
  R.y += 6; R.head('If the group changes', 14 + rows.length * H, 'the same home, split between more or fewer of you')
  const { pg } = R, bx = M + 82, BW = 178, a = M + 330, b = M + 420
  right(pg, 'A month, each', a, R.y + 6, 7.5, MUTED); right(pg, 'Move-in, each', b, R.y + 6, 7.5, MUTED); if (s.allowance > 0) right(pg, 'Of the allowance', M + CW - 8, R.y + 6, 7.5, MUTED); R.y += 12
  for (const { k, c } of rows) {
    const y = R.y, now = k === n, base = y + 13.5, ratio = s.allowance > 0 ? c.perTenant / s.allowance : undefined
    if (now) pg.rect(M, y, CW, H, { fill: TINT, r: 6 })
    pg.text(`${k} ${k === 1 ? 'person' : 'people'}`, M + 8, base, { size: 9.5, bold: now })
    pg.rect(bx, y + 7, BW, 6, { fill: now ? '#dfe3f6' : RULE, r: 3 }); pg.rect(bx, y + 7, Math.max(6, (c.perTenant / most) * BW), 6, { fill: ratio == null ? BRAND : TONES[moneyTone(ratio)].mark, r: 3 })
    right(pg, rm0(c.perTenant), a, base, 9.5, INK, true); right(pg, rm0(c.moveInPerTenant), b, base, 9.5, MUTED); if (ratio != null) right(pg, `${Math.round(ratio * 100)}%`, M + CW - 8, base, 9.5, TONES[moneyTone(ratio)].dark, true)
    R.y += H
  }
}

// ---- the home, and what is around it ------------------------------------------------------------------------------------------
export function place(R: Sheet, p: Property, photos: Jpeg[]) {
  const facts: [string, string][] = [
    ['Type', p.type || '—'], ['Let as', p.arrangement === 'room' ? 'Private room' : 'Whole unit'], ['Bedrooms', p.bedrooms ? String(p.bedrooms) : '—'], ['Bathrooms', p.bathrooms ? String(p.bathrooms) : '—'], ['Furnishing', p.furnishing.replace(' furnished', '')],
    ['Rent', rm0(p.rent)], ['Free from', p.available ? day(p.available) : 'Ask'], ['Minimum tenancy', p.minTenancy ? `${p.minTenancy} ${p.minTenancy === 1 ? 'month' : 'months'}` : 'Ask'], ['Utilities', p.utilitiesIncluded ? 'Included' : 'Not included'], ['Internet', p.internetIncluded ? 'Included' : 'Not included'],
  ]
  R.title('The home', 78); const cw = CW / 5
  facts.forEach(([k, v], i) => { const x = M + (i % 5) * cw, y = R.y + Math.floor(i / 5) * 34; R.pg.text(k, x, y + 8, { size: 8, color: MUTED }); R.pg.text(fitText(v, 10.5, true, cw - 8), x, y + 22, { size: 10.5, bold: true }) })
  R.y += 72
  const has = (p.facilities ?? []).filter(Boolean); let x = M
  has.forEach((t, i) => {
    const text = fitText(t, 8.5, false, CW - 20), w = textWidth(text, 8.5) + 18
    if (x + w > M + CW) { x = M; R.y += 23 }
    if (x === M) R.need(20)
    R.pg.rect(x, R.y, w, 18, { stroke: '#cdd4ea', line: 0.8, r: 9 }); R.pg.text(text, x + 9, R.y + 12.2, { size: 8.5 }); x += w + 6; if (i === has.length - 1) R.y += 30
  })
  if (photos.length) { const G = 8, k = Math.max(3, Math.min(4, photos.length)), w = (CW - (k - 1) * G) / k, h = w * 0.62; R.need(h); photos.slice(0, 4).forEach((j, i) => R.pg.image(j, M + i * (w + G), R.y, w, h, 8)); R.y += h + 10 }
}

export function nearby(R: Sheet, a: Record<Cat, Around> | null, snap: Snapshot | undefined, near: Going['near']) {
  if (!a && !near.length) return
  R.title('Around here', near.length ? 60 : 90)
  if (near.length) {
    const cw = CW / near.length
    near.forEach(({ s, d }, i) => {
      const x = M + i * cw + (i ? 14 : 0), tag = TAG[s.kind], tw = textWidth(tag, 7, true) + 10, { pg, y } = R
      if (i) pg.line(M + i * cw, y, M + i * cw, y + 34, RULE, 1)
      pg.text(s.name, x, y + 10, { size: fitSize(s.name, 10.5, 6, cw - 22), bold: true }); pg.rect(x, y + 18, tw, 12, { fill: KINDS[s.kind], r: 3 }); pg.text(tag, x + 5, y + 26.6, { size: 7, bold: true, color: '#ffffff' }); pg.text(metres(d), x + tw + 6, y + 27.4, { size: 9, color: MUTED })
    })
    R.y += 50
  }
  if (!a) return
  const need = needsOf(a), W = CW - 200
  R.need(30); badge(R.pg, M + 7, R.y + 7, 7, need.missing.length ? 'ok' : 'good')
  R.pg.text(`${need.have} of ${need.of} daily needs within a short walk`, M + 20, R.y + 10.5, { size: 10.5, bold: true }); if (need.missing.length) right(R.pg, `No ${need.missing.map((k) => NEED_WORD[k]).join(' or ')} mapped close by`, M + CW, R.y + 10.5, 8.5, MUTED)
  R.y += 24
  const small = `Straight-line distances, not walking; a short walk is within 600 m. Only places mapped in OpenStreetMap appear (© OpenStreetMap contributors, ODbL; snapshot from ${day(snap!.fetched)}), so a short list can mean unmapped.`
  for (const [k, label] of CATS) { // the three nearest named places of each kind, in full: a long name goes on to a second line and is never cut
    const x = a[k], list = x.list.filter((q) => writable(q.name)).slice(0, 3)
    const runs: Run[] = list.flatMap((q, i): Run[] => [{ t: q.name }, { t: metres(q.m) + (i < list.length - 1 ? ',' : ''), muted: true, keep: true }])
    const lines = flowRuns(runs.length ? runs : [{ t: x.nearest != null ? `Nearest is ${metres(x.nearest)} away` : 'None mapped nearby', muted: true }], W, 8.5), h = Math.max(24, 12 + lines.length * 12)
    R.need(k === CATS[CATS.length - 1][0] ? h + 30 : h); const { pg, y } = R; pg.line(M, y, M + CW, y, RULE, 0.6) // the last row keeps the small print with it
    pg.text(label, M, y + 15, { size: 9.5, bold: true }); right(pg, x.count ? String(x.count) : 'None', M + 146, y + 15, 9.5, x.count ? INK : MUTED, true); pg.text('in 500 m', M + 151, y + 15, { size: 7.5, color: MUTED })
    lines.forEach((l, i) => drawRuns(pg, l, M + 200, y + 15 + i * 12, 8.5)); R.y += h
  }
  R.y += 6; R.note(small)
}

// ---- against the other homes ------------------------------------------------------------------------------------------------
export function others(R: Sheet, p: Property, st: AppState, homes: Map<string, Home>, order: Property[], n: number) {
  const rest = st.properties.filter((x) => x.status !== 'Rejected' && !order.includes(x)), all = [...order, ...rest]
  if (all.length < 2 || !all.includes(p)) return
  const MOST = 25, at = all.indexOf(p), show = at < MOST ? all.slice(0, MOST) : [...all.slice(0, MOST - 1), p], H = show.length > 12 ? 19 : 25, me = homes.get(p.id)!
  const dots = order.flatMap((x, i) => { const h = homes.get(x.id)!, far = longestOf(h.trips); return far == null ? [] : [{ x, i, per: h.per, far }] }), chart = dots.length > 2 && dots.some((d) => d.x === p)
  R.title('Against your other homes', chart ? 190 : 60, 'best first, by the verdict and then the price')
  if (chart) {
    const { pg } = R, x0 = M + 34, W = CW - 34, h = show.length > 12 ? 122 : 148, y0 = R.y
    const ends = (v: number[], steps: number[]) => { const lo = Math.min(...v), hi = Math.max(...v), step = steps.find((s) => (hi - lo) / s <= 4) ?? steps[steps.length - 1]; return { from: Math.floor(lo / step - 0.12) * step, to: Math.ceil(hi / step + 0.12) * step, step } } // a little room, so no dot sits on the edge
    const X = ends(dots.map((d) => d.per), [10, 20, 50, 100, 200, 500, 1000]), Y = ends(dots.map((d) => d.far), [5, 10, 15, 30, 60]), px = (v: number) => x0 + ((v - X.from) / (X.to - X.from)) * W, py = (v: number) => y0 + h - ((v - Y.from) / (Y.to - Y.from)) * h
    pg.rect(x0, y0, W, h, { fill: '#fafbff', r: 0 })
    for (let v = Y.from; v <= Y.to; v += Y.step) { pg.line(x0, py(v), x0 + W, py(v), RULE, 0.6); right(pg, String(v), x0 - 5, py(v) + 2.5, 7, FAINT) }
    for (let v = X.from; v <= X.to; v += X.step) { pg.line(px(v), y0, px(v), y0 + h, RULE, 0.6); pg.text(rm0(v), px(v), y0 + h + 10, { size: 7, color: FAINT, align: v === X.from ? 'left' : v === X.to ? 'right' : 'center' }) }
    pg.text('Cheaper and closer', x0 + 8, y0 + h - 8, { size: 8, bold: true, color: TONES.good.dark })
    const put: [number, number][] = []; let moved = false
    for (const d of [...dots].sort((a, b) => +(b.x === p) - +(a.x === p))) { // this home first, exactly in its place; one that would cover another steps aside
      const mine = d.x === p, r = mine ? 10 : 7.5, cy = py(d.far), x = px(d.per); let cx = x
      for (let k = 1; k < 80 && put.some(([a, b]) => Math.hypot(a - cx, b - cy) < 16); k++) cx = Math.min(x0 + W - 10, Math.max(x0 + 10, x + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 4))
      moved ||= cx !== x
      put.push([cx, cy]); dot(pg, cx, cy, r + 1.4, { fill: '#ffffff' }); dot(pg, cx, cy, r, { fill: mine ? BRAND : '#8f9ac6' }); pg.text(String(d.i + 1), cx, cy + (mine ? 3.4 : 2.7), { size: mine ? 10 : 7.5, bold: true, color: '#ffffff', align: 'center' })
    }
    R.y += h + 15; R.note(`Each number is a row below. Up: the longest trip in minutes, plus any km past ${CLOSE_KM}. Across: a month, each.${moved ? ' Crowded dots are moved sideways a little.' : ''}`); R.y += 12
  }
  const c1 = M + 26, c2 = M + 238, c3 = M + 322, c4 = M + 342, head = () => { const { pg, y } = R; pg.text('Home', c1, y + 7, { size: 7.5, color: MUTED }); right(pg, 'A month, each', c2, y + 7, 7.5, MUTED); right(pg, 'Longest trip', c3, y + 7, 7.5, MUTED); pg.text('Verdict', c4 + 10, y + 7, { size: 7.5, color: MUTED }); right(pg, 'Move-in, each', M + CW - 8, y + 7, 7.5, MUTED); R.y += 13 }
  head()
  for (const x of show) {
    if (R.need(H)) head()
    const { pg, y } = R, h = homes.get(x.id)!, mine = x === p, i = order.indexOf(x), base = y + H / 2 + 3.2, far = h.trips.length && h.trips.every((t) => t.min != null) ? h.trips.reduce((a, b) => (b.min! > a.min! ? b : a)) : undefined
    if (mine) pg.rect(M, y, CW, H, { fill: '#e7e9fc', r: 7 }); else pg.line(M, y, M + CW, y, RULE, 0.6)
    pg.text(i < 0 ? '–' : String(i + 1), M + 14, base, { size: 9.5, bold: true, color: mine ? BRAND : MUTED, align: 'center' })
    pg.text(fitText(x.name || 'Unnamed listing', 9.5, mine, H > 20 && x.area ? 150 : 145), c1, H > 20 && x.area ? y + 11 : base, { size: 9.5, bold: mine }); if (H > 20 && x.area) pg.text(fitText(x.area, 7.5, false, 150), c1, y + 20, { size: 7.5, color: MUTED })
    right(pg, rm0(h.per), c2, base, 9.5, INK, true); right(pg, far ? [mins(far.min!), kmText(far.km)].filter(Boolean).join(', ') : '—', c3, base, 9, INK)
    dot(pg, c4 + 3, base - 3.2, 3.2, { fill: TONES[h.fit.tone].mark }); pg.text(h.fit.label, c4 + 10, base, { size: fitSize(h.fit.label, 8.5, 7, 92), color: TONES[h.fit.tone].dark, bold: true })
    right(pg, rm0(costOf(x, st.settings, n).moveInPerTenant), M + CW - 8, base, 9.5, MUTED); R.y += H
  }
  R.y += 8
  const gone = all.length - show.length, open = rest.filter((x) => show.includes(x)).length
  const beats = [...homes].filter(([id, h]) => h.beaten?.id === p.id && all.some((x) => x.id === id)).length
  R.note([me.beaten ? `${me.beaten.name} beats this one: ${me.beaten.why}.` : 'No saved home beats this one on both price and trips.', beats ? `This one beats ${beats === 1 ? 'one other' : `${beats} others`} the same way.` : '', open ? 'A home marked – has a trip that is not worked out yet, so it has no place in the order.' : '', gone > 0 ? `${gone} more not shown.` : ''].filter(Boolean).join(' '))
}
