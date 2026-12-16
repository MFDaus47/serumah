import { describe, expect, it } from 'vitest'
import { Page } from './pdf'
import { drawKey, drawMap, mapPoints, type MapStation, type MapTrip } from './reportdraw'

const box = { x: 36, y: 100, w: 523, h: 170 }, pin: [number, number] = [3.1285, 101.6865]
const trip = (name: string, color: string, at: [number, number]): MapTrip => ({ name, color, at })
const cimb = trip('Menara CIMB', '#e11d48', [3.16, 101.69]), ctc = trip('CTC Global', '#7c3aed', [3.1, 101.63])
const lrt: MapStation = { kind: 'LRT', lat: 3.135, lng: 101.68 }, mono: MapStation = { kind: 'Monorail', lat: 3.13, lng: 101.69 }
const words = (pg: Page) => pg.ops.filter((o) => o.includes(' Tj')).join('\n') // the text drawn on the page
const count = (pg: Page, s: string) => pg.ops.filter((o) => o.includes(s)).length

describe('drawMap', () => {
  it('marks workplaces by colour and writes no names on the map', () => {
    const pg = new Page(); drawMap(pg, box, pin, [cimb], [])
    expect(words(pg)).not.toContain('Menara CIMB'); expect(words(pg)).not.toContain('This listing')
    expect(pg.ops).toContain('0.882 0.114 0.282 rg') // the workplace's colour is the marker
  })
  it('marks each station it is given with a badge of its kind, and only those', () => {
    const pg = new Page(); drawMap(pg, box, pin, [cimb], [lrt, mono])
    expect(count(pg, '(LRT) Tj')).toBe(1); expect(count(pg, '(MONO) Tj')).toBe(1)
    expect(pg.ops).toContain('0.976 0.451 0.086 rg') // LRT orange behind the label
    const none = new Page(); drawMap(none, box, pin, [cimb], []); expect(words(none)).not.toContain('(LRT)')
  })
})

describe('mapPoints (what the map must have room for)', () => {
  it('has the listing first, then workplaces, marked stations and every point of the roads', () => {
    const road: [number, number][] = [[3.12, 101.6], [3.13, 101.61]]
    expect(mapPoints(pin, [cimb], [lrt], [road, undefined])).toEqual([pin, cimb.at, [lrt.lat, lrt.lng], ...road])
  })
})

describe('drawKey (what the colours on the map are, under the map, so the map itself stays clean)', () => {
  const trips = [cimb, ctc]
  it('names the listing and each workplace, and the car route only when roads are drawn', () => {
    const pg = new Page(), h = drawKey(pg, 36, 300, 523, trips, { roads: true })
    for (const x of ['This listing', 'Menara CIMB', 'CTC Global', 'car route']) expect(words(pg)).toContain(x)
    expect(h).toBeGreaterThan(0); expect(drawKey(undefined, 36, 300, 523, trips, { roads: true })).toBe(h) // measuring gives the height drawing uses
    const bare = new Page(); drawKey(bare, 36, 300, 523, trips, { roads: false }); expect(words(bare)).not.toContain('car route')
  })
  it('wraps onto more lines when there are many workplaces', () => {
    const many = Array.from({ length: 9 }, (_, i) => trip(`Workplace number ${i + 1} with a long name`, '#2563eb', [3.1, 101.6]))
    expect(drawKey(undefined, 36, 300, 523, many, { roads: true })).toBeGreaterThan(drawKey(undefined, 36, 300, 523, trips, { roads: true }))
  })
})
