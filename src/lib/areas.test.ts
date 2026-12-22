import { describe, expect, it } from 'vitest'
import rail from '../data/timetable.json'
import bus from '../data/bus.json'
import { seed } from './seed'
import { listingsNear, planAreas, type Range } from './areas'
import { DIRECT_WALK, MIN_TRAIN, makeNet, type Raw } from './transit'
import type { AppState, Way } from '../types'

const at: Record<string, [number, number]> = { 'wp-cimb': [3.1337, 101.6866], 'wp-ctc': [3.1048, 101.6378], 'wp-isianpadu': [3.0738, 101.5183] }
const st = (): AppState => { const s = seed(); s.workplaces = s.workplaces.map((w) => ({ ...w, lat: at[w.id]?.[0], lng: at[w.id]?.[1] })); return s }
const ways = (s: AppState, m: Record<string, Way>) => { s.tenants = s.tenants.map((t) => ({ ...t, way: m[t.workplaceId] })); return s }
const net = makeNet(rail as unknown as Raw, bus as unknown as Raw)
const train = (s: AppState, grid = true) => planAreas(s, { way: 'train', net, grid })
const sq = (lat: number, lng: number, d: number): [number, number][] => [[lat - d, lng - d], [lat - d, lng + d], [lat + d, lng + d], [lat + d, lng - d]]
const rings = (id: string, ...ms: [number, number][]): Range[] => ms.map(([minutes, d]) => ({ minutes, ring: sq(...at[id], d) }))

describe('planAreas by train and bus', () => {
  it('suggests spread-out spots, best first, quickly enough not to stall the page', () => {
    const t0 = performance.now(), p = train(st()), ms = performance.now() - t0
    expect(p.spots.length).toBeGreaterThan(5)
    for (let i = 1; i < p.spots.length; i++) expect(p.spots[i].score).toBeGreaterThanOrEqual(p.spots[i - 1].score)
    expect(p.best).toBe(p.spots[0].score)
    for (const s of p.spots) { expect(s.longest).toBeGreaterThanOrEqual(s.mean - 1e-9); expect(s.reach).toHaveLength(p.used.length) }
    expect(ms).toBeLessThan(5000)
  })
  it('scores any point the same way as the grid, and can skip the grid', () => {
    const p = train(st()), s = p.spots[0], q = train(st(), false)
    expect(p.at(s.lat, s.lng)!.score).toBeCloseTo(s.score, 6); expect(q.at(s.lat, s.lng)!.score).toBeCloseTo(s.score, 6)
    expect(q.grid.cells).toHaveLength(0); expect(q.spots).toHaveLength(0)
  })
  it('gives no score where some workplace cannot be reached', () => expect(train(st(), false).at(2.72, 101.25)).toBeNull())
  it('only counts a Grab at either end when it goes with a real ride', () => {
    for (const sp of train(st()).spots) for (const r of sp.reach) if (r.transit?.lift) expect(r.transit.hop!.ride).toBeGreaterThanOrEqual(MIN_TRAIN)
  })
  it('puts the best spot for one workplace close to it', () => {
    const s = st(); expect(train({ ...s, workplaces: s.workplaces.filter((w) => w.id === 'wp-cimb') }).spots[0].reach[0].min).toBeLessThan(DIRECT_WALK + 1)
  })
  it('weighs a workplace by its counted housemates, and drops one nobody counted goes to', () => {
    const s = st(), p = train(s), n = (id: string) => Math.max(1, s.tenants.filter((t) => t.workplaceId === id && s.settings.pool.includes(t.status)).length)
    const sp = p.spots[3], all = sp.reach.reduce((a, r) => a + r.n, 0)
    for (const r of sp.reach) expect(r.n).toBe(n(r.w.id))
    expect(sp.mean).toBeCloseTo(sp.reach.reduce((a, r) => a + r.min * r.n, 0) / all, 6)
    s.tenants = s.tenants.map((t) => (t.workplaceId === 'wp-ctc' ? { ...t, status: 'Not Participating' as const } : t))
    expect(train(s, false).used.map((g) => g.w.id)).not.toContain('wp-ctc')
  })
  it('reports a workplace with no stop near it instead of guessing, and handles none located', () => {
    const none = st(); none.workplaces = none.workplaces.map((w) => ({ ...w, lat: undefined, lng: undefined })); expect(train(none).spots).toEqual([])
    const far = st(); far.workplaces = [{ ...far.workplaces[0], lat: 3.55, lng: 101.25 }]
    const p = train(far); expect(p.spots).toEqual([]); expect(p.left).toHaveLength(1)
  })
})

describe('planAreas by car', () => {
  const one = (id: string) => { const s = st(); s.workplaces = s.workplaces.filter((w) => w.id === id); return s }
  const car = (s: AppState, ranges: Record<string, Range[]>, grid = false) => planAreas(s, { way: 'car', net, ranges, grid })
  it('times a spot by the smallest drive outline it sits inside, and says so when it is outside them all', () => {
    const [lat, lng] = at['wp-cimb'], p = car(one('wp-cimb'), { 'wp-cimb': rings('wp-cimb', [30, 0.1], [15, 0.05]) })
    expect(p.at(lat, lng)!.reach[0]).toMatchObject({ min: 15, way: 'car' }); expect(p.at(lat + 0.07, lng)!.reach[0].min).toBe(30); expect(p.at(lat + 0.2, lng)).toBeNull()
  })
  it('between two spots in the same outline, prefers the one that is a shorter drive', () => {
    const [lat, lng] = at['wp-cimb'], p = car(one('wp-cimb'), { 'wp-cimb': rings('wp-cimb', [15, 0.2]) }, true)
    expect(p.at(lat + 0.02, lng)!.score).toBeLessThan(p.at(lat + 0.15, lng)!.score); expect(Math.abs(p.spots[0].lat - lat)).toBeLessThan(0.08)
  })
  it('needs every workplace, and has nothing to say before the outlines are known', () => {
    const s = st(); s.workplaces = s.workplaces.filter((w) => w.id !== 'wp-isianpadu')
    const p = car(s, { 'wp-cimb': rings('wp-cimb', [30, 0.03]), 'wp-ctc': rings('wp-ctc', [30, 0.03]) })
    expect(p.at(3.12, 101.66)!.reach).toHaveLength(2); expect(p.at(...at['wp-ctc'])).toBeNull()
    const empty = car(s, {}, true); expect(empty.used).toEqual([]); expect(empty.left).toHaveLength(2); expect(empty.grid.cols).toBe(0)
  })
})

describe('planAreas with everybody going their own way', () => {
  it('measures drivers by the outlines and riders by the timetable, on one map', () => {
    const s = ways(st(), { 'wp-cimb': 'train', 'wp-ctc': 'car', 'wp-isianpadu': 'car' }); s.workplaces = s.workplaces.filter((w) => w.id !== 'wp-isianpadu')
    const p = planAreas(s, { way: 'own', net, ranges: { 'wp-ctc': rings('wp-ctc', [15, 0.05], [30, 0.1]) }, grid: false }), sp = p.at(3.1106, 101.6655)! // Kerinchi
    expect(sp.reach.map((r) => [r.w.id, r.way, r.min < 40])).toEqual([['wp-cimb', 'train', true], ['wp-ctc', 'car', true]])
    expect(sp.reach[0].transit).toBeDefined(); expect(sp.reach[1].km).toBeGreaterThan(1)
  })
})

describe('listingsNear', () => {
  it('counts saved listings near a spot and ignores rejected ones', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    expect(listingsNear(s.properties, p.lat!, p.lng!)).toBeGreaterThan(0)
    expect(listingsNear(s.properties.map((x) => ({ ...x, status: 'Rejected' as const })), p.lat!, p.lng!)).toBe(0)
  })
})
