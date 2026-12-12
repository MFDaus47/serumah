import { describe, expect, it } from 'vitest'
import stations from '../data/stations.json'
import { seed } from './seed'
import { DIRECT_WALK, MAX_RIDE, MIN_TRAIN, MAX_WALK, RIDE_WAIT, lastMile, listingsNear, planAreas } from './areas'
import type { AppState } from '../types'

const at: Record<string, [number, number]> = { 'wp-cimb': [3.1337, 101.6866], 'wp-ctc': [3.1048, 101.6378], 'wp-isianpadu': [3.0738, 101.5183] }
const st = (): AppState => { const s = seed(); s.workplaces = s.workplaces.map((w) => ({ ...w, lat: at[w.id]?.[0], lng: at[w.id]?.[1] })); s.stations = stations as never; return s }

describe('lastMile', () => {
  it('walks when short, rides when allowed and further, and gives up beyond that', () => {
    expect(lastMile(300, false)?.mode).toBe('walk')
    expect(lastMile(2000, false)).toBeUndefined()
    const r = lastMile(2000, true)!
    expect(r.mode).toBe('ride'); expect(r.min).toBeGreaterThan(RIDE_WAIT); expect(r.min).toBeLessThanOrEqual(MAX_RIDE)
    expect(lastMile(9000, true)).toBeUndefined()
    expect(lastMile(1, true)!.min).toBeLessThanOrEqual(MAX_WALK)
  })
})

describe('planAreas', () => {
  it('suggests spread-out spots, best first, in about a second or two', () => {
    const t0 = performance.now(), p = planAreas(st(), { ride: true }), ms = performance.now() - t0
    expect(p.spots.length).toBeGreaterThan(5)
    for (let i = 1; i < p.spots.length; i++) expect(p.spots[i].score).toBeGreaterThanOrEqual(p.spots[i - 1].score)
    expect(p.best).toBe(p.spots[0].score)
    for (const s of p.spots) { expect(s.longest).toBeGreaterThanOrEqual(s.mean - 1e-9); expect(s.reach).toHaveLength(p.used.length) }
    expect(ms).toBeLessThan(5000) // runs when the panel opens, so it must not stall the page
  })
  it('does not drop a workplace just because walking to its station is too far', () => {
    const w = planAreas(st(), { ride: false })
    expect(w.used.map((x) => x.id).sort()).toEqual(planAreas(st(), { ride: true }).used.map((x) => x.id).sort())
    expect(w.left).toEqual([])
  })
  it('lets homes away from a station qualify only when a ride is allowed', () => {
    const walk = planAreas(st(), { ride: false }), ride = planAreas(st(), { ride: true })
    const n = (p: typeof walk) => p.grid.cells.filter((c) => c !== undefined).length
    expect(n(ride)).toBeGreaterThan(n(walk) * 1.5)
    expect(ride.best).toBeLessThanOrEqual(walk.best + 1e-9) // more options never make the best spot worse
    expect(walk.spots.every((s) => s.reach.every((r) => r.via.first?.mode !== 'ride'))).toBe(true)
    expect(ride.grid.cells.filter((c) => c !== undefined).length).toBeGreaterThan(0)
  })
  it('only counts a ride at either end when it goes with a real train journey', () => {
    const p = planAreas(st(), { ride: true })
    for (const sp of p.spots) for (const r of sp.reach) if (r.via.first?.mode === 'ride' || r.via.last?.mode === 'ride') expect(r.via.train).toBeGreaterThanOrEqual(MIN_TRAIN)
  })
  it('puts the best spot for one workplace close to it, and describes how to get there', () => {
    const s = st(), p = planAreas({ ...s, workplaces: s.workplaces.filter((w) => w.id === 'wp-cimb') }, { ride: true })
    const r = p.spots[0].reach[0]
    expect(r.min).toBeLessThan(DIRECT_WALK + 1)
    expect(r.via.walkAll != null || r.via.station != null).toBe(true)
  })
  it('weighs a workplace by its counted housemates, and drops one nobody counted goes to', () => {
    const s = st(); s.tenants = s.tenants.map((t) => (t.workplaceId === 'wp-ctc' ? { ...t, status: 'Not Participating' as const } : t))
    const p = planAreas(s, { ride: true })
    expect(p.used.map((w) => w.id)).not.toContain('wp-ctc')
    const full = planAreas(st(), { ride: true }), cimb = full.weights.get('wp-cimb')!
    expect(cimb).toBe(Math.max(1, st().tenants.filter((t) => t.workplaceId === 'wp-cimb' && st().settings.pool.includes(t.status)).length))
    const sp = full.spots[3], wsum = full.used.reduce((a, w) => a + full.weights.get(w.id)!, 0)
    expect(sp.mean).toBeCloseTo(sp.reach.reduce((a, x) => a + x.min * full.weights.get(x.w.id)!, 0) / wsum, 6)
  })
  it('reports a workplace too far from any station instead of guessing, and handles none located', () => {
    const none = st(); none.workplaces = none.workplaces.map((w) => ({ ...w, lat: undefined, lng: undefined }))
    expect(planAreas(none, { ride: true }).spots).toEqual([])
    const far = st(); far.workplaces = [{ ...far.workplaces[0], lat: 3.45, lng: 101.3 }]
    const p = planAreas(far, { ride: true }); expect(p.spots).toEqual([]); expect(p.left).toHaveLength(1)
  })
  it('counts saved listings near a spot and ignores rejected ones', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    expect(listingsNear(s.properties, p.lat!, p.lng!)).toBeGreaterThan(0)
    expect(listingsNear(s.properties.map((x) => ({ ...x, status: 'Rejected' as const })), p.lat!, p.lng!)).toBe(0)
  })
})
