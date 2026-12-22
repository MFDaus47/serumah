import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, gate } from './index.mjs'
import { nextTypicalDay, paced, peakTimes, reachRanges, searchPlaces } from './traffic.mjs'
import { fromCsv, parseCsv, toCsv } from './csv.mjs'
import { TABLES } from './db.mjs'

const state = () => ({
  tenants: [{ id: 't1', name: 'Sam, "the" one', status: 'Likely', workplaceId: '', notes: 'line1\nline2', way: 'train', maxMin: 45, maxKm: 18 }],
  workplaces: [{ id: 'w1', name: 'HQ', company: '', address: 'KL', lat: 3.1, lng: 101.6, description: '', hours: '', active: true, color: '#fff', arrive: '09:30', leave: '17:00' }],
  properties: [{ id: 'p1', name: '=HYPERLINK("http://x")', address: '', area: 'Bangsar', rent: 1400, facilities: ['Pool', 'Gym, big'], photos: [], links: ['https://a.com/x', 'https://b.com/y'], depositsExact: true, street: 'data:image/jpeg;base64,AA', streetCredit: 'Photo: amy', streetSig: '3.12000,101.67000', lat: 3.12, lng: 101.67, favourite: true, utilitiesIncluded: false, demo: false }],
  settings: { allowance: 1200, headcount: null }, scenarios: [], commutes: { 'p1|w1|driving': { minutes: 9 } }, walk: {},
})

describe('csv', () => {
  it('round-trips commas, quotes, new lines and unicode', () => {
    const cols = [['a', 's'], ['b', 's']], rows = [{ a: 'x,y', b: 'say "hi"\r\nnext' }, { a: 'héllo 🏠', b: '' }]
    expect(fromCsv(cols, toCsv(cols, rows))).toEqual(rows)
  })
  it('defuses spreadsheet formulas on write and restores them on read', () => {
    const cols = [['a', 's']], text = toCsv(cols, [{ a: '=1+1' }, { a: '-5' }])
    expect(parseCsv(text)[1][0]).toBe("'=1+1") // a spreadsheet shows text, never runs it
    expect(parseCsv(text)[2][0]).toBe('-5') // plain numbers are untouched
    expect(fromCsv(cols, text)).toEqual([{ a: '=1+1' }, { a: '-5' }])
  })
  it('reads quoted, doubled-quote and mixed fields the same way as before', () => {
    expect(parseCsv('a,"b ""c"" d",e\r\n"x\ny",,z')).toEqual([['a', 'b "c" d', 'e'], ['x\ny', '', 'z']])
    expect(parseCsv('\ufeffa,b\n')).toEqual([['a', 'b']])
  })
  it('handles a photo-sized cell', () => {
    const cols = [['j', 'j']], big = ['data:image/jpeg;base64,' + 'A'.repeat(2_000_000)]
    expect(fromCsv(cols, toCsv(cols, [{ j: big }]))[0].j[0]).toHaveLength(big[0].length)
  })
  it('reads numbers, optional numbers, booleans and JSON', () => {
    const cols = [['n', 'n'], ['o', 'N'], ['b', 'b'], ['j', 'j']]
    expect(fromCsv(cols, toCsv(cols, [{ n: 5, b: true, j: ['a,b'] }]))).toEqual([{ n: 5, b: true, j: ['a,b'] }])
  })
})

describe('gate', () => {
  it('never runs more than the limit at once, and runs everyone in the end', async () => {
    const g = gate(2); let now = 0, most = 0
    const task = (i) => g(async () => { now++; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 5)); now--; return i })
    expect(await Promise.all([0, 1, 2, 3, 4, 5].map(task))).toEqual([0, 1, 2, 3, 4, 5])
    expect(most).toBe(2)
  })
  it('frees the slot when a task throws', async () => {
    const g = gate(1)
    await expect(g(async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(await g(async () => 'next')).toBe('next')
  })
})

describe('server', () => {
  let dir, dist, srv, base
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'rf-')); dist = mkdtempSync(join(tmpdir(), 'rf-dist-'))
    writeFileSync(join(dist, 'index.html'), '<h1>app</h1>'); mkdirSync(join(dist, 'assets')); writeFileSync(join(dist, 'assets', 'a.js'), '1')
    writeFileSync(join(dist, '..', 'secret.txt'), 'nope')
    srv = createApp({ dataDir: join(dir, 'db'), accessCode: 'letmein', distDir: dist })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`
  })
  afterAll(() => { srv.close(); rmSync(join(dist, '..', 'secret.txt'), { force: true }); rmSync(dir, { recursive: true, force: true }); rmSync(dist, { recursive: true, force: true }) })
  const call = (path, o = {}, code = 'letmein') => fetch(base + path, { ...o, headers: { 'x-access-code': code, 'content-type': 'application/json' } })

  it('keeps the data locked behind the access code', async () => {
    expect((await call('/api/state', {}, 'wrong')).status).toBe(401)
    expect((await call('/api/health', {}, '')).status).toBe(200)
  })
  it('starts empty, saves, and reads back what it saved', async () => {
    expect((await (await call('/api/state')).json())).toEqual({ rev: 0, state: null })
    expect((await (await call('/api/rev')).json())).toEqual({ rev: 0 })
    const put = await call('/api/state', { method: 'PUT', body: JSON.stringify({ rev: 0, state: state() }) })
    expect(await put.json()).toEqual({ rev: 1 })
    expect((await (await call('/api/rev')).json())).toEqual({ rev: 1 })
    const got = await (await call('/api/state')).json()
    expect(got.rev).toBe(1)
    expect(got.state.tenants[0]).toEqual(state().tenants[0])
    expect(got.state.properties[0].name).toBe('=HYPERLINK("http://x")')
    expect(got.state.properties[0].facilities).toEqual(['Pool', 'Gym, big'])
    expect(got.state.properties[0]).toMatchObject({ links: ['https://a.com/x', 'https://b.com/y'], depositsExact: true, street: 'data:image/jpeg;base64,AA', streetCredit: 'Photo: amy', streetSig: '3.12000,101.67000' })
    expect(got.state.commutes['p1|w1|driving'].minutes).toBe(9)
    expect(readFileSync(join(dir, 'db', 'properties.csv'), 'utf8')).toContain("'=HYPERLINK")
  })
  it('refuses a save made from an old revision, so nobody overwrites a housemate', async () => {
    const r = await call('/api/state', { method: 'PUT', body: JSON.stringify({ rev: 0, state: state() }) })
    expect(r.status).toBe(409); expect((await r.json()).rev).toBe(1)
  })
  it('rejects state that is not shaped like Serumah data', async () => {
    const bad = { ...state(), properties: [{ name: 'no id' }] }
    expect((await call('/api/state', { method: 'PUT', body: JSON.stringify({ rev: 1, state: bad }) })).status).toBe(400)
    expect((await call('/api/state', { method: 'PUT', body: 'not json' })).status).toBe(400)
  })
  it('serves CSV for each table, and only known tables', async () => {
    for (const t of Object.keys(TABLES)) expect((await call('/api/csv/' + t)).status).toBe(200)
    expect((await call('/api/csv/passwd')).status).toBe(404)
  })
  it('serves the app, falls back to it for unknown pages, and never leaves the dist folder', async () => {
    expect(await (await fetch(base + '/')).text()).toContain('app')
    expect(await (await fetch(base + '/listings')).text()).toContain('app')
    expect(await (await fetch(base + '/%2e%2e/secret.txt')).text()).not.toContain('nope')
    expect((await fetch(base + '/')).headers.get('content-security-policy')).toContain("default-src 'self'")
  })
  it('lets cross-origin requests send our origin as Referer, which the OpenStreetMap tile servers require', async () => {
    // same-origin or no-referrer here makes tile.openstreetmap.org answer 403 "Access blocked"
    expect((await fetch(base + '/')).headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
  })
  it('cannot dodge the guess limit by faking X-Forwarded-For behind a proxy', async () => {
    const app = createApp({ dataDir: join(dir, 'db2'), accessCode: 'letmein', distDir: dist, trustProxy: true })
    await new Promise((r) => app.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${app.address().port}/api/state`
    const guess = (i, realIp) => fetch(url, { headers: { 'x-access-code': 'guess' + i, 'x-forwarded-for': `10.0.0.${i}`, 'x-real-ip': realIp } }).then((r) => r.status)
    let last = 0
    for (let i = 0; i < 10; i++) last = await guess(i, '203.0.113.7')
    expect(last).toBe(429) // a new fake X-Forwarded-For each time did not help
    expect(await guess(99, '198.51.100.1')).toBe(401) // a different real visitor is not blocked
    app.close()
  })
  it('slows down people guessing the code', async () => {
    let last = 0
    for (let i = 0; i < 10; i++) last = (await call('/api/state', {}, 'guess' + i)).status
    expect(last).toBe(429)
  })
})

describe('map tile cache', () => {
  let dir, srv, base, calls
  const png = Buffer.from('89504e470d0a1a0a', 'hex')
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'rf-tiles-')); calls = []
    const fetchTile = async (u) => { calls.push(u); return new Response(png, { headers: { 'content-type': 'image/png' } }) }
    srv = createApp({ dataDir: join(dir, 'db'), accessCode: 'x', tilesDir: join(dir, 'tiles'), fetchTile })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`
  })
  afterAll(() => { srv.close(); rmSync(dir, { recursive: true, force: true }) })

  it('fetches a Klang Valley tile once, then serves it from disk', async () => {
    const a = await fetch(base + '/tiles/12/3205/2012.png'), b = await fetch(base + '/tiles/12/3205/2012.png')
    expect(a.status).toBe(200); expect(a.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await b.arrayBuffer())).toEqual(png)
    expect(calls).toEqual(['https://tile.openstreetmap.org/12/3205/2012.png'])
  })
  it('refuses tiles outside the Klang Valley, outside zoom 8-17, and anything that is not a tile', async () => {
    for (const p of ['/tiles/12/0/0.png', '/tiles/3/4/2.png', '/tiles/18/102000/65000.png', '/tiles/12/3205/2012.png.evil']) expect((await fetch(base + p)).status).toBe(404)
    expect(calls.length).toBe(1) // none of those reached OpenStreetMap
  })
  it('stays under its size limit by deleting the oldest tiles', async () => {
    const small = mkdtempSync(join(tmpdir(), 'rf-cap-')), big = Buffer.alloc(60, 1)
    const app = createApp({ dataDir: join(small, 'db'), tilesDir: join(small, 'tiles'), tileCapBytes: 100, fetchTile: async () => new Response(big, { headers: { 'content-type': 'image/png' } }) })
    await new Promise((r) => app.listen(0, '127.0.0.1', r)); const b = `http://127.0.0.1:${app.address().port}`
    for (const y of [2012, 2013, 2014, 2015]) await fetch(`${b}/tiles/12/3205/${y}.png`)
    const left = readdirSync(join(small, 'tiles', '12', '3205'))
    expect(left.length).toBeLessThanOrEqual(1) // 4 x 60 bytes would be 240; the limit is 100
    app.close(); rmSync(small, { recursive: true, force: true })
  })
})

describe('rush-hour drive times (TomTom)', () => {
  const summary = (typical, free, h) => new Response(JSON.stringify({ routes: [{ summary: { travelTimeInSeconds: 1, noTrafficTravelTimeInSeconds: free * 60, historicTrafficTravelTimeInSeconds: typical * 60, ...h } }] }))
  it('picks a Tuesday to Thursday at least two days ahead', () => {
    for (const iso of ['2026-12-11T10:00:00Z', '2026-12-13T22:00:00Z', '2027-01-04T01:00:00Z']) {
      const d = nextTypicalDay(new Date(iso)); expect([2, 3, 4]).toContain(new Date(d + 'T00:00:00Z').getUTCDay())
      expect(Date.parse(d + 'T00:00:00+08:00')).toBeGreaterThan(Date.parse(iso) + 36e5 * 24)
    }
  })
  it('asks to arrive by 8:00 and to leave at 6 pm, and reports empty-road and typical minutes', async () => {
    const urls = [], fetchImpl = async (u) => { urls.push(new URL(u)); return urls.at(-1).searchParams.has('arriveAt') ? summary(29, 15) : summary(24, 14) }
    const r = await peakTimes({ key: 'k', from: { lat: 3.1, lng: 101.6 }, to: { lat: 3.2, lng: 101.7 }, fetchImpl, now: new Date('2026-12-11T10:00:00Z') })
    expect(r).toMatchObject({ toWork: 29, free: 15, home: 24, homeFree: 14, arrive: '08:00', leave: '18:00' })
    const [a, b] = urls.sort((x, y) => +y.searchParams.has('arriveAt') - +x.searchParams.has('arriveAt'))
    expect(a.pathname).toContain('/3.1,101.6:3.2,101.7/'); expect(a.searchParams.get('arriveAt')).toBe(`${r.day}T08:00:00+08:00`)
    expect(b.pathname).toContain('/3.2,101.7:3.1,101.6/'); expect(b.searchParams.get('departAt')).toBe(`${r.day}T18:00:00+08:00`)
    expect(a.searchParams.get('computeTravelTimeFor')).toBe('all')
  })
  it('stays off without a key, never leaks the key, and writes only its cache', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rf-traffic-'))
    const mk = (extra) => { const a = createApp({ dataDir: dir, ...extra }); return new Promise((r) => a.listen(0, '127.0.0.1', () => r(a))) }
    const post = (a) => fetch(`http://127.0.0.1:${a.address().port}/api/traffic`, { method: 'POST', body: JSON.stringify({ from: { lat: 3.1, lng: 101.6 }, to: { lat: 3.2, lng: 101.7 } }) })
    const off = await mk({}); const r0 = await post(off); expect(r0.status).toBe(200); expect((await r0.json()).off).toBe(true); off.close()
    const on = await mk({ tomtomKey: 'SECRET-KEY', trafficFetch: async () => summary(30, 20) })
    const r1 = await post(on); expect(r1.status).toBe(200); expect((await r1.json()).toWork).toBe(30); on.close()
    expect(readdirSync(dir)).toEqual(['rush-cache.json']); expect(readFileSync(join(dir, 'rush-cache.json'), 'utf8')).not.toContain('SECRET-KEY')
    rmSync(join(dir, 'rush-cache.json')) // or the next server would answer from it
    const bad = await mk({ tomtomKey: 'SECRET-KEY', trafficFetch: async () => new Response('{}', { status: 403 }) })
    const rb = await post(bad); const txt = await rb.text(); expect(txt).not.toContain('SECRET-KEY'); expect(JSON.parse(txt).code).toBe('refused'); bad.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('rush-hour times kept on the server (the owner’s choice for a private tool; TomTom’s terms forbid it)', () => {
  const summary = () => new Response(JSON.stringify({ routes: [{ summary: { noTrafficTravelTimeInSeconds: 1200, historicTrafficTravelTimeInSeconds: 1800 } }] }))
  const mk = (dir, trafficFetch) => { const a = createApp({ dataDir: dir, tomtomKey: 'k', tomtomGapMs: 0, trafficFetch }); return new Promise((r) => a.listen(0, '127.0.0.1', () => r(a))) }
  const ask = async (a, lat = 3.2) => (await fetch(`http://127.0.0.1:${a.address().port}/api/traffic`, { method: 'POST', body: JSON.stringify({ from: { lat: 3.1, lng: 101.6 }, to: { lat, lng: 101.7 } }) })).json()
  const tmp = () => mkdtempSync(join(tmpdir(), 'rf-kept-'))

  it('asks TomTom once per trip, across reloads and restarts', async () => {
    const dir = tmp(); let calls = 0
    const tt = async () => { calls++; return summary() }
    const a = await mk(dir, tt)
    const first = await ask(a); expect(calls).toBe(2); expect(first).toMatchObject({ toWork: 30, free: 20 }); expect(first.cached).toBeUndefined()
    expect(await ask(a)).toEqual({ ...first, cached: true }); expect(calls).toBe(2)
    await ask(a, 3.3); expect(calls).toBe(4) // another trip is another question
    a.close()
    const b = await mk(dir, tt); expect((await ask(b)).cached).toBe(true); expect(calls).toBe(4); b.close()
    rmSync(dir, { recursive: true, force: true })
  })
  it('asks again after 30 days, never keeps a failure and shrugs off a damaged file', async () => {
    const dir = tmp(), file = join(dir, 'rush-cache.json'); let calls = 0, fail = true
    const tt = async () => { calls++; return fail ? new Response('{}', { status: 403 }) : summary() }
    writeFileSync(file, '{not json')
    const a = await mk(dir, tt)
    expect((await ask(a)).code).toBe('refused'); fail = false
    expect((await ask(a)).toWork).toBe(30); a.close()
    const kept = JSON.parse(readFileSync(file, 'utf8'))
    for (const e of Object.values(kept)) e.at -= 31 * 86400000
    writeFileSync(file, JSON.stringify(kept))
    const before = calls, b = await mk(dir, tt); expect((await ask(b)).cached).toBeUndefined(); expect(calls).toBe(before + 2); b.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('each workplace has its own hours', () => {
  const summary = () => new Response(JSON.stringify({ routes: [{ summary: { noTrafficTravelTimeInSeconds: 1200, historicTrafficTravelTimeInSeconds: 1800 } }] }))
  const outline = () => new Response(JSON.stringify({ reachableRange: { boundary: [[3.1, 101.5], [3.2, 101.6], [3.0, 101.7]].map(([latitude, longitude]) => ({ latitude, longitude })) } }))
  const run = async (reply, work) => {
    const dir = mkdtempSync(join(tmpdir(), 'rf-hours-')), urls = []
    const a = createApp({ dataDir: dir, tomtomKey: 'k', tomtomGapMs: 0, trafficFetch: async (u) => { urls.push(new URL(u)); return reply() } }); await new Promise((r) => a.listen(0, '127.0.0.1', r))
    const post = async (path, o) => (await fetch(`http://127.0.0.1:${a.address().port}/api/${path}`, { method: 'POST', body: JSON.stringify({ from: { lat: 3.1, lng: 101.6 }, to: { lat: 3.2, lng: 101.7 }, ...o }) })).json()
    await work(post, urls); a.close(); rmSync(dir, { recursive: true, force: true })
  }
  it('asks for the rush at those hours, and keeps each pair of hours apart', () => run(summary, async (post, urls) => {
    expect(await post('traffic', { arrive: '09:30', leave: '17:15' })).toMatchObject({ arrive: '09:30', leave: '17:15' })
    expect(urls[0].searchParams.get('arriveAt')).toContain('T09:30:00'); expect(urls[1].searchParams.get('departAt')).toContain('T17:15:00')
    expect(await post('traffic', {})).toMatchObject({ arrive: '08:00', leave: '18:00' }); expect(urls).toHaveLength(4)
    expect((await post('traffic', { arrive: '09:30', leave: '17:15' })).cached).toBe(true); expect(urls).toHaveLength(4)
  }))
  it('falls back to the usual hours when sent something that is not a time', () => run(summary, async (post) => {
    expect(await post('traffic', { arrive: '9am', leave: '18:00&key=x' })).toMatchObject({ arrive: '08:00', leave: '18:00' })
  }))
  it('uses the leaving time for how far you can drive', () => run(outline, async (post, urls) => {
    await post('reach', { minutes: [15], leave: '16:45' }); expect(urls[0].searchParams.get('departAt')).toContain('T16:45:00')
  }))
})

describe('how far you can drive (TomTom reachable range)', () => {
  const range = (pts) => new Response(JSON.stringify({ reachableRange: { center: { latitude: 3.1, longitude: 101.6 }, boundary: pts.map(([latitude, longitude]) => ({ latitude, longitude })) } }))
  it('asks once per time budget, leaving at 6 pm on a typical day, and returns each outline as [lat, lng] pairs', async () => {
    const urls = [], fetchImpl = async (u) => { urls.push(new URL(u)); return range([[3.1, 101.5], [3.2, 101.6], [3.0, 101.7]]) }
    const r = await reachRanges({ key: 'k', from: { lat: 3.1, lng: 101.6 }, minutes: [15, 30], fetchImpl, now: new Date('2026-12-11T10:00:00Z') })
    expect(r.map((x) => x.minutes)).toEqual([15, 30])
    expect(r[0].ring).toEqual([[3.1, 101.5], [3.2, 101.6], [3.0, 101.7]])
    expect(urls.map((u) => u.searchParams.get('timeBudgetInSec')).sort()).toEqual(['1800', '900'])
    expect(urls[0].pathname).toBe('/routing/1/calculateReachableRange/3.1,101.6/json')
    expect(urls[0].searchParams.get('departAt')).toBe(`${nextTypicalDay(new Date('2026-12-11T10:00:00Z'))}T18:00:00+08:00`)
    expect(urls[0].searchParams.get('travelMode')).toBe('car')
  })
  it('stays off without a key, refuses odd budgets, never leaks the key and keeps nothing on disk', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rf-reach-'))
    const mk = (extra) => { const a = createApp({ dataDir: dir, ...extra }); return new Promise((r) => a.listen(0, '127.0.0.1', () => r(a))) }
    const post = (a, o = {}) => fetch(`http://127.0.0.1:${a.address().port}/api/reach`, { method: 'POST', body: JSON.stringify({ from: { lat: 3.1, lng: 101.6 }, minutes: [15, 30], ...o }) })
    const off = await mk({}); expect((await (await post(off)).json()).off).toBe(true); off.close()
    const on = await mk({ tomtomKey: 'SECRET-KEY', trafficFetch: async () => range([[3.1, 101.5], [3.2, 101.6], [3.0, 101.7]]) })
    const r1 = await post(on); expect(r1.status).toBe(200); expect((await r1.json()).ranges).toHaveLength(2)
    expect((await post(on, { minutes: [1] })).status).toBe(400)
    expect((await post(on, { minutes: Array.from({ length: 9 }, (_, i) => 10 + i) })).status).toBe(400)
    expect((await post(on, { from: { lat: 999, lng: 0 } })).status).toBe(400)
    on.close(); expect(readdirSync(dir)).toEqual([])
    const bad = await mk({ tomtomKey: 'SECRET-KEY', trafficFetch: async () => new Response('{}', { status: 403 }) })
    const rb = await post(bad); const txt = await rb.text(); expect(txt).not.toContain('SECRET-KEY'); expect(JSON.parse(txt).code).toBe('refused'); bad.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('staying under TomTom\'s requests-per-second limit', () => {
  it('asks once more after a hiccup (a server error or a dropped connection), and then gives up', async () => {
    const answers = [{ status: 500 }, new Error('socket hang up'), { status: 200 }], calls = []
    const go = paced(async (u) => { calls.push(u); const a = answers.shift(); if (a instanceof Error) throw a; return a }, 0)
    await expect(go('a')).rejects.toThrow('socket hang up'); expect(calls).toEqual(['a', 'a']) // 500, then dropped: that was the second try
    answers.unshift(new Error('socket hang up')); expect((await go('b')).status).toBe(200)
    const no = new AbortController(); no.abort(); answers.push(new Error('aborted'), { status: 200 })
    await expect(go('c', { signal: no.signal })).rejects.toThrow('aborted'); expect(calls.filter((x) => x === 'c')).toHaveLength(1) // out of time: no second try
  })
  it('starts calls at least one gap apart, however many are asked for at once', async () => {
    const at = [], f = paced(async () => { at.push(Date.now()); return new Response('{}') }, 40)
    await Promise.all(Array.from({ length: 5 }, () => f('u')))
    expect(at).toHaveLength(5)
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(25)
  })
  it('retries a 429 once after Retry-After, then hands the 429 back', async () => {
    let n = 0
    const once = paced(async () => (++n === 1 ? new Response('{}', { status: 429, headers: { 'retry-after': '0' } }) : new Response('{}')), 0)
    expect((await once('u')).status).toBe(200); expect(n).toBe(2)
    n = 0
    const always = paced(async () => { n++; return new Response('{}', { status: 429, headers: { 'retry-after': '0' } }) }, 0)
    expect((await always('u')).status).toBe(429); expect(n).toBe(2)
  })
  it('says so when TomTom is rate limiting, instead of "did not answer"', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rf-rate-'))
    const a = createApp({ dataDir: dir, tomtomKey: 'SECRET-KEY', tomtomGapMs: 0, trafficFetch: async () => new Response('{}', { status: 429, headers: { 'retry-after': '0' } }) })
    await new Promise((r) => a.listen(0, '127.0.0.1', r))
    const r = await fetch(`http://127.0.0.1:${a.address().port}/api/reach`, { method: 'POST', body: JSON.stringify({ from: { lat: 3.1, lng: 101.6 }, minutes: [15] }) })
    const j = await r.json(); a.close(); rmSync(dir, { recursive: true, force: true })
    expect(r.status).toBe(503); expect(j.code).toBe('busy'); expect(j.error).toMatch(/too many/i)
  })
})

describe('place search (TomTom)', () => {
  const found = (...xs) => new Response(JSON.stringify({ results: xs }))
  const hit = (lat, lon, name, free) => ({ position: { lat, lon }, poi: name ? { name } : undefined, address: { freeformAddress: free } })
  it('asks for five matches near Kuala Lumpur, in Malaysia, and names each one; a match with no position is skipped', async () => {
    const urls = [], fetchImpl = async (u) => { urls.push(new URL(u)); return found(hit(3.17, 101.65, 'Mont Kiara Aman', 'Jalan Kiara, 50480 Kuala Lumpur'), hit(3.1, 101.6, null, 'Jalan Foo, Petaling Jaya'), { address: { freeformAddress: 'no position' } }) }
    const r = await searchPlaces({ key: 'k', q: 'Mont Kiara Aman', fetchImpl })
    expect(r).toEqual([{ lat: 3.17, lng: 101.65, label: 'Mont Kiara Aman, Jalan Kiara, 50480 Kuala Lumpur' }, { lat: 3.1, lng: 101.6, label: 'Jalan Foo, Petaling Jaya' }])
    expect(urls[0].pathname).toBe('/search/2/search/Mont%20Kiara%20Aman.json')
    expect(urls[0].searchParams.get('countrySet')).toBe('MY'); expect(urls[0].searchParams.get('limit')).toBe('5'); expect(urls[0].searchParams.get('lat')).toBe('3.12')
  })
  it('stays off without a key, refuses a missing or huge search, never leaks the key, keeps nothing on disk and limits one visitor', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rf-search-'))
    const mk = (extra) => { const a = createApp({ dataDir: dir, tomtomGapMs: 0, ...extra }); return new Promise((r) => a.listen(0, '127.0.0.1', () => r(a))) }
    const post = (a, b = { q: 'Mont Kiara Aman' }) => fetch(`http://127.0.0.1:${a.address().port}/api/search`, { method: 'POST', body: JSON.stringify(b) })
    const off = await mk({}); expect((await (await post(off)).json()).off).toBe(true); off.close()
    const on = await mk({ tomtomKey: 'SECRET-KEY', trafficFetch: async () => found(hit(3.17, 101.65, 'Mont Kiara Aman', 'Kuala Lumpur')) })
    const r1 = await post(on); expect(r1.status).toBe(200); expect((await r1.json()).results).toHaveLength(1)
    for (const b of [{}, { q: '' }, { q: 7 }, { q: 'x'.repeat(200) }]) expect((await post(on, b)).status).toBe(400)
    let last; for (let i = 0; i < 32; i++) last = await post(on)
    expect(last.status).toBe(503); expect((await last.json()).code).toBe('busy') // 503, not 429: the app reads 429 as a wrong access code
    on.close(); expect(readdirSync(dir)).toEqual([])
    const bad = await mk({ tomtomKey: 'SECRET-KEY', trafficFetch: async () => new Response('{}', { status: 403 }) })
    const rb = await post(bad); const txt = await rb.text(); expect(txt).not.toContain('SECRET-KEY'); expect(JSON.parse(txt).code).toBe('refused'); bad.close()
    rmSync(dir, { recursive: true, force: true })
  })
})
