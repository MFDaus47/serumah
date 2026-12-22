import { describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from './index.mjs'
import { streetPhotoFile, streetPhotos } from './streetphotos.mjs'

// The spot being looked at. A camera "m metres south" looking north (heading 0) is looking straight at it.
const AT = { lat: 3.15, lng: 101.65 }
const south = (m) => ({ type: 'Point', coordinates: [AT.lng, AT.lat - m / 111320] })
const rec = (id, m, heading, extra = {}) => ({ id, thumb_256_url: `https://cdn.test/${id}.jpg`, computed_geometry: south(m), computed_compass_angle: heading, captured_at: Date.UTC(2024, 5, 1), creator: { username: 'amy', id: '1' }, is_pano: false, ...extra })
const graph = (...data) => async () => new Response(JSON.stringify({ data }))

describe('streetPhotos (Mapillary photos around a spot)', () => {
  it('asks for photos within 50 m, with the token in a header and never in the address', async () => {
    const seen = []
    await streetPhotos({ token: 'SECRET', ...AT, fetchImpl: async (u, init) => { seen.push([new URL(u), init]); return new Response('{"data":[]}') } })
    const [u, init] = seen[0]
    expect(u.origin + u.pathname).toBe('https://graph.mapillary.com/images')
    expect(Object.fromEntries(['lat', 'lng', 'radius', 'limit'].map((k) => [k, u.searchParams.get(k)]))).toEqual({ lat: '3.15', lng: '101.65', radius: '50', limit: '50' })
    expect(u.searchParams.get('fields')).toContain('thumb_256_url')
    expect(init.headers.Authorization).toBe('OAuth SECRET')
    expect(u.href).not.toContain('SECRET')
  })

  it('keeps pictures that look at the spot from 6 to 50 m, best first (about 25 m shows a whole front)', async () => {
    const r = await streetPhotos({ token: 't', ...AT, fetchImpl: graph(
      rec('1001', 40, 0), // far but looking at it
      rec('1002', 25, 0), // best
      rec('1003', 25, 180), // looking away
      rec('1004', 25, 90), // looking along the street
      rec('1005', 30, 40), // 40 degrees off: still in view
      rec('1006', 3, 0), // standing at the wall
      rec('1007', 25, 0, { is_pano: true }), // a flattened 360 picture
      rec('1008', 25, 0, { computed_geometry: undefined, geometry: undefined }), // no position
      rec('1009', 25, undefined, { computed_compass_angle: undefined }), // no heading
      rec('1010', 22, undefined, { computed_compass_angle: undefined, compass_angle: 5 }), // only the camera's own heading
      rec('1011', 25, 0, { computed_geometry: undefined, geometry: south(24) }), // only the camera's own position
    ) })
    expect(r.map((x) => x.id)).toEqual(['1002', '1011', '1010', '1005', '1001'])
    expect(r[0]).toEqual({ id: '1002', thumb: 'https://cdn.test/1002.jpg', m: 25, by: 'amy', year: 2024 })
  })

  it('drops a bad id or a picture link that is not https, tidies the contributor name, and gives at most 12', async () => {
    const r = await streetPhotos({ token: 't', ...AT, fetchImpl: graph(
      rec('x1', 25, 0), rec('3001', 25, 0, { thumb_256_url: 'http://cdn.test/a.jpg' }), rec('3002', 25, 0, { thumb_256_url: 'javascript:alert(1)' }),
      rec('3003', 25, 0, { creator: { username: `  Amy\n\tLee ${'z'.repeat(80)}` } }),
      ...Array.from({ length: 30 }, (_, i) => rec(String(4000 + i), 20 + i, 0)),
    ) })
    expect(r).toHaveLength(12)
    expect(r.map((x) => x.id)).not.toContain('x1'); expect(r.map((x) => x.id)).not.toContain('3001'); expect(r.map((x) => x.id)).not.toContain('3002')
    const lee = r.find((x) => x.id === '3003'); expect(lee.by.startsWith('Amy Lee zzz')).toBe(true); expect(lee.by.length).toBeLessThanOrEqual(40)
  })

  it('passes on the status when Mapillary refuses, treats a reply with nothing in it as no photos, and a garbled one as trouble', async () => {
    await expect(streetPhotos({ token: 't', ...AT, fetchImpl: async () => new Response('{}', { status: 401 }) })).rejects.toMatchObject({ status: 401 })
    expect(await streetPhotos({ token: 't', ...AT, fetchImpl: async () => new Response('{}') })).toEqual([])
    await expect(streetPhotos({ token: 't', ...AT, fetchImpl: async () => new Response('<html>') })).rejects.toMatchObject({ status: 502 })
  })
})

describe('streetPhotoFile (one picture, to save with a listing)', () => {
  const jpeg = [0xff, 0xd8, 0xff, 1, 2]
  const picture = (bytes = jpeg, type = 'image/jpeg') => new Response(Buffer.from(bytes), { headers: { 'content-type': type } })
  it('asks Mapillary for the picture link with the token, then fetches the picture without it', async () => {
    const calls = []
    const fetchImpl = async (u, init) => { calls.push([String(u), init]); return calls.length === 1 ? new Response(JSON.stringify({ id: '1002', thumb_1024_url: 'https://cdn.test/big.jpg' })) : picture() }
    const f = await streetPhotoFile({ token: 'SECRET', id: '1002', fetchImpl })
    expect(calls[0][0]).toBe('https://graph.mapillary.com/1002?fields=thumb_1024_url')
    expect(calls[0][1].headers.Authorization).toBe('OAuth SECRET')
    expect(calls[1][0]).toBe('https://cdn.test/big.jpg')
    expect(JSON.stringify(calls[1][1] ?? {})).not.toContain('SECRET') // the picture host never sees the token
    expect(f.type).toBe('image/jpeg'); expect([...f.bytes]).toEqual(jpeg)
  })
  it('refuses an id that is not digits, a link that is not https, a reply that is not an image and a huge file', async () => {
    let n = 0
    await expect(streetPhotoFile({ token: 't', id: '../x', fetchImpl: async () => { n++; return picture() } })).rejects.toMatchObject({ status: 400 })
    expect(n).toBe(0) // nothing was asked of anyone
    const withLink = (link, then) => async () => (n++ === 0 ? new Response(JSON.stringify({ thumb_1024_url: link })) : then)
    await expect(streetPhotoFile({ token: 't', id: '12345', fetchImpl: withLink('http://cdn.test/a.jpg', picture()) })).rejects.toMatchObject({ status: 502 })
    n = 0; await expect(streetPhotoFile({ token: 't', id: '12345', fetchImpl: withLink('https://cdn.test/a.jpg', picture([1, 2], 'text/html')) })).rejects.toMatchObject({ status: 502 })
    n = 0; await expect(streetPhotoFile({ token: 't', id: '12345', fetchImpl: withLink('https://cdn.test/a.jpg', picture(Buffer.alloc(6 * 1048576 + 1))) })).rejects.toMatchObject({ status: 502 })
  })
})

describe('street photo routes', () => {
  const mk = (dir, extra) => { const a = createApp({ dataDir: dir, ...extra }); return new Promise((r) => a.listen(0, '127.0.0.1', () => r(a))) }
  const post = (a, path, b) => fetch(`http://127.0.0.1:${a.address().port}/api/${path}`, { method: 'POST', body: JSON.stringify(b) })
  it('stays off without a token, refuses bad input, never leaks the token, keeps nothing on disk and limits one visitor', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rf-street-'))
    const off = await mk(dir, {})
    expect((await (await post(off, 'streetphotos', AT)).json()).off).toBe(true)
    expect((await (await post(off, 'streetphoto', { id: '12345' })).json()).off).toBe(true); off.close()

    const on = await mk(dir, { mapillaryToken: 'SECRET-TOKEN', mapillaryFetch: graph(rec('1002', 25, 0)) })
    const ok = await post(on, 'streetphotos', AT); expect(ok.status).toBe(200); expect((await ok.json()).results.map((x) => x.id)).toEqual(['1002'])
    for (const b of [{}, { lat: '3', lng: 101 }, { lat: 91, lng: 0 }, { lat: 3, lng: 181 }]) expect((await post(on, 'streetphotos', b)).status).toBe(400)
    for (const b of [{}, { id: 12345 }, { id: '12a' }, { id: '1'.repeat(40) }]) expect((await post(on, 'streetphoto', b)).status).toBe(400)
    let last; for (let i = 0; i < 32; i++) last = await post(on, 'streetphotos', AT)
    expect(last.status).toBe(503); expect((await last.json()).code).toBe('busy') // 503, not 429: the app reads 429 as a wrong access code
    on.close()

    const bad = await mk(dir, { mapillaryToken: 'SECRET-TOKEN', mapillaryFetch: async () => new Response('{}', { status: 403 }) })
    const rb = await post(bad, 'streetphotos', AT), txt = await rb.text()
    expect(rb.status).toBe(503); expect(txt).not.toContain('SECRET-TOKEN'); expect(JSON.parse(txt).code).toBe('refused'); bad.close()
    expect(readdirSync(dir)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })
  it('hands over one picture as an image', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rf-street-'))
    let n = 0
    const app = await mk(dir, { mapillaryToken: 't', mapillaryFetch: async () => (n++ === 0 ? new Response(JSON.stringify({ thumb_1024_url: 'https://cdn.test/big.jpg' })) : new Response(Buffer.from([0xff, 0xd8, 0xff, 9]), { headers: { 'content-type': 'image/jpeg' } })) })
    const r = await post(app, 'streetphoto', { id: '1002' })
    expect(r.status).toBe(200); expect(r.headers.get('content-type')).toBe('image/jpeg'); expect([...Buffer.from(await r.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 9])
    app.close(); rmSync(dir, { recursive: true, force: true })
  })
})
