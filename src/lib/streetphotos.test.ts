import { describe, expect, it } from 'vitest'
import { creditLine, imagePage, withCredit } from './streetphotos'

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
