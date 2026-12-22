// Serumah server: serves the built app and a small JSON API backed by CSV files. No dependencies.
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, renameSync, readdirSync, unlinkSync } from 'node:fs'
import { join, dirname, extname, normalize, resolve, sep } from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TABLES, csvOf, readDb, readRev, writeDb } from './db.mjs'
import { checkListingUrl, limiter, memo, previewListing } from './preview.mjs'
import { bestStreetPhoto, streetPhotoFile, streetPhotos } from './streetphotos.mjs'
import { paced, peakTimes, reachRanges, searchPlaces, keptOnDisk } from './traffic.mjs'
import { renderShare } from './share.mjs'

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain' }
const MAX_BODY = 15 * 1024 * 1024
const CSP = "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https://nominatim.openstreetmap.org https://routing.openstreetmap.de https://router.project-osrm.org; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

// Cross-origin requests must carry our origin as Referer: tile.openstreetmap.org (and Nominatim) answer 403
// "Access blocked" to browser requests without one. This sends only the origin (never paths or query strings)
// to other sites, the full URL to ourselves, and nothing when going from HTTPS down to HTTP. It is the browser default.
const REFERRER_POLICY = 'strict-origin-when-cross-origin'
const TILE_TTL = 30 * 864e5 // keep a tile 30 days, then fetch it again
// The Klang Valley plus a margin: the only part of the world this server will fetch tiles for.
const tileRange = (z) => {
  const n = 2 ** z, x = (lng) => Math.floor((lng + 180) / 360 * n), y = (lat) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n) }
  return { x0: x(101.1), x1: x(102.1), y0: y(3.8), y1: y(2.5) }
}

const hhmm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '') ? v : d)
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }

/** Returns an error string if the body is not a state we are willing to store. */
export function checkState(s) {
  if (!s || typeof s !== 'object') return 'state must be an object'
  for (const t of Object.keys(TABLES)) {
    if (!Array.isArray(s[t]) || s[t].length > 5000) return `${t} must be a list of at most 5000 rows`
    if (s[t].some((r) => !r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || r.id.length > 80)) return `every ${t} row needs a text id`
  }
  if (!s.settings || typeof s.settings !== 'object') return 'settings missing'
  for (const k of ['scenarios']) if (!Array.isArray(s[k])) return `${k} must be a list`
  for (const k of ['commutes', 'walk']) if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) return `${k} must be an object`
  return ''
}

// Lets at most `max` tasks run at once; the rest wait in line (first come, first served).
// Memory cannot be throttled the way CPU can, so a burst of big saves would otherwise all sit in memory together.
// Queueing them turns that burst into waiting time instead of an out-of-memory crash.
export function gate(max) {
  let busy = 0; const line = []
  return async (task) => {
    if (busy < max) busy++
    else await new Promise((go) => line.push(go)) // the finishing task hands its slot straight to us
    try { return await task() } finally { const next = line.shift(); if (next) next(); else busy-- }
  }
}

export function createApp({ dataDir, accessCode = '', distDir, trustProxy = false, heavyAtOnce = 2, preview = previewListing, previewContact = '', tilesDir = join(dataDir, 'tiles'), tileUserAgent = 'tile-cache-proxy/1.0', fetchTile = fetch, tileCapBytes = 100 * 1048576, tomtomKey = '', trafficTimes = {}, trafficFetch = fetch, tomtomGapMs = 300, mapillaryToken = '', mapillaryFetch = fetch }) {
  const tomtomFetch = paced(trafficFetch, tomtomGapMs) // one pace for every TomTom call, so rush-hour and drive-range requests share the per-second limit
  const fails = new Map() // ip -> { n, until }
  const misses = new Map() // ip -> { n, until }: how many tiles one visitor made us fetch from OpenStreetMap this hour
  const inflight = new Map() // tile file -> promise, so ten people asking for one tile cost one request
  let tileBytes = -1 // bytes of tiles on disk; counted once, then kept up to date
  const tileList = (d = tilesDir) => { try { return readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? tileList(join(d, e.name)) : e.name.endsWith('.png') ? [{ f: join(d, e.name), size: statSync(join(d, e.name)).size, t: statSync(join(d, e.name)).mtimeMs }] : []) } catch { return [] } }
  // Keeps the tile folder under the size limit: when it is full, the oldest tiles go until it is 80% full.
  const keepTilesSmall = (added) => {
    if (tileBytes < 0) tileBytes = tileList().reduce((a, x) => a + x.size, 0); else tileBytes += added
    if (tileBytes <= tileCapBytes) return
    let left = tileBytes; for (const x of tileList().sort((a, b) => a.t - b.t)) { if (left <= tileCapBytes * 0.8) break; try { unlinkSync(x.f); left -= x.size } catch { /* already gone */ } }
    tileBytes = left
  }
  const heavy = gate(heavyAtOnce) // requests that load or store the whole state (photos included)
  // Link previews call another company's site, so they get their own, stricter budget: a few at a time server-wide,
  // and a per-visitor limit well above what a person adding listings needs but far below what a script would want.
  const previewGate = gate(2), previewLimit = limiter(20, 10 * 60_000), previewCache = memo()
  const json = (res, code, body, extra = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(body)) }
  const readBody = (req, max = MAX_BODY) => new Promise((ok, no) => {
    let n = 0; const chunks = []
    req.on('data', (c) => { n += c.length; if (n > max) { no(Object.assign(new Error('too large'), { code: 413 })); req.destroy() } else chunks.push(c) })
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8'))); req.on('error', no)
  })

  // Behind our own proxy, use X-Real-IP: nginx/Caddy overwrite it with the visitor's address (see deploy/).
  // Never the first X-Forwarded-For entry: proxies append to that header, so its first entry is whatever
  // the visitor sent, and a guesser could put a new fake address there each try to dodge the limit.
  const ipOf = (req) => (trustProxy && String(req.headers['x-real-ip'] ?? '').trim()) || req.socket.remoteAddress || '?'

  function authed(req, res) {
    if (!accessCode) return true
    const ip = ipOf(req)
    const f = fails.get(ip)
    if (f && f.n >= 8 && f.until > Date.now()) { json(res, 429, { error: 'Too many wrong codes. Wait a minute.' }); return false }
    if (same(String(req.headers['x-access-code'] ?? ''), accessCode)) { fails.delete(ip); return true }
    fails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 60_000 })
    json(res, 401, { error: 'Wrong access code' }); return false
  }

  // Share links: one secret address per listing, kept in shares.json (token -> listing id). Not part of the synced app
  // state, so a person with the app open cannot overwrite or copy it by saving. Deleting the entry turns the link off.
  const sharesFile = join(dataDir, 'shares.json')
  const readShares = () => { try { return JSON.parse(readFileSync(sharesFile, 'utf8')) } catch { return {} } }
  const writeShares = (o) => { mkdirSync(dataDir, { recursive: true }); const tmp = sharesFile + '.tmp'; writeFileSync(tmp, JSON.stringify(o)); renameSync(tmp, sharesFile) }
  const shareLimit = limiter(60, 60_000) // page views per visitor per minute; the 144-bit address cannot be guessed, this just stops hammering

  async function shareApi(req, res) {
    const shares = readShares()
    if (req.method === 'GET') { const byListing = {}; for (const [t, id] of Object.entries(shares)) byListing[id] = t; return json(res, 200, byListing) }
    let id; try { id = JSON.parse(await readBody(req, 1024)).propertyId } catch { /* falls through to the error below */ }
    if (typeof id !== 'string' || !id) return json(res, 400, { error: 'Send the listing id' })
    if (req.method === 'POST') {
      if (!(readDb(dataDir)?.state.properties ?? []).some((p) => p.id === id)) return json(res, 404, { error: 'That listing is not saved yet. Wait for Saved, then try again.' })
      const have = Object.keys(shares).find((t) => shares[t] === id)
      if (have) return json(res, 200, { token: have })
      const token = randomBytes(18).toString('base64url'); shares[token] = id; writeShares(shares)
      return json(res, 200, { token })
    }
    if (req.method === 'DELETE') { for (const t of Object.keys(shares)) if (shares[t] === id) delete shares[t]; writeShares(shares); return json(res, 200, { ok: true }) }
    return json(res, 405, { error: 'Not allowed' })
  }

  // The public page. Open to anyone with the address, so it only ever shows the listing's own facts (see share.mjs).
  function sharePage(req, res, url) {
    const wait = shareLimit(ipOf(req)); if (wait) { res.writeHead(429, { 'Retry-After': String(wait) }); return res.end() }
    const m = url.pathname.match(/^\/share\/([A-Za-z0-9_-]{20,40})$/)
    const id = m && readShares()[m[1]], p = id && (readDb(dataDir)?.state.properties ?? []).find((x) => x.id === id)
    if (!p) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('This link is not shared any more.') }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' })
    res.end(req.method === 'HEAD' ? undefined : renderShare(p))
  }

  async function api(req, res, url) {
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, locked: !!accessCode })
    if (!authed(req, res)) return
    if (url.pathname === '/api/rev' && req.method === 'GET') return json(res, 200, { rev: readRev(dataDir) }) // polled often, so keep it cheap
    if (url.pathname === '/api/preview' && req.method === 'POST') return previewRoute(req, res)
    if (url.pathname === '/api/traffic' && req.method === 'POST') return trafficRoute(req, res)
    if (url.pathname === '/api/reach' && req.method === 'POST') return reachRoute(req, res)
    if (url.pathname === '/api/search' && req.method === 'POST') return searchRoute(req, res)
    if (url.pathname === '/api/streetphotos' && req.method === 'POST') return streetPhotosRoute(req, res)
    if (url.pathname === '/api/streetphoto' && req.method === 'POST') return streetPhotoRoute(req, res)
    if (url.pathname === '/api/share') return shareApi(req, res)
    return heavy(() => data(req, res, url))
  }

  /** POST { url } -> { outcome: ok | partial | empty | blocked | failed, fields, reason?, note? }. Upstream trouble is a 200 with an outcome, not an error: our API worked. */
  // Typical rush-hour drive times for one property-to-workplace trip (2 TomTom requests). The key stays on the server. The answer
  // is kept 30 days (see traffic.mjs for why that is the owner's call). 503, not 429, for "not now": the app reads 429 as a wrong access code.
  const rush = keptOnDisk(join(dataDir, 'rush-cache.json'), 30 * 86400000)
  async function trafficRoute(req, res) {
    if (!tomtomKey) return json(res, 200, { off: true }) // 200, not an error: this is normal, and a failed request would show in the console on every visit
    let b; try { b = JSON.parse(await readBody(req, 2048)) } catch { return json(res, 400, { error: 'Send from and to' }) }
    const ok = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
    if (!ok(b.from) || !ok(b.to)) return json(res, 400, { error: 'Send from and to' })
    const at = { arrive: hhmm(b.arrive, trafficTimes.arrive), leave: hhmm(b.leave, trafficTimes.leave) } // this workplace's own hours, when it has them
    const trip = [b.from.lat, b.from.lng, b.to.lat, b.to.lng].map((n) => n.toFixed(5)).concat(at.arrive, at.leave).join()
    const kept = rush.get(trip)
    if (kept) return json(res, 200, { ...kept, cached: true })
    try { const r = await peakTimes({ key: tomtomKey, from: b.from, to: b.to, fetchImpl: tomtomFetch, ...at }); rush.set(trip, r); json(res, 200, r) }
    catch (e) { tomtomFailed(res, e) }
  }
  const tomtomFailed = (res, e) => json(res, 503, e.status === 401 || e.status === 403 ? { error: 'TomTom refused the key. Check TOMTOM_KEY in .env.', code: 'refused' }
    : e.status === 429 ? { error: 'TomTom says too many requests at once. Wait a few seconds and try again.', code: 'busy' }
    : { error: 'TomTom did not answer. It will be tried again later.', code: 'busy' })

  // How far you can drive from a workplace in 15, 30... minutes at the evening rush (one TomTom request per budget). Kept nowhere.
  async function reachRoute(req, res) {
    if (!tomtomKey) return json(res, 200, { off: true })
    let b; try { b = JSON.parse(await readBody(req, 2048)) } catch { return json(res, 400, { error: 'Send from and minutes' }) }
    const p = b.from, mins = b.minutes
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return json(res, 400, { error: 'Send from and minutes' })
    if (!Array.isArray(mins) || !mins.length || mins.length > 6 || !mins.every((m) => Number.isInteger(m) && m >= 5 && m <= 90)) return json(res, 400, { error: 'Send from and minutes' })
    try { json(res, 200, { ranges: await reachRanges({ key: tomtomKey, from: p, minutes: mins, leave: hhmm(b.leave, trafficTimes.leave), fetchImpl: tomtomFetch }) }) }
    catch (e) { tomtomFailed(res, e) }
  }

  // A typed place name -> up to five TomTom matches (the backup for OpenStreetMap's search). Kept nowhere.
  // One visitor gets a few dozen in ten minutes: far more than typing needs, far less than a script would want. 503 for "not now", as above.
  const searchLimit = limiter(30, 10 * 60_000)
  async function searchRoute(req, res) {
    if (!tomtomKey) return json(res, 200, { off: true })
    let q; try { q = JSON.parse(await readBody(req, 2048)).q } catch { /* answered below */ }
    if (typeof q !== 'string' || !q.trim() || q.length > 120) return json(res, 400, { error: 'Send q: the place to look for' })
    if (searchLimit(ipOf(req))) return json(res, 503, { error: 'Too many searches just now. Try again in a few minutes.', code: 'busy' })
    try { json(res, 200, { results: await searchPlaces({ key: tomtomKey, q: q.trim(), fetchImpl: tomtomFetch }) }) }
    catch (e) { tomtomFailed(res, e) }
  }

  // Street-level photos around a listing (Mapillary), and one such photo as an image to save with the listing. The token stays here and
  // nothing is kept here. A few dozen searches and a few dozen pictures in ten minutes per visitor is plenty for choosing photos. 503 for "not now", as above.
  const streetLimit = limiter(30, 10 * 60_000), pictureLimit = limiter(60, 10 * 60_000)
  const mapillaryFailed = (res, e) => json(res, 503, e.status === 401 || e.status === 403 ? { error: 'Mapillary refused the token. Check MAPILLARY_TOKEN in .env.', code: 'refused' } : { error: 'Mapillary did not answer. Try again in a moment.', code: 'busy' })
  const jsonBody = async (req) => { try { return JSON.parse(await readBody(req, 2048)) ?? {} } catch { return {} } }
  async function streetPhotosRoute(req, res) {
    if (!mapillaryToken) return json(res, 200, { off: true })
    const { lat, lng, best } = await jsonBody(req) // best: only the one that shows the building best, or none
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return json(res, 400, { error: 'Send lat and lng' })
    if (streetLimit(ipOf(req))) return json(res, 503, { error: 'Too many photo searches just now. Try again in a few minutes.', code: 'busy' })
    const look = { token: mapillaryToken, lat, lng, fetchImpl: mapillaryFetch }
    try { json(res, 200, { results: best === true ? [await bestStreetPhoto(look)].filter(Boolean) : await streetPhotos(look) }) } catch (e) { mapillaryFailed(res, e) }
  }
  async function streetPhotoRoute(req, res) {
    if (!mapillaryToken) return json(res, 200, { off: true })
    const { id } = await jsonBody(req)
    if (typeof id !== 'string' || !/^\d{1,20}$/.test(id)) return json(res, 400, { error: 'Send id: the photo to fetch' })
    if (pictureLimit(ipOf(req))) return json(res, 503, { error: 'Too many photos just now. Try again in a few minutes.', code: 'busy' })
    try { const f = await streetPhotoFile({ token: mapillaryToken, id, fetchImpl: mapillaryFetch }); res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.bytes.length, 'Cache-Control': 'no-store' }); res.end(f.bytes) } catch (e) { mapillaryFailed(res, e) }
  }

  async function previewRoute(req, res) {
    let link
    try { link = JSON.parse(await readBody(req, 4096)).url } catch { return json(res, 400, { error: 'Send {"url": "..."}' }) }
    const key = checkListingUrl(link) // the cleaned link: the same listing with different tracking tags is one cache entry
    if (!key) return json(res, 400, { error: 'Only PropertyGuru listing links can be read (propertyguru.com.my/property-listing/... or /bm/senarai-hartanah/...).' })
    const hit = previewCache.get(key)
    if (hit) return json(res, 200, hit)
    const wait = previewLimit(ipOf(req))
    if (wait) return json(res, 429, { error: `Too many link previews. Try again in ${Math.ceil(wait / 60)} min, or fill the form by hand.` }, { 'Retry-After': String(wait) })
    const out = await previewGate(() => preview(key, { contact: previewContact }))
    if (out.outcome !== 'failed') previewCache.set(key, out) // a timeout may be gone in a minute, so do not remember it
    json(res, 200, out)
  }

  async function data(req, res, url) {
    if (url.pathname === '/api/state' && req.method === 'GET') {
      const db = readDb(dataDir)
      return db ? json(res, 200, { rev: db.rev, state: db.state }) : json(res, 200, { rev: 0, state: null })
    }
    if (url.pathname === '/api/state' && req.method === 'PUT') {
      let body
      try { body = JSON.parse(await readBody(req)) } catch (e) { return json(res, e.code === 413 ? 413 : 400, { error: e.code === 413 ? 'Too big (photos?)' : 'Bad JSON' }) }
      const bad = checkState(body.state); if (bad) return json(res, 400, { error: bad })
      const cur = readRev(dataDir)
      if (body.rev !== cur) return json(res, 409, { error: 'Someone else saved first', rev: cur })
      writeDb(dataDir, cur + 1, body.state)
      return json(res, 200, { rev: cur + 1 })
    }
    const m = url.pathname.match(/^\/api\/csv\/(\w+)$/)
    if (m && TABLES[m[1]] && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="serumah-${m[1]}.csv"`, 'Cache-Control': 'no-store' })
      return res.end('﻿' + csvOf(dataDir, m[1]))
    }
    json(res, 404, { error: 'Not found' })
  }

  // Map tiles are fetched from OpenStreetMap once, kept on disk, and served from here after that.
  // Browsers cannot send the access code with an <img>, so this route is open: it is limited to the Klang Valley,
  // to zoom 8-17, and to 600 new tiles per visitor per hour, and the saved tiles are kept under TILE_CACHE_MB (100 by default).
  async function tile(req, res, url) {
    const m = url.pathname.match(/^\/tiles\/(\d+)\/(\d+)\/(\d+)\.png$/)
    const [z, x, y] = m ? m.slice(1).map(Number) : []
    const b = m && z >= 8 && z <= 17 && tileRange(z)
    if (!b || x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) { res.writeHead(404); return res.end() }
    const file = join(tilesDir, String(z), String(x), `${y}.png`)
    const send = (buf) => { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' }); res.end(req.method === 'HEAD' ? undefined : buf) }
    let have = null, age = Infinity
    try { have = readFileSync(file); age = Date.now() - statSync(file).mtimeMs } catch { /* not cached yet */ }
    if (have && age < TILE_TTL) return send(have)
    const ip = ipOf(req), q = misses.get(ip), n = q && q.until > Date.now() ? q.n : 0
    if (n >= 600 || (!inflight.has(file) && inflight.size >= 16)) { if (have) return send(have); res.writeHead(429); return res.end() }
    misses.set(ip, { n: n + 1, until: q && q.until > Date.now() ? q.until : Date.now() + 36e5 })
    try {
      let p = inflight.get(file)
      if (!p) {
        p = (async () => {
          const r = await fetchTile(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, { headers: { 'User-Agent': tileUserAgent }, signal: AbortSignal.timeout(10_000) })
          if (!r.ok || !String(r.headers.get('content-type')).startsWith('image/')) throw new Error('upstream ' + r.status)
          const buf = Buffer.from(await r.arrayBuffer())
          mkdirSync(dirname(file), { recursive: true }); const tmp = file + '.tmp'; writeFileSync(tmp, buf); renameSync(tmp, file); keepTilesSmall(buf.length)
          return buf
        })().finally(() => inflight.delete(file))
        inflight.set(file, p)
      }
      return send(await p)
    } catch { if (have) return send(have); res.writeHead(502); return res.end() } // an old tile beats no tile
  }

  function files(req, res, url) {
    if (!distDir || !existsSync(distDir)) { res.writeHead(503, { 'Content-Type': 'text/plain' }); return res.end('App not built. Run: npm run build') }
    const root = resolve(distDir)
    let p = resolve(root, '.' + normalize('/' + decodeURIComponent(url.pathname)))
    if (p !== root && !p.startsWith(root + sep)) { res.writeHead(403); return res.end() }
    if (!existsSync(p) || statSync(p).isDirectory()) p = join(root, 'index.html') // single-page app: unknown paths show the app
    const ext = extname(p), asset = p.startsWith(join(root, 'assets'))
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-cache' })
    res.end(readFileSync(p))
  }

  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', REFERRER_POLICY); res.setHeader('Content-Security-Policy', CSP)
    try {
      const url = new URL(req.url ?? '/', 'http://x')
      if (url.pathname.startsWith('/api/')) return await api(req, res, url)
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end() }
      if (url.pathname.startsWith('/tiles/')) return await tile(req, res, url)
      if (url.pathname.startsWith('/share/')) return sharePage(req, res, url)
      files(req, res, url)
    } catch (e) { console.error(e); if (!res.headersSent) json(res, 500, { error: 'Server error' }); else res.end() }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.loadEnvFile('.env') } catch { /* no .env file: use real environment variables */ }
  const e = process.env, root = fileURLToPath(new URL('..', import.meta.url))
  if (e.NODE_ENV === 'production' && (e.ACCESS_CODE ?? '').length < 6) { console.error('Set ACCESS_CODE (6+ characters) in .env before running in production.'); process.exit(1) }
  const app = createApp({ dataDir: resolve(root, e.DATA_DIR ?? 'data'), accessCode: e.ACCESS_CODE ?? '', distDir: join(root, 'dist'), trustProxy: e.TRUST_PROXY === '1', previewContact: e.PREVIEW_CONTACT ?? '', tileUserAgent: e.TILE_USER_AGENT || undefined, tomtomKey: e.TOMTOM_KEY ?? '', mapillaryToken: e.MAPILLARY_TOKEN ?? '', trafficTimes: { arrive: hhmm(e.TRAFFIC_ARRIVE, '08:00'), leave: hhmm(e.TRAFFIC_LEAVE, '18:00') }, tileCapBytes: (+(e.TILE_CACHE_MB ?? 100) || 100) * 1048576 })
  if (!e.TILE_USER_AGENT) console.warn('Tip: set TILE_USER_AGENT in .env to your site name and a contact (OpenStreetMap asks apps to identify themselves).')

  const port = +(e.PORT ?? 3000)
  app.listen(port, e.HOST ?? '0.0.0.0', () => console.log(`Serumah on http://localhost:${port}  (data: ${resolve(root, e.DATA_DIR ?? 'data')}, ${e.ACCESS_CODE ? 'locked' : 'NO access code'})`))
}
