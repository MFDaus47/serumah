import { describe, expect, it } from 'vitest'
import { cleanLink, linksOf, siteName, withLinks } from './links'

const PG = 'https://www.propertyguru.com.my/property-listing/x-for-rent-by-y-500000001'

describe('links of a listing', () => {
  it('reads the old single link and the newer ones as one list, without repeats or unsafe links', () => {
    expect(linksOf({ url: PG })).toEqual([PG])
    expect(linksOf({ url: PG, links: ['https://www.mudah.my/a-1.htm', PG, 'javascript:alert(1)', ''] })).toEqual([PG, 'https://www.mudah.my/a-1.htm'])
    expect(linksOf({ url: '' })).toEqual([])
  })
  it('stores the first as the main link, so older data and pages keep working', () => {
    expect(withLinks({ url: '', links: [] as string[] }, [PG, 'https://a.com/'])).toEqual({ url: PG, links: ['https://a.com/'] })
    expect(withLinks({ url: PG, links: ['https://a.com/'] }, [])).toEqual({ url: '', links: [] })
  })
  it('names the site in words people know', () => {
    expect([PG, 'https://www.mudah.my/a.htm', 'https://www.iproperty.com.my/x', 'https://m.facebook.com/groups/1', 'https://www.ibilik.my/r', 'https://rent.example.com/x', 'nonsense'].map(siteName))
      .toEqual(['PropertyGuru', 'Mudah', 'iProperty', 'Facebook', 'iBilik', 'rent.example.com', 'Link'])
  })
  it('drops tracking from a pasted link and makes one PropertyGuru address of its variants', () => {
    expect(cleanLink(`  ${PG.replace('www.', '')}/?utm_source=wa#photos `)).toBe(PG)
    expect(cleanLink('https://www.mudah.my/a-1.htm?utm_source=x&id=7&fbclid=1')).toBe('https://www.mudah.my/a-1.htm?id=7')
    expect(cleanLink('javascript:alert(1)')).toBe(''); expect(cleanLink('hello')).toBe('')
  })
})
