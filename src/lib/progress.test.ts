import { describe, expect, it } from 'vitest'
import { seed } from './seed'
import { TRACK, compareSet, comparePicks, rejectedLast, stage, startSteps } from './progress'

describe('rejectedLast', () => {
  it('moves rejected places to the end and keeps every other order as it was', () => {
    const rows = [{ id: 'a', status: 'Rejected' }, { id: 'b', status: 'Viewed' }, { id: 'c', status: 'Rejected' }, { id: 'd', status: 'Considering' }]
    expect(rejectedLast(rows, (r) => r.status === 'Rejected').map((r) => r.id)).toEqual(['b', 'd', 'a', 'c'])
    expect(rows[0].id).toBe('a') // the input is not changed
  })
})

describe('stage', () => {
  it('moves a listing along the track and keeps the contacted and viewed ticks in step', () => {
    expect(TRACK).toEqual(['Considering', 'Contacted', 'Viewed', 'Shortlisted', 'Selected'])
    expect(stage('Considering')).toEqual({ status: 'Considering', contacted: false, viewed: false })
    expect(stage('Contacted')).toEqual({ status: 'Contacted', contacted: true, viewed: false })
    expect(stage('Shortlisted')).toEqual({ status: 'Shortlisted', contacted: true, viewed: true })
  })
  it('rejects without forgetting how far it got', () => {
    expect(stage('Rejected')).toEqual({ status: 'Rejected' })
  })
})

describe('startSteps', () => {
  it('has nothing done on the sample setup', () => {
    const s = seed()
    expect(startSteps(s).map((x) => x.done)).toEqual([false, false, false])
  })
  it('ticks each step off from the group data', () => {
    const s = seed()
    s.workplaces[0].lat = 3.13; s.workplaces[0].lng = 101.68
    s.tenants = s.tenants.map((t, i) => ({ ...t, name: 'Person ' + String.fromCharCode(65 + i) }))
    s.properties = [...s.properties, { ...s.properties[0], id: 'real', demo: false }]
    expect(startSteps(s).map((x) => x.done)).toEqual([true, true, true])
  })
})

describe('compareSet', () => {
  const p = seed().properties
  const mk = (id: string, o: object) => ({ ...p[0], id, ...o })
  const all = [mk('a', {}), mk('b', { favourite: true }), mk('c', { status: 'Rejected', favourite: true }), mk('d', { status: 'Shortlisted' }), mk('e', { favourite: true })]
  it('picks every starred place, every shortlisted or chosen one, or every open one, never a rejected one', () => {
    expect(compareSet(all, 'starred')).toEqual(['b', 'e'])
    expect(compareSet(all, 'shortlisted')).toEqual(['d'])
    expect(compareSet(all, 'all')).toEqual(['a', 'b', 'd', 'e'])
  })
})

describe('comparePicks', () => {
  it('picks starred and shortlisted places first, never rejected ones, at most four', () => {
    const p = seed().properties
    const mk = (id: string, o: object) => ({ ...p[0], id, ...o })
    const all = [mk('a', {}), mk('b', { favourite: true }), mk('c', { status: 'Rejected', favourite: true }), mk('d', { status: 'Shortlisted' }), mk('e', {}), mk('f', {}), mk('g', {})]
    expect(comparePicks(all)).toEqual(['b', 'd', 'a', 'e'])
  })
})
