import { describe, expect, it } from 'vitest'
import real from '../data/neighbourhood.json'
import { around, CATS, type Snapshot } from './neighbourhood'

// a tiny snapshot: positions are whole units of 0.0001 degree from the corner (2.5, 101.1)
const snap = (cats: Record<string, number[]>): Snapshot => ({ v: 1, source: '', fetched: '', south: 2.5, west: 101.1, unit: 1e-4, cats })
const at = (lat: number, lng: number) => [Math.round((lat - 2.5) / 1e-4), Math.round((lng - 101.1) / 1e-4)]

describe('around', () => {
  it('counts places inside the radius and finds the nearest one', () => {
    const s = snap({ food: [...at(3.1, 101.6), ...at(3.1004, 101.6), ...at(3.1, 101.61)], grocery: at(3.1, 101.601) })
    const r = around(s, 3.1, 101.6, 500)
    expect(r.food.count).toBe(2) // the third is about 1.1 km east
    expect(r.food.nearest).toBeLessThan(15)
    expect(r.grocery).toMatchObject({ count: 1 }); expect(r.grocery.nearest).toBeGreaterThan(100); expect(r.grocery.nearest).toBeLessThan(120)
  })
  it('says null, not zero, when a kind has no places at all', () => {
    expect(around(snap({}), 3.1, 101.6).gym).toEqual({ count: 0, nearest: null })
  })
  it('keeps the place just outside the radius out of the count but in the nearest', () => {
    const r = around(snap({ mosque: at(3.1, 101.6055) }), 3.1, 101.6, 500)
    expect(r.mosque.count).toBe(0); expect(r.mosque.nearest).toBeGreaterThan(500)
  })
})

describe('the real snapshot', () => {
  const s = real as Snapshot
  it('has every kind, positions in pairs, all inside the Klang Valley box', () => {
    for (const [c] of CATS) {
      const a = s.cats[c]; expect(a.length).toBeGreaterThan(100); expect(a.length % 2).toBe(0)
      for (let i = 0; i < a.length; i += 2) { const la = s.south + a[i] * s.unit, lo = s.west + a[i + 1] * s.unit; expect(la).toBeGreaterThanOrEqual(2.5); expect(la).toBeLessThanOrEqual(3.8); expect(lo).toBeGreaterThanOrEqual(101.1); expect(lo).toBeLessThanOrEqual(102.1) }
    }
  })
  it('finds a lively area livelier than a quiet one', () => {
    expect(around(s, 3.1103, 101.6643).food.count).toBeGreaterThan(around(s, 3.1, 101.63).food.count * 3) // Bangsar South vs Section 13 PJ
  })
})
