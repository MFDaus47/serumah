import { describe, expect, it } from 'vitest'
import { offHours } from './rush'

describe('offHours (a kept rush-hour time for other working hours has to be asked again)', () => {
  const r = { toWork: 30, free: 15, home: 32, homeFree: 15, arrive: '08:00', leave: '18:00' }, w = (o = {}) => ({ hours: '', ...o })
  it('is false when nobody typed hours: the server picked them, so asking again would never end', () => expect(offHours({ ...r, arrive: '08:30' }, w())).toBe(false))
  it('is true when either end differs from what was typed, new boxes or old text', () => {
    expect(offHours(r, w({ arrive: '09:00' }))).toBe(true); expect(offHours(r, w({ leave: '17:00' }))).toBe(true); expect(offHours(r, w({ hours: '9am-6pm' }))).toBe(true)
    expect(offHours(r, w({ arrive: '08:00', leave: '18:00' }))).toBe(false)
  })
})
