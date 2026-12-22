import { describe, expect, it } from 'vitest'
import { hoursOf, readHours, setHours } from './hours'

describe('readHours (the old free-text working hours)', () => {
  it('reads the ways people write them', () => {
    for (const [text, arrive, leave] of [
      ['9am-6pm', '09:00', '18:00'], ['9-5', '09:00', '17:00'], ['Mon-Fri 8.30am to 5.30pm', '08:30', '17:30'], ['08:30 – 17:30', '08:30', '17:30'],
      ['9:00 AM until 6:00 PM', '09:00', '18:00'], ['10 hingga 7', '10:00', '19:00'], ['12pm - 9pm', '12:00', '21:00'], ['Night: 10pm - 6am', '22:00', '06:00'],
    ]) expect(readHours(text), text).toEqual({ arrive, leave })
  })
  it('says nothing rather than guess', () => {
    for (const t of ['', 'flexible', '9am', 'hybrid, 3 days', '40 hours', '25:00-99:99']) expect(readHours(t), t).toEqual({})
  })
})

describe('hoursOf (when a workplace starts and ends)', () => {
  it('uses the two times when set, then the old text, then 08:00 and 18:00', () => {
    expect(hoursOf({ hours: '9am-6pm', arrive: '07:30' })).toEqual({ arrive: '07:30', leave: '18:00' })
    expect(hoursOf({ hours: '' })).toEqual({ arrive: '08:00', leave: '18:00' })
  })
  it('setHours gives only what somebody typed, so the server can use its own times for the rest', () => {
    expect(setHours({ hours: '' })).toEqual({}); expect(setHours({ hours: '9-5' })).toEqual({ arrive: '09:00', leave: '17:00' })
  })
})
