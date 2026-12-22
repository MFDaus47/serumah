// A short report on one listing, for the group, as a PDF: cost, getting to each workplace, the nearest stations and what is nearby.
// It is drawn with plain shapes and text (see pdf.ts), so it opens anywhere, can be selected and searched, and has no script or outside files.
// Only numbers the app already has are used. The rush-hour car times (TomTom) are read from the app's memory, so they appear only when they
// have arrived this visit. This file is the one place they are written out, and it says where they came from.
import { around, CATS, type Snapshot } from './neighbourhood'
import { ckey, costOf, depositsOf, driveTone, headcount, metres, rm0, shareOf } from './calc'
import { linksOf, siteName } from './links'
import { creditParts, photosOf } from './streetphotos'
import { KINDS, TAG } from './geo'
import { typicalMin } from './rush'
import { hex } from './journey'
import { BRAND, CW, drawKey, drawMap, FAINT, INK, LIMIT, M, MUTED, RULE, TINT, timeline } from './reportdraw'
import { mapTrips, nearOf, tripsOf } from './reporttrips'
import { mapArt, type MapArt } from './reportmap'
import { Doc, fitText, jpegOf, PAGE, textWidth, wrapText } from './pdf'
import type { AppState, Property } from '../types'

const GREEN = '#22a06b', AMBER = '#e5a10f', RED = '#e5484d', TEAL = '#2bb3a3', GOLD = '#f2a516'
const min = (n: number) => `${Math.round(n)} min`
const tone = (ratio: number) => (ratio <= 0.7 ? GREEN : ratio <= 1 ? AMBER : RED)

/**
 * The report as the bytes of a PDF. `snap` is the nearby-places snapshot (leave out to skip that part). `art` is the street map
 * (see reportmap.ts); without it, or when its picture cannot be used, the map is drawn schematically.
 */
export function buildReport(p: Property, st: AppState, snap?: Snapshot, now = new Date(), art?: MapArt): Uint8Array {
  const n = headcount(st.tenants, st.settings), c = costOf(p, st.settings, n), s = st.settings
  const has = p.lat != null && p.lng != null, room = p.arrangement === 'room'
  const trips = tripsOf(p, st), jpegArt = art && jpegOf(art.jpeg), real = art && jpegArt ? { jpeg: jpegArt, view: art.view, roads: art.roads } : undefined
  const links = linksOf(p), photo = photosOf(p).map((v) => jpegOf(v)).find(Boolean)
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
    return { t, sub, tw, h: Math.max(116, 62 + (t.length - 1) * 26 + 19 + sub.length * 13 + (links.length ? 38 : 20)) }
  })()
  pg.rect(0, 0, PAGE.w, head.h, { fill: BRAND })
  if (photo) pg.image(photo, PAGE.w - 190, 0, 190, head.h)
  if (photo && p.streetCredit && !p.photos.some((v) => jpegOf(v))) { // the automatic street photo: its licence asks for the credit
    const { text, href } = creditParts(p.streetCredit)
    pg.rect(PAGE.w - 190, head.h - 12, 190, 12, { fill: '#14204a' }); pg.text(fitText(text, 6.5, false, 182), PAGE.w - 186, head.h - 3.7, { size: 6.5, color: '#ffffff' })
    if (href) pg.link(PAGE.w - 190, head.h - 12, 190, 12, href)
  }
  pg.text('Serumah', M, 34, { size: 10, bold: true, color: '#ffffff' }); pg.text('Listing report', M + textWidth('Serumah', 10, true) + 7, 34, { size: 10, color: '#c9ceff' })
  head.t.forEach((l, i) => pg.text(l, M, 62 + i * 26, { size: 22, bold: true, color: '#ffffff' }))
  let hy = 62 + (head.t.length - 1) * 26 + 19
  head.sub.forEach((l) => { pg.text(l, M, hy, { size: 10, color: '#dfe2ff' }); hy += 13 })
  let linkX = M
  for (const l of links) {
    const label = links.length > 1 ? siteName(l) : 'View the original listing', w = textWidth(label, 9, true)
    if (linkX + w > M + head.tw) break // one row only
    pg.text(label, linkX, hy + 9, { size: 9, bold: true, color: '#ffffff' }); pg.line(linkX, hy + 11.5, linkX + w, hy + 11.5, '#ffffff', 0.7); pg.link(linkX, hy - 2, w, 16, l); linkX += w + 14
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
    ['Move-in, each', rm0(c.moveInPerTenant), c.moveInEstimated ? 'estimated deposits' : c.moveInPerTenant > 0 ? 'deposits and advance' : 'none listed'],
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
  const dep = depositsOf(p).map((d, i) => ({ l: d.label + (d.estimated ? ' (estimate)' : ''), each: shareOf(p, n, d.amount), col: [BRAND, '#7a82e0', TEAL, GOLD][i] })).filter((d) => d.each > 0)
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

  // ── getting to work: a schematic map, a card for each workplace (the drive, then the train journey step by step), and the nearest stations
  const near = nearOf(p, st), maps = mapTrips(trips), roadsOn = !!real?.roads.some((r) => r?.length)
  const keyH = trips.length ? drawKey(undefined, 0, 0, CW, maps, { roads: roadsOn }) + 6 : 0
  const timed = trips.filter((t) => t.d), rushOn = timed.some((t) => t.r), rushed = timed.find((t) => t.r)?.r
  const longest = timed.reduce<(typeof timed)[number] | undefined>((a, b) => (!a || typicalMin(b.d!, b.r) > typicalMin(a.d!, a.r) ? b : a), undefined)
  const mapH = real ? real.view.size[1] * real.view.ppp : 150
  need(28 + (trips.length ? mapH + keyH : 24)) // the heading, the map and its key stay together
  heading('Getting to work')
  if (!has) { pg.text('Place the pin on the map to see travel times.', M, y + 8, { size: 9, color: MUTED }); y += 24 }
  else if (!trips.length) { pg.text('No workplaces added yet.', M, y + 8, { size: 9, color: MUTED }); y += 24 }
  else {
    const mh = real ? mapH : Math.min(210, LIMIT - y - 8 - keyH - 12)
    drawMap(pg, { x: M, y, w: CW, h: mh }, [p.lat!, p.lng!], maps, near.map((n) => n.s), real)
    y += mh + 4; y += drawKey(pg, M, y, CW, maps, { roads: roadsOn }) + 6
    const badges = near.length ? ' Badges mark the nearest stations, by straight-line distance.' : ''
    note(real ? `Street map © OpenStreetMap contributors.${roadsOn ? ' Coloured roads are the car route to each workplace (empty roads, from the public OSRM server).' : ''}${badges}` : `Schematic map: real positions and scale, with no streets or routes.${badges}`)
    y += 10

    const P = 9, cols = Math.min(3, trips.length), W = Math.min(260, (CW - 10 * (cols - 1)) / cols)
    const card = (t: (typeof trips)[number]) => {
      const IW = W - 2 * P, walk = st.commutes[ckey(p.id, t.w.id, 'walking')]
      const who = st.tenants.filter((x) => x.workplaceId === t.w.id && s.pool.includes(x.status)).map((x) => x.name).join(', ')
      const subs = [t.r ? `Empty road ${Math.round(t.r.free)} min · home ${Math.round(t.r.home)} min` : rushOn && t.d && 'Empty road only (no rush-hour time yet)', walk && walk.minutes <= 40 && `Walk ${min(walk.minutes)}${walk.distKm ? ` · ${walk.distKm.toFixed(1)} km` : ''}`].filter(Boolean) as string[]
      const head = who ? 36 : 26, top = head + (t.d ? 34 + subs.length * 9.5 : 22), h = top + 22 + (t.steps.length ? timeline(undefined, t.steps, 0, 0, IW) : 0) + P - 2
      return {
        h,
        draw: (x: number, y0: number, rowH: number) => {
          pg.rect(x, y0, W, rowH, { fill: TINT, r: 10 })
          pg.rect(x + P, y0 + 10, 7, 7, { fill: hex(t.w.color), r: 2 }); pg.text(fitText(t.w.name, 9, true, IW - 12), x + P + 12, y0 + 17.5, { size: 9, bold: true })
          if (who) pg.text(fitText(who, 7, false, IW - 12), x + P + 12, y0 + 27, { size: 7, color: MUTED })
          const cy = y0 + head, ty = y0 + top
          if (t.d) {
            const m = typicalMin(t.d, t.r) // typical rush hour when TomTom has answered, else the empty-road time
            pg.text(min(m), x + P, cy + 11, { size: 11, bold: true }); if (t.d.distKm) pg.text(`${t.d.distKm.toFixed(1)} km`, x + P + textWidth(min(m), 11, true) + 5, cy + 11, { size: 7.5, color: MUTED })
            pg.text('By car', x + W - P, cy + 11, { size: 7, color: FAINT, align: 'right' })
            bar(x + P, cy + 16, IW, m / Math.max(60, m), driveTone(m))
            subs.forEach((tx, i) => pg.text(fitText(tx, 7, false, IW), x + P, cy + 33 + i * 9.5, { size: 7, color: MUTED }))
          } else pg.text('Drive time not calculated yet', x + P, cy + 12, { size: 8, color: MUTED })
          pg.line(x + P, ty - 3, x + W - P, ty - 3, '#dde2f2', 0.6)
          if (t.tt) {
            const tm = min(t.tt.total)
            pg.text(tm, x + P, ty + 14, { size: 11, bold: true }); pg.text(`up to ${Math.round(t.tt.totalMax)}`, x + P + textWidth(tm, 11, true) + 5, ty + 14, { size: 7.5, color: MUTED })
            pg.text('By train', x + W - P, ty + 14, { size: 7, color: FAINT, align: 'right' })
          } else {
            pg.text('By train', x + P, ty + 13, { size: 9, bold: true })
            pg.text(fitText(t.o ? 'route only, no timetable' : t.o === null ? 'no route within 2 changes' : 'no station data', 7, false, IW - 46), x + P + 46, ty + 13, { size: 7, color: MUTED })
          }
          if (t.steps.length) timeline(pg, t.steps, x + P, ty + 22, IW)
        },
      }
    }
    for (let i = 0; i < trips.length; i += 3) {
      const row = trips.slice(i, i + 3).map(card), rowH = Math.max(...row.map((c) => c.h))
      if (need(rowH + 8)) heading('Getting to work, continued')
      row.forEach((c, k) => c.draw(M + k * (W + 10), y, rowH)); y += rowH + 10
    }
    if (longest) {
      const m = typicalMin(longest.d!, longest.r)
      need(26); pg.rect(M, y, CW, 22, { fill: TINT, r: 8 }); pg.rect(M + 11, y + 7, 8, 8, { fill: driveTone(m), r: 4 })
      pg.text('Longest drive', M + 26, y + 14.5, { size: 9, bold: true }); pg.text(fitText(`${min(m)} to ${longest.w.name}`, 9, true, 190), M + 26 + textWidth('Longest drive', 9, true) + 10, y + 14.5, { size: 9, bold: true })
      pg.text(longest.r ? `typical rush hour, arriving by ${rushed!.arrive} (TomTom)` : 'empty road, no rush-hour time yet', M + CW - 11, y + 14.5, { size: 8, color: MUTED, align: 'right' })
      y += 28
    }
    need(40); y += 2; note(`Car bars run from 0 to 60 minutes. ${rushOn ? `Car times are typical weekday traffic arriving by ${rushed!.arrive} and driving home at ${rushed!.leave}, a TomTom prediction from past traffic (not live), with the empty-road time under each.` : 'Car times assume empty roads, so rush hour is slower.'} Train times come from the published weekday timetable, with waits and ${s.changeMin} min per change included; "up to" is the time if you just miss a train. Walks to and from stations are straight-line distances.`)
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
    // the three nearest named places of each kind, one to a line in the right-hand column; a long name goes on to a second line and is never cut
    const COL = 175, rows = CATS.map(([k, label]) => {
      const x2 = a[k], lines = x2.list.slice(0, 3).flatMap((x3) => { const d = metres(x3.m), ls = wrapText(x3.name, 8, false, COL - textWidth(` ${d}`, 8)); ls[ls.length - 1] += ` ${d}`; return ls })
      if (!lines.length) lines.push(x2.nearest != null ? `Nearest ${metres(x2.nearest)}` : 'None mapped nearby')
      return { k, label, lines, h: Math.max(25, 14 + lines.length * 9.5) }
    })
    need(28 + rows.reduce((n, r) => n + r.h, 0) + 30)
    heading('Around here')
    const top = Math.max(8, ...CATS.map(([k]) => a[k].count)), bx = M + 128, BW = 120
    for (const { k, label, lines, h } of rows) {
      const x2 = a[k]
      pg.text(label, M, y + 11, { size: 9.5 }); bar(bx, y + 4.5, BW, x2.count / top, BRAND)
      pg.text(x2.count ? String(x2.count) : 'None', bx + BW + 9, y + 11, { size: 9.5, bold: true }); pg.text('within 500 m', bx + BW + 9 + textWidth(x2.count ? String(x2.count) : 'None', 9.5, true) + 4, y + 11, { size: 8, color: MUTED })
      lines.forEach((ln, n) => pg.text(ln, M + CW, y + 11 + n * 9.5, { size: 8, color: MUTED, align: 'right' }))
      pg.line(M, y + h - 5, M + CW, y + h - 5, RULE, 0.6); y += h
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

/** Builds the report and saves it as a PDF the person can open, send or print. `local` is true when the app runs without a server (map tiles then come straight from OpenStreetMap). */
export async function downloadReport(p: Property, st: AppState, local = false) {
  const snap = (await import('../data/neighbourhood.json')).default as Snapshot
  const art = await mapArt(p, st, local).catch(() => undefined) // no street map is fine: the report then draws its schematic one
  const url = URL.createObjectURL(new Blob([buildReport(p, st, snap, new Date(), art) as BlobPart], { type: 'application/pdf' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: reportName(p.name) })
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
