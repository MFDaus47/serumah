import { describe, expect, it } from 'vitest'
import { seed } from './seed'
import { beatenBy, easyMax, feels, goersOf, isOver, overText, toneOf, tripsFrom, type Goer, type Rival, type Trip } from './trips'
import type { AppState, Tenant, Workplace } from '../types'

const wp = (id: string, over: Partial<Workplace> = {}): Workplace => ({ id, name: id.toUpperCase(), company: '', address: '', description: '', hours: '', active: true, color: '#000', lat: 3.1, lng: 101.6, ...over })
const person = (name: string, workplaceId: string, over: Partial<Tenant> = {}): Tenant => ({ id: name, name, status: 'Confirmed', workplaceId, notes: '', ...over })
const state = (tenants: Tenant[], workplaces: Workplace[]): AppState => ({ ...seed(), tenants, workplaces })
const trip = (min: number | undefined, km?: number, o: Partial<Trip> & { max?: number; maxKm?: number; name?: string } = {}): Trip => {
  const w = o.w ?? wp('w'), way = o.way ?? 'car', max = o.max ?? (way === 'car' ? 40 : 50)
  return { key: `${w.id}|${way}`, w, way, who: [{ id: o.name ?? 'Ali', name: o.name ?? 'Ali', w, way, max, maxKm: way === 'car' ? o.maxKm ?? 20 : undefined }], min, km, ...o }
}

describe('distance counts as well as time', () => {
  it('only minutes matter up to 10 km, and each km past it counts as one more', () => {
    expect(feels(24, 7)).toBe(24); expect(feels(24, 10)).toBe(24); expect(feels(22, 12)).toBe(24); expect(feels(22, 20)).toBe(32); expect(feels(35)).toBe(35) // a train ride has no km
  })
  it('colours a quick but far drive amber where the minutes alone would be green', () => {
    expect(toneOf(trip(18, 9))).toBe('good'); expect(toneOf(trip(18, 14))).toBe('ok'); expect(toneOf(trip(45, 9))).toBe('bad'); expect(toneOf(trip(undefined))).toBe('none')
    expect(toneOf(trip(28, undefined, { way: 'train' }))).toBe('good'); expect(toneOf(trip(undefined, undefined, { none: true }))).toBe('bad')
  })
  it('past 20 km a drive is too far however quick, unless that person accepts more', () => {
    const far = (km: number, maxKm?: number) => { const t = trip(22, km, { maxKm }); return isOver(t, t.who[0]) }
    expect([far(20), far(20.4), far(21), far(25), far(25, 30), far(9, 8)]).toEqual([false, false, true, true, false, true]); expect(toneOf(trip(22, 25))).toBe('bad'); expect(toneOf(trip(22, 25, { maxKm: 30 }))).toBe('ok')
    const t = trip(22, 25, { maxKm: 30 }); t.who.push({ ...t.who[0], id: 'Mei', name: 'Mei', maxKm: 20 }); expect(toneOf(t)).toBe('bad') // one of the two on this trip accepts less
  })
  it('says by how much', () => {
    const say = (min: number, km?: number) => { const t = trip(min, km); return overText(t, t.who[0]) }
    expect([say(52, 9), say(22, 25), say(45, 23), say(30, 9)]).toEqual(['12 min over', '5 km too far', '5 min and 3 km over', ''])
  })
  it('follows the longest trip the person accepts', () => { expect(easyMax({ way: 'car', max: 40 })).toBe(20); expect(easyMax({ way: 'train', max: 50 })).toBe(30); expect(toneOf(trip(45, 9, { max: 60 }))).toBe('ok') })
})

describe('goersOf (who travels where, and how)', () => {
  const st = state([person('Ali', 'a'), person('Abu', 'a', { way: 'train', maxMin: 35, maxKm: 30 }), person('Out', 'b', { status: 'Unlikely' }), person('None', '')], [wp('a'), wp('b'), wp('c'), wp('d', { lat: undefined }), wp('e', { active: false })])
  it('is one per counted housemate with a place to go, driving up to 40 min unless they said otherwise', () => {
    expect(goersOf(st).filter((g) => g.name).map((g) => [g.name, g.w.id, g.way, g.max])).toEqual([['Ali', 'a', 'car', 40], ['Abu', 'a', 'train', 35]])
  })
  it('a workplace nobody is assigned to yet counts as one unnamed person; one with only people who are out does not', () => {
    expect(goersOf(st).filter((g) => !g.name).map((g) => g.w.id)).toEqual(['c'])
  })
  it('can put everybody in a car or on the train; their own limit only holds for their own way', () => {
    expect(goersOf(st, 'train').map((g) => [g.name, g.way, g.max])).toEqual([['Ali', 'train', 50], ['Abu', 'train', 35], ['', 'train', 50]])
    expect(goersOf(st, 'car').find((g) => g.name === 'Abu')).toMatchObject({ way: 'car', max: 40, maxKm: 30 }) // but a distance is always about driving
    expect(goersOf(st).map((g) => g.maxKm)).toEqual([20, undefined, 20])
  })
})

describe('tripsFrom (one trip per workplace and way)', () => {
  const st = state([person('Ali', 'a'), person('Siti', 'a'), person('Abu', 'a', { way: 'train' }), person('Mei', 'b')], [wp('a'), wp('b')])
  const drive = { minutes: 15, distKm: 9.5, source: 'routing' as const, updatedAt: '' }
  it('puts people together, uses the rush-hour time when known, and marks what is not known yet', () => {
    const t = tripsFrom({ lat: 3.1, lng: 101.6 }, goersOf(st), (w) => (w.id === 'a' ? { d: drive, rush: { toWork: 25, free: 14, home: 28, homeFree: 14, arrive: '09:00', leave: '18:00' } } : {}), () => () => null)
    expect(t.map((x) => [x.w.id, x.way, x.who.map((g) => g.name), x.min, x.km, !!x.none])).toEqual([['a', 'car', ['Ali', 'Siti'], 25, 9.5, false], ['a', 'train', ['Abu'], undefined, undefined, true], ['b', 'car', ['Mei'], undefined, undefined, false]])
  })
  it('is empty without a location', () => expect(tripsFrom({}, goersOf(st), () => ({}), () => () => null)).toEqual([]))
})

describe('beatenBy (another saved home is cheaper and no worse for anybody)', () => {
  const A = wp('a'), B = wp('b')
  const home = (id: string, per: number, trips: [number, number][], o: Partial<Rival> = {}): Rival => ({ id, name: id, per, rejected: false, room: false, beds: 3, furnished: 2, trips: trips.map(([m, k], i) => trip(m, k, { w: [A, B][i], name: ['Ali', 'Mei'][i] })), ...o })
  const by = (...hs: Rival[]) => { const m = beatenBy(hs); return Object.fromEntries([...m].map(([k, v]) => [k, v.id])) }
  it('says so when it is cheaper and better for every housemate', () => {
    const m = beatenBy([home('Dear', 500, [[30, 12], [25, 10]]), home('Nice', 440, [[20, 8], [18, 7]])])
    expect(m.get('Dear')).toEqual({ id: 'Nice', name: 'Nice', why: 'RM60 less each, and a shorter trip for everyone' }); expect(m.has('Nice')).toBe(false)
  })
  it('does not call a longer drive better because it is two minutes quicker', () => {
    expect(by(home('near', 500, [[24, 7]]), home('far', 480, [[22, 20]]))).toEqual({}) // KK Mart, 20 km away in light traffic
    expect(by(home('near', 470, [[24, 7]]), home('far', 480, [[22, 20]]))).toEqual({ far: 'near' })
  })
  it('does not call a home better when it takes somebody past their limit and this one does not', () => {
    expect(by(home('ok', 500, [[30, 19.8]]), home('past', 400, [[26, 21.4]]))).toEqual({})
  })
  it('one housemate worse off is enough to say nothing', () => expect(by(home('x', 500, [[30, 12], [10, 4]]), home('y', 400, [[10, 4], [25, 10]]))).toEqual({}))
  it('ignores rejected homes, unknown trips, and places with fewer bedrooms, less furniture or another kind of letting', () => {
    const dear = home('dear', 500, [[30, 12]]), cheap = (o: Partial<Rival>) => home('cheap', 400, [[20, 8]], o)
    expect(by(dear, cheap({}))).toEqual({ dear: 'cheap' })
    for (const o of [{ rejected: true }, { beds: 2 }, { furnished: 1 }, { room: true }, { trips: [trip(undefined, undefined, { w: A })] }]) expect(by(dear, cheap(o))).toEqual({})
    expect(by({ ...dear, rejected: true }, cheap({}))).toEqual({})
  })
  it('a hair cheaper with the same trips beats nothing, and the best of several is named', () => {
    expect(by(home('p', 500, [[20, 8]]), home('q', 497, [[20, 8]]))).toEqual({})
    expect(by(home('p', 500, [[20, 8]]), home('q', 450, [[20, 8]]), home('r', 420, [[19, 8]]))).toEqual({ p: 'r', q: 'r' })
    expect(beatenBy([home('p', 500, [[20, 8]]), home('q', 450, [[20, 8]])]).get('p')!.why).toBe('RM50 less each, and nobody travels longer')
    expect(beatenBy([home('p', 500, [[30, 18]]), home('q', 500, [[20, 8]])]).get('p')!.why).toBe('Same price, and a shorter trip for everyone')
  })
  it('counts a housemate with no train or bus as worse than any trip', () => {
    const none = home('none', 500, []), some = home('some', 450, [])
    none.trips = [trip(undefined, undefined, { w: A, way: 'train', none: true })]; some.trips = [trip(45, undefined, { w: A, way: 'train' })]
    expect(by(none, some)).toEqual({ none: 'some' }); expect(by({ ...none, per: 400 }, some)).toEqual({})
  })
})
export type { Goer }
