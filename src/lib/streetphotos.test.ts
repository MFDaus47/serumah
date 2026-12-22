import { describe, expect, it } from 'vitest'
import type { Property } from '../types'
import { creditLine, creditParts, imagePage, photosOf, wantsStreet, withCredit } from './streetphotos'

it('photosOf puts the listing’s own photos before the street photo that was picked by itself', () => {
  expect(photosOf({ photos: ['room', 'hall'], street: 'road' })).toEqual(['room', 'hall', 'road'])
  expect(photosOf({ photos: [], street: 'road' })).toEqual(['road'])
  expect(photosOf({ photos: ['room'] })).toEqual(['room'])
})

it('creditParts splits a saved credit into what to show and where it links', () => {
  expect(creditParts(creditLine('amy', '12'))).toEqual({ text: 'Street photo: amy on Mapillary (CC BY-SA 4.0)', href: imagePage('12') })
})

describe('wantsStreet: which listings get a street photo by themselves', () => {
  const p = (x: Partial<Property> = {}) => ({ photos: [], lat: 3.1, lng: 101.6, status: 'Considering', demo: false, ...x }) as unknown as Property
  it('only one with a pin and no photos, that was not looked up at this pin before', () => {
    expect(wantsStreet(p(), 'here')).toBe(true)
    expect(wantsStreet(p({ photos: ['room'] }), 'here')).toBe(false)
    expect(wantsStreet(p({ lat: undefined }), 'here')).toBe(false)
    expect(wantsStreet(p({ streetSig: 'here' }), 'here')).toBe(false) // found nothing, or the person removed it: not again
  })
  it('looks again when the pin moved, also to replace the old spot’s photo next to room photos', () => {
    expect(wantsStreet(p({ streetSig: 'old' }), 'here')).toBe(true)
    expect(wantsStreet(p({ streetSig: 'old', street: 'road', photos: ['room'] }), 'here')).toBe(true)
  })
  it('leaves samples and rejected listings alone', () => {
    expect(wantsStreet(p({ demo: true }), 'here')).toBe(false); expect(wantsStreet(p({ status: 'Rejected' }), 'here')).toBe(false)
  })
})

describe('Mapillary credit for a saved street photo', () => {
  it('links to the photo’s own Mapillary page and names the contributor and licence', () => {
    expect(imagePage('1002')).toBe('https://www.mapillary.com/app/?pKey=1002')
    expect(creditLine('amy', '1002')).toBe('Photo: amy on Mapillary (CC BY-SA 4.0) https://www.mapillary.com/app/?pKey=1002')
    expect(creditLine('', '1002')).toContain('a contributor')
  })
  it('adds the credit to the notes on a new line, once, and keeps what was written', () => {
    const line = creditLine('amy', '1002')
    expect(withCredit('', line)).toBe(line)
    expect(withCredit('Quiet street.\n', line)).toBe(`Quiet street.\n${line}`)
    const once = withCredit('Quiet street.', line)
    expect(withCredit(once, line)).toBe(once) // adding the same photo again does not repeat it
    expect(withCredit(once, creditLine('bo', '1003')).split('\n')).toHaveLength(3)
  })
})
