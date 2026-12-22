import { describe, expect, it } from 'vitest'
import { mercatorView, worldX, worldY } from './mercator'

const box = { w: 523, h: 170 }
const pts: [number, number][] = [[3.1337, 101.6866], [3.0738, 101.5183]]

describe('web mercator (the maths OpenStreetMap tiles use)', () => {
  it('is a 256 px square at zoom 0, twice as big at each zoom after', () => {
    expect(worldX(0, 0)).toBeCloseTo(128); expect(worldX(-180, 0)).toBeCloseTo(0); expect(worldX(180, 0)).toBeCloseTo(256)
    expect(worldY(0, 0)).toBeCloseTo(128); expect(worldY(85.0511, 0)).toBeCloseTo(0, 1)
    expect(worldX(101.7, 3)).toBeCloseTo(worldX(101.7, 0) * 8)
  })
  it('lands London in the tile everyone knows it is in (zoom 10: 511, 340)', () => {
    expect(Math.floor(worldX(-0.1278, 10) / 256)).toBe(511); expect(Math.floor(worldY(51.5074, 10) / 256)).toBe(340)
  })
  it('puts north at the top', () => expect(worldY(4, 12)).toBeLessThan(worldY(3, 12)))
})

describe('mercatorView (which tiles to draw, and where a position falls on them)', () => {
  const v = mercatorView(pts, box, 22)
  it('fits every point in the box with the padding, at the closest zoom that does', () => {
    for (const [la, ln] of pts) { const [x, y] = v.at(la, ln); expect(x).toBeGreaterThanOrEqual(22 - 1e-6); expect(x).toBeLessThanOrEqual(box.w - 22 + 1e-6); expect(y).toBeGreaterThanOrEqual(22 - 1e-6); expect(y).toBeLessThanOrEqual(box.h - 22 + 1e-6) }
    const fits = (z: number) => (worldX(101.6866, z) - worldX(101.5183, z)) * v.ppp + 44 <= box.w && (worldY(3.0738, z) - worldY(3.1337, z)) * v.ppp + 44 <= box.h
    expect(fits(v.z)).toBe(true); expect(fits(v.z + 1)).toBe(false)
  })
  it('fills the box as far as the padding whatever the distance, not only when a whole zoom step happens to fit', () => {
    for (const k of [0.05, 0.07, 0.1, 0.14, 0.2, 0.28, 0.4]) {
      const w = mercatorView([[3.1, 101.5], [3.1 + k / 8, 101.5 + k]], box, 22), left = w.at(3.1, 101.5)[0], right = w.at(3.1, 101.5 + k)[0]
      expect(right - left).toBeGreaterThan(box.w - 44 - 3); expect(right - left).toBeLessThanOrEqual(box.w - 44)
      expect(w.ppp).toBeGreaterThan(0.44); expect(w.ppp).toBeLessThanOrEqual(0.9) // street names neither tiny nor blurred
      expect(w.tiles.length).toBeLessThanOrEqual(24)
    }
  })
  it('puts east on the right and north at the top', () => {
    expect(v.at(3.1, 101.7)[0]).toBeGreaterThan(v.at(3.1, 101.6)[0]); expect(v.at(3.2, 101.6)[1]).toBeLessThan(v.at(3.1, 101.6)[1])
  })
  it('lists a few tiles that cover the whole picture', () => {
    expect(v.tiles.length).toBeLessThanOrEqual(15)
    const [w, h] = v.size
    for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) expect(v.tiles.some((t) => x >= t.px && x < t.px + 256 && y >= t.py && y < t.py + 256)).toBe(true)
  })
  it('draws each tile where a position inside it falls', () => {
    const [x, y] = v.at(3.1337, 101.6866), t = v.tiles.find((q) => q.x === Math.floor(worldX(101.6866, v.z) / 256) && q.y === Math.floor(worldY(3.1337, v.z) / 256))!
    expect(t).toBeDefined()
    expect(t.px + (worldX(101.6866, v.z) % 256)).toBeCloseTo(x / v.ppp, 5); expect(t.py + (worldY(3.1337, v.z) % 256)).toBeCloseTo(y / v.ppp, 5)
  })
  it('says how far a point of the page is on the ground', () => {
    const d = v.at(3.1, 101.7)[0] - v.at(3.1, 101.6)[0] // 0.1 degree east, about 11.1 km at this latitude
    expect((d * v.metresPerPt) / (0.1 * 111320 * Math.cos((3.1 * Math.PI) / 180))).toBeCloseTo(1, 2)
  })
  it('stays inside the zoom levels the tile route serves (8 to 17), however far apart or close together', () => {
    const far = mercatorView([[3.1, 101.6], [5.4, 100.3]], box, 22), one = mercatorView([[3.1, 101.6]], box, 22)
    expect(far.z).toBeGreaterThanOrEqual(8); expect(one.z).toBeLessThanOrEqual(16)
    expect(one.at(3.1, 101.6)).toEqual([box.w / 2, box.h / 2].map((q) => expect.closeTo(q, 0)))
  })
  it('gives finite numbers for no points at all', () => expect(mercatorView([], box, 22).at(3.1, 101.7).every(Number.isFinite)).toBe(true))
})
