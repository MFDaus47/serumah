// Serumah server: serves the built app and a small JSON API backed by CSV files. No dependencies.
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { join, extname, normalize, resolve, sep } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TABLES, csvOf, readDb, readRev, writeDb } from './db.mjs'
import { checkListingUrl, limiter, memo, previewListing } from './preview.mjs'

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain' }
const MAX_BODY = 15 * 1024 * 1024
const CSP = "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https://nominatim.openstreetmap.org https://routing.openstreetmap.de https://router.project-osrm.org; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

// Cross-origin requests must carry our origin as Referer: tile.openstreetmap.org (and Nominatim) answer 403
// "Access blocked" to browser requests without one. This sends only the origin (never paths or query strings)
// to other sites, the full URL to ourselves, and nothing when going from HTTPS down to HTTP. It is the browser default.
const REFERRER_POLICY = 'strict-origin-when-cross-origin'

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

export function createApp({ dataDir, accessCode = '', distDir, trustProxy = false, heavyAtOnce = 2, preview = previewListing, previewContact = '' }) {
  const fails = new Map() // ip -> { n, until }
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

  async function api(req, res, url) {
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, locked: !!accessCode })
    if (!authed(req, res)) return
    if (url.pathname === '/api/rev' && req.method === 'GET') return json(res, 200, { rev: readRev(dataDir) }) // polled often, so keep it cheap
    if (url.pathname === '/api/preview' && req.method === 'POST') return previewRoute(req, res)
    return heavy(() => data(req, res, url))
  }

  /** POST { url } -> { outcome: ok | partial | empty | blocked | failed, fields, reason?, note? }. Upstream trouble is a 200 with an outcome, not an error: our API worked. */
  async function previewRoute(req, res) {
    let link
    try { link = JSON.parse(await readBody(req, 4096)).url } catch { return json(res, 400, { error: 'Send {"url": "..."}' }) }
    const key = checkListingUrl(link) // the cleaned link: the same listing with different tracking tags is one cache entry
    if (!key) return json(res, 400, { error: 'Only PropertyGuru listing links can be read (propertyguru.com.my/property-listing/...).' })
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
      files(req, res, url)
    } catch (e) { console.error(e); if (!res.headersSent) json(res, 500, { error: 'Server error' }); else res.end() }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.loadEnvFile('.env') } catch { /* no .env file: use real environment variables */ }
  const e = process.env, root = fileURLToPath(new URL('..', import.meta.url))
  if (e.NODE_ENV === 'production' && (e.ACCESS_CODE ?? '').length < 6) { console.error('Set ACCESS_CODE (6+ characters) in .env before running in production.'); process.exit(1) }
  const app = createApp({ dataDir: resolve(root, e.DATA_DIR ?? 'data'), accessCode: e.ACCESS_CODE ?? '', distDir: join(root, 'dist'), trustProxy: e.TRUST_PROXY === '1', previewContact: e.PREVIEW_CONTACT ?? '' })
  const port = +(e.PORT ?? 3000)
  app.listen(port, e.HOST ?? '0.0.0.0', () => console.log(`Serumah on http://localhost:${port}  (data: ${resolve(root, e.DATA_DIR ?? 'data')}, ${e.ACCESS_CODE ? 'locked' : 'NO access code'})`))
}
