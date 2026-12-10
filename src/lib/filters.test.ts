import { describe, expect, it } from 'vitest'
import { NO_FILTERS, activeCount, matches, rentLabel, rentSteps, roomsLabel } from './filters'

const p = { rent: 1800, bedrooms: 3, favourite: false, status: 'Considering' as const, lat: 3.1, lng: 101.6 }

describe('matches', () => {
  it('shows everything except rejected by default', () => {
    expect(matches(p, NO_FILTERS)).toBe(true)
    expect(matches({ ...p, status: 'Rejected' }, NO_FILTERS)).toBe(false)
    expect(matches({ ...p, status: 'Rejected' }, { ...NO_FILTERS, rejected: true })).toBe(true)
  })
  it('price, rooms and starred', () => {
    expect(matches(p, { ...NO_FILTERS, maxRent: '1500' })).toBe(false)
    expect(matches(p, { ...NO_FILTERS, maxRent: '1800' })).toBe(true)
    expect(matches(p, { ...NO_FILTERS, minRooms: 4 })).toBe(false)
    expect(matches(p, { ...NO_FILTERS, minRooms: 3 })).toBe(true)
    expect(matches(p, { ...NO_FILTERS, starred: true })).toBe(false)
  })
  it('an empty or zero price means any price', () => {
    expect(matches(p, { ...NO_FILTERS, maxRent: '' })).toBe(true)
    expect(matches(p, { ...NO_FILTERS, maxRent: '0' })).toBe(true)
  })
  it('search this area keeps listings inside the box and drops ones without a location', () => {
    const area = [3, 101.5, 3.2, 101.7] as [number, number, number, number]
    expect(matches(p, { ...NO_FILTERS, area })).toBe(true)
    expect(matches({ ...p, lng: 101.8 }, { ...NO_FILTERS, area })).toBe(false)
    expect(matches({ ...p, lat: undefined, lng: undefined }, { ...NO_FILTERS, area })).toBe(false)
  })
})

describe('chip helpers', () => {
  it('rent steps cover the listings and keep a typed value', () => {
    expect(rentSteps([1200, 2600], '')).toEqual([1000, 1500, 2000, 2500, 3000])
    expect(rentSteps([4100], '1750')).toEqual([1000, 1500, 1750, 2000, 2500, 3000, 3500, 4000, 4500])
  })
  it('labels', () => {
    expect(rentLabel('')).toBe('Any price')
    expect(rentLabel('2000')).toBe('Up to RM2,000')
    expect(roomsLabel(0)).toBe('Any rooms')
    expect(roomsLabel(1)).toBe('1+ room')
    expect(roomsLabel(3)).toBe('3+ rooms')
  })
  it('counts active filters', () => {
    expect(activeCount(NO_FILTERS)).toBe(0)
    expect(activeCount({ ...NO_FILTERS, starred: true, minRooms: 2 })).toBe(2)
  })
})
