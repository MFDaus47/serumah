import { describe, expect, it } from 'vitest'
import stations from '../data/stations.json'
import { seed } from './seed'
import { rankAreas } from './areas'
import type { AppState } from '../types'

const at: Record<string, [number, number]> = { 'wp-cimb': [3.1337, 101.6866], 'wp-ctc': [3.1048, 101.6378], 'wp-isianpadu': [3.0738, 101.5183] }
const st = (): AppState => { const s = seed(); s.workplaces = s.workplaces.map((w) => ({ ...w, lat: at[w.id]?.[0], lng: at[w.id]?.[1] })); s.stations = stations as never; return s }

describe('rankAreas', () => {
  it('ranks stations by the average and longest trip, best first', () => {
    const t0 = performance.now(), a = rankAreas(st()), ms = performance.now() - t0
    expect(a.rows.length).toBeGreaterThan(20)
    for (let i = 1; i < a.rows.length; i++) expect(a.rows[i].score).toBeGreaterThanOrEqual(a.rows[i - 1].score)
    for (const r of a.rows) { expect(r.longest).toBeGreaterThanOrEqual(r.mean - 1e-9); expect(r.times).toHaveLength(a.used.length) }
    expect(ms).toBeLessThan(4000) // runs when the panel is opened, so it must not stall the page
  })
  it('puts a station beside a workplace near the top, and a far one lower', () => {
    const s = st(), a = rankAreas({ ...s, workplaces: s.workplaces.filter((w) => w.id === 'wp-cimb') })
    expect(a.rows[0].station.name).toMatch(/Sentral/i)
    expect(a.rows[0].longest).toBeLessThan(a.rows[a.rows.length - 1].longest)
    expect(a.rows[0].times[0].min).toBeLessThan(10) // beside the office, the walk is nearly all of it
  })
  it('leaves out a workplace nobody counted is going to', () => {
    const s = st(); s.tenants = s.tenants.map((t) => (t.workplaceId === 'wp-ctc' ? { ...t, status: 'Not Participating' as const } : t))
    const a = rankAreas(s)
    expect(a.used.map((w) => w.id)).not.toContain('wp-ctc')
    expect(a.used.map((w) => w.id)).toContain('wp-cimb')
  })
  it('weighs a workplace by how many counted housemates work there', () => {
    const s = st(), ids = ['wp-cimb', 'wp-ctc']
    s.workplaces = s.workplaces.filter((w) => ids.includes(w.id))
    const to = (id: string) => (r: ReturnType<typeof rankAreas>['rows'][0]) => r.times.find((t) => t.w.id === id)!.min
    const mean = (r: ReturnType<typeof rankAreas>['rows'][0], n1: number, n2: number) => (to('wp-cimb')(r) * n1 + to('wp-ctc')(r) * n2) / (n1 + n2)
    const a = rankAreas(s), n = (id: string) => s.tenants.filter((t) => t.workplaceId === id && s.settings.pool.includes(t.status)).length
    const r = a.rows[5]
    expect(r.mean).toBeCloseTo(mean(r, Math.max(1, n('wp-cimb')), Math.max(1, n('wp-ctc'))), 6)
  })
  it('counts saved listings near a station and ignores rejected ones', () => {
    const s = st()
    const base = rankAreas(s).rows.find((r) => r.listings > 0)!
    expect(base).toBeTruthy()
    const rej = { ...s, properties: s.properties.map((x) => ({ ...x, status: 'Rejected' as const })) }
    expect(rankAreas(rej).rows.every((r) => r.listings === 0)).toBe(true)
  })
  it('gives nothing when no workplace has a location, and reports ones too far from any train', () => {
    const s = st(); s.workplaces = s.workplaces.map((w) => ({ ...w, lat: undefined, lng: undefined }))
    expect(rankAreas(s).rows).toEqual([])
    const far = st(); far.workplaces = [{ ...far.workplaces[0], lat: 3.4, lng: 101.3 }]
    const a = rankAreas(far); expect(a.rows).toEqual([]); expect(a.left).toHaveLength(1)
  })
})
