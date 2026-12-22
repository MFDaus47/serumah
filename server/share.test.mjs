import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from './index.mjs'
import { renderShare, miniMap, esc } from './share.mjs'

const listing = (o = {}) => ({
  id: 'p1', name: 'Vista Lavender', address: 'Jalan 1, Bangsar', area: 'Bangsar', rent: 1900, type: 'Condominium', arrangement: 'whole', bedrooms: 3, bathrooms: 2, furnishing: 'Fully furnished',
  facilities: ['Pool', 'Gym'], depositSecurity: 3800, depositAdvance: 1900, depositUtility: 500, otherCharges: 0, minTenancy: 6, available: '2027-01-15', utilitiesIncluded: false, internetIncluded: true,
  lat: 3.1275, lng: 101.6735, url: 'https://www.propertyguru.com.my/property-listing/x-1', photos: [], notes: 'SECRET-NOTE we think the landlord is desperate', status: 'Likely', favourite: true, contacted: true, viewed: true, demo: false, ...o,
})

describe('share page', () => {
  it('shows the listing facts', () => {
    const h = renderShare(listing())
    for (const t of ['Vista Lavender', 'RM1,900', 'Condominium', 'Fully furnished', 'Pool', 'RM3,800', 'Bangsar', '2027-01-15', 'Not included', 'Included']) expect(h).toContain(t)
    expect(h).toContain('/tiles/16/') // a map from our own tile cache, so no script
    expect(h).toContain('noindex')
  })
  it('never includes the group’s private fields', () => {
    const h = renderShare(listing())
    for (const t of ['SECRET-NOTE', 'desperate', 'Likely', 'favourite', 'contacted', 'Housemate']) expect(h.toLowerCase()).not.toContain(t.toLowerCase())
  })
  it('has no script and escapes every piece of text', () => {
    const evil = '<img src=x onerror=alert(1)>"\'&'
    const h = renderShare(listing({ name: evil, address: evil, area: evil, type: evil, furnishing: evil, available: evil, facilities: [evil], url: 'https://a.example/?q="><script>x</script>' }))
    expect(h).not.toContain('<script'); expect(h).not.toContain('<img src=x'); expect(h).not.toMatch(/onerror=alert\(1\)>/)
    expect(esc(evil)).toBe('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;')
  })
  it('only links to web addresses and only shows real images', () => {
    const h = renderShare(listing({ url: 'javascript:alert(1)', photos: ['javascript:alert(1)', 'http://insecure.example/a.jpg', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/jpeg;base64,/9j/4AAQ', 'https://cdn.example/a.jpg'] }))
    expect(h).not.toContain('javascript:'); expect(h).not.toContain('insecure.example'); expect(h).not.toContain('text/html')
    expect(h).toContain('data:image/jpeg;base64,/9j/4AAQ'); expect(h).toContain('https://cdn.example/a.jpg')
  })
  it('shows every link and the street photo, but never an estimated deposit', () => {
    const h = renderShare(listing({ links: ['https://www.mudah.my/a.htm', 'javascript:alert(1)'], photos: ['https://cdn.example/room.jpg'], street: 'data:image/jpeg;base64,/9j/4AAQ', streetCredit: 'Photo: amy on Mapillary', depositUtility: 0 }))
    expect(h).toContain('href="https://www.propertyguru.com.my/property-listing/x-1"'); expect(h).toContain('href="https://www.mudah.my/a.htm"'); expect(h).not.toContain('javascript:')
    expect(h.indexOf('room.jpg')).toBeLessThan(h.indexOf('data:image/jpeg')) // room photos first
    expect(h).toContain('href="https://www.mapillary.com"'); expect(h).not.toContain('Utility deposit')
  })
  it('credits Mapillary when the notes say a photo came from there, without showing the notes', () => {
    const photos = ['data:image/jpeg;base64,/9j/4AAQ']
    const h = renderShare(listing({ photos, notes: 'Quiet street.\nPhoto: amy on Mapillary (CC BY-SA 4.0) https://www.mapillary.com/app/?pKey=1002' }))
    expect(h).toContain('href="https://www.mapillary.com"'); expect(h).toContain('CC BY-SA 4.0')
    expect(h).not.toContain('Quiet street'); expect(h).not.toContain('amy') // the notes stay private
    expect(renderShare(listing({ photos }))).not.toContain('Mapillary') // no credit when nothing came from there
  })
  it('copes with a listing that is nearly empty, and with a place outside the Klang Valley', () => {
    expect(renderShare({ id: 'x' })).toContain('Listing')
    expect(renderShare(listing({ lat: 51.5, lng: -0.1 }))).not.toContain('/tiles/') // the tile route would refuse these
  })
  it('puts the pin in the middle of the tile block', () => {
    expect(miniMap(3.1275, 101.6735)).toMatch(/left:calc\(50% - \d+(\.\d)?px\);top:calc\(50% - \d+(\.\d)?px\)/)
  })
})

describe('share links on the server', () => {
  let dir, srv, base
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'rf-share-'))
    srv = createApp({ dataDir: join(dir, 'db'), accessCode: 'letmein', distDir: dir })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`
  })
  afterAll(() => { srv.close(); rmSync(dir, { recursive: true, force: true }) })
  const call = (path, method = 'GET', body, code = 'letmein') => fetch(base + path, { method, body: body && JSON.stringify(body), headers: { 'x-access-code': code, 'content-type': 'application/json' } })
  const save = async (props) => { const { rev } = await (await call('/api/state')).json(); return call('/api/state', 'PUT', { rev, state: { tenants: [], workplaces: [], properties: props, settings: {}, scenarios: [], commutes: {}, walk: {} } }) }

  it('makes a link only for a saved listing, and only for people with the code', async () => {
    expect((await call('/api/share', 'POST', { propertyId: 'p1' })).status).toBe(404) // nothing saved yet
    expect((await save([listing()])).status).toBe(200)
    expect((await call('/api/share', 'POST', { propertyId: 'p1' }, 'wrong')).status).toBe(401)
    expect((await call('/api/share', 'POST', {})).status).toBe(400)
  })
  it('opens without the code, gives the same address each time, and stops when switched off', async () => {
    const { token } = await (await call('/api/share', 'POST', { propertyId: 'p1' })).json()
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/)
    expect((await (await call('/api/share', 'POST', { propertyId: 'p1' })).json()).token).toBe(token)
    expect(await (await call('/api/share')).json()).toEqual({ p1: token })
    const page = await fetch(`${base}/share/${token}`) // no access code
    expect(page.status).toBe(200); expect(page.headers.get('content-type')).toContain('text/html'); expect(page.headers.get('cache-control')).toBe('no-store')
    const html = await page.text(); expect(html).toContain('Vista Lavender'); expect(html).not.toContain('SECRET-NOTE')
    expect((await call('/api/share', 'DELETE', { propertyId: 'p1' })).status).toBe(200)
    expect((await fetch(`${base}/share/${token}`)).status).toBe(404)
    expect(await (await call('/api/share')).json()).toEqual({})
  })
  it('a new link after switching off is a different address', async () => {
    const a = (await (await call('/api/share', 'POST', { propertyId: 'p1' })).json()).token
    await call('/api/share', 'DELETE', { propertyId: 'p1' })
    expect((await (await call('/api/share', 'POST', { propertyId: 'p1' })).json()).token).not.toBe(a)
  })
  it('stops showing a listing that was deleted, and survives saves and bad addresses', async () => {
    const { token } = await (await call('/api/share', 'POST', { propertyId: 'p1' })).json()
    await save([listing({ rent: 2000 })]); expect(await (await fetch(`${base}/share/${token}`)).text()).toContain('RM2,000') // saving does not break the link
    await save([]); expect((await fetch(`${base}/share/${token}`)).status).toBe(404)
    for (const bad of ['short', 'x'.repeat(24), 'a%2Fb'.repeat(5), 'a'.repeat(100)]) expect((await fetch(`${base}/share/${bad}`)).status).toBe(404)
    expect(readFileSync(join(dir, 'db', 'shares.json'), 'utf8')).toContain(token)
  })
})
