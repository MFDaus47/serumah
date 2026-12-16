import { describe, expect, it } from 'vitest'
import { alongMap } from './along'

type Pin = { id: string; at?: [number, number]; rejected: boolean }
const pin = (id: string, lng?: number, rejected = false): Pin => ({ id, at: lng == null ? undefined : [3.1, lng], rejected })
const ids = (xs: Pin[]) => xs.map((x) => x.id)
const line = [pin('c', 101.02), pin('a', 101.0), pin('e', 101.06), pin('b', 101.01), pin('d', 101.035)] // shuffled; west to east is a b c d e

describe('alongMap (the list order that walks across the map)', () => {
  it('sweeps from the outermost pin across the rest instead of starting in the middle and doubling back', () => {
    expect(ids(alongMap(line, (x) => x))).toEqual(['e', 'd', 'c', 'b', 'a']) // e is farthest from the middle of the pins
  })
  it('gives the same walk whatever order the list came in', () => {
    expect(ids(alongMap([...line].reverse(), (x) => x))).toEqual(['e', 'd', 'c', 'b', 'a'])
  })
  it('visits a cluster before moving on to the next one', () => {
    const xs = [pin('far1', 101.2), pin('near2', 101.001), pin('far2', 101.201), pin('near1', 101.0), pin('mid', 101.1)]
    expect(ids(alongMap(xs, (x) => x))).toEqual(['far2', 'far1', 'mid', 'near2', 'near1'])
  })
  it('puts listings without a location after the located ones, and rejected ones last, each in the order they came', () => {
    const xs = [pin('r1', 101.0, true), pin('nowhere'), pin('a', 101.0), pin('r2', undefined, true), pin('b', 101.01), pin('c', 101.05)]
    expect(ids(alongMap(xs, (x) => x))).toEqual(['c', 'b', 'a', 'nowhere', 'r1', 'r2'])
  })
  it('copes with one pin, none located, and an empty list, and does not change the list it was given', () => {
    expect(ids(alongMap([pin('only', 101.0)], (x) => x))).toEqual(['only'])
    expect(ids(alongMap([pin('x'), pin('y')], (x) => x))).toEqual(['x', 'y'])
    expect(alongMap([], (x: Pin) => x)).toEqual([])
    const before = ids(line); alongMap(line, (x) => x); expect(ids(line)).toEqual(before)
  })
})
