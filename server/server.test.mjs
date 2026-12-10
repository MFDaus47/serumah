import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, gate } from './index.mjs'
import { fromCsv, parseCsv, toCsv } from './csv.mjs'
import { TABLES } from './db.mjs'

const state = () => ({
  tenants: [{ id: 't1', name: 'Sam, "the" one', status: 'Likely', workplaceId: '', notes: 'line1\nline2' }],
  workplaces: [{ id: 'w1', name: 'HQ', company: '', address: 'KL', lat: 3.1, lng: 101.6, description: '', hours: '', active: true, color: '#fff' }],
  properties: [{ id: 'p1', name: '=HYPERLINK("http://x")', address: '', area: 'Bangsar', rent: 1400, facilities: ['Pool', 'Gym, big'], photos: [], lat: 3.12, lng: 101.67, favourite: true, utilitiesIncluded: false, demo: false }],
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
