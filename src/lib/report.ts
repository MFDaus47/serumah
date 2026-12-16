// A short report on one listing, for the group, as a PDF: cost, getting to each workplace, the nearest stations and what is nearby.
// It is drawn with plain shapes and text (see pdf.ts), so it opens anywhere, can be selected and searched, and has no script or outside files.
// Only numbers the app already has are used. The rush-hour car times (TomTom) are read from the app's memory, so they appear only when they
// have arrived this visit. This file is the one place they are written out, and it says where they came from.
import { around, CATS, type Snapshot } from './neighbourhood'
import { ckey, costOf, driveTone, headcount, liveWorkplaces, metres, nearestStations, rm0, safeUrl, shareOf, trainRoute } from './calc'
import { KINDS, TAG } from './geo'
import { getRush, typicalMin } from './rush'
import { timedTrip } from './timetable'
import { Doc, fitText, jpegOf, PAGE, textWidth, wrapText } from './pdf'
import type { AppState, Property } from '../types'

const INK = '#14204a', MUTED = '#667089', FAINT = '#98a0b8', RULE = '#e4e8f4', TINT = '#f3f5ff', BRAND = '#4148bc'
const GREEN = '#22a06b', AMBER = '#e5a10f', RED = '#e5484d', TEAL = '#2bb3a3', GOLD = '#f2a516', WAIT = '#d9ddec', CHANGE = '#aeb5cf'
const M = 36, CW = PAGE.w - 2 * M, LIMIT = PAGE.h - 46 // page margin, content width, and where content must stop to leave room for the footer
const min = (n: number) => `${Math.round(n)} min`
const hex = (c: string) => (/^[0-9a-f]{6}$/i.test(c) ? `#${c}` : c) // the timetable stores line colours without the #
const tone = (ratio: number) => (ratio <= 0.7 ? GREEN : ratio <= 1 ? AMBER : RED)

/** The report as the bytes of a PDF. `snap` is the nearby-places snapshot (leave out to skip that part). */
export function buildReport(p: Property, st: AppState, snap?: Snapshot, now = new Date()): Uint8Array {
  const n = headcount(st.tenants, st.settings), c = costOf(p, st.settings, n), s = st.settings
  const has = p.lat != null && p.lng != null, room = p.arrangement === 'room'
  const wps = liveWorkplaces(st.workplaces, st.tenants, s).filter((w) => w.lat != null && w.lng != null)
  const link = safeUrl(p.url), photo = (p.photos ?? []).map((v) => jpegOf(v)).find(Boolean)
  const ratio = s.allowance > 0 ? c.perTenant / s.allowance : undefined, name = p.name || 'Listing'
  const doc = new Doc(`${name} · Serumah report`, now)
  let pg = doc.page(), y = 0
  const need = (h: number) => { if (y + h <= LIMIT) return false; pg = doc.page(); y = M; return true } // start a new page when the next block will not fit
  const heading = (t: string) => { pg.rect(M, y, 3, 13, { fill: BRAND, r: 1.5 }); pg.text(t, M + 10, y + 11, { size: 12.5, bold: true }); y += 28 }
  const note = (t: string, size = 7.5) => { for (const l of wrapText(t, size, false, CW)) { pg.text(l, M, y + size, { size, color: MUTED }); y += size + 3.5 } }
  const bar = (x: number, by: number, w: number, frac: number, color: string) => { pg.rect(x, by, w, 7, { fill: RULE, r: 2 }); if (frac > 0) pg.rect(x, by, Math.max(3, w * Math.min(1, frac)), 7, { fill: color, r: 2 }) }

  // ── header: the name, where it is, and the photo
  const head = (() => {
    const tw = photo ? PAGE.w - 190 - 18 - M : CW
    const title = wrapText(name, 22, true, tw), t = title.slice(0, 2)
    if (title.length > 2) t[1] = fitText(`${t[1]} ${title.slice(2).join(' ')}`, 22, true, tw)
    const sub = wrapText([p.address, p.area].filter(Boolean).join(' · '), 10, false, tw).slice(0, 2)
    return { t, sub, tw, h: Math.max(116, 62 + (t.length - 1) * 26 + 19 + sub.length * 13 + (link ? 38 : 20)) }
  })()
  pg.rect(0, 0, PAGE.w, head.h, { fill: BRAND })
  if (photo) pg.image(photo, PAGE.w - 190, 0, 190, head.h)
  pg.text('Serumah', M, 34, { size: 10, bold: true, color: '#ffffff' }); pg.text('Listing report', M + textWidth('Serumah', 10, true) + 7, 34, { size: 10, color: '#c9ceff' })
  head.t.forEach((l, i) => pg.text(l, M, 62 + i * 26, { size: 22, bold: true, color: '#ffffff' }))
  let hy = 62 + (head.t.length - 1) * 26 + 19
  head.sub.forEach((l) => { pg.text(l, M, hy, { size: 10, color: '#dfe2ff' }); hy += 13 })
  if (link) {
    const w = textWidth('View the original listing', 9, true)
    pg.text('View the original listing', M, hy + 9, { size: 9, bold: true, color: '#ffffff' }); pg.line(M, hy + 11.5, M + w, hy + 11.5, '#ffffff', 0.7); pg.link(M, hy - 2, w, 16, link)
  }
  y = head.h + 14

  // ── the facts as chips
  const facts = [[p.type, room ? 'private room' : 'whole unit'].filter(Boolean).join(', '), `${p.bedrooms} bed · ${p.bathrooms} bath`, p.furnishing, p.available && `Available from ${p.available}`, `Minimum tenancy ${p.minTenancy} months`].filter(Boolean) as string[]
  const chips = [...facts.map((t) => ({ t, solid: true })), ...(p.facilities ?? []).filter(Boolean).map((t) => ({ t, solid: false }))]
  let x = M, row = 0
  const placed: { t: string; solid: boolean; x: number; row: number }[] = []
  for (const ch of chips) {
    const w = textWidth(ch.t, 8.5) + 18
    if (x + w > M + CW) { x = M; row++ }
    if (row > 2) break
    placed.push({ ...ch, x, row }); x += w + 6
  }
  const endOf = (c: { t: string; x: number }) => c.x + textWidth(c.t, 8.5) + 18
  // when some are left out, keep room on the last row for "+N more"
  while (placed.length > 1 && placed.length < chips.length && endOf(placed[placed.length - 1]) + 6 + textWidth(`+${chips.length - placed.length} more`, 8.5) > M + CW) placed.pop()
  placed.forEach((ch) => {
    const w = textWidth(ch.t, 8.5) + 18, cy = y + ch.row * 24
    pg.rect(ch.x, cy, w, 18, ch.solid ? { fill: '#eaedff', r: 9 } : { fill: '#ffffff', stroke: RULE, line: 0.8, r: 9 })
    pg.text(ch.t, ch.x + 9, cy + 12.2, { size: 8.5, color: INK })
  })
  const last = placed[placed.length - 1]
  if (placed.length < chips.length) pg.text(`+${chips.length - placed.length} more`, endOf(last) + 6, y + last.row * 24 + 12.2, { size: 8.5, color: MUTED })
  y += (last.row + 1) * 24 + 8

  // ── four numbers worth a glance
  const tw = (CW - 30) / 4, left = ratio == null ? undefined : c.remaining
  const tiles: [string, string, string, string?][] = [
    ['A month, each', rm0(c.perTenant), ratio == null ? 'No allowance set' : `${Math.round(ratio * 100)}% of allowance`, ratio == null ? undefined : tone(ratio)],
    ['Move-in, each', rm0(c.moveInPerTenant), c.moveInPerTenant > 0 ? 'deposits and advance' : 'none listed'],
    ['Whole stay, each', rm0(c.total), `${c.months.toFixed(1)} months`],
    ['Left of allowance', left == null ? '—' : rm0(left), left == null ? 'set one under Costs' : 'each, a month', left != null && left < 0 ? RED : undefined],
  ]
  tiles.forEach(([label, value, sub, color], i) => {
    const tx = M + i * (tw + 10)
    let size = 21; while (size > 11 && textWidth(value, size, true) > tw - 22) size--
    pg.rect(tx, y, tw, 66, { fill: TINT, r: 10 })
    pg.text(label, tx + 11, y + 19, { size: 8, color: MUTED }); pg.text(value, tx + 11, y + 44, { size, bold: true }); pg.text(sub, tx + 11, y + 58, { size: 7.5, color: color ?? MUTED, bold: !!color })
  })
  y += 66 + 18

  // ── where the money goes: a ring of the monthly cost, what each part is, the allowance, and the move-in payment
  need(28 + 120 + 8 + 40 + 56); heading('Where the money goes')
  const parts: [string, number, string, boolean][] = [['Rent', c.rentEach, BRAND, true], ['Utilities', c.utilitiesEach, TEAL, !p.utilitiesIncluded], ['Internet', c.internetEach, GOLD, !p.internetIncluded]]
  const cx = M + 60, cy = y + 58, drawn = parts.filter(([, v]) => v > 0)
  if (c.perTenant <= 0) pg.arc(cx, cy, 44, 0, 360, 16, RULE)
  else { let a = 0; for (const [, v, color] of drawn) { const sweep = (v / c.perTenant) * 360, gap = drawn.length > 1 ? 3 : 0; pg.arc(cx, cy, 44, a + gap / 2, a + sweep - gap / 2, 16, color); a += sweep } }
  let ringSize = 15; while (ringSize > 9 && textWidth(rm0(c.perTenant), ringSize, true) > 64) ringSize-- // a big amount must stay inside the ring
  pg.text(rm0(c.perTenant), cx, cy + 3, { size: ringSize, bold: true, align: 'center' }); pg.text('a month, each', cx, cy + 15, { size: 7.5, color: MUTED, align: 'center' })
  const lx = M + 140
  pg.text('Each', lx + 270, y + 10, { size: 7.5, color: MUTED, align: 'right' }); pg.text(`All ${n}`, lx + 383, y + 10, { size: 7.5, color: MUTED, align: 'right' })
  parts.forEach(([label, each, color, counted], i) => {
    const by = y + 31 + i * 21
    pg.rect(lx, by - 8, 9, 9, counted ? { fill: color, r: 2.5 } : { stroke: FAINT, line: 0.8, r: 2.5 })
    pg.text(label, lx + 16, by, { size: 10 })
    pg.text(counted ? rm0(each) : 'included', lx + 270, by, { size: 10, bold: counted, color: counted ? INK : MUTED, align: 'right' }); pg.text(counted ? rm0(each * n) : 'included', lx + 383, by, { size: 9.5, color: MUTED, align: 'right' })
  })
  pg.line(lx, y + 80, lx + 383, y + 80, RULE, 0.8)
  pg.text('A month', lx + 16, y + 96, { size: 10, bold: true }); pg.text(rm0(c.perTenant), lx + 270, y + 96, { size: 10, bold: true, align: 'right' }); pg.text(rm0(c.household), lx + 383, y + 96, { size: 9.5, bold: true, color: MUTED, align: 'right' })
  pg.text(room ? 'A private room is priced per person and is not divided.' : n > 1 ? `Split equally between ${n} people.` : 'For one person.', lx, y + 112, { size: 8, color: MUTED })
  y += 128
  if (ratio != null) {
    pg.text(`Allowance ${rm0(s.allowance)} a month, each`, M, y + 8, { size: 9, bold: true })
    pg.text(c.remaining >= 0 ? `${Math.round(ratio * 100)}% used, ${rm0(c.remaining)} left` : `${rm0(-c.remaining)} over`, M + CW, y + 8, { size: 9, bold: true, color: tone(ratio), align: 'right' })
    pg.rect(M, y + 14, CW, 9, { fill: RULE, r: 4.5 }); pg.rect(M, y + 14, Math.max(9, CW * Math.min(1, ratio)), 9, { fill: tone(ratio), r: 4.5 })
    y += 40
  }
  const deposits: [string, number, string][] = [['Security deposit', p.depositSecurity, BRAND], ['Advance rental', p.depositAdvance, '#7a82e0'], ['Utility deposit', p.depositUtility, TEAL], ['Other charges', p.otherCharges, GOLD]]
  const dep = deposits.filter(([, v]) => v > 0).map(([l, v, col]) => ({ l, each: shareOf(p, n, v), col }))
  pg.text('Move-in, each', M, y + 8, { size: 9, bold: true }); pg.text(rm0(c.moveInPerTenant), M + CW, y + 8, { size: 9, bold: true, align: 'right' })
  if (!dep.length) { pg.text('No deposits or advance listed.', M, y + 24, { size: 8.5, color: MUTED }); y += 46 }
  else {
    let bx = M; const sum = dep.reduce((a, d) => a + d.each, 0)
    dep.forEach((d, i) => { const w = (d.each / sum) * CW; pg.rect(bx, y + 14, Math.max(0, w - (i < dep.length - 1 ? 2 : 0)), 12, { fill: d.col, r: 2 }); bx += w })
    let ly = y + 40, lxx = M
    dep.forEach((d) => {
      const label = `${d.l} ${rm0(d.each)}`, w = textWidth(label, 8.5) + 22
      if (lxx + w > M + CW) { lxx = M; ly += 13 }
      pg.rect(lxx, ly - 7.5, 8, 8, { fill: d.col, r: 2 }); pg.text(label, lxx + 12, ly, { size: 8.5 }); lxx += w + 6
    })
    y = ly + 20
  }

  // ── getting to work: by car and by train to each workplace, and the nearest stations
  const near = has ? nearestStations(p as never, st.stations, 3) : []
  // a rush-hour time belongs to the pin position it was asked for (sig), so a moved pin is not given its old time
  const trips = has ? wps.map((w) => { const d = st.commutes[ckey(p.id, w.id, 'driving')]; return { w, d, r: d && getRush(ckey(p.id, w.id, 'driving'), d.sig) } }) : []
  const timed = trips.filter((t) => t.d), rushOn = timed.some((t) => t.r), rushed = timed.find((t) => t.r)?.r
  const longest = timed.reduce<(typeof timed)[number] | undefined>((a, b) => (!a || typicalMin(b.d!, b.r) > typicalMin(a.d!, a.r) ? b : a), undefined)
  const ROW = 49, cc = M + 160, tc = M + 340, BAR = 92
  need(28 + (has && wps.length ? 16 + ROW : 24)) // the heading, the column labels and the first row stay together
  heading('Getting to work')
  const labels = () => { pg.text('Workplace', M, y + 8, { size: 8, color: MUTED }); pg.text('By car', cc, y + 8, { size: 8, color: MUTED }); pg.text('By train', tc, y + 8, { size: 8, color: MUTED }); y += 16 }
  if (!has) { pg.text('Place the pin on the map to see travel times.', M, y + 8, { size: 9, color: MUTED }); y += 24 }
  else if (!wps.length) { pg.text('No workplaces added yet.', M, y + 8, { size: 9, color: MUTED }); y += 24 }
  else {
    labels()
    for (const { w, d: drive, r: rush } of trips) {
      if (need(ROW)) { heading('Getting to work, continued'); labels() }
      const walk = st.commutes[ckey(p.id, w.id, 'walking')]
      const o = trainRoute(p as never, w as never, st.stations), tt = o ? timedTrip(o.a.id, o.b.id, { changeMin: s.changeMin }) : null
      const who = st.tenants.filter((t) => t.workplaceId === w.id && s.pool.includes(t.status)).map((t) => t.name).join(', ')
      pg.rect(M, y + 5, 7, 7, { fill: hex(w.color), r: 2 }); pg.text(fitText(w.name, 9.5, true, 138), M + 12, y + 12, { size: 9.5, bold: true })
      if (who) pg.text(fitText(who, 7.5, false, 138), M + 12, y + 23, { size: 7.5, color: MUTED })
      if (drive) {
        const m = typicalMin(drive, rush) // typical rush hour when TomTom has answered, else the empty-road time
        bar(cc, y + 5, BAR, m / Math.max(60, m), driveTone(m))
        pg.text(min(m), cc + BAR + 8, y + 12, { size: 9.5, bold: true }); if (drive.distKm) pg.text(`${drive.distKm.toFixed(1)} km`, cc + BAR + 8 + textWidth(min(m), 9.5, true) + 5, y + 12, { size: 8, color: MUTED })
      } else pg.text('not calculated yet', cc, y + 12, { size: 8.5, color: MUTED })
      const subs = [rush ? `Empty road ${Math.round(rush.free)} min · home ${Math.round(rush.home)} min` : rushOn && drive && 'Empty road only (no rush-hour time yet)', walk && walk.minutes <= 40 && `Walk ${min(walk.minutes)}${walk.distKm ? ` · ${walk.distKm.toFixed(1)} km` : ''}`].filter(Boolean) as string[]
      subs.forEach((t, i) => pg.text(fitText(t, 7.5, false, 172), cc, y + 25 + i * 10.5, { size: 7.5, color: MUTED }))
      if (o && tt) {
        const scale = Math.max(60, tt.total) / BAR, segs: [number, string][] = tt.legs.flatMap((l, i) => [[l.wait, WAIT], [l.ride, hex(l.color)], ...(i < tt.legs.length - 1 && tt.changes ? [[tt.change / tt.changes, CHANGE]] : [])] as [number, string][])
        pg.rect(tc, y + 5, BAR, 7, { fill: RULE, r: 2 })
        let sx = tc; for (const [m, col] of segs) { if (m > 0) { pg.rect(sx, y + 5, Math.max(1, m / scale), 7, { fill: col }); sx += m / scale } }
        pg.text(min(tt.total), tc + BAR + 8, y + 12, { size: 9.5, bold: true }); pg.text(`up to ${Math.round(tt.totalMax)}`, tc + BAR + 8 + textWidth(min(tt.total), 9.5, true) + 5, y + 12, { size: 8, color: MUTED })
        let lx2 = tc
        for (const l of tt.legs) {
          const label = fitText(l.line, 7.5, false, Math.max(20, tc + 183 - lx2 - 10)); if (lx2 + 10 + textWidth(label, 7.5) > tc + 184) break
          pg.rect(lx2, y + 19.5, 5.5, 5.5, { fill: hex(l.color), r: 1.5 }); pg.text(label, lx2 + 8, y + 25, { size: 7.5, color: MUTED }); lx2 += 8 + textWidth(label, 7.5) + 8
        }
        pg.text(fitText(`${metres(o.dA)} walk to ${o.a.name}`, 7, false, 183), tc, y + 35.5, { size: 7, color: MUTED })
        pg.text(fitText(`${metres(o.dB)} walk from ${o.b.name}`, 7, false, 183), tc, y + 43.5, { size: 7, color: MUTED })
      } else pg.text(o === null ? 'no train route within 2 changes' : o ? 'no timetable for these lines' : 'no station data', tc, y + 12, { size: 8.5, color: MUTED })
      pg.line(M, y + 47, M + CW, y + 47, RULE, 0.6); y += ROW
    }
    if (longest) {
      const m = typicalMin(longest.d!, longest.r)
      need(26); pg.rect(M, y, CW, 22, { fill: TINT, r: 8 }); pg.rect(M + 11, y + 7, 8, 8, { fill: driveTone(m), r: 4 })
      pg.text('Longest drive', M + 26, y + 14.5, { size: 9, bold: true }); pg.text(fitText(`${min(m)} to ${longest.w.name}`, 9, true, 190), M + 26 + textWidth('Longest drive', 9, true) + 10, y + 14.5, { size: 9, bold: true })
      pg.text(longest.r ? `typical rush hour, arriving by ${rushed!.arrive} (TomTom)` : 'empty road, no rush-hour time yet', M + CW - 11, y + 14.5, { size: 8, color: MUTED, align: 'right' })
      y += 28
    }
    need(40); y += 2; note(`Bars run from 0 to 60 minutes. ${rushOn ? `Car times are typical weekday traffic arriving by ${rushed!.arrive} and driving home at ${rushed!.leave}, a TomTom prediction from past traffic (not live), with the empty-road time under each.` : 'Car times assume empty roads, so rush hour is slower.'} Train times come from the published weekday timetable and include waits (grey) and ${s.changeMin} min per change; "up to" is the time if you just miss a train.`)
    y += 6
  }
  if (near.length) {
    need(14 + 40 + 14)
    pg.text('Nearest stations, in a straight line', M, y + 8, { size: 9, bold: true }); y += 14
    const cw = (CW - 16) / 3
    near.forEach(({ s: stn, d }, i) => {
      const sx = M + i * (cw + 8), tag = TAG[stn.kind], tgw = textWidth(tag, 7, true) + 10
      pg.rect(sx, y, cw, 40, { fill: TINT, r: 8 })
      pg.rect(sx + 9, y + 8, tgw, 12, { fill: KINDS[stn.kind], r: 3 }); pg.text(tag, sx + 14, y + 16.6, { size: 7, bold: true, color: '#ffffff' })
      pg.text(metres(d), sx + cw - 9, y + 17, { size: 8.5, color: MUTED, align: 'right' }); pg.text(fitText(stn.name, 9, true, cw - 18), sx + 9, y + 33, { size: 9, bold: true })
    })
    y += 40 + 14
  }

  // ── around here: how many places of each kind are within 500 m, and the nearest by name
  const a = snap && has ? around(snap, p.lat!, p.lng!) : null
  if (a) {
    need(28 + CATS.length * 25 + 30)
    heading('Around here')
    const top = Math.max(8, ...CATS.map(([k]) => a[k].count)), bx = M + 128, BW = 120
    for (const [k, label] of CATS) {
      const x2 = a[k], list = x2.list.slice(0, 2)
      pg.text(label, M, y + 11, { size: 9.5 }); bar(bx, y + 4.5, BW, x2.count / top, BRAND)
      pg.text(x2.count ? String(x2.count) : 'None', bx + BW + 9, y + 11, { size: 9.5, bold: true }); pg.text('within 500 m', bx + BW + 9 + textWidth(x2.count ? String(x2.count) : 'None', 9.5, true) + 4, y + 11, { size: 8, color: MUTED })
      const names = list.length ? list.map((x3) => `${x3.name} ${metres(x3.m)}`).join(' · ') : x2.nearest != null ? `Nearest ${metres(x2.nearest)}` : 'None mapped nearby'
      pg.text(fitText(names, 8, false, 175), M + CW, y + 11, { size: 8, color: MUTED, align: 'right' })
      pg.line(M, y + 20, M + CW, y + 20, RULE, 0.6); y += 25
    }
    y += 4; note(`Straight-line distances, not walking. Only places mapped in OpenStreetMap appear (© OpenStreetMap contributors, ODbL; snapshot from ${snap!.fetched}), so a short list can mean unmapped.`)
    y += 6
  }

  // ── the small print
  need(60)
  note(`Made ${now.toISOString().slice(0, 10)} from Serumah. Travel times are estimates: car times ${rushOn ? 'are TomTom predictions of typical traffic' : 'assume empty roads'}, and train times come from the published weekday timetable (Prasarana, via data.gov.my, CC BY 4.0), not live. Costs are split equally between ${n} ${n === 1 ? 'person' : 'people'}.`)

  doc.pages.forEach((pp, i) => {
    pp.line(M, PAGE.h - 34, M + CW, PAGE.h - 34, RULE, 0.6)
    pp.text(fitText(`Serumah · ${name}`, 7.5, false, CW - 80), M, PAGE.h - 22, { size: 7.5, color: FAINT }); pp.text(`Page ${i + 1} of ${doc.pages.length}`, M + CW, PAGE.h - 22, { size: 7.5, color: FAINT, align: 'right' })
  })
  return doc.bytes()
}

/** A safe file name for a listing's report. */
export const reportName = (name: string) => `serumah-${(name || 'listing').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'listing'}.pdf`

/** Builds the report and saves it as a PDF the person can open, send or print. */
export async function downloadReport(p: Property, st: AppState) {
  const snap = (await import('../data/neighbourhood.json')).default as Snapshot
  const url = URL.createObjectURL(new Blob([buildReport(p, st, snap) as BlobPart], { type: 'application/pdf' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: reportName(p.name) })
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
