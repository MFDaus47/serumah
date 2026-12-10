import { describe, expect, it } from 'vitest'
import { listingClusterHtml, listingPinHtml, pinView } from './pins'

const p = { name: 'Vista Residence', rent: 1800, favourite: false, status: 'Considering' as const }

describe('listing pins', () => {
  it('names the listing and its rent for screen readers', () => {
    expect(pinView(p, false, false).label).toBe('Vista Residence, RM1,800 a month')
  })
  it('says starred, rejected and selected in words, not only colour', () => {
    const v = pinView({ ...p, favourite: true, status: 'Rejected' }, true, false)
    expect(v.label).toBe('Vista Residence, RM1,800 a month, starred, rejected, selected')
    expect(v.classes).toEqual({ 'is-sel': true, 'is-hot': false, 'is-fav': true, 'is-rej': true })
  })
  it('does not show hover on the selected pin', () => {
    expect(pinView(p, true, true).classes['is-hot']).toBe(false)
    expect(pinView(p, false, true).classes['is-hot']).toBe(true)
  })
  it('falls back when a listing has no name', () => {
    expect(pinView({ ...p, name: '' }, false, false).label.startsWith('Unnamed listing')).toBe(true)
  })
  it('keeps listing text out of the shared pin HTML', () => {
    expect(listingPinHtml()).not.toContain('Vista')
    expect(listingPinHtml()).toContain('aria-hidden="true"')
  })
  it('spells out the cluster count', () => {
    expect(listingClusterHtml(3)).toContain('3 listings here')
  })
})
