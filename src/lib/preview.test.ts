import { describe, expect, it } from 'vitest'
import type { Property } from '../types'
import { isListingLink, listWords, mergePreview } from './preview'

const blank: Property = {
  id: 'p1', name: '', address: '', area: '', url: '', platform: '', rent: 0, type: 'Condominium', arrangement: 'whole', bedrooms: 3, bathrooms: 2,
  furnishing: 'Fully furnished', facilities: [], utilitiesIncluded: false, internetIncluded: false, depositSecurity: 0, depositAdvance: 0, depositUtility: 0,
  otherCharges: 0, minTenancy: 6, available: '', photos: [], notes: '', status: 'Considering', favourite: false, contacted: false, viewed: false, demo: false, updatedAt: '',
}
const LINK = 'https://www.propertyguru.com.my/property-listing/residensi-contoh-for-rent-by-sample-agent-500000001'
const page = { url: LINK, platform: 'PropertyGuru', name: 'Residensi Contoh', rent: 2450, bedrooms: 1, bathrooms: 1, lat: 3.11, lng: 101.66, type: 'Serviced Residence', photo: 'https://cdn.test/a.jpg' }

describe('mergePreview', () => {
  it('fills a new form, replacing its defaults', () => {
    const { next, filled } = mergePreview({ ...blank, url: LINK + '?utm=x' }, page, blank)
    expect(next).toMatchObject({ name: 'Residensi Contoh', rent: 2450, bedrooms: 1, bathrooms: 1, type: 'Serviced Residence', lat: 3.11, lng: 101.66, geo: 'auto', photos: ['https://cdn.test/a.jpg'], url: LINK, platform: 'PropertyGuru' })
    expect(filled).toEqual(['name', 'rent', 'bedrooms', 'bathrooms', 'type', 'location', 'photo'])
  })
  it('never overwrites what the person typed', () => {
    const typed = { ...blank, name: 'My name for it', rent: 2000, bedrooms: 4 }
    const { next, filled } = mergePreview(typed, page, blank)
    expect(next).toMatchObject({ name: 'My name for it', rent: 2000, bedrooms: 4 })
    expect(filled).not.toContain('name')
  })
  it('on an existing listing, keeps values even when they look like defaults', () => {
    const saved = { ...blank, name: 'Old', rent: 1800 } // 3 bedrooms on purpose
    expect(mergePreview(saved, page, null).next.bedrooms).toBe(3)
  })
  it('keeps hand-placed coordinates and does not add the same photo twice', () => {
    const cur = { ...blank, lat: 3.2, lng: 101.7, geo: 'manual' as const, photos: ['https://cdn.test/a.jpg'] }
    const { next, filled } = mergePreview(cur, page, blank)
    expect(next).toMatchObject({ lat: 3.2, lng: 101.7, geo: 'manual', photos: ['https://cdn.test/a.jpg'] })
    expect(filled).not.toContain('location')
  })
  it('keeps the link and fills nothing else when the page was blocked', () => {
    const { next, filled } = mergePreview({ ...blank, url: LINK }, { url: LINK, platform: 'PropertyGuru' }, blank)
    expect(next).toEqual({ ...blank, url: LINK, platform: 'PropertyGuru' }); expect(filled).toEqual([])
  })
})

describe('mergePreview with a pasted listing', () => {
  const pasted = { name: 'Residensi Contoh', rent: 1800, arrangement: 'room' as const, depositSecurity: 3600, depositUtility: 900, minTenancy: 12, available: '2027-02-01', internetIncluded: true, photos: ['https://cdn.test/1.jpg', 'https://cdn.test/2.jpg'], links: ['https://www.mudah.my/a.htm'] }
  it('fills the deposits, terms, photos and links too, and says so', () => {
    const { next, filled } = mergePreview(blank, pasted, blank)
    expect(next).toMatchObject({ rent: 1800, arrangement: 'room', depositSecurity: 3600, depositAdvance: 0, depositUtility: 900, minTenancy: 12, available: '2027-02-01', internetIncluded: true, photos: pasted.photos, url: 'https://www.mudah.my/a.htm', links: [] })
    expect(filled).toEqual(['name', 'rent', 'whole unit or room', 'deposits', 'minimum stay', 'available date', 'what is included', '2 photos', 'link'])
  })
  it('adds a second site’s link and photos to the ones already there, once each', () => {
    const cur = { ...blank, name: 'Mine', rent: 1700, url: LINK, photos: ['https://cdn.test/1.jpg'] }
    const { next, filled } = mergePreview(cur, pasted, null)
    expect(next).toMatchObject({ name: 'Mine', rent: 1700, url: LINK, links: ['https://www.mudah.my/a.htm'], photos: ['https://cdn.test/1.jpg', 'https://cdn.test/2.jpg'] })
    expect(filled).toContain('photo'); expect(filled).toContain('link')
    expect(mergePreview(next, pasted, null).filled).toEqual([]) // pasting the same thing again changes nothing
  })
  it('keeps typed deposits', () => expect(mergePreview({ ...blank, depositSecurity: 1000 }, pasted, blank).next.depositSecurity).toBe(1000))
})

describe('isListingLink', () => {
  it('knows PropertyGuru listing links', () => {
    expect(isListingLink(LINK)).toBe(true)
    expect(isListingLink(LINK.replace('www.', ''))).toBe(true)
    expect(isListingLink('https://www.propertyguru.com.my/bm/senarai-hartanah/vista-lavender-untuk-disewa-oleh-tommy-yap-500225096')).toBe(true)
    expect(isListingLink('https://www.propertyguru.com.my/property-for-rent')).toBe(false)
    expect(isListingLink('https://www.mudah.my/x')).toBe(false)
    expect(isListingLink('not a link')).toBe(false)
  })
})

it('lists words naturally', () => {
  expect([listWords([]), listWords(['a']), listWords(['a', 'b']), listWords(['a', 'b', 'c'])]).toEqual(['', 'a', 'a and b', 'a, b and c'])
})
