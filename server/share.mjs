// A read-only page for one listing, for people outside the group (parents, a landlord's agent). No script, no login.
// It shows the listing's own facts only. Never included: notes, who is looking, status, stars, housemates, workplaces,
// commute times, or how the cost is split. Every piece of text from the data goes through esc().

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])
const rm = (n) => 'RM' + Math.round(Number(n) || 0).toLocaleString('en-US')
const text = (v, max) => String(v ?? '').slice(0, max)
const webUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '' } catch { return '' } }
const photoSrc = (v) => (/^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) || (webUrl(v) && v.startsWith('https:')) ? v : '')

// shortcut: the map is a 3x3 block of our own cached tiles, so it needs no script; it only exists inside the area the tile route serves (same box as tileRange in index.mjs).
const IN_AREA = ([lat, lng]) => lat >= 2.5 && lat <= 3.8 && lng >= 101.1 && lng <= 102.1
export function miniMap(lat, lng, z = 16) {
  const n = 2 ** z, r = (lat * Math.PI) / 180
  const x = ((lng + 180) / 360) * n, y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n
  const tx = Math.floor(x), ty = Math.floor(y), px = 256 + (x - tx) * 256, py = 256 + (y - ty) * 256 // the pin's place inside the 768 px block
  const tiles = []
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) tiles.push(`<img src="/tiles/${z}/${tx + dx}/${ty + dy}.png" alt="" width="256" height="256">`)
  return `<div class="map" role="img" aria-label="Map of the location"><div class="tiles" style="left:calc(50% - ${px.toFixed(1)}px);top:calc(50% - ${py.toFixed(1)}px)">${tiles.join('')}</div><i class="pin"></i></div>` +
    '<p class="note">Map © <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap</a> contributors</p>'
}

const CSS = `*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#14204a;background:#f3f5ff}
main{max-width:640px;margin:0 auto;padding:20px 16px 40px}h1{font-size:1.45rem;line-height:1.25;margin:0 0 2px}.sub{color:#14204acc;margin:0 0 16px}
.card{background:#fff;border-radius:18px;padding:16px;margin:0 0 14px;box-shadow:0 1px 3px #14204a14}h2{font-size:.95rem;margin:0 0 8px;color:#4148bc}
.rent{font-size:1.7rem;font-weight:700}.rent small{font-size:.9rem;font-weight:400;color:#14204aa6}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0}dt{color:#14204a99}dd{margin:0;text-align:right}
.photos{display:flex;gap:8px;overflow-x:auto;margin:0 0 14px;scroll-snap-type:x mandatory}.photos img{height:200px;border-radius:14px;flex:none;scroll-snap-align:start;max-width:86vw;object-fit:cover}
.chips{display:flex;flex-wrap:wrap;gap:6px;padding:0;margin:0;list-style:none}.chips li{background:#eceefc;border-radius:999px;padding:2px 10px;font-size:.88rem}
.map{position:relative;height:220px;overflow:hidden;border-radius:14px;background:#e5e7f5}.tiles{position:absolute;width:768px;height:768px;display:grid;grid-template-columns:repeat(3,256px)}.tiles img{display:block}
.pin{position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:#4148bc;border:3px solid #fff;box-shadow:0 1px 6px #0006}
.note{font-size:.78rem;color:#14204a99;margin:6px 0 0}a{color:#4148bc}.btns{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}
.btn{display:inline-block;padding:8px 14px;border-radius:999px;background:#4148bc;color:#fff;text-decoration:none;font-weight:600;font-size:.92rem}.btn.alt{background:#eceefc;color:#4148bc}
footer{font-size:.8rem;color:#14204a99;margin-top:18px}`

/** The listing page. `p` is a property row as stored; only the fields below are ever read. */
export function renderShare(p) {
  const rows = (pairs) => '<dl>' + pairs.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('') + '</dl>'
  const photos = [...(Array.isArray(p.photos) ? p.photos : []), p.street ?? ''].map(photoSrc).filter(Boolean).slice(0, 4)
  const facilities = (Array.isArray(p.facilities) ? p.facilities : []).map((f) => text(f, 60)).filter(Boolean).slice(0, 30)
  const up = [['Security deposit', p.depositSecurity], ['Advance rent', p.depositAdvance], ['Utility deposit', p.depositUtility], ['Other charges', p.otherCharges]].filter(([, v]) => Number(v) > 0)
  const where = [text(p.address, 200), text(p.area, 80)].filter(Boolean)
  const pos = Number.isFinite(p.lat) && Number.isFinite(p.lng) ? [p.lat, p.lng] : null
  const links = [...new Set([p.url, ...(Array.isArray(p.links) ? p.links : [])].map(webUrl).filter(Boolean))]
  const linkBtns = links.map((l) => `<a class="btn alt" href="${esc(l)}" rel="noreferrer">${links.length > 1 ? 'On ' + esc(new URL(l).hostname.replace(/^www\./, '')) : 'Original listing'}</a>`).join('')
  const name = text(p.name, 120) || 'Listing'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(name)} · Serumah</title><link rel="icon" href="/favicon.png"><style>${CSS}</style></head><body><main>
<h1>${esc(name)}</h1><p class="sub">${esc(where.join(' · '))}</p>
${photos.length ? `<div class="photos">${photos.map((s, i) => `<img src="${esc(s)}" alt="Photo ${i + 1}" loading="lazy" referrerpolicy="no-referrer">`).join('')}</div>` : ''}
${photos.length && (p.street || /mapillary\.com\/app\/\?pKey=\d/.test(String(p.notes ?? ''))) ? '<p class="note">Some photos are by <a href="https://www.mapillary.com" rel="noreferrer">Mapillary</a> contributors, CC BY-SA 4.0.</p>' : ''}
<section class="card"><div class="rent">${rm(p.rent)} <small>a month${p.arrangement === 'room' ? ' for a room' : ''}</small></div>
${rows([['Type', esc(text(p.type, 60) || (p.arrangement === 'room' ? 'Room' : 'Whole unit'))], ['Bedrooms', esc(Number(p.bedrooms) || 0)], ['Bathrooms', esc(Number(p.bathrooms) || 0)], ['Furnishing', esc(text(p.furnishing, 40))],
  p.available && ['Available from', esc(text(p.available, 30))], Number(p.minTenancy) > 0 && ['Minimum tenancy', esc(Number(p.minTenancy)) + ' months'],
  ['Utilities', p.utilitiesIncluded ? 'Included' : 'Not included'], ['Internet', p.internetIncluded ? 'Included' : 'Not included']])}</section>
${up.length ? `<section class="card"><h2>To pay up front</h2>${rows(up.map(([k, v]) => [k, rm(v)]))}</section>` : ''}
${facilities.length ? `<section class="card"><h2>Facilities</h2><ul class="chips">${facilities.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></section>` : ''}
${pos ? `<section class="card"><h2>Location</h2>${IN_AREA(pos) ? miniMap(pos[0], pos[1]) : ''}<div class="btns"><a class="btn" href="https://www.google.com/maps/search/?api=1&amp;query=${pos[0]},${pos[1]}" rel="noreferrer">Open in Google Maps</a>${linkBtns}</div></section>` : linkBtns ? `<div class="btns">${linkBtns}</div>` : ''}
<footer>Shared read-only from Serumah. These details come from the listing and may be out of date. The person who shared this can stop sharing it at any time.</footer></main></body></html>`
}
