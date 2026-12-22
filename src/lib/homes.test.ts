import { describe, expect, it } from 'vitest'
import rail from '../data/timetable.json'
import { ckey } from './calc'
import { homesOf } from './homes'
import { putRush } from './rush'
import { seed } from './seed'
import { makeNet, type Raw } from './transit'
import type { AppState, Property } from '../types'

const net = makeNet(rail as unknown as Raw)
function st(): AppState {
  const s = seed(), w = { ...s.workplaces[0], id: 'w', active: true, lat: 3.1337, lng: 101.6866, hours: '' }, p = s.properties[0]
  const home = (id: string, rent: number, o: Partial<Property> = {}): Property => ({ ...p, id, name: id, rent, arrangement: 'whole', status: 'Considering', lat: 3.1106, lng: 101.6655, ...o })
  return { ...s, workplaces: [w], tenants: [{ ...s.tenants[0], status: 'Confirmed', workplaceId: 'w', way: undefined, maxMin: undefined }], settings: { ...s.settings, pool: ['Confirmed'], headcount: null, allowance: 5000 },
    properties: [home('near', 1500), home('far', 1700), home('nopin', 1000, { lat: undefined, lng: undefined })],
    commutes: { [ckey('near', 'w', 'driving')]: { minutes: 10, distKm: 7, sig: 'a', source: 'routing', updatedAt: '' }, [ckey('far', 'w', 'driving')]: { minutes: 14, distKm: 20, sig: 'b', source: 'routing', updatedAt: '' } } }
}
describe('homesOf (one verdict per home for every page)', () => {
  it('works from the drive with its rush-hour time, and says which home beats which', () => {
    putRush(ckey('near', 'w', 'driving'), 'a', { toWork: 24, free: 10, home: 25, homeFree: 10, arrive: '08:00', leave: '18:00' })
    putRush(ckey('far', 'w', 'driving'), 'b', { toWork: 22, free: 14, home: 25, homeFree: 14, arrive: '08:00', leave: '18:00' })
    const h = homesOf(st(), net, 'own')
    expect(h.get('near')!.trips[0]).toMatchObject({ way: 'car', min: 24, km: 7 }); expect(h.get('far')!.beaten).toMatchObject({ id: 'near' }); expect(h.get('near')!.beaten).toBeUndefined()
    expect(h.get('near')!.fit.reasons).toContain('Shortest commute'); expect(h.get('nopin')!.trips).toEqual([])
  })
  it('follows the way somebody travels', () => {
    const s = st(); s.tenants[0].way = 'train'
    const t = homesOf(s, net, 'own').get('near')!.trips[0]; expect(t.way).toBe('train'); expect(t.min).toBeLessThan(40); expect(homesOf(s, net, 'car').get('near')!.trips[0].way).toBe('car')
  })
})
