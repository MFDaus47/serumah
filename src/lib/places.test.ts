import { describe, expect, it } from 'vitest'
import { findHome, findPlaces, queries, searchVariants, stripFiller, type Place } from './places'

const at = (lat: number, lng: number, label = 'x', from: Place['from'] = 'osm'): Place => ({ lat, lng, label, from })
const KL = at(3.17, 101.65, 'Mont Kiara Aman'), PJ = at(3.1, 101.6, 'Pinnacle PJ'), PENANG = at(5.4, 100.3, 'Desa Green, Penang')

describe('searchVariants', () => {
  it('tries what was typed, then the name without words like condominium', () => {
    expect(searchVariants('Mont Kiara Aman condominium')).toEqual(['Mont Kiara Aman condominium', 'Mont Kiara Aman'])
    expect(searchVariants('Desa Green Serviced Apartment')).toEqual(['Desa Green Serviced Apartment', 'Desa Green'])
  })
  it('also tries the first part alone when there are commas', () => {
    expect(searchVariants('Desa Green Serviced Apartment, Taman Desa')).toEqual(['Desa Green Serviced Apartment, Taman Desa', 'Desa Green, Taman Desa', 'Desa Green'])
  })
  it('leaves a plain name alone and ignores blanks', () => {
    expect(searchVariants('  KLCC ')).toEqual(['KLCC'])
    expect(searchVariants('   ')).toEqual([])
  })
  it('keeps a search that is only the filler word, so there is still something to ask', () => {
    expect(searchVariants('condominium')).toEqual(['condominium'])
  })
})

describe('stripFiller', () => {
  it('drops condominium, condo and apartment words in any case, and tidies the commas', () => {
    expect(stripFiller('Desa Green Serviced Apartment')).toBe('Desa Green')
    expect(stripFiller('Mont Kiara Aman CONDO, Kuala Lumpur')).toBe('Mont Kiara Aman, Kuala Lumpur')
  })
  it('keeps words that are part of a name, like Residences', () => {
    expect(stripFiller('Sunway Geo Residences')).toBe('Sunway Geo Residences')
  })
})

describe('geocoding queries for saved listings and workplaces', () => {
  it('also try the name without filler words', () => {
    const q = queries('Desa Green Serviced Apartment', 'Unit 3, Desa Green, Taman Desa, 58100 Kuala Lumpur, Malaysia')
    expect(q).toContain('Desa Green Serviced Apartment, Taman Desa, 58100 Kuala Lumpur')
    expect(q).toContain('Desa Green, Taman Desa, 58100 Kuala Lumpur')
  })
})

describe('geocoding queries for addresses the way listing sites write them', () => {
  const q = queries('Sri Putramas II, Jalan Kuching', 'Jalan Putramas 1, 51200, Kuala Lumpur')
  it('try the building with its town, and the street as written', () => {
    expect(q).toContain('Sri Putramas II, Kuala Lumpur')
    expect(q).toContain('Jalan Putramas 1, 51200, Kuala Lumpur')
  })
  it('never ask without the town', () => { expect(q.filter((x) => !/Kuala Lumpur$/.test(x))).toEqual([]) })
  it('keep the town and the state together', () => {
    expect(queries('Ken Damansara Condo', 'Jalan SS2/72, 47300 Petaling Jaya, Selangor')).toContain('Ken Damansara, Petaling Jaya, Selangor')
  })
  it('do not settle for the middle of an area when the address names no street', () => {
    const area = queries('Vista Bangsar', 'Bangsar South, Kuala Lumpur')
    expect(area).toContain('Vista Bangsar, Kuala Lumpur'); expect(area).not.toContain('Bangsar South, Kuala Lumpur')
  })
})

describe('findHome', () => {
  const tt = at(3.18, 101.67, 'Sri Putramas Condominium, Jalan Dutamas 1, 51200 Kuala Lumpur', 'tomtom')
  const home = ['Sri Putramas II, Jalan Kuching', 'Jalan Putramas 1, 51200, Kuala Lumpur'] as const
  it('takes the first OpenStreetMap match and does not bother the backup', async () => {
    let backup = 0
    expect(await findHome(...home, { osm: async () => [KL], backup: async () => { backup++; return [] } })).toEqual(KL); expect(backup).toBe(0)
  })
  it('asks the backup when OpenStreetMap has nothing, and believes only a match with the building in its name', async () => {
    const none = async () => [] as Place[]
    expect(await findHome(...home, { osm: none, backup: async () => [PJ, tt] })).toEqual(tt)
    expect(await findHome(...home, { osm: none, backup: async () => [PJ] })).toBeNull()
  })
  it('finds nothing, without an error, when the backup is off', async () => {
    expect(await findHome(...home, { osm: async () => [], backup: async () => { throw new Error('off') } })).toBeNull()
  })
  it('passes on an OpenStreetMap failure only when the backup has no answer either', async () => {
    const down = async () => { throw new Error('down') }
    expect(await findHome(...home, { osm: down, backup: async () => [tt] })).toEqual(tt)
    await expect(findHome(...home, { osm: down, backup: async () => [] })).rejects.toThrow('down')
  })
})

describe('findPlaces', () => {
  const none = async () => [] as Place[]
  it('returns the OpenStreetMap matches and does not bother the backup', async () => {
    let backup = 0
    const r = await findPlaces('Mont Kiara Aman', { osm: async () => [KL, PJ], backup: async () => { backup++; return [] } })
    expect(r).toEqual([KL, PJ]); expect(backup).toBe(0)
  })
  it('retries without filler words when nothing matched, and stops at the first try that does', async () => {
    const asked: string[] = []
    const r = await findPlaces('Mont Kiara Aman condominium, Kuala Lumpur', { osm: async (q) => { asked.push(q); return q === 'Mont Kiara Aman, Kuala Lumpur' ? [KL] : [] }, backup: none })
    expect(r).toEqual([KL]); expect(asked).toEqual(['Mont Kiara Aman condominium, Kuala Lumpur', 'Mont Kiara Aman, Kuala Lumpur'])
  })
  it('drops matches outside the Klang Valley, which the map cannot show', async () => {
    expect(await findPlaces('Desa Green', { osm: async () => [PENANG, KL], backup: none })).toEqual([KL])
  })
  it('uses the backup only when OpenStreetMap found nothing for every try, and keeps its source', async () => {
    const tt = at(3.17, 101.65, 'Mont Kiara Aman', 'tomtom'); const asked: string[] = []
    const r = await findPlaces('Mont Kiara Aman condominium', { osm: none, backup: async (q) => { asked.push(q); return [tt] } })
    expect(r).toEqual([tt]); expect(asked).toEqual(['Mont Kiara Aman condominium'])
  })
  it('returns nothing, without throwing, when the backup is off or fails', async () => {
    expect(await findPlaces('Nowhere', { osm: none, backup: async () => { throw new Error('TomTom did not answer') } })).toEqual([])
  })
  it('lets an OpenStreetMap error through, so the page can say the search is down', async () => {
    await expect(findPlaces('Nowhere', { osm: async () => { throw new Error('Server error 503') }, backup: none })).rejects.toThrow('503')
  })
  it('asks the backup when OpenStreetMap is down, and says so only if the backup has nothing either', async () => {
    const tt = at(3.17, 101.65, 'Mont Kiara Aman', 'tomtom')
    expect(await findPlaces('Mont Kiara Aman', { osm: async () => { throw new Error('Server error 503') }, backup: async () => [tt] })).toEqual([tt])
  })
  it('removes duplicates and keeps at most five', async () => {
    const many = Array.from({ length: 8 }, (_, i) => at(3.1 + i / 100, 101.6))
    expect(await findPlaces('Taman', { osm: async () => [...many, many[0]], backup: none })).toHaveLength(5)
    expect(await findPlaces('Taman', { osm: async () => [KL, { ...KL }], backup: none })).toEqual([KL])
  })
  it('asks nothing for an empty search', async () => {
    expect(await findPlaces('  ', { osm: async () => { throw new Error('should not ask') }, backup: none })).toEqual([])
  })
})
