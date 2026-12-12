// A one-page report on one listing, for the group: cost, getting to each workplace, the location, and what is nearby.
// It is a single self-contained web page (no script, no outside files) so it can be saved, emailed or printed to PDF.
// Only numbers the app already has are used. Rush-hour drive times are not included: they are fetched live and never stored.
import { around, CATS, type Snapshot } from './neighbourhood'
import { ckey, costOf, headcount, liveWorkplaces, metres, nearestStations, rm0, safeUrl, trainRoute } from './calc'
import { timedTrip } from './timetable'
import type { AppState } from '../types'
import type { Property } from '../types'

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])
const min = (n: number) => `${Math.round(n)} min`
const dataPhoto = (v: string) => /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : ''

const CSS = `*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#14204a;background:#f3f5ff}
main{max-width:760px;margin:0 auto;padding:24px 18px 40px}h1{font-size:1.6rem;line-height:1.2;margin:0}.sub{color:#14204acc;margin:2px 0 14px}
h2{font-size:1rem;margin:0 0 8px;color:#4148bc}section{background:#fff;border-radius:16px;padding:14px 16px;margin:0 0 12px;break-inside:avoid}
table{border-collapse:collapse;width:100%}td,th{padding:3px 0;vertical-align:top;text-align:left}td:last-child,th:last-child{text-align:right}th{font-weight:600}
.k{color:#14204a99}.big{font-size:1.5rem;font-weight:700}.small{font-size:.8rem;color:#14204a99}.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}
.wp{border-top:1px solid #14204a1a;padding:8px 0}.wp:first-of-type{border-top:0}ul{margin:2px 0 8px;padding:0;list-style:none}li{display:flex;justify-content:space-between;gap:12px}li span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.photo{width:100%;max-height:260px;object-fit:cover;border-radius:12px;margin:0 0 12px}a{color:#4148bc}
@media(max-width:560px){.cols{grid-template-columns:1fr}}@media print{body{background:#fff}main{padding:0}section{border:1px solid #14204a22}}`

/** The report as a complete HTML document. `snap` is the nearby-places snapshot (leave out to skip that part). */
export function buildReport(p: Property, st: AppState, snap?: Snapshot, now = new Date()): string {
  const n = headcount(st.tenants, st.settings), c = costOf(p, st.settings, n)
  const has = p.lat != null && p.lng != null
  const wps = liveWorkplaces(st.workplaces, st.tenants, st.settings).filter((w) => w.lat != null && w.lng != null)
  const link = safeUrl(p.url), photo = (p.photos ?? []).map(dataPhoto).find(Boolean)
  const row = (k: string, v: string) => `<tr><td class="k">${esc(k)}</td><td>${v}</td></tr>`

  const work = !has ? '<p class="small">Place the pin on the map to see travel times.</p>' : wps.map((w) => {
    const drive = st.commutes[ckey(p.id, w.id, 'driving')], walk = st.commutes[ckey(p.id, w.id, 'walking')]
    const o = trainRoute(p as never, w as never, st.stations), tt = o ? timedTrip(o.a.id, o.b.id, { changeMin: st.settings.changeMin }) : null
    const who = st.tenants.filter((t) => t.workplaceId === w.id && st.settings.pool.includes(t.status)).map((t) => t.name).join(', ')
    let train = '<span class="small">no station data</span>'
    if (o === null) train = '<span class="small">no train route within 2 changes of the nearest stations</span>'
    else if (o) {
      const steps = (tt?.legs ?? o.legs.map((l) => ({ line: l.line, from: l.from.name, to: l.to.name, stops: 0, ride: 0 }))).map((l) => `${esc(l.line)}: ${esc(l.from)} to ${esc(l.to)}${l.stops ? `, ${l.stops} ${l.stops === 1 ? 'stop' : 'stops'}` : ''}`).join('; then ')
      train = `${tt ? `<b>${min(tt.total)}</b> on trains <span class="small">(up to ${min(tt.totalMax)} if you just miss one; includes waits and ${st.settings.changeMin} min per change)</span>` : '<span class="small">no timetable for these lines</span>'}<br><span class="small">${steps}. Walk ${metres(o.dA)} to ${esc(o.a.name)} and ${metres(o.dB)} from ${esc(o.b.name)}, straight-line.</span>`
    }
    return `<div class="wp"><b>${esc(w.name)}</b>${who ? ` <span class="small">· ${esc(who)}</span>` : ''}<table>
      ${row('Drive', drive ? `<b>${min(drive.minutes)}</b>${drive.distKm ? ` · ${drive.distKm.toFixed(1)} km` : ''} <span class="small">empty roads, so rush hour is slower</span>` : '<span class="small">not calculated yet</span>')}
      ${walk && walk.minutes <= 40 ? row('Walk', `<b>${min(walk.minutes)}</b>${walk.distKm ? ` · ${walk.distKm.toFixed(1)} km` : ''}`) : ''}
      ${row('Train', train)}</table></div>`
  }).join('') || '<p class="small">No workplaces added yet.</p>'

  const near = has ? nearestStations(p as never, st.stations, 3) : []
  const a = snap && has ? around(snap, p.lat!, p.lng!) : null

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.name)} · Serumah report</title><style>${CSS}</style></head><body><main>
<h1>${esc(p.name || 'Listing')}</h1><p class="sub">${esc([p.address, p.area].filter(Boolean).join(' · '))}${link ? ` · <a href="${esc(link)}">Original listing</a>` : ''}</p>
${photo ? `<img class="photo" src="${photo}" alt="">` : ''}
<section><h2>Cost</h2><div class="cols"><div><div class="big">${rm0(c.perTenant)}</div><div class="small">a month each, split ${p.arrangement === 'room' ? 'not at all (a room)' : `${c.count} ways`}</div></div>
<table>${row('Rent', rm0(p.rent) + ' / month')}${row('Utilities', p.utilitiesIncluded ? 'included' : rm0(c.utilities) + ' / month')}${row('Internet', p.internetIncluded ? 'included' : rm0(c.internet) + ' / month')}${row('Up front, each', rm0(c.moveInPerTenant))}${row(`Whole stay (${c.months.toFixed(1)} months), each`, rm0(c.total))}${row('Left of allowance, each', `${rm0(c.remaining)} / month`)}</table></div></section>
<section><h2>Getting to work</h2>${work}</section>
<section><h2>The place</h2><table>${row('Type', esc([p.type, p.arrangement === 'room' ? 'room' : 'whole unit'].filter(Boolean).join(', ')))}${row('Bedrooms / bathrooms', `${esc(p.bedrooms)} / ${esc(p.bathrooms)}`)}${p.furnishing ? row('Furnishing', esc(p.furnishing)) : ''}${p.available ? row('Available from', esc(p.available)) : ''}${row('Minimum tenancy', `${esc(p.minTenancy)} months`)}${(p.facilities ?? []).length ? row('Facilities', esc(p.facilities.join(', '))) : ''}</table>
${near.length ? `<p class="small" style="margin-top:8px">Nearest stations, straight-line: ${near.map(({ s, d }) => `${esc(s.name)} (${esc(s.kind)}) ${metres(d)}`).join('; ')}</p>` : ''}</section>
${a ? `<section><h2>Around here</h2><div class="cols">${CATS.map(([k, label]) => `<div><b>${label}</b> <span class="small">${a[k].count} within 500 m</span>${a[k].list.length ? `<ul>${a[k].list.map((x) => `<li><span>${esc(x.name)}</span><span class="small">${metres(x.m)}</span></li>`).join('')}</ul>` : '<ul><li class="small">None mapped nearby</li></ul>'}</div>`).join('')}</div>
<p class="small">Straight-line distances, not walking. Only places mapped in OpenStreetMap appear (© OpenStreetMap contributors, ODbL; snapshot from ${esc(snap!.fetched)}), so a short list can mean unmapped.</p></section>` : ''}
<p class="small">Report made ${esc(now.toISOString().slice(0, 10))} from Serumah. Travel times are estimates: drive times assume empty roads, train times come from the published weekday timetable (Prasarana, via data.gov.my, CC BY 4.0) and are not live. Costs split equally between ${c.count} people.</p>
</main></body></html>`
}

/** Builds the report and saves it as a file the person can open, print to PDF, or send. */
export async function downloadReport(p: Property, st: AppState) {
  const snap = (await import('../data/neighbourhood.json')).default as Snapshot
  const url = URL.createObjectURL(new Blob([buildReport(p, st, snap)], { type: 'text/html' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: `serumah-${(p.name || 'listing').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'listing'}.html` })
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
