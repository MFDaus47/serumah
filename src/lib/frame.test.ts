import { describe, expect, it } from 'vitest'
import { routeFrame } from './frame'
import { neighbour, swipeOf } from './swipe'

describe('routeFrame (what the map should show when a listing is picked)', () => {
  it('is centred on the listing, so the pin sits in the middle of the visible map, and holds every workplace', () => {
    const b = routeFrame([3.1, 101.6], [[3.15, 101.7], [3.08, 101.55]])
    expect((b[0][0] + b[1][0]) / 2).toBeCloseTo(3.1); expect((b[0][1] + b[1][1]) / 2).toBeCloseTo(101.6)
    expect(b[1][0]).toBeGreaterThanOrEqual(3.15 - 1e-9); expect(b[0][0]).toBeLessThanOrEqual(3.05 + 1e-9) // the mirror image of the farthest one, so the pin stays central
    expect(b[1][1]).toBeGreaterThanOrEqual(101.7 - 1e-9); expect(b[0][1]).toBeLessThanOrEqual(101.5 + 1e-9)
  })
  it('is just the listing when no workplace has a location', () => {
    expect(routeFrame([3.1, 101.6], [])).toEqual([[3.1, 101.6], [3.1, 101.6]])
  })
})

describe('swipeOf (a finger moving sideways on the details)', () => {
  it('needs a mostly horizontal move of a decent length', () => {
    expect(swipeOf(-80, 10, 200)).toBe(1) // finger moved left: next listing
    expect(swipeOf(80, -10, 200)).toBe(-1) // finger moved right: previous listing
    expect(swipeOf(-30, 4, 400)).toBe(0) // too short and too slow
    expect(swipeOf(-80, 90, 200)).toBe(0) // mostly vertical: that is the sheet being dragged
  })
  it('accepts a short quick flick', () => {
    expect(swipeOf(-36, 3, 90)).toBe(1)
  })
})

describe('neighbour (which listing a swipe moves to)', () => {
  const ids = ['a', 'b', 'c']
  it('steps through the list in order and stops at the ends', () => {
    expect(neighbour(ids, 'b', 1)).toBe('c'); expect(neighbour(ids, 'b', -1)).toBe('a')
    expect(neighbour(ids, 'c', 1)).toBeNull(); expect(neighbour(ids, 'a', -1)).toBeNull()
  })
  it('starts from the first one when the current is not in the list', () => {
    expect(neighbour(ids, 'zzz', 1)).toBe('a')
    expect(neighbour([], 'a', 1)).toBeNull()
  })
})
