import { describe, expect, it } from 'vitest'
import { bestFirst, fitOf, fitsOf, uniqueMin, type FitTone } from './fit'
import type { Trip } from './trips'
import type { Way, Workplace } from '../types'

/** One trip each: minutes, or [minutes, km]; undefined is still loading, null is no way there. */
type T = number | [number, number] | undefined | null
const NAMES = ['Ali', 'Mei', 'Raj', 'Siti', 'Tan']
const trips = (ms: T[], way: Way = 'car', max = way === 'car' ? 40 : 50): Trip[] => ms.map((m, i) => {
  const w = { id: `w${i}`, name: `Work ${i + 1}` } as Workplace, [min, km] = Array.isArray(m) ? m : [m ?? undefined, undefined]
  return { key: w.id, w, way, who: [{ id: NAMES[i], name: NAMES[i], w, way, max, maxKm: way === 'car' ? 20 : undefined }], min, km, none: m === null }
})
const base = { per: 350, allowance: 1000, trips: trips([5, 9, 10]) }

describe('fitOf (a plain-rules verdict on one listing)', () => {
  it('is a good fit when it is well inside the allowance and every trip is short, and says why', () => {
    const f = fitOf({ ...base, cheapest: true })
    expect(f.tone).toBe('good'); expect(f.label).toBe('Good fit')
    expect(f.reasons).toEqual(['Cheapest each', 'Everyone within 10 min', '35% of allowance'])
  })
  it('is a stretch when it costs more than the allowance, and says that first', () => {
    const f = fitOf({ ...base, per: 1200 })
    expect(f.tone).toBe('bad'); expect(f.label).toBe('A stretch'); expect(f.reasons[0]).toBe('Over your allowance')
  })
  it('says how many it works for, and who is over by how much', () => {
    const f = fitOf({ ...base, trips: trips([8, 9, 10, 12, 52]) })
    expect(f).toMatchObject({ tone: 'bad', label: 'Works for 4 of 5', over: 1 }); expect(f.reasons[0]).toBe('Tan 12 min over')
    expect(fitOf({ ...base, trips: trips([45]) })).toMatchObject({ label: 'A stretch', over: 1 }) // one person: a count says nothing
    expect(fitOf({ ...base, trips: trips([45, 50]) }).label).toBe('Too far for everyone')
  })
  it('is a near miss, not a stretch, when nobody is more than 5 min over: the times are estimates', () => {
    expect(fitOf({ ...base, trips: trips([8, 9, 10, 12, 45]) })).toMatchObject({ tone: 'ok', label: 'Works for 4 of 5', over: 1 })
    expect(fitOf({ ...base, trips: trips([8, 9, 10, 12, 46]) }).tone).toBe('bad')
    expect(fitOf({ ...base, trips: trips([45, 44]) }).tone).toBe('bad') // over for everyone is a stretch however little
  })
  it('is too far past 20 km however quick, a near miss up to 2 km past it, and says so', () => {
    expect(fitOf({ ...base, trips: trips([[10, 4], [22, 25]]) })).toMatchObject({ tone: 'bad', label: 'Works for 1 of 2', over: 1, reasons: expect.arrayContaining(['Mei 5 km too far']) })
    expect(fitOf({ ...base, trips: trips([[10, 4], [22, 22]]) })).toMatchObject({ tone: 'ok', label: 'Works for 1 of 2', over: 1 })
  })
  it('uses the limit of each person, not one for all', () => {
    const t = trips([45, 45]); t[1].who[0].max = 60
    expect(fitOf({ ...base, trips: t })).toMatchObject({ label: 'Works for 1 of 2', reasons: expect.arrayContaining(['Ali 5 min over']) })
  })
  it('puts people on the same trip together, and names the workplace when nobody is assigned to it', () => {
    const t = trips([10, 55]); t[1].who.push({ ...t[1].who[0], id: 'x', name: 'Raj' }); expect(fitOf({ ...base, trips: t })).toMatchObject({ label: 'Works for 1 of 3', reasons: expect.arrayContaining(['Mei and Raj 15 min over']) })
    t[1].who = [{ ...t[1].who[0], name: '' }]; expect(fitOf({ ...base, trips: t }).reasons[0]).toBe('Work 2 15 min over')
  })
  it('says who has no train or bus', () => expect(fitOf({ ...base, trips: trips([10, null], 'train') })).toMatchObject({ label: 'Works for 1 of 2', reasons: expect.arrayContaining(['No train or bus for Mei']) }))
  it('is okay when the money is tight or the trip is only fine', () => {
    expect(fitOf({ ...base, per: 800 }).tone).toBe('ok')
    expect(fitOf({ ...base, trips: trips([10, 30]) }).tone).toBe('ok')
  })
  it('is only okay when a drive is quick but far, and says the distance', () => {
    const f = fitOf({ ...base, trips: trips([[10, 4], [19, 14]]) })
    expect(f.tone).toBe('ok'); expect(f.reasons).toContain('14 km drive to Work 2')
  })
  it('leads with the money when that is the only reason it is just okay', () => {
    const f = fitOf({ ...base, per: 830 })
    expect(f.tone).toBe('ok'); expect(f.reasons[0]).toBe('83% of allowance')
  })
  it('points out a big gap between the closest and the farthest workplace', () => expect(fitOf({ ...base, trips: trips([5, 30]) }).reasons).toContain('25 min between the closest and farthest'))
  it('uses the longer train limits when the trips are by train', () => {
    expect(fitOf({ ...base, trips: trips([25], 'train') }).tone).toBe('good')
    expect(fitOf({ ...base, trips: trips([25]) }).tone).toBe('ok')
  })
  it('does not judge what it does not know', () => {
    expect(fitOf({ ...base, trips: trips([5, undefined]) })).toMatchObject({ tone: 'none', label: 'Not enough data', reasons: ['Commute times still loading'] })
    expect(fitOf({ ...base, trips: [] })).toMatchObject({ tone: 'none', reasons: ['Add a workplace to see commutes'] })
    expect(fitOf({ ...base, trips: trips([5, undefined]), per: 1200 }).tone).toBe('bad') // over budget needs no commute times
    expect(fitOf({ ...base, allowance: 0 }).reasons).not.toContain('35% of allowance') // no allowance set: no money verdict
  })
  it('only calls a listing cheapest or shortest when the caller says it beat the others', () => {
    expect(fitOf({ ...base, cheapest: false, shortest: true }).reasons).toContain('Shortest commute')
    expect(fitOf(base).reasons).not.toContain('Cheapest each')
  })
})

describe('uniqueMin (who is cheapest or shortest)', () => {
  it('picks the one smallest value', () => expect(uniqueMin([400, 310, 350])).toBe(1))
  it('skips unknowns and rows left out', () => expect(uniqueMin([undefined, 12, 9, undefined])).toBe(2))
  it('names nobody on a tie, or when fewer than two are known', () => {
    expect(uniqueMin([310, 310, 400])).toBe(-1)
    expect(uniqueMin([310, undefined])).toBe(-1)
    expect(uniqueMin([])).toBe(-1)
  })
})

describe('bestFirst (the order of the phone list)', () => {
  const row = (id: string, tone: FitTone, per: number, starred = false, rejected = false, over = 0) => ({ id, tone, over, per, starred, rejected })
  const order = (rows: ReturnType<typeof row>[]) => bestFirst(rows, (r) => r).map((r) => r.id)
  it('puts starred first, then good, okay, not enough data, a stretch', () => {
    expect(order([row('stretch', 'bad', 300), row('none', 'none', 300), row('ok', 'ok', 300), row('good', 'good', 300), row('star', 'bad', 900, true)])).toEqual(['star', 'good', 'ok', 'none', 'stretch'])
  })
  it('puts the cheaper one first when the fit is the same, and keeps the given order on a full tie', () => {
    expect(order([row('a', 'good', 500), row('b', 'good', 400), row('c', 'good', 400)])).toEqual(['b', 'c', 'a'])
  })
  it('puts a home that is too far for one person above one that is too far for three', () => {
    expect(order([row('three', 'bad', 300, false, false, 3), row('one', 'bad', 500, false, false, 1)])).toEqual(['one', 'three'])
  })
  it('keeps rejected listings last, starred or not, in the order they came', () => {
    expect(order([row('r1', 'good', 100, true, true), row('x', 'bad', 900), row('r2', 'good', 100, false, true)])).toEqual(['x', 'r1', 'r2'])
  })
  it('does not change the list it is given', () => {
    const rows = [row('b', 'bad', 1), row('g', 'good', 1)]
    bestFirst(rows, (r) => r); expect(rows.map((r) => r.id)).toEqual(['b', 'g'])
  })
})

describe('fitsOf (every listing judged against the others)', () => {
  const item = (id: string, per: number, ms: T[], rejected = false) => ({ id, per, rejected, trips: trips(ms) })
  const reasons = (m: ReturnType<typeof fitsOf>, id: string) => m.get(id)!.reasons

  it('marks the cheapest and the shortest commute among the listings that are not rejected', () => {
    const m = fitsOf([item('a', 300, [12, 12]), item('b', 400, [6, 6]), item('gone', 100, [1, 1], true)], 1000)
    expect(reasons(m, 'a')).toContain('Cheapest each'); expect(reasons(m, 'a')).not.toContain('Shortest commute')
    expect(reasons(m, 'b')).toContain('Shortest commute')
    expect(reasons(m, 'gone')).not.toContain('Cheapest each') // rejected: still judged, never the one to beat
  })
  it('marks nobody when two listings tie, and a listing with a trip still loading is not the shortest', () => {
    const m = fitsOf([item('a', 300, [12]), item('b', 300, [9]), item('c', 500, [5, undefined])], 1000)
    expect(reasons(m, 'a')).not.toContain('Cheapest each'); expect(reasons(m, 'b')).not.toContain('Cheapest each')
    expect(reasons(m, 'b')).toContain('Shortest commute'); expect(m.get('c')!.tone).toBe('none')
  })
  it('does not call a 20 km drive the shortest because it is two minutes quicker than a 7 km one', () => {
    const m = fitsOf([item('far', 300, [[22, 20]]), item('near', 310, [[24, 7]])], 1000)
    expect(reasons(m, 'near')).toContain('Shortest commute'); expect(reasons(m, 'far')).not.toContain('Shortest commute')
  })
  it('gives a listing with no trips at all (no location yet) a not-enough-data verdict, not a crash', () => {
    expect(fitsOf([item('x', 300, []), item('y', 350, [10])], 1000).get('x')!.tone).toBe('none')
  })
})
