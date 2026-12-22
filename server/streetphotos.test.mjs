import { describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from './index.mjs'
import { bestStreetPhoto, streetPhotoFile, streetPhotos } from './streetphotos.mjs'

// The spot being looked at. A camera "m metres south" looking north (heading 0) is looking straight at it.
const AT = { lat: 3.15, lng: 101.65 }
const south = (m) => ({ type: 'Point', coordinates: [AT.lng, AT.lat - m / 111320] })
const rec = (id, m, heading, extra = {}) => ({ id, thumb_256_url: `https://cdn.test/${id}.jpg`, computed_geometry: south(m), computed_compass_angle: heading, captured_at: Date.UTC(2024, 5, 1), creator: { username: 'amy', id: '1' }, is_pano: false, ...extra })
// A pretend Mapillary that behaves like the real one: a box search answers with what is inside the box, asking for ids answers
// with those photos, and each reply carries only the fields asked for.
const answer = (data, link) => {
  const u = new URL(link), ids = u.searchParams.get('image_ids')?.split(','), fields = u.searchParams.get('fields').split(',')
  const [w, s, e, n] = (u.searchParams.get('bbox') ?? '').split(',').map(Number)
  const inside = (r) => { const p = (r.computed_geometry ?? r.geometry)?.coordinates; return !p || (p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= n) }
  return new Response(JSON.stringify({ data: data.filter((r) => (ids ? ids.includes(r.id) : inside(r))).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k === 'id' || fields.includes(k)))) }))
}
const graph = (...data) => async (link) => answer(data, link)

describe('streetPhotos (Mapillary photos around a spot)', () => {
  const at = (s, e = 0) => ({ type: 'Point', coordinates: [AT.lng + e / (111320 * Math.cos((AT.lat * Math.PI) / 180)), AT.lat - s / 111320] })
  const half = (u) => { const [w, s, e, n] = u.searchParams.get('bbox').split(',').map(Number); return [Math.round(((n - s) / 2) * 111320), Math.round(((e - w) / 2) * 111320 * Math.cos((AT.lat * Math.PI) / 180)), (w + e) / 2, (s + n) / 2] }
  // records 12 m apart in two rows: 14 different views, all close
  const many = Array.from({ length: 14 }, (_, i) => rec(String(500 + i), 0, 0, { computed_geometry: at(20 + 15 * (i % 2), -36 + 12 * Math.floor(i / 2)) }))
  const spy = (data) => { const seen = [], fetchImpl = async (link, init) => { seen.push([new URL(link), init]); return answer(data, link) }; return { seen, fetchImpl } }

  it('looks close first, then asks for picture links of the chosen 12 only, with the token in a header and never in the address', async () => {
    const { seen, fetchImpl } = spy(many)
    const r = await streetPhotos({ token: 'SECRET', ...AT, fetchImpl })
    expect(r).toHaveLength(12); expect(seen).toHaveLength(2)
    const [[u], [links]] = seen
    expect(u.origin + u.pathname).toBe('https://graph.mapillary.com/images')
    expect(half(u).slice(0, 2)).toEqual([50, 50]); expect(half(u)[2]).toBeCloseTo(AT.lng, 6); expect(half(u)[3]).toBeCloseTo(AT.lat, 6)
    expect(u.searchParams.get('limit')).toBe('2000')
    expect(u.searchParams.get('fields')).not.toContain('thumb') // links for thousands of photos would take too long
    expect(links.searchParams.get('image_ids').split(',')).toEqual(r.map((x) => x.id))
    expect(links.searchParams.get('fields')).toBe('id,thumb_256_url,creator')
    for (const [url, init] of seen) { expect(init.headers.Authorization).toBe('OAuth SECRET'); expect(url.href).not.toContain('SECRET') }
  })

  it('widens to 150 m only when the close box gives fewer than 12, and keeps the close ones first', async () => {
    const { seen, fetchImpl } = spy([rec('1', 40, 180), rec('2', 120, 0)]) // close but looking away; far but looking at it
    const r = await streetPhotos({ token: 't', ...AT, fetchImpl })
    expect(r.map((x) => x.id)).toEqual(['1', '2'])
    expect(seen.slice(0, 2).map(([u]) => half(u)[0])).toEqual([50, 150])
    expect(seen).toHaveLength(3)
  })

  it('still shows the close ones when the wide search fails; with nothing close it passes the failure on', async () => {
    const failsWide = (data) => async (link) => { const u = new URL(link); return u.searchParams.has('bbox') && half(u)[0] > 100 ? new Response('{}', { status: 500 }) : answer(data, link) }
    expect((await streetPhotos({ token: 't', ...AT, fetchImpl: failsWide([rec('1', 25, 0)]) })).map((x) => x.id)).toEqual(['1'])
    await expect(streetPhotos({ token: 't', ...AT, fetchImpl: failsWide([]) })).rejects.toMatchObject({ status: 500 })
  })

  it('offers pictures looking at the spot first, then the others, then 360 ones, nearest to 25 m first in each', async () => {
    const r = await streetPhotos({ token: 't', ...AT, fetchImpl: graph(
      rec('1001', 45, 0), // looking at it, further off
      rec('1002', 25, 0), // best
      rec('1003', 40, 180), // looking away: a car's camera often is, so still offered
      rec('1004', 25, 90, { computed_geometry: at(25, 20) }), // looking along the street
      rec('1007', 25, 0, { computed_geometry: at(25, -20), is_pano: true }), // a flattened 360 picture
      rec('1008', 25, 0, { computed_geometry: undefined, geometry: undefined }), // no position
      rec('1009', 48, undefined, { computed_compass_angle: undefined }), // no heading
      rec('1012', 0, 0, { computed_geometry: at(140, 100) }), // inside the wide box, but 172 m away
    ) })
    expect(r.map((x) => x.id)).toEqual(['1002', '1001', '1004', '1003', '1009', '1007'])
    expect(r[0]).toEqual({ id: '1002', thumb: 'https://cdn.test/1002.jpg', m: 25, by: 'amy', year: 2024 })
    expect(r.at(-1).pano).toBe(true)
  })

  it('thins out frames of one drive: one per 10 m looking the same way', async () => {
    const r = await streetPhotos({ token: 't', ...AT, fetchImpl: graph(...Array.from({ length: 10 }, (_, i) => rec(String(100 + i), 20 + i * 3, 0)), rec('200', 26, 180)) })
    expect(r.map((x) => x.id)).toEqual(['102', '106', '200'])
  })

  it('drops a bad id or a picture link that is not https, and tidies the contributor name', async () => {
    const r = await streetPhotos({ token: 't', ...AT, fetchImpl: graph(
      rec('x1', 10, 0),
      rec('3001', 0, 0, { computed_geometry: at(25, 30), thumb_256_url: 'http://cdn.test/a.jpg' }),
      rec('3002', 0, 0, { computed_geometry: at(25, -30), thumb_256_url: 'javascript:alert(1)' }),
      rec('3003', 25, 0, { creator: { username: `  Amy\n\tLee ${'z'.repeat(80)}` } }),
    ) })
    expect(r.map((x) => x.id)).toEqual(['3003'])
    expect(r[0].by.startsWith('Amy Lee zzz')).toBe(true); expect(r[0].by.length).toBeLessThanOrEqual(40)
  })

  it('passes on the status when Mapillary refuses, and treats a reply without a photo list as trouble, not as "no photos"', async () => {
    await expect(streetPhotos({ token: 't', ...AT, fetchImpl: async () => new Response('{}', { status: 401 }) })).rejects.toMatchObject({ status: 401 })
    await expect(streetPhotos({ token: 't', ...AT, fetchImpl: async () => new Response('{}') })).rejects.toMatchObject({ status: 502 })
    await expect(streetPhotos({ token: 't', ...AT, fetchImpl: async () => new Response('<html>') })).rejects.toMatchObject({ status: 502 })
    const { seen, fetchImpl } = spy([])
    expect(await streetPhotos({ token: 't', ...AT, fetchImpl })).toEqual([])
    expect(seen.some(([u]) => u.searchParams.has('image_ids'))).toBe(false) // nothing chosen, nothing to ask for
  })
})

describe('bestStreetPhoto (the one that shows the building best)', () => {
  // A detection's outline the way Mapillary sends it: a one-layer Mapbox vector tile, base64. Here a rectangle, in shares of the picture.
  const bytes = (...xs) => xs.flat()
  const varint = (n) => { const out = []; do { out.push(n > 127 ? (n % 128) | 128 : n); n = Math.floor(n / 128) } while (n); return out }
  const field = (no, body) => bytes(varint(no * 8 + 2), varint(body.length), body), zig = (n) => varint(n < 0 ? -n * 2 - 1 : n * 2)
  const box = (x0, y0, x1, y1) => {
    const [a, b, c, d] = [x0, y0, x1, y1].map((v) => Math.round(v * 4096))
    const cmds = bytes(varint(9), zig(a), zig(b), varint(8 * 3 + 2), zig(c - a), zig(0), zig(0), zig(d - b), zig(a - c), zig(0), varint(15))
    return Buffer.from(field(3, bytes(field(1, [109]), field(2, bytes([24, 3], field(4, cmds))), varint(5 * 8), varint(4096)))).toString('base64')
  }
  const building = (...b) => ({ value: 'construction--structure--building', geometry: box(...b) }), sky = { value: 'nature--sky', geometry: box(0, 0, 1, 0.2) }
  const at = (s, e) => ({ computed_geometry: { type: 'Point', coordinates: [AT.lng + e / 111150, AT.lat - s / 111320] } })
  /** photos: { id: [quality, detections] }, each its own view of the spot. */
  const world = (photos, extra = {}) => {
    const recs = Object.entries(photos).map(([id, [quality_score]], i) => rec(id, 0, 0, { ...at(25, -40 + i * 15), quality_score, ...extra[id] })), list = graph(...recs), seen = []
    return { seen, fetchImpl: async (link, init) => {
      const u = new URL(link), id = u.pathname.match(/^\/(\d+)\/detections$/)?.[1]; seen.push(u.pathname)
      if (!id) return list(link, init)
      const d = photos[id][1]; return d ? new Response(JSON.stringify({ data: d })) : new Response('{}', { status: 500 })
    } }
  }
  const best = (w) => bestStreetPhoto({ token: 't', ...AT, fetchImpl: w.fetchImpl })

  it('takes the picture with the most building in the middle, weighed by Mapillary’s quality score', async () => {
    const r = await best(world({ 11: [0.6, [building(0, 0.3, 0.3, 0.8), sky]], 12: [0.6, [building(0.2, 0.2, 0.9, 0.9), sky]], 13: [0.35, [building(0.2, 0.2, 0.95, 0.95), sky]] }))
    expect(r).toMatchObject({ id: '12', by: 'amy', thumb: 'https://cdn.test/12.jpg' })
  })
  it('counts overlapping outlines once', async () => {
    const half = building(0.3, 0.3, 0.6, 0.8)
    expect((await best(world({ 11: [0.6, [half, half, half, sky]], 12: [0.6, [building(0.2, 0.2, 0.9, 0.9), sky]] }))).id).toBe('12')
  })
  it('refuses poor pictures, train tracks, indoors (no sky), 360 ones, and streets with hardly any building', async () => {
    const big = building(0.1, 0.1, 0.9, 0.9)
    const w = world({ 11: [0.13, [big, sky]], 12: [0.6, [big, sky, { value: 'construction--flat--rail-track', geometry: box(0.4, 0.8, 0.6, 1) }]], 13: [0.6, [big]], 14: [0.6, [big, sky]], 15: [0.6, [building(0, 0, 0.2, 0.2), sky]] }, { 14: { is_pano: true } })
    expect(await best(w)).toBeNull()
    expect(w.seen.filter((p) => /detections/.test(p)).sort()).toEqual(['/12/detections', '/13/detections', '/15/detections']) // the poor and the 360 ones are not even looked at
  })
  it('one picture that cannot be rated does not spoil the rest; when none can, it passes the failure on instead of saying "none"', async () => {
    expect((await best(world({ 11: [0.6, null], 12: [0.6, [building(0.2, 0.2, 0.9, 0.9), sky]] }))).id).toBe('12')
    await expect(best(world({ 11: [0.6, null] }))).rejects.toMatchObject({ status: 500 })
    expect(await best(world({}))).toBeNull()
  })
  it('reads nothing from an outline it does not understand', async () => {
    expect(await best(world({ 11: [0.6, [{ value: 'construction--structure--building', geometry: 'AAAA' }, { value: 'construction--structure--building' }, sky]] }))).toBeNull()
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
    const one = await post(on, 'streetphotos', { ...AT, best: true }); expect(one.status).toBe(200); expect((await one.json()).results).toEqual([]) // nothing rated good enough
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
