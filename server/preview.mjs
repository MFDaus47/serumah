// Listing preview: when someone pastes a PropertyGuru link, read that ONE page's public preview data
// (Open Graph tags, JSON-LD structured data, <title>) so the add-listing form can be prefilled.
//
// This is the same data a chat app reads to draw a link preview. We never log in, never follow links on the page,
// never retry around a block, and never read past </head> (the structured data lives there). If the site says no,
// we report "blocked" and the person fills the form by hand.
//
// Because the server fetches a URL that a user typed, this is a classic SSRF risk (Server-Side Request Forgery:
// tricking our server into calling something only it can reach, such as 127.0.0.1 or the cloud metadata address).
// The defences, in order: an exact host allowlist, https only, a DNS lookup that refuses private addresses AT CONNECT
// TIME (so a DNS answer cannot change between our check and the connection), at most 3 redirects with each hop
// re-checked, a total time limit, a size cap on the decompressed body, and an HTML content-type check.
import { request } from 'node:https'
import { lookup as dnsLookup } from 'node:dns'
import { isIP } from 'node:net'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'

export const ALLOWED_HOSTS = new Set(['www.propertyguru.com.my', 'propertyguru.com.my'])
export const LIMITS = { totalMs: 8000, maxBytes: 768 * 1024, maxRedirects: 3 }
// Honest and descriptive: says what we are and how often we come. Set PREVIEW_CONTACT (a URL or email) to add a way to reach you.
export const userAgent = (contact = '') => `SerumahLinkPreview/1.0 (private house-hunting app; reads one listing page when a user pastes its link${contact ? '; +' + contact : ''})`

/** The cleaned https listing URL, or '' if this is not a PropertyGuru listing link we are willing to fetch. */
export function checkListingUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return ''
  let u
  try { u = new URL(raw.trim()) } catch { return '' }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return ''
  if (!ALLOWED_HOSTS.has(u.hostname.toLowerCase())) return ''
  // Only listing pages: keeps the feature to its one job and the endpoint useless as a general fetcher.
  // The Malay site (/bm/senarai-hartanah/...) is the same listing in another language.
  if (!/^\/(?:property-listing|bm\/senarai-hartanah)\/[A-Za-z0-9._~%-]+\/?(?:markdown\/?)?$/.test(u.pathname)) return ''
  return `https://www.propertyguru.com.my${u.pathname.replace(/\/markdown\/?$/, '').replace(/\/$/, '')}` // query and #hash dropped: they are tracking, not content
}

// ---------- private address check ----------

const v4 = (ip) => ip.split('.').map(Number)
function privateV4(ip) {
  const [a, b, c] = v4(ip)
  return a === 0 || a === 10 || a === 127 || a >= 224 || // this-network, private, loopback, multicast + reserved
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)
}
/** Eight 16-bit numbers from any IPv6 spelling, including "::" and a dotted IPv4 tail. */
function hextets(ip) {
  // Rewrite a dotted IPv4 tail ("::ffff:127.0.0.1") as two hex groups ("::ffff:7f00:1") so one parser handles both.
  const s = ip.split('%')[0].toLowerCase().replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) => `${((+a << 8) | +b).toString(16)}:${((+c << 8) | +d).toString(16)}`)
  const part = (x) => (x ? x.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)) : [])
  if (!s.includes('::')) return part(s)
  const [l, r] = s.split('::'), L = part(l), R = part(r)
  return [...L, ...Array(Math.max(0, 8 - L.length - R.length)).fill(0), ...R]
}
export function isPrivateIp(ip) {
  const fam = isIP(ip)
  if (fam === 4) return privateV4(ip)
  if (fam !== 6) return true // not an IP at all: refuse
  const h = hextets(ip)
  if (h.length !== 8 || h.some((x) => !(x >= 0 && x <= 0xffff))) return true
  const asV4 = (i) => `${h[i] >> 8}.${h[i] & 255}.${h[i + 1] >> 8}.${h[i + 1] & 255}`
  if (h.slice(0, 7).every((x) => x === 0)) return true // :: and ::1
  if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) return privateV4(asV4(6)) // ::ffff:a.b.c.d (IPv4-mapped)
  if (h[0] === 0x64 && h[1] === 0xff9b) return privateV4(asV4(6)) // 64:ff9b::/96 NAT64 wraps an IPv4 address
  return (h[0] & 0xfe00) === 0xfc00 || (h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xff00) === 0xff00 || (h[0] === 0x2001 && h[1] === 0xdb8) || h[0] === 0x2002 // ULA, link-local, multicast, docs, 6to4
}

/**
 * A drop-in for dns.lookup that refuses private addresses. Node calls it while opening the socket, so the address
 * we check is exactly the one we connect to. (Checking first and then letting fetch resolve again is a "time of check
 * to time of use" bug: a hostile DNS server can answer public the first time and 127.0.0.1 the second.)
 */
export function safeLookup(hostname, options, cb) {
  if (typeof options === 'function') { cb = options; options = {} }
  dnsLookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err)
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return cb(Object.assign(new Error('Refusing a private address'), { code: 'EPRIVATE' }))
    if (options.all) return cb(null, addrs)
    cb(null, addrs[0].address, addrs[0].family)
  })
}

// ---------- fetching one page ----------

const decoderFor = (enc) => ({ gzip: createGunzip, 'x-gzip': createGunzip, br: createBrotliDecompress, deflate: createInflate })[enc]

/** One GET, no redirects followed. Resolves { status, headers, html } or { redirect }. Stops reading at </head> or the size cap. */
function getOnce(url, { lookup, signal, ua, maxBytes, transport }) {
  return new Promise((ok, no) => {
    const req = transport(url, {
      method: 'GET', lookup, signal, agent: false,
      headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml;q=0.9', 'Accept-Encoding': 'gzip, br', 'Accept-Language': 'en-MY,en;q=0.8' },
    }, (res) => {
      const { statusCode: status = 0, headers } = res
      if (status >= 300 && status < 400 && headers.location) { res.resume(); return ok({ redirect: headers.location }) }
      const enc = String(headers['content-encoding'] ?? 'identity').toLowerCase().trim()
      const make = decoderFor(enc)
      if (!make && enc !== 'identity') { res.destroy(); return no(Object.assign(new Error('Unknown encoding'), { code: 'EBADRESPONSE' })) }
      const body = make ? res.pipe(make()) : res
      let text = '', n = 0, done = false
      const finish = () => { if (done) return; done = true; res.destroy(); const h = text.indexOf('</head>'); ok({ status, headers, html: h === -1 ? text : text.slice(0, h + 7) }) }
      body.setEncoding('utf8')
      body.on('data', (chunk) => {
        if (done) return
        n += Buffer.byteLength(chunk); const from = Math.max(0, text.length - 7); text += chunk
        // The cap counts DEcompressed bytes, so a small gzip "bomb" cannot balloon in memory.
        if (n >= maxBytes || text.indexOf('</head>', from) !== -1) finish()
      })
      body.on('end', finish)
      body.on('error', (e) => { if (!done) { done = true; res.destroy(); no(e) } })
    })
    req.on('error', no)
    req.end()
  })
}

const isChallenge = (r) => [401, 403, 429, 503].includes(r.status) || !!r.headers['cf-mitigated'] || /<title>\s*(Just a moment|Attention Required|Access denied)/i.test(r.html)

/**
 * Fetch a checked listing URL. Returns { kind: 'page', html, url } | { kind: 'blocked', status } | { kind: 'failed', reason }.
 * Never throws for network trouble: the caller turns every outcome into a message for the person.
 */
// `transport` and `lookup` are swappable only so tests can point this at a local server; production uses the defaults.
export async function fetchListingHead(url, { lookup = safeLookup, contact = '', limits = LIMITS, transport = request } = {}) {
  const signal = AbortSignal.timeout(limits.totalMs) // ONE deadline for the whole chain, redirects included
  const ua = userAgent(contact)
  let cur = url
  try {
    for (let hop = 0; hop <= limits.maxRedirects; hop++) {
      const r = await getOnce(cur, { lookup, signal, ua, maxBytes: limits.maxBytes, transport })
      if (r.redirect) {
        let next
        try { next = new URL(r.redirect, cur) } catch { return { kind: 'failed', reason: 'bad redirect' } }
        if (next.protocol !== 'https:' || !ALLOWED_HOSTS.has(next.hostname.toLowerCase()) || (next.port && next.port !== '443')) return { kind: 'failed', reason: 'redirected off PropertyGuru' }
        cur = next.href; continue
      }
      if (isChallenge(r)) return { kind: 'blocked', status: r.status }
      if (r.status === 404 || r.status === 410) return { kind: 'failed', reason: 'listing not found (it may have been taken down)' }
      if (r.status < 200 || r.status >= 300) return { kind: 'failed', reason: `PropertyGuru answered ${r.status}` }
      if (!/^\s*(text\/html|application\/xhtml\+xml)/i.test(String(r.headers['content-type'] ?? ''))) return { kind: 'failed', reason: 'not a web page' }
      return { kind: 'page', html: r.html, url: cur }
    }
    return { kind: 'failed', reason: 'too many redirects' }
  } catch (e) {
    const reason = e?.code === 'EPRIVATE' ? 'refused a private address'
      : e?.name === 'TimeoutError' || e?.name === 'AbortError' || e?.code === 'ABORT_ERR' ? 'PropertyGuru took too long to answer'
      : e?.code === 'ENOTFOUND' || e?.code === 'EAI_AGAIN' ? 'could not look up PropertyGuru' : 'could not reach PropertyGuru'
    return { kind: 'failed', reason }
  }
}

// ---------- reading the page (pure, so it is easy to test with saved HTML) ----------

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
const unescapeHtml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e) => {
  if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : '' }
  return ENT[e.toLowerCase()] ?? m
})
/** Text we are willing to put into a form field: no tags, no control characters, no runs of spaces, bounded length. */
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const clean = (v, max = 200) => (typeof v === 'string' || typeof v === 'number') ? unescapeHtml(String(v)).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''
const int = (v, max) => { const n = typeof v === 'number' ? v : parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10); return Number.isInteger(n) && n >= 0 && n <= max ? n : undefined }
const money = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 && n < 1e7 ? Math.round(n) : undefined }
const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && u.href.length <= 1000 ? u.href : '' } catch { return '' } }

function readMetas(head) {
  const out = {}
  for (const [tag] of head.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) { // quoted values may contain ">"
    const a = {}
    for (const m of tag.matchAll(/([a-zA-Z_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) a[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4]
    const key = (a.property ?? a.name ?? '').toLowerCase()
    if (key && a.content != null && !(key in out)) out[key] = unescapeHtml(a.content)
  }
  const canon = head.match(/<link\b[^>]*rel\s*=\s*["']?canonical["']?[^>]*>/i)?.[0].match(/href\s*=\s*["']([^"']+)["']/i)?.[1]
  if (canon) out.canonical = unescapeHtml(canon)
  return out
}

/** Every JSON-LD object on the page, with @graph lists flattened. Bad JSON is skipped, never fatal. */
function readJsonLd(head) {
  const nodes = []
  const add = (x) => { if (Array.isArray(x)) x.forEach(add); else if (x && typeof x === 'object') { nodes.push(x); if (x['@graph']) add(x['@graph']) } }
  for (const m of head.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { add(JSON.parse(m[1])) } catch { /* one broken block should not hide the others */ }
  }
  return nodes
}
const types = (n) => [].concat(n?.['@type'] ?? []).map(String)
const isA = (n, ...t) => types(n).some((x) => t.includes(x))
const HOME_TYPES = ['Apartment', 'House', 'SingleFamilyResidence', 'Accommodation', 'Residence', 'Room', 'Suite', 'ApartmentComplex']

function furnishing(v) {
  const s = String(v ?? '')
  return /unfurnish|bare/i.test(s) ? 'Unfurnished' : /partial/i.test(s) ? 'Partially furnished' : /fully|furnished/i.test(s) ? 'Fully furnished' : undefined
}

/**
 * Turn a listing page into form fields. Pure function: HTML in, plain object out. Only keys it found are present.
 * Deliberately ignores the agent's name, photo and phone number: we do not need personal data to compare homes.
 */
export function parseListing(html, pageUrl = '') {
  const end = html.search(/<\/head>/i)
  const head = end === -1 ? html : html.slice(0, end)
  const meta = readMetas(head), ld = readJsonLd(head)
  const title = clean(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
  const ogTitle = clean(meta['og:title'] ?? meta['twitter:title'] ?? '') || title
  const desc = clean(meta['og:description'] ?? meta['description'] ?? meta['twitter:description'] ?? '', 500)

  const home = ld.find((n) => isA(n, ...HOME_TYPES)) ?? ld.find((n) => n.numberOfBedrooms != null || n.numberOfRooms != null) ?? {}
  const listing = ld.find((n) => isA(n, 'RealEstateListing')) ?? {}
  const offer = ld.find((n) => isA(n, 'Offer')) ?? (listing.offers && typeof listing.offers === 'object' && !listing.offers['@id'] ? listing.offers : {})
  const get = (k) => home[k] ?? listing[k]
  const f = {}

  const sale = /Sell/i.test(String(offer.businessFunction ?? '')) || /\b(?:for sale|untuk dijual)\b/i.test(ogTitle)
  // "Condominium for Rent at Desa Kudalari - Agent Name" -> "Desa Kudalari"
  const fromTitle = ogTitle.match(/\b(?:for|untuk) (?:rent|sale|disewa|dijual) at (.+?)(?:\s+-\s+[^-]+)?$/i)?.[1]
  f.name = clean(get('name')) || clean(fromTitle) || undefined

  if (!sale) {
    const cur = String(offer.priceCurrency ?? 'MYR').toUpperCase()
    f.rent = (cur === 'MYR' ? money(offer.price) : undefined) ?? money(desc.match(/RM\s?([\d,]+(?:\.\d+)?)\s*\/\s*mo/i)?.[1])
  }
  f.bedrooms = int(get('numberOfBedrooms') ?? get('numberOfRooms'), 30) ?? int(desc.match(/(\d+)\s*bed(?:room)?s?\b/i)?.[1], 30)
  f.bathrooms = int(get('numberOfBathroomsTotal') ?? get('numberOfFullBathrooms'), 30) ?? int(desc.match(/(\d+)\s*bath(?:room)?s?\b/i)?.[1], 30)

  const addr = get('address')
  f.address = clean(typeof addr === 'string' ? addr : addr?.streetAddress ?? [addr?.addressLocality, addr?.addressRegion].filter(Boolean).join(', '), 300) || undefined
  const geo = get('geo'), lat = Number(geo?.latitude), lng = Number(geo?.longitude)
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) { f.lat = lat; f.lng = lng }

  f.type = clean(get('accommodationCategory'), 60) || clean(ogTitle.match(/^(.+?)\s+(?:for|untuk) (?:rent|sale|disewa|dijual)\b/i)?.[1], 60) || undefined
  const extra = [].concat(get('additionalProperty') ?? [])
  f.furnishing = furnishing(extra.find((p) => /furnish/i.test(String(p?.name)))?.value) ?? (/\b(fully|partially|un)\s?furnished\b/i.test(desc) ? furnishing(desc.match(/\b(fully|partially|un)\s?furnished\b/i)[0]) : undefined)
  const am = [].concat(get('amenityFeature') ?? []).filter((a) => a && a.value !== false).map((a) => clean(a.name, 60)).filter(Boolean)
  if (am.length) f.facilities = [...new Set(am)].slice(0, 30)

  const img = [].concat(get('image') ?? [])[0]
  f.photo = httpsUrl(meta['og:image'] ?? meta['twitter:image'] ?? (typeof img === 'string' ? img : img?.url)) || undefined

  const canonical = checkListingUrl(meta['og:url'] ?? meta.canonical ?? '') || checkListingUrl(pageUrl)
  if (canonical) f.url = canonical
  f.platform = 'PropertyGuru'
  for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k]
  return { fields: f, sale }
}

const CORE = ['name', 'rent', 'bedrooms']
const DETAIL = ['name', 'rent', 'bedrooms', 'bathrooms', 'address', 'lat', 'type', 'furnishing', 'facilities', 'photo']

/** The whole job for one pasted link: check, fetch, parse, and say how it went. */
export async function previewListing(raw, opts = {}) {
  const url = checkListingUrl(raw)
  if (!url) return { outcome: 'invalid' }
  const page = await (opts.fetchHead ?? fetchListingHead)(url, opts)
  if (page.kind === 'blocked') return { outcome: 'blocked', fields: { url, platform: 'PropertyGuru' } }
  if (page.kind === 'failed') return { outcome: 'failed', reason: page.reason, fields: { url, platform: 'PropertyGuru' } }
  const { fields, sale } = parseListing(page.html, page.url)
  if (!fields.url) fields.url = url
  const got = DETAIL.filter((k) => fields[k] !== undefined)
  const outcome = !got.length ? 'empty' : CORE.every((k) => fields[k] !== undefined) ? 'ok' : 'partial'
  return { outcome, fields, ...(sale ? { note: 'This looks like a sale listing, so the price was not used as rent.' } : {}) }
}

/** Remembers recent answers so pasting the same link twice does not hit PropertyGuru twice. Small and time-limited. */
export function memo(ttlMs = 10 * 60_000, max = 100) {
  const m = new Map()
  return {
    get(k) { const e = m.get(k); if (!e) return undefined; if (e.at + ttlMs < Date.now()) { m.delete(k); return undefined } return e.v },
    set(k, v) { m.delete(k); m.set(k, { at: Date.now(), v }); if (m.size > max) m.delete(m.keys().next().value) },
  }
}

/** Sliding window: at most `max` calls per `windowMs` for each key (an IP address). */
export function limiter(max, windowMs) {
  const hits = new Map()
  return (key) => {
    const now = Date.now(), list = (hits.get(key) ?? []).filter((t) => t > now - windowMs)
    if (list.length >= max) { hits.set(key, list); return Math.ceil((list[0] + windowMs - now) / 1000) } // seconds to wait
    list.push(now); hits.set(key, list)
    if (hits.size > 10_000) hits.delete(hits.keys().next().value) // never grow without bound
    return 0
  }
}
