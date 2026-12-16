import { describe, expect, it } from 'vitest'
import { pastedImages } from './paste'

const file = (type: string, name = 'image') => new File(['x'], name, { type })
const clip = (files: File[], types: string[] = ['Files']) => ({ files, types }) as unknown as Pick<DataTransfer, 'files' | 'types'>

describe('pastedImages (Ctrl+V into the listing form)', () => {
  it('takes the picture from a right-click "Copy image"', () => {
    const f = file('image/png', 'image.png')
    expect(pastedImages(clip([f], ['text/html', 'Files']), false)).toEqual([f])
  })
  it('takes every picture when several are pasted, in order', () => {
    const a = file('image/png', 'a'), b = file('image/jpeg', 'b'), c = file('image/webp', 'c')
    expect(pastedImages(clip([a, b, c]), false)).toEqual([a, b, c])
  })
  it('ignores files that are not pictures', () => {
    const img = file('image/png'), doc = file('application/pdf', 'x.pdf')
    expect(pastedImages(clip([doc, img]), false)).toEqual([img])
    expect(pastedImages(clip([doc]), false)).toEqual([])
  })
  it('returns nothing when nothing was copied or there is no clipboard', () => {
    expect(pastedImages(null, false)).toEqual([])
    expect(pastedImages(clip([], ['text/plain']), false)).toEqual([])
  })
  it('leaves text alone: typing into a field is not hijacked by a paste that carries text', () => {
    expect(pastedImages(clip([file('image/png')], ['text/plain', 'Files']), true)).toEqual([])
  })
  it('still takes a picture pasted into a field when no text came with it', () => {
    const f = file('image/png')
    expect(pastedImages(clip([f], ['text/html', 'Files']), true)).toEqual([f])
  })
  it('outside a field the picture is taken even if text came with it', () => {
    const f = file('image/png')
    expect(pastedImages(clip([f], ['text/plain', 'Files']), false)).toEqual([f])
  })
})
