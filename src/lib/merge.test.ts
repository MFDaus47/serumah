import { describe, expect, it } from 'vitest'
import { byHand, merge3 } from './merge'
import { seed } from './seed'
import type { AppState } from '../types'

const start = (): AppState => structuredClone(seed())
const edit = (s: AppState, f: (s: AppState) => void) => { const c = structuredClone(s); f(c); return c }
const name = (s: AppState, i: number) => s.properties[i].name

describe('merge3 (two housemates saved at about the same time)', () => {
  it('keeps both changes when they touched different listings', () => {
    const base = start(), mine = edit(base, (s) => { s.properties[0].name = 'Mine' }), theirs = edit(base, (s) => { s.properties[1].name = 'Theirs' })
    const m = merge3(base, mine, theirs)
    expect([name(m, 0), name(m, 1)]).toEqual(['Mine', 'Theirs'])
  })
  it('keeps both changes when they touched different boxes of one listing, and mine when it is the same box', () => {
    const base = start(), mine = edit(base, (s) => { s.properties[0].rent = 1111; s.properties[0].notes = 'me' }), theirs = edit(base, (s) => { s.properties[0].favourite = true; s.properties[0].notes = 'them' })
    expect(merge3(base, mine, theirs).properties[0]).toMatchObject({ rent: 1111, favourite: true, notes: 'me' })
  })
  it('keeps listings both of them added, and a box one of them emptied stays empty', () => {
    const base = edit(start(), (s) => { s.tenants[0].notes = 'old'; s.properties[0].utilities = 80 })
    const add = (id: string) => (s: AppState) => { s.properties.push({ ...s.properties[0], id, name: id }) }
    const mine = edit(base, (s) => { add('a')(s); delete s.properties[0].utilities }), theirs = edit(base, add('b'))
    const m = merge3(base, mine, theirs)
    expect(m.properties.map((p) => p.id)).toEqual([...base.properties.map((p) => p.id), 'b', 'a'])
    expect(m.properties[0].utilities).toBeUndefined()
  })
  it('a delete goes through, unless the other person just changed that listing', () => {
    const base = start(), [a, b] = base.properties, mine = edit(base, (s) => { s.properties = s.properties.filter((p) => p.id !== a.id && p.id !== b.id) })
    const theirs = edit(base, (s) => { s.properties[1].rent = 999 })
    const ids = merge3(base, mine, theirs).properties.map((p) => p.id)
    expect(ids).not.toContain(a.id); expect(ids).toContain(b.id)
    expect(merge3(base, theirs, mine).properties.map((p) => p.id).sort()).toEqual([...ids].sort()) // the same listings whoever saved first (the pages sort them)
  })
  it('merges settings, commute times and walks one entry at a time', () => {
    const c = (minutes: number) => ({ minutes, source: 'routing' as const, updatedAt: '' })
    const base = edit(start(), (s) => { s.commutes = { x: c(1), y: c(2) } })
    const mine = edit(base, (s) => { s.settings.allowance = 777; s.commutes.x = c(10); s.walk.m = { m: 1, min: 1 } })
    const theirs = edit(base, (s) => { s.settings.changeMin = 9; s.commutes.z = c(3); delete s.commutes.y })
    const m = merge3(base, mine, theirs)
    expect(m.settings).toMatchObject({ allowance: 777, changeMin: 9 })
    expect(m.commutes).toEqual({ x: c(10), z: c(3) }); expect(m.walk).toEqual({ m: { m: 1, min: 1 } })
  })
  it('is not fooled by how the server stores a row: boxes in another order, and empty ones filled in as false, blank or an empty list', () => {
    const base = start(), stored = edit(base, (s) => { s.properties = s.properties.map((p) => ({ links: [], areaAuto: false, depositsExact: false, ...(Object.fromEntries(Object.entries(p).reverse()) as unknown as typeof p) })) })
    const mine = edit(base, (s) => { s.properties.shift(); s.properties[0].rent = 5 })
    const m = merge3(base, mine, stored)
    expect(m.properties).toHaveLength(base.properties.length - 1); expect(m.properties[0]).toMatchObject({ id: base.properties[1].id, rent: 5 })
    expect(merge3(base, base, stored)).toBe(stored)
  })
  it('gives back their copy itself when I changed nothing, so nothing is saved again', () => {
    const base = start(), theirs = edit(base, (s) => { s.properties[0].name = 'Theirs' })
    expect(merge3(base, structuredClone(base), theirs)).toBe(theirs)
  })
})

describe('byHand (whether a person changed something, or only the background lookups did)', () => {
  const pinned = () => edit(start(), (s) => { Object.assign(s.properties[0], { lat: 3.1, lng: 101.6, geo: 'manual' }) })
  it('is no for routes, areas, street photos and pins found by themselves', () => {
    const base = edit(start(), (s) => { delete s.properties[0].lat; delete s.properties[0].lng; delete s.properties[0].geo; s.properties[0].area = '' })
    const after = edit(base, (s) => {
      Object.assign(s.properties[0], { lat: 3.1, lng: 101.6, geo: 'auto', area: 'Bangsar, Kuala Lumpur', areaAuto: true, areaSig: 'x', street: 'abc', streetCredit: 'someone', streetSig: 'x' })
      s.commutes['a|b|driving'] = { minutes: 9, source: 'routing', updatedAt: '' }; s.walk['a|b'] = { m: 1, min: 1 }
    })
    expect(byHand(base, after)).toBe(false)
  })
  it('is yes for a listing added, removed, renamed, starred or moved, and for a housemate or setting', () => {
    const base = pinned()
    const says = (f: (s: AppState) => void) => byHand(base, edit(base, f))
    expect(says((s) => { s.properties.push({ ...s.properties[0], id: 'new' }) })).toBe(true)
    expect(says((s) => { s.properties.pop() })).toBe(true)
    expect(says((s) => { s.properties[0].name = 'Other' })).toBe(true)
    expect(says((s) => { s.properties[0].favourite = !s.properties[0].favourite })).toBe(true)
    expect(says((s) => { s.properties[0].lat = 3.2 })).toBe(true)
    expect(says((s) => { s.tenants[0].name = 'Other' })).toBe(true)
    expect(says((s) => { s.settings.allowance += 1 })).toBe(true)
  })
})
