import { describe, expect, it } from 'vitest'
import type { Around, Cat } from './neighbourhood'
import { pointsOf, type PointsIn } from './reportpoints'
import { costOf } from './calc'
import { fitOf } from './fit'
import { seed } from './seed'
import type { Property, Way, Workplace } from '../types'
import type { Trip } from './trips'

const s = seed(), W = { id: 'w', name: 'Cyberjaya campus', leave: '22:30', arrive: '08:30', hours: '' } as Workplace
const trip = (min: number | undefined, km?: number, o: { way?: Way; name?: string; none?: boolean } = {}): Trip => { const way = o.way ?? 'car', w = W; return { key: way, w, way, who: [{ id: 'r', name: o.name ?? 'Raj', w, way, max: 40, maxKm: 20 }], min, km, none: o.none } }
const near = (o: Partial<Record<Cat, number | null>> = {}) => Object.fromEntries((['food', 'grocery', 'gym', 'laundry', 'mosque'] as Cat[]).map((k) => [k, { count: 1, nearest: k in o ? o[k]! : 200, list: [] } satisfies Around])) as unknown as Record<Cat, Around>
const make = (o: Partial<Property> = {}, x: Partial<PointsIn> = {}) => {
  const p: Property = { ...s.properties[0], rent: 1500, minTenancy: 5, available: '2027-01-15', bedrooms: 5, depositsExact: true, ...o }, n = x.n ?? 5, trips = x.trips ?? [trip(18, 8)]
  const cost = costOf(p, s.settings, n)
  return pointsOf({ p, n, settings: s.settings, cost, trips, fit: fitOf({ per: cost.perTenant, allowance: s.settings.allowance, trips }), homes: 1, station: { name: 'Kerinchi', d: 598, kind: 'LRT' }, around: near(), ...x })
}
const all = (r: ReturnType<typeof make>) => [...r.good, ...r.watch].join(' | ')

describe('pointsOf (what is good about a home, and what to know before choosing it)', () => {
  it('has only good things to say about a cheap, close, well-placed home', () => {
    const r = make()
    expect(r.watch).toEqual([]); expect(r.good).toEqual(expect.arrayContaining(['RM850 a month under the allowance, each', 'An easy trip to work for everyone', 'Kerinchi station (LRT) is 598 m away in a straight line', 'Food, groceries, gym, laundry and a surau close by', 'Fully furnished']))
  })
  it('names who is past their limit, by how much and to where', () => {
    expect(make({}, { trips: [trip(32, 30)] }).watch[0]).toBe('The trip to Cyberjaya campus is 10 km too far for Raj')
    expect(make({}, { trips: [trip(45, 12)] }).watch[0]).toBe('The trip to Cyberjaya campus is 5 min over for Raj')
    expect(make({}, { trips: [trip(undefined, undefined, { way: 'train', none: true })] }).watch[0]).toBe('No train or bus takes Raj to Cyberjaya campus')
    expect(all(make({}, { trips: [trip(32, 30)] }))).not.toContain('for everyone')
  })
  it('puts three or more bad trips in one line, since the chart above it has each of them', () => {
    const bad = (...who: string[]) => make({}, { trips: who.map((name) => trip(45, 30, { name })) }).watch.filter((x) => /over|too/.test(x))
    expect(bad('Ali', 'Mei')).toHaveLength(2)
    expect(bad('Ali', 'Mei', 'Raj')).toEqual(['The trip to work is too long or too far for Ali, Mei and Raj'])
    expect(bad('', '', '')).toEqual(['The trip to work is too long or too far for 3 people'])
  })
  it('says everyone is within their limits when the trips are fine but not easy', () => expect(make({}, { trips: [trip(35, 12)] }).good).toContain('Everyone is within their own limits'))
  it('warns when it costs more than the allowance', () => { const r = make({ rent: 7000 }); expect(r.watch).toContain('RM250 a month over the allowance, each'); expect(all(r)).not.toContain('under the allowance') })
  it('warns about a tenancy longer than the stay, a late start, and guessed deposits', () => {
    const r = make({ minTenancy: 12, available: '2027-02-15', depositsExact: false, depositSecurity: 0 })
    expect(r.watch).toEqual(expect.arrayContaining(['Minimum tenancy is 12 months, your stay is 5.0', 'Free from 15 Feb 2027, after you need it (1 Feb 2027)', 'Some move-in amounts are estimates, so ask the owner']))
  })
  it('says how many people share the bedrooms, for a whole unit only', () => {
    expect(make({ bedrooms: 3 }).watch).toContain('3 bedrooms for 5 people'); expect(all(make({ bedrooms: 1, arrangement: 'room' }))).not.toContain('bedroom')
    expect(all(make({ bedrooms: 0 }))).not.toContain('bedroom') // not filled in
  })
  it('names the daily needs that are missing, and a station that is far', () => {
    const r = make({}, { around: near({ gym: null, mosque: 2400 }), station: { name: 'UPM', d: 2300, kind: 'KTM' } })
    expect(r.watch).toEqual(expect.arrayContaining(['No gym or surau mapped within a short walk', 'The nearest station, UPM (KTM), is 2.30 km away in a straight line'])); expect(all(r)).not.toContain('close by')
  })
  it('warns when the last train leaves before somebody who rides finishes work, and not for a driver', () => {
    const last = { leave: 22 * 60 + 2, hop: {} } as never, ride = trip(45, undefined, { way: 'train' })
    expect(make({}, { trips: [ride], lastHome: () => last }).watch).toContain('Raj finishes at 22:30, but the last way home by train leaves at 22:02')
    expect(make({}, { trips: [ride], lastHome: () => null }).watch).toContain('No train or bus home for Raj at night')
    expect(all(make({}, { trips: [trip(20, 9)], lastHome: () => null }))).not.toContain('at night')
  })
  it('says which saved home beats it, and when it is the cheapest or closest of them', () => {
    expect(make({}, { beaten: { id: 'x', name: 'Setapak', why: 'RM180 less each, and nobody travels longer' } }).watch).toContain('Setapak beats this one: RM180 less each, and nobody travels longer')
    const f = fitOf({ per: 300, allowance: 1200, trips: [trip(18, 8)], cheapest: true, shortest: true })
    expect(make({}, { fit: f, homes: 7 }).good).toEqual(expect.arrayContaining(['The cheapest of your 7 homes', 'The shortest commute of your 7 homes']))
  })
  it('says a time is not known yet rather than calling the trip fine', () => {
    const r = make({}, { trips: [trip(undefined)] }); expect(r.watch).toContain('The drive to Cyberjaya campus is not worked out yet'); expect(all(r)).not.toContain('for everyone'); expect(all(r)).not.toContain('limits')
  })
})
