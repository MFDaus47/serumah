import { describe, expect, it } from 'vitest'
import { costOf, depositsOf, haversine, liveWorkplaces, monthsBetween, nearestStations, safeUrl, shareOf, trainRoute } from './calc'
import { areaName, parseCoords } from './geo'
import { queries } from './auto'
import { defaultSettings } from './seed'
import type { Property, Station, Tenant } from '../types'

const p = { rent: 1500, utilitiesIncluded: false, internetIncluded: false, arrangement: 'whole', depositSecurity: 1500, depositAdvance: 750, depositUtility: 200, otherCharges: 0, available: '' } as Property

describe('cost', () => {
  it('splits RM1700 equally (spec example)', () => {
    const s = { ...defaultSettings, utilities: 100, internet: 100 }
    expect(costOf(p, s, 5).perTenant).toBeCloseTo(340)
    expect(costOf(p, s, 6).perTenant).toBeCloseTo(283.33, 2)
    expect(costOf(p, s, 4).remaining).toBeCloseTo(1200 - 425)
  })
  it('does not divide a private room', () => expect(costOf({ ...p, arrangement: 'room', rent: 600 }, defaultSettings, 5).perTenant).toBe(850))
  it('splits the move-in payment', () => expect(costOf(p, defaultSettings, 5).moveInPerTenant).toBe(490))
  it('gives each person their own share of the rent, utilities and internet', () => {
    const c = costOf(p, { ...defaultSettings, utilities: 100, internet: 50 }, 5)
    expect([c.rentEach, c.utilitiesEach, c.internetEach]).toEqual([300, 20, 10])
    expect(c.rentEach + c.utilitiesEach + c.internetEach).toBeCloseTo(c.perTenant)
  })
  it('counts nothing extra for utilities or internet the listing includes', () => {
    const c = costOf({ ...p, utilitiesIncluded: true, internetIncluded: true }, { ...defaultSettings, utilities: 100, internet: 50 }, 5)
    expect([c.utilitiesEach, c.internetEach]).toEqual([0, 0])
  })
  it('does not divide the rent of a private room either', () => {
    expect(costOf({ ...p, arrangement: 'room', rent: 600 }, defaultSettings, 5).rentEach).toBe(600)
  })
  it('shareOf is an equal share of an amount quoted for the whole place, or all of it for a room', () => {
    expect(shareOf(p, 5, 1500)).toBe(300)
    expect(shareOf({ ...p, arrangement: 'room' }, 5, 600)).toBe(600)
  })
  it('measures the stay in months', () => expect(monthsBetween('2027-02-01', '2027-07-16')).toBeCloseTo(5.5, 0))
})

describe('geo', () => {
  it('haversine', () => { expect(haversine([3, 101], [3, 101])).toBe(0); expect(haversine([3, 101], [3.009, 101])).toBeGreaterThan(990) })
  it('reads coordinates from a pasted pair and from Google Maps links', () => {
    expect(parseCoords('3.092228, 101.544640')).toEqual([3.092228, 101.54464])
    expect(parseCoords('https://www.google.com/maps/place/X/@3.1234,101.5678,17z/data=!3d3.1111!4d101.2222')).toEqual([3.1111, 101.2222])
    expect(parseCoords('https://www.google.com/maps/@3.1234,101.5678,17z')).toEqual([3.1234, 101.5678])
    expect(parseCoords('999, 5')).toBeNull(); expect(parseCoords('hello')).toBeNull()
  })
  it('names an area from OSM address parts', () => {
    expect(areaName({ suburb: 'Bangsar', city: 'Kuala Lumpur' })).toBe('Bangsar, Kuala Lumpur')
    expect(areaName({ city: 'Kuala Lumpur', town: 'Kuala Lumpur' })).toBe('Kuala Lumpur')
    expect(areaName({})).toBeNull()
  })
  it('only lets web links be opened', () => { expect(safeUrl('javascript:alert(1)')).toBe(''); expect(safeUrl('https://a.com/x')).toBe('https://a.com/x') })
  it('tries the most specific address first and drops parts after', () => {
    const q = queries('CTC', 'Tower A, Plaza 33, No. 1 Jalan Kemajuan, Section 13, 46200 Petaling Jaya, Selangor, Malaysia')
    expect(q[0]).toMatch(/^Tower A/); expect(q).toContain('Plaza 33, No. 1 Jalan Kemajuan, Section 13, 46200 Petaling Jaya, Selangor, Malaysia'); expect(q.some((x) => /Seksyen/.test(x))).toBe(true)
  })
})

const S = (id: string, lat: number, lines: string[]) => ({ id, name: id.toUpperCase(), kind: 'LRT', lat, lng: 101.6, lines }) as Station
describe('train routes', () => {
  // A and B on line X; B and C on line Y; D on line Z only; E on line W, linked to Y at C2
  const st = [S('a', 3.10, ['X']), S('b', 3.20, ['X', 'Y']), S('c', 3.30, ['Y']), S('d', 3.50, ['Z'])]
  const at = (lat: number) => ({ lat, lng: 101.6 })
  it('finds a direct line', () => { const r = trainRoute(at(3.10), at(3.20), st)!; expect(r.transfers).toBe(0); expect(r.legs.map((l) => l.line)).toEqual(['X']) })
  it('finds a route with one change, at the station both lines share', () => {
    const r = trainRoute(at(3.10), at(3.30), st)!
    expect(r.transfers).toBe(1); expect(r.legs.map((l) => [l.line, l.to.id])).toEqual([['X', 'b'], ['Y', 'c']])
  })
  it('says null when no lines connect, undefined with no stations', () => { expect(trainRoute(at(3.10), at(3.50), [st[0], st[3]])).toBeNull(); expect(trainRoute(at(3.1), at(3.2), [])).toBeUndefined() })
  it('picks the nearest stations without repeats', () => expect(nearestStations(at(3.10), [...st, { ...st[0], id: 'a2' }], 3).map((x) => x.s.name)).toEqual(['A', 'B', 'C']))
})

describe('liveWorkplaces', () => {
  const w = (id: string, active = true) => ({ id, active })
  const t = (workplaceId: string, status: Tenant['status']) => ({ id: workplaceId + status, name: 'x', status, workplaceId, notes: '' }) as Tenant
  it('drops a workplace when everyone assigned to it is out of the group', () => {
    const out = liveWorkplaces([w('a'), w('b')], [t('a', 'Not Participating'), t('b', 'Confirmed')], defaultSettings)
    expect(out.map((x) => x.id)).toEqual(['b'])
  })
  it('keeps it while at least one assigned housemate is in the group', () => {
    expect(liveWorkplaces([w('a')], [t('a', 'Unlikely'), t('a', 'Likely')], defaultSettings)).toHaveLength(1)
  })
  it('keeps a workplace nobody is assigned to, and drops hidden ones', () => {
    expect(liveWorkplaces([w('a'), w('h', false)], [], defaultSettings).map((x) => x.id)).toEqual(['a'])
  })
  it('follows the statuses ticked as participating', () => {
    const s = { ...defaultSettings, pool: ['Unlikely' as const] }
    expect(liveWorkplaces([w('a')], [t('a', 'Confirmed')], s)).toHaveLength(0)
  })
})

describe('deposits', () => {
  const none = { ...p, depositSecurity: 0, depositAdvance: 0, depositUtility: 0 } as Property
  it('estimates blank deposits from the rent: 2 months, 1 month in advance and half a month for utilities', () => {
    expect(depositsOf(none)).toEqual([
      { label: 'Security deposit', amount: 3000, estimated: true }, { label: 'Advance rental', amount: 1500, estimated: true },
      { label: 'Utility deposit', amount: 750, estimated: true }, { label: 'Other one-off charges', amount: 0, estimated: false }])
    const c = costOf(none, defaultSettings, 5)
    expect(c.moveIn).toBe(5250); expect(c.moveInPerTenant).toBe(1050); expect(c.moveInEstimated).toBe(true)
  })
  it('keeps a typed amount and estimates only the ones left blank', () => {
    expect(depositsOf({ ...none, depositSecurity: 1500 }).map((d) => [d.amount, d.estimated])).toEqual([[1500, false], [1500, true], [750, true], [0, false]])
    expect(costOf(p, defaultSettings, 5).moveInEstimated).toBe(false)
  })
  it('counts blanks as RM0 when told they are exact, and never estimates without a rent', () => {
    expect(costOf({ ...none, depositsExact: true }, defaultSettings, 5)).toMatchObject({ moveIn: 0, moveInEstimated: false })
    expect(costOf({ ...none, rent: 0 }, defaultSettings, 5)).toMatchObject({ moveIn: 0, moveInEstimated: false })
  })
  it('a dearer place with blank deposits no longer looks cheaper to move into', () => {
    expect(costOf({ ...none, rent: 2500 }, defaultSettings, 5).moveInPerTenant).toBeGreaterThan(costOf(p, defaultSettings, 5).moveInPerTenant)
  })
  it('a private room pays its own deposits', () => {
    expect(costOf({ ...none, arrangement: 'room', rent: 800 }, defaultSettings, 5).moveInPerTenant).toBe(2800)
  })
})
