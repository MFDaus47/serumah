import { describe, expect, it } from 'vitest'
import { centredIndex, scrollToCentre, settleSelection } from './strip'

// 300 px cards, 12 px gap, 16 px padding at the start, a 390 px wide strip
const cards = [0, 1, 2, 3].map((i) => ({ left: 16 + i * 312, width: 300 }))

describe('centredIndex', () => {
  it('finds the card in the middle', () => {
    expect(centredIndex(cards, 0, 390)).toBe(0)
    expect(centredIndex(cards, scrollToCentre(cards[2], 390, 1276), 390)).toBe(2)
  })
  it('picks the nearer card when the strip stops between two', () => {
    expect(centredIndex(cards, 200, 390)).toBe(1)
    expect(centredIndex(cards, 100, 390)).toBe(0)
  })
  it('is -1 when there are no cards', () => { expect(centredIndex([], 0, 390)).toBe(-1) })
})

describe('scrollToCentre', () => {
  it('centres a middle card', () => { expect(scrollToCentre(cards[1], 390, 1276)).toBe(16 + 312 + 150 - 195) })
  it('clamps at both ends', () => {
    expect(scrollToCentre(cards[0], 390, 1276)).toBe(0)
    expect(scrollToCentre(cards[3], 390, 1276)).toBe(1276 - 390)
  })
})

describe('settleSelection', () => {
  it('selects the centred card', () => { expect(settleSelection(['a', 'b'], 1, 'a')).toBe('b') })
  it('does nothing when it is already selected, so pin taps and swipes cannot loop', () => { expect(settleSelection(['a', 'b'], 1, 'b')).toBeNull() })
  it('does nothing for an empty strip', () => { expect(settleSelection([], -1, '')).toBeNull() })
})
