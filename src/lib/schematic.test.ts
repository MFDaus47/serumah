import { describe, expect, it } from 'vitest'
import { niceScale, projector } from './schematic'

const box = { x: 36, y: 100, w: 500, h: 200 }
const inside = (p: [number, number], pad = 0) => p[0] >= box.x + pad && p[0] <= box.x + box.w - pad && p[1] >= box.y + pad && p[1] <= box.y + box.h - pad

describe('projector (puts real positions on a small flat map without bending distances)', () => {
  const pts: [number, number][] = [[3.1, 101.6], [3.2, 101.8], [3.05, 101.7]]
  it('puts north at the top and east to the right', () => {
    const { at } = projector(pts, box, 20)
    expect(at(3.2, 101.7)[1]).toBeLessThan(at(3.1, 101.7)[1]) // further north, smaller y
    expect(at(3.1, 101.8)[0]).toBeGreaterThan(at(3.1, 101.6)[0]) // further east, bigger x
  })
  it('keeps every point inside the box, with the padding', () => {
    const { at } = projector(pts, box, 20)
    for (const [la, ln] of pts) expect(inside(at(la, ln), 20 - 1e-6)).toBe(true)
  })
  it('keeps the true shape: a degree east is shorter than a degree north by the cosine of the latitude', () => {
    const { at } = projector(pts, box, 20)
    const east = at(3.1, 101.7)[0] - at(3.1, 101.6)[0], north = at(3.0, 101.6)[1] - at(3.1, 101.6)[1]
    expect(east / north).toBeCloseTo(Math.cos((3.125 * Math.PI) / 180), 3)
  })
  it('knows how many metres one point of the map is, so a scale bar can be drawn', () => {
    const { at, metresPerPt } = projector(pts, box, 20)
    const northPts = at(3.0, 101.6)[1] - at(3.1, 101.6)[1]
    expect(northPts * metresPerPt).toBeCloseTo(0.1 * 111320, -2) // 0.1 degree of latitude is about 11.1 km
  })
  it('centres one lonely point, and does not zoom into a few metres when two points are on top of each other', () => {
    const one = projector([[3.1, 101.7]], box, 20), two = projector([[3.1, 101.7], [3.1, 101.7]], box, 20)
    expect(one.at(3.1, 101.7)).toEqual([box.x + box.w / 2, box.y + box.h / 2]); expect(two.at(3.1, 101.7)).toEqual([box.x + box.w / 2, box.y + box.h / 2])
    expect(one.metresPerPt).toBeGreaterThan(1) // at least a few hundred metres across the box
  })
  it('gives finite numbers even for no points at all', () => {
    const { at, metresPerPt } = projector([], box, 20)
    expect(at(3.1, 101.7).every(Number.isFinite)).toBe(true); expect(Number.isFinite(metresPerPt)).toBe(true)
  })
})

describe('niceScale (the length of the scale bar)', () => {
  it('picks the longest round distance that fits', () => {
    expect(niceScale(20, 100)).toEqual({ km: 2, pts: 100 }) // 100 pt of 20 m each is exactly 2 km
    expect(niceScale(100, 100)).toEqual({ km: 10, pts: 100 })
  })
  it('does not draw a bar longer than the room', () => {
    const s = niceScale(37, 90); expect(s.pts).toBeLessThanOrEqual(90); expect(s.pts).toBeGreaterThan(0)
  })
})
