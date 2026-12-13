import { describe, expect, it } from 'vitest'
import { seed } from './seed'
import { planCar, type Range } from './carareas'

const sq = (lat: number, lng: number, d: number): [number, number][] => [[lat - d, lng - d], [lat - d, lng + d], [lat + d, lng + d], [lat + d, lng - d]]
const setup = () => {
  const s = seed()
  s.workplaces = s.workplaces.map((w, i) => ({ ...w, lat: i < 2 ? 3.1 + i * 0.02 : undefined, lng: i < 2 ? 101.6 + i * 0.02 : undefined }))
  return s
}

describe('planCar', () => {
  it('times a spot by the smallest drive outline it sits inside, and says so when it is outside them all', () => {
    const s = setup(), w = s.workplaces[0]
    const plan = planCar(s, { [w.id]: [{ minutes: 30, ring: sq(w.lat!, w.lng!, 0.10) }, { minutes: 15, ring: sq(w.lat!, w.lng!, 0.05) }] })
    expect(plan.used.map((x) => x.id)).toEqual([w.id])
    expect(plan.at(w.lat!, w.lng!)?.reach[0]).toMatchObject({ min: 15, via: { car: true } })
    expect(plan.at(w.lat! + 0.07, w.lng!)?.reach[0].min).toBe(30)
    expect(plan.at(w.lat! + 0.2, w.lng!)).toBeNull()
  })
  it('needs every workplace: a spot inside one outline but outside the other is not comparable', () => {
    const s = setup(), [a, b] = s.workplaces
    const r: Record<string, Range[]> = { [a.id]: [{ minutes: 30, ring: sq(a.lat!, a.lng!, 0.05) }], [b.id]: [{ minutes: 30, ring: sq(b.lat!, b.lng!, 0.05) }] }
    const plan = planCar(s, r)
    expect(plan.at(a.lat!, a.lng!)?.reach).toHaveLength(2) // the outlines overlap here
    expect(plan.at(a.lat! - 0.045, a.lng! - 0.045)).toBeNull()
  })
  it('colours the map and suggests spots only where the outlines overlap', () => {
    const s = setup(), w = s.workplaces[0]
    const plan = planCar(s, { [w.id]: [{ minutes: 20, ring: sq(w.lat!, w.lng!, 0.04) }, { minutes: 40, ring: sq(w.lat!, w.lng!, 0.08) }] })
    expect(plan.grid.cols).toBeGreaterThan(0)
    expect(plan.spots.length).toBeGreaterThan(0)
    expect(plan.spots[0].reach[0].min).toBe(20)
    expect(plan.spots.every((p) => Math.abs(p.lat - w.lat!) <= 0.08)).toBe(true)
  })
  it('gives an empty plan when no outline is known yet', () => {
    const plan = planCar(setup(), {})
    expect(plan.used).toEqual([]); expect(plan.grid.cols).toBe(0); expect(plan.at(3.1, 101.6)).toBeNull()
  })
})
