import { describe, expect, it } from 'vitest'
import { seed } from './seed'
import { facts, streetViewUrl } from './glance'
import type { Property } from '../types'

const prop = (o: Partial<Property> = {}): Property => ({
  ...seed().properties[0], arrangement: 'whole', bedrooms: 3, bathrooms: 2, furnishing: 'Fully furnished', type: 'Condominium',
  available: '', minTenancy: 0, utilitiesIncluded: false, internetIncluded: false, ...o,
})

describe('facts (the at-a-glance chips)', () => {
  it('lists rooms, furnishing and terms in reading order', () => {
    expect(facts(prop({ available: '2027-02-01', minTenancy: 6 }))).toEqual(['3 bed', '2 bath', 'Furnished', 'Condominium', 'From 1 Feb 2027', 'Min 6 months'])
  })
  it('says private room instead of the bedroom count, and shortens partly furnished', () => {
    const f = facts(prop({ arrangement: 'room', furnishing: 'Partially furnished' }))
    expect(f[0]).toBe('Private room'); expect(f).not.toContain('3 bed'); expect(f).toContain('Partly furnished')
  })
  it('leaves out what is not filled in, so nothing reads 0 bed or undefined', () => {
    expect(facts(prop({ bedrooms: 0, bathrooms: 0, type: '  ', furnishing: 'Unfurnished' }))).toEqual(['Unfurnished'])
  })
  it('says what the rent already includes', () => {
    const f = facts(prop({ utilitiesIncluded: true, internetIncluded: true }))
    expect(f).toContain('Utilities included'); expect(f).toContain('Internet included')
  })
  it('shows a date it cannot read as typed, and says 1 month in the singular', () => {
    expect(facts(prop({ available: 'mid March', minTenancy: 1 }))).toEqual(expect.arrayContaining(['From mid March', 'Min 1 month']))
    expect(facts(prop({ available: '2027-13-45' }))).toContain('From 2027-13-45')
  })
  it('does not move the date with the time zone', () => {
    expect(facts(prop({ available: '2027-01-01' }))).toContain('From 1 Jan 2027')
    expect(facts(prop({ available: '2027-12-31' }))).toContain('From 31 Dec 2027')
  })
})

describe('streetViewUrl', () => {
  it('is a plain Google Maps link that opens Street View at the pin, with no key', () => {
    expect(streetViewUrl(3.1, 101.6)).toBe('https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=3.1,101.6')
  })
})
