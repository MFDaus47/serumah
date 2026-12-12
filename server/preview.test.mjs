import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkListingUrl, fetchListingHead, isPrivateIp, limiter, memo, parseListing, previewListing, safeLookup } from './preview.mjs'
import { createApp } from './index.mjs'

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
const LISTING = 'https://www.propertyguru.com.my/property-listing/residensi-contoh-for-rent-by-sample-agent-500000001'

describe('parseListing (saved pages)', () => {
  it('reads everything from a full page with JSON-LD', () => {
    const { fields, sale } = parseListing(fixture('propertyguru-rent.html'), LISTING)
    expect(sale).toBe(false)
    expect(fields).toEqual({
      name: 'Residensi Contoh', rent: 2450, bedrooms: 3, bathrooms: 2,
      address: 'Jalan Contoh 1, Bangsar South, Kuala Lumpur', lat: 3.110512, lng: 101.665201,
      type: 'Condominium', furnishing: 'Partially furnished', facilities: ['Swimming pool', 'Gymnasium', '24 hours security'],
      photo: 'https://my1-cdn.pgimgs.com/listing/500000001/UPHO.100000001.V550.jpg', url: LISTING, platform: 'PropertyGuru',
    })
  })
  it('never copies the agent’s personal details', () => {
    const text = JSON.stringify(parseListing(fixture('propertyguru-rent.html')).fields)
    expect(text).not.toMatch(/Sample Agent|\+60|agent\//)
  })
  it('falls back to Open Graph text when there is no JSON-LD', () => {
    const { fields } = parseListing(fixture('propertyguru-og-only.html'))
    expect(fields).toMatchObject({ name: 'Menara Contoh & Suites', rent: 1900, bedrooms: 2, bathrooms: 1, type: 'Serviced Residence', furnishing: 'Fully furnished' })
    expect(fields.url).toBe('https://www.propertyguru.com.my/property-listing/menara-contoh-for-rent-by-sample-agent-500000002') // tracking tag dropped
    expect(fields.lat).toBeUndefined() // never invents a location
  })
  it('finds nothing on a bot-check page instead of guessing', () => {
    const { fields } = parseListing(fixture('cloudflare-challenge.html'))
    expect(Object.keys(fields)).toEqual(['platform'])
  })
  it('does not treat a sale price as rent', () => {
    const html = fixture('propertyguru-rent.html').replace('LeaseOut', 'Sell').replaceAll('for Rent', 'for Sale')
    const { fields, sale } = parseListing(html)
    expect(sale).toBe(true); expect(fields.rent).toBeUndefined(); expect(fields.bedrooms).toBe(3)
  })
  it('survives broken JSON-LD, odd quoting and hostile text', () => {
    const html = `<head><script type=application/ld+json>{not json</script>
      <meta content="<b>Nice</b> &#x1F3E0; place for Rent at RM 3,000 /mo" name=description>
      <meta property="og:title" content="Room for Rent at <script>x</script>Taman&nbsp;Ujian - A">
      <meta property="og:image" content="javascript:alert(1)"></head>`
    const { fields } = parseListing(html)
    expect(fields.rent).toBe(3000)
    expect(fields.name).toBe('x Taman Ujian') // tags stripped, entities decoded, spaces tidied
    expect(fields.photo).toBeUndefined() // only https images
  })
  it('only reads the <head>', () => {
    const html = '<head><title>t</title></head><body><script type="application/ld+json">{"@type":"Apartment","numberOfBedrooms":9}</script></body>'
    expect(parseListing(html).fields.bedrooms).toBeUndefined()
  })
})

describe('checkListingUrl', () => {
  it('accepts PropertyGuru listing links and cleans them', () => {
    expect(checkListingUrl(LISTING + '?utm_source=wa#photos')).toBe(LISTING)
    expect(checkListingUrl(LISTING.replace('www.', ''))).toBe(LISTING)
    expect(checkListingUrl(LISTING + '/markdown')).toBe(LISTING)
    const BM = 'https://www.propertyguru.com.my/bm/senarai-hartanah/vista-lavender-untuk-disewa-oleh-tommy-yap-500225096'
    expect(checkListingUrl(BM + '?utm_source=wa')).toBe(BM) // the Malay site
    expect(checkListingUrl('https://www.propertyguru.com.my/bm/senarai-hartanah')).toBe('')
    expect(checkListingUrl('  ' + LISTING + '/  ')).toBe(LISTING)
  })
  it.each([
    ['plain http', LISTING.replace('https', 'http')],
    ['another site', 'https://evil.example/property-listing/x'],
    ['a look-alike host', 'https://www.propertyguru.com.my.evil.example/property-listing/x'],
    ['a different port', 'https://www.propertyguru.com.my:8443/property-listing/x'],
    ['credentials in the URL', 'https://a:b@www.propertyguru.com.my/property-listing/x'],
    ['a page that is not a listing', 'https://www.propertyguru.com.my/property-for-rent'],
    ['path tricks', 'https://www.propertyguru.com.my/property-listing/../admin'],
    ['not a string', 42],
  ])('rejects %s', (_, u) => expect(checkListingUrl(u)).toBe(''))
})

describe('isPrivateIp', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '64:ff9b::a9fe:a9fe', 'ff02::1', 'not-an-ip'])(
    'refuses %s', (ip) => expect(isPrivateIp(ip)).toBe(true))
  it.each(['104.18.1.1', '8.8.8.8', '172.32.0.1', '2606:4700::6810:1', '::ffff:8.8.8.8'])('allows %s', (ip) => expect(isPrivateIp(ip)).toBe(false))
  it('safeLookup refuses a name that resolves to a private address', async () => {
    const err = await new Promise((r) => safeLookup('localhost', {}, (e) => r(e)))
    expect(err?.code).toBe('EPRIVATE')
  })
})

// A local stand-in for PropertyGuru. The fetcher still believes it is talking to https://www.propertyguru.com.my:
// we swap only the transport (plain http to this server) and the DNS lookup, so the redirect and size rules run for real.
describe('fetchListingHead', () => {
  let srv, port
  const routes = {
    '/property-listing/ok': (res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(fixture('propertyguru-rent.html')) },
    '/property-listing/gz': (res) => { res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }); res.end(gzipSync(fixture('propertyguru-rent.html'))) },
    '/property-listing/challenge': (res) => { res.writeHead(403, { 'content-type': 'text/html', 'cf-mitigated': 'challenge' }); res.end(fixture('cloudflare-challenge.html')) },
    '/property-listing/hop': (res) => { res.writeHead(301, { location: '/property-listing/ok' }); res.end() },
    '/property-listing/loop': (res) => { res.writeHead(302, { location: '/property-listing/loop' }); res.end() },
    '/property-listing/away': (res) => { res.writeHead(302, { location: 'https://169.254.169.254/latest/meta-data' }); res.end() },
    '/property-listing/json': (res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}') },
    '/property-listing/huge': (res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.write('<head>'); const kb = 'x'.repeat(1024); let n = 0; const t = setInterval(() => { if (n++ > 5000 || !res.write(kb)) { clearInterval(t); res.end() } }, 0) },
    '/property-listing/slow': () => { /* never answers */ },
  }
  beforeAll(async () => {
    srv = createServer((req, res) => (routes[req.url] ?? ((r) => { r.writeHead(404); r.end() }))(res))
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); port = srv.address().port
  })
  afterAll(() => { srv.closeAllConnections(); srv.close() })
  const opts = (limits = {}) => ({
    limits: { totalMs: 2000, maxBytes: 768 * 1024, maxRedirects: 3, ...limits },
    lookup: (h, o, cb) => (o.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)),
    transport: (url, o, cb) => httpRequest(String(url).replace(/^https:/, 'http:'), { ...o, port }, cb),
  })
  const go = (path, limits) => fetchListingHead('https://www.propertyguru.com.my' + path, opts(limits))

  it('reads a page and stops at </head>', async () => {
    const r = await go('/property-listing/ok')
    expect(r.kind).toBe('page'); expect(r.html).toContain('ld+json'); expect(r.html).not.toContain('Page body')
  })
  it('handles gzip', async () => expect((await go('/property-listing/gz')).html).toContain('Residensi Contoh'))
  it('reports a bot check as blocked and goes no further', async () => expect(await go('/property-listing/challenge')).toEqual({ kind: 'blocked', status: 403 }))
  it('follows a same-site redirect', async () => expect((await go('/property-listing/hop')).kind).toBe('page'))
  it('gives up on redirect loops', async () => expect(await go('/property-listing/loop')).toEqual({ kind: 'failed', reason: 'too many redirects' }))
  it('refuses a redirect to anywhere else', async () => expect(await go('/property-listing/away')).toEqual({ kind: 'failed', reason: 'redirected off PropertyGuru' }))
  it('refuses something that is not a web page', async () => expect((await go('/property-listing/json')).reason).toBe('not a web page'))
  it('stops reading at the size cap', async () => {
    const r = await go('/property-listing/huge', { maxBytes: 64 * 1024 })
    expect(r.kind).toBe('page'); expect(r.html.length).toBeLessThan(80 * 1024)
  })
  it('times out', async () => expect(await go('/property-listing/slow', { totalMs: 300 })).toEqual({ kind: 'failed', reason: 'PropertyGuru took too long to answer' }))
  it('never connects to a private address, even if DNS says so', async () => {
    const r = await fetchListingHead('https://www.propertyguru.com.my/property-listing/ok', { ...opts(), lookup: (h, o, cb) => safeLookup('localhost', o, cb) })
    expect(r).toEqual({ kind: 'failed', reason: 'refused a private address' })
  })
})

describe('previewListing', () => {
  const page = (html) => async (url) => ({ kind: 'page', html, url })
  it('says ok when the core fields are there', async () => expect((await previewListing(LISTING, { fetchHead: page(fixture('propertyguru-rent.html')) })).outcome).toBe('ok'))
  it('says partial when only some are', async () => {
    const r = await previewListing(LISTING, { fetchHead: page('<head><meta property="og:image" content="https://x.test/a.jpg"></head>') })
    expect(r.outcome).toBe('partial'); expect(r.fields).toMatchObject({ photo: 'https://x.test/a.jpg', url: LISTING })
  })
  it('says empty but keeps the link when nothing is found', async () => {
    const r = await previewListing(LISTING, { fetchHead: page('<head><title>PropertyGuru</title></head>') })
    expect(r).toEqual({ outcome: 'empty', fields: { url: LISTING, platform: 'PropertyGuru' } })
  })
  it('keeps the link when blocked', async () => {
    expect(await previewListing(LISTING, { fetchHead: async () => ({ kind: 'blocked', status: 403 }) })).toEqual({ outcome: 'blocked', fields: { url: LISTING, platform: 'PropertyGuru' } })
  })
  it('refuses links it will not fetch without touching the network', async () => {
    let called = false
    expect(await previewListing('http://127.0.0.1/', { fetchHead: async () => { called = true } })).toEqual({ outcome: 'invalid' })
    expect(called).toBe(false)
  })
})

describe('limiter and memo', () => {
  it('limits each key separately', () => {
    const l = limiter(2, 60_000)
    expect([l('a'), l('a'), l('b')]).toEqual([0, 0, 0]); expect(l('a')).toBeGreaterThan(0)
  })
  it('forgets the oldest entry past its size', () => {
    const m = memo(60_000, 2); m.set('a', 1); m.set('b', 2); m.set('c', 3)
    expect([m.get('a'), m.get('b'), m.get('c')]).toEqual([undefined, 2, 3])
  })
})

describe('POST /api/preview', () => {
  let dir, srv, base, calls = 0
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'rf-pv-'))
    const preview = async (url) => { calls++; return { outcome: 'ok', fields: { url, name: 'X' } } }
    srv = createApp({ dataDir: dir, accessCode: 'letmein', preview })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`
  })
  afterAll(() => { srv.close(); rmSync(dir, { recursive: true, force: true }) })
  const post = (body, code = 'letmein') => fetch(base + '/api/preview', { method: 'POST', headers: { 'x-access-code': code, 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })

  it('is behind the access code', async () => expect((await post({ url: LISTING }, 'nope')).status).toBe(401))
  it('rejects links it will not fetch', async () => {
    expect((await post({ url: 'http://169.254.169.254/' })).status).toBe(400)
    expect((await post('not json')).status).toBe(400)
    // the 4 KB body cap: the server stops reading, so the request ends with an error status or a closed connection
    expect(await post({ url: 'x'.repeat(10_000) }).then((r) => r.status, () => 'closed')).not.toBe(200)
  })
  it('answers, and remembers the cleaned link so a repeat does not fetch again', async () => {
    const a = await (await post({ url: LISTING + '?utm_source=a' })).json()
    const b = await (await post({ url: LISTING + '?utm_source=b' })).json()
    expect(a).toEqual({ outcome: 'ok', fields: { url: LISTING, name: 'X' } }); expect(b).toEqual(a); expect(calls).toBe(1)
  })
  it('rate limits each visitor', async () => {
    let last
    for (let i = 0; i < 25; i++) last = await post({ url: `${LISTING}-${i}` })
    expect(last.status).toBe(429); expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0)
  })
})
