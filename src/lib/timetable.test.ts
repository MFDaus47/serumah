import { describe, expect, it } from 'vitest'
import stations from '../data/stations.json'
import { TT, gapAt, hasTimes, timedTrip } from './timetable'

const ABDULLAH_HUKUM = 'Q4666008', MASJID_JAMEK = 'Q1055044', SENTUL_TIMUR = 'Q27146' // our station ids (LRT Abdullah Hukum, not the KTM one)

describe('timetable data', () => {
  it('only names stations we have', () => {
    const ours = new Set((stations as { id: string }[]).map((s) => s.id))
    for (const g of TT.groups) if (g.s) expect(ours.has(g.s)).toBe(true)
  })
  it('has times that only move forward along each line, in both directions', () => {
    for (const l of TT.lines) l.stops.forEach((s, i) => {
      expect(s[3]).toBeGreaterThanOrEqual(s[2]); expect(s[5]).toBeGreaterThanOrEqual(s[4]) // leaves after arriving
      if (i) { expect(s[2]).toBeGreaterThan(l.stops[i - 1][3]); expect(s[4]).toBeLessThan(l.stops[i - 1][5]) } // the way back lists the stops in reverse
    })
  })
  it('can run trains at different gaps each way, and the journey uses the right one', () => {
    const pyl = TT.lines.find((l) => l.id === 'PYL')!
    expect(gapAt(pyl, 'wd', 9 * 60 + 15, 0)).toBe(10); expect(gapAt(pyl, 'wd', 9 * 60 + 15, 1)).toBe(4) // after the morning rush one way only
    const once = (gi: number) => TT.lines.filter((l) => l.stops.some((x) => x[1] === gi)).length === 1 // stations with no other line
    const mid = pyl.stops.filter((x) => once(x[1]) && TT.groups[x[1]].s).map((x) => TT.groups[x[1]].s!)
    const [a, b] = [mid[2], mid[5]]
    expect(timedTrip(a, b, { at: 9 * 60 + 15 })!.legs[0].wait).toBe(5) // the 10-minute direction
    expect(timedTrip(b, a, { at: 9 * 60 + 15 })!.legs[0].wait).toBe(2) // the 4-minute direction
  })
  it('knows the gap between trains by time of day', () => {
    const kj = TT.lines.find((l) => l.id === 'KJ')!
    expect(gapAt(kj, 'wd', 7 * 60 + 30)).toBe(4) // morning rush
    expect(gapAt(kj, 'wd', 10 * 60)).toBe(7)
    expect(gapAt(kj, 'wd', 3 * 60)).toBeUndefined() // no trains at 3 am
  })
})

describe('timedTrip', () => {
  it('times a direct ride from the timetable', () => {
    const t = timedTrip(ABDULLAH_HUKUM, MASJID_JAMEK)!
    expect(t.changes).toBe(0)
    expect(t.legs).toMatchObject([{ line: 'Kelana Jaya Line', stops: 4, wait: 2, waitMax: 4 }]) // every 4 min at 7:30, so 2 on average
    expect(t.legs[0].ride).toBeCloseTo(11.7, 1) // checked by hand against stop_times for KJ17 to KJ13
    expect(t.total).toBeCloseTo(13.7, 1)
    expect(t.totalMax).toBeCloseTo(15.7, 1)
  })
  it('adds a change: the second ride, its wait, and the walking allowance you set', () => {
    const t = timedTrip(ABDULLAH_HUKUM, SENTUL_TIMUR)!
    expect(t.changes).toBe(1)
    expect(t.legs[0].line).toBe('Kelana Jaya Line'); expect(t.legs[0].to).toBe('Masjid Jamek')
    expect(t.legs[1].from).toBe('Masjid Jamek')
    expect(t.change).toBe(5)
    expect(t.total).toBeCloseTo(t.ride + t.wait + 5, 5)
    expect(timedTrip(ABDULLAH_HUKUM, SENTUL_TIMUR, { changeMin: 0 })!.total).toBeCloseTo(t.total - 5, 5)
    expect(t.ride).toBeGreaterThan(19); expect(t.ride).toBeLessThan(23) // about 11.7 + 9
  })
  it('waits longer when trains run less often', () => {
    expect(timedTrip(ABDULLAH_HUKUM, MASJID_JAMEK, { at: 10 * 60 })!.legs[0].wait).toBe(3.5) // every 7 min mid-morning
  })
  it('says nothing when there is no train or no data', () => {
    expect(timedTrip(ABDULLAH_HUKUM, MASJID_JAMEK, { at: 3 * 60 })).toBeNull() // night
    expect(timedTrip(ABDULLAH_HUKUM, ABDULLAH_HUKUM)).toBeNull()
    expect(timedTrip(ABDULLAH_HUKUM, 'Q19580601')).toBeNull() // the KTM station: not in this timetable
    expect(hasTimes('Q19580601')).toBe(false); expect(hasTimes(MASJID_JAMEK)).toBe(true)
  })
})
