import { describe, expect, it } from 'vitest'
import { bestFirst, fitOf, fitsOf, uniqueMin, type FitTone } from './fit'

const base = { per: 350, allowance: 1000, mins: [5, 9, 10], way: 'car' as const }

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
  it('is a stretch when a trip is long', () => {
    const f = fitOf({ ...base, mins: [8, 45] })
    expect(f.tone).toBe('bad'); expect(f.reasons[0]).toBe('Longest trip 45 min')
  })
  it('is okay when the money is tight or the trip is only fine', () => {
    expect(fitOf({ ...base, per: 800 }).tone).toBe('ok')
    expect(fitOf({ ...base, mins: [10, 30] }).tone).toBe('ok')
  })
  it('leads with the money when that is the only reason it is just okay', () => {
    const f = fitOf({ ...base, per: 830 })
    expect(f.tone).toBe('ok'); expect(f.reasons[0]).toBe('83% of allowance')
  })
  it('points out a big gap between the closest and the farthest workplace', () => {
    const f = fitOf({ ...base, mins: [5, 30] })
    expect(f.reasons).toContain('25 min between the closest and farthest')
  })
  it('uses the longer train limits when the trips are by train', () => {
    expect(fitOf({ ...base, mins: [25], way: 'train' }).tone).toBe('good')
    expect(fitOf({ ...base, mins: [25], way: 'car' }).tone).toBe('ok')
  })
  it('does not judge what it does not know', () => {
    expect(fitOf({ ...base, mins: [5, undefined] })).toMatchObject({ tone: 'none', label: 'Not enough data', reasons: ['Commute times still loading'] })
    expect(fitOf({ ...base, mins: [] })).toMatchObject({ tone: 'none', reasons: ['Add a workplace to see commutes'] })
    expect(fitOf({ ...base, mins: [5, undefined], per: 1200 }).tone).toBe('bad') // over budget needs no commute times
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
  const row = (id: string, tone: FitTone, per: number, starred = false, rejected = false) => ({ id, tone, per, starred, rejected })
  const order = (rows: ReturnType<typeof row>[]) => bestFirst(rows, (r) => r).map((r) => r.id)
  it('puts starred first, then good, okay, not enough data, a stretch', () => {
    expect(order([row('stretch', 'bad', 300), row('none', 'none', 300), row('ok', 'ok', 300), row('good', 'good', 300), row('star', 'bad', 900, true)])).toEqual(['star', 'good', 'ok', 'none', 'stretch'])
  })
  it('puts the cheaper one first when the fit is the same, and keeps the given order on a full tie', () => {
    expect(order([row('a', 'good', 500), row('b', 'good', 400), row('c', 'good', 400)])).toEqual(['b', 'c', 'a'])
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
  const item = (id: string, per: number, mins: (number | undefined)[], rejected = false) => ({ id, per, rejected, mins })
  const reasons = (m: ReturnType<typeof fitsOf>, id: string) => m.get(id)!.reasons

  it('marks the cheapest and the shortest commute among the listings that are not rejected', () => {
    const m = fitsOf([item('a', 300, [12, 12]), item('b', 400, [6, 6]), item('gone', 100, [1, 1], true)], 1000, 'car')
    expect(reasons(m, 'a')).toContain('Cheapest each'); expect(reasons(m, 'a')).not.toContain('Shortest commute')
    expect(reasons(m, 'b')).toContain('Shortest commute')
    expect(reasons(m, 'gone')).not.toContain('Cheapest each') // rejected: still judged, never the one to beat
  })
  it('marks nobody when two listings tie, and a listing with a trip still loading is not the shortest', () => {
    const m = fitsOf([item('a', 300, [12]), item('b', 300, [9]), item('c', 500, [5, undefined])], 1000, 'car')
    expect(reasons(m, 'a')).not.toContain('Cheapest each'); expect(reasons(m, 'b')).not.toContain('Cheapest each')
    expect(reasons(m, 'b')).toContain('Shortest commute'); expect(m.get('c')!.tone).toBe('none')
  })
  it('gives a listing with no trips at all (no location yet) a not-enough-data verdict, not a crash', () => {
    expect(fitsOf([item('x', 300, []), item('y', 350, [10])], 1000, 'car').get('x')!.tone).toBe('none')
  })
})
