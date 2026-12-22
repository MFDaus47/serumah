import { describe, expect, it } from 'vitest'
import { areaWords, findLinks } from './findlinks'

describe('findLinks (search the listing sites for an area)', () => {
  it('makes one search per site, with the area as typed words', () => {
    expect(findLinks('Bangsar South').map((l) => [l.site, l.href])).toEqual([
      ['PropertyGuru', 'https://www.propertyguru.com.my/property-for-rent?freetext=Bangsar+South'],
      ['Mudah', 'https://www.mudah.my/malaysia/properties-for-rent?q=Bangsar+South'],
      ['Other sites', 'https://www.google.com/search?q=%22Bangsar+South%22+for+rent+%28site%3Aiproperty.com.my+OR+site%3Aspeedhome.com+OR+site%3Aibilik.my%29'],
    ])
  })
  it('escapes what could break the address', () => expect(findLinks('A&B "x"')[0].href).toBe('https://www.propertyguru.com.my/property-for-rent?freetext=A%26B+x'))
  it('has nothing to offer without an area', () => expect(findLinks('  ')).toEqual([]))
})

describe('areaWords (the part of a place name a listing site knows)', () => {
  it('keeps the neighbourhood and drops the city, sections of a station name and system names', () => {
    expect(areaWords('Bangsar South, Kuala Lumpur')).toBe('Bangsar South'); expect(areaWords('KL Gateway–Universiti')).toBe('Universiti'); expect(areaWords('Subang Jaya')).toBe('Subang Jaya')
    expect(areaWords('Kuala Lumpur')).toBe('Kuala Lumpur'); expect(areaWords('LRT Asia Jaya')).toBe('Asia Jaya')
  })
})
