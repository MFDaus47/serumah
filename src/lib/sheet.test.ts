import { describe, expect, it } from 'vitest'
import { cycleSnap, pickSnap, rubberBand, snapHeights, stepSnap, velocityOf, visibleCentreShift } from './sheet'

const H = snapHeights(700, 90, 60) // a 390 × 844 phone's map area, roughly

describe('snapHeights', () => {
  it('peek is the header, half is half, full stops under the chips', () => {
    expect(H).toEqual({ peek: 90, half: 350, full: 640 })
  })
  it('never lets the heights cross in a very short window', () => {
    const s = snapHeights(150, 90, 120)
    expect(s.peek).toBeLessThanOrEqual(s.half)
    expect(s.half).toBeLessThanOrEqual(s.full)
    expect(s.full).toBe(90)
  })
})

describe('pickSnap', () => {
  it('a slow release goes to the nearest snap', () => {
    expect(pickSnap(H, 200, 0)).toBe('peek')
    expect(pickSnap(H, 240, 0)).toBe('half')
    expect(pickSnap(H, 520, 0)).toBe('full')
  })
  it('a flick up from just above peek opens to half, not back to peek', () => {
    expect(pickSnap(H, 110, 0.6)).toBe('half')
  })
  it('a flick down from just below full closes to half', () => {
    expect(pickSnap(H, 620, -0.6)).toBe('half')
  })
  it('a very hard flick can skip a step', () => {
    expect(pickSnap(H, 120, 3)).toBe('full')
    expect(pickSnap(H, 620, -3)).toBe('peek')
  })
  it('a flick past the last snap stays on it', () => {
    expect(pickSnap(H, 640, 2)).toBe('full')
    expect(pickSnap(H, 90, -2)).toBe('peek')
  })
  it('momentum projection: a gentle push still counts', () => {
    // 0.3 px/ms is under the flick threshold, but it projects 54 px further, past the halfway mark between snaps
    expect(pickSnap(H, 200, 0.3)).toBe('half')
  })
})

describe('rubberBand', () => {
  it('leaves heights inside the range alone', () => {
    expect(rubberBand(300, 90, 640)).toBe(300)
  })
  it('resists past the ends and never runs away', () => {
    const a = rubberBand(700, 90, 640), b = rubberBand(2000, 90, 640)
    expect(a).toBeGreaterThan(640); expect(a).toBeLessThan(700)
    expect(b).toBeLessThan(640 + 60)
    expect(rubberBand(0, 90, 640)).toBeGreaterThan(90 - 60)
  })
})

describe('velocityOf', () => {
  it('measures finger speed, up is positive', () => {
    expect(velocityOf([{ t: 0, y: 500 }, { t: 50, y: 450 }, { t: 100, y: 400 }])).toBe(1)
  })
  it('ignores samples older than the window, so a pause before release is slow', () => {
    expect(velocityOf([{ t: 0, y: 500 }, { t: 40, y: 300 }, { t: 400, y: 300 }])).toBe(0)
  })
  it('is zero without enough samples', () => { expect(velocityOf([{ t: 0, y: 1 }])).toBe(0) })
})

describe('keyboard steps', () => {
  it('steps and clamps', () => {
    expect(stepSnap('peek', 1)).toBe('half')
    expect(stepSnap('full', 1)).toBe('full')
    expect(stepSnap('peek', -1)).toBe('peek')
  })
  it('a press cycles peek → half → full → peek', () => {
    expect([cycleSnap('peek'), cycleSnap('half'), cycleSnap('full')]).toEqual(['half', 'full', 'peek'])
  })
})

it('visibleCentreShift moves the centre down by half the extra bottom cover', () => {
  expect(visibleCentreShift(60, 260)).toBe(100)
})
