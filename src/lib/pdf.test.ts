import { describe, expect, it } from 'vitest'
import { Doc, fitText, jpegOf, textWidth, wrapText } from './pdf'

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('')
const dataUrl = (bytes: number[], mime = 'image/jpeg') => `data:${mime};base64,${btoa(String.fromCharCode(...bytes))}`
/** Just the headers of a JPEG: start, a small APP0, a baseline frame header of w×h with 3 components, end. */
const fakeJpeg = (w: number, h: number, comps = 3) => [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, comps, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]

describe('text measuring', () => {
  it('measures Helvetica from its published widths, bold wider', () => {
    expect(textWidth('Hello', 10)).toBeCloseTo(22.78, 2) // H722 e556 l222 l222 o556
    expect(textWidth('Hello', 10, true)).toBeCloseTo(24.45, 2) // H722 e556 l278 l278 o611
    expect(textWidth('’', 10)).toBeCloseTo(2.22, 2); expect(textWidth('’', 10, true)).toBeCloseTo(2.78, 2); expect(textWidth('“', 10)).toBeCloseTo(3.33, 2); expect(textWidth('“', 10, true)).toBeCloseTo(5, 2) // curly quotes are narrow
  })
  it('cuts a long line with an ellipsis so it fits, and leaves a short one alone', () => {
    expect(fitText('Short', 10, false, 200)).toBe('Short')
    const cut = fitText('A very long listing name that cannot possibly fit', 10, false, 80)
    expect(cut.endsWith('…')).toBe(true); expect(textWidth(cut, 10)).toBeLessThanOrEqual(80)
  })
  it('wraps at spaces so no line is wider than the box, and breaks a word that is too long on its own', () => {
    const lines = wrapText('Menara CIMB is a short walk from the station and the food court', 10, false, 120)
    expect(lines.length).toBeGreaterThan(2); expect(lines.join(' ')).toBe('Menara CIMB is a short walk from the station and the food court')
    for (const l of lines) expect(textWidth(l, 10)).toBeLessThanOrEqual(120)
    for (const l of wrapText('Supercalifragilisticexpialidocious', 10, false, 60)) expect(textWidth(l, 10)).toBeLessThanOrEqual(60)
  })
})

describe('jpegOf (a photo the PDF can hold as it is)', () => {
  it('reads the size and colour channels from a JPEG data link', () => {
    const j = jpegOf(dataUrl(fakeJpeg(640, 480)))!
    expect([j.w, j.h, j.comps]).toEqual([640, 480, 3])
  })
  it('refuses anything that is not a JPEG data link, and CMYK', () => {
    expect(jpegOf(dataUrl(fakeJpeg(8, 8), 'image/png'))).toBeUndefined()
    expect(jpegOf(dataUrl([1, 2, 3, 4]))).toBeUndefined() // image/jpeg label, but not a JPEG
    expect(jpegOf(dataUrl(fakeJpeg(8, 8, 4)))).toBeUndefined()
    expect(jpegOf('https://example.com/a.jpg')).toBeUndefined()
    expect(jpegOf('data:text/html;base64,PHNjcmlwdD4=')).toBeUndefined()
  })
})

describe('Doc (a PDF file)', () => {
  const sample = () => {
    const d = new Doc('Test (title)', new Date('2026-12-12T10:00:00Z')), p = d.page()
    p.rect(10, 10, 100, 40, { fill: '#4148bc', r: 6 }); p.text('Hello (world) \\ done', 20, 30, { bold: true, color: '#ffffff' })
    p.arc(100, 100, 30, 0, 200, 8, '#22a06b', true); p.line(10, 200, 100, 200, '#cccccc', 1)
    d.page().text('Page two', 36, 60)
    return d
  }
  it('is a well-formed PDF: header, every cross-reference entry points at its object, and the trailer finds the table', () => {
    const s = latin1(sample().bytes())
    expect(s.startsWith('%PDF-1.4')).toBe(true); expect(s.trimEnd().endsWith('%%EOF')).toBe(true)
    const start = Number(/startxref\n(\d+)\n%%EOF\s*$/.exec(s)![1]); expect(s.slice(start, start + 4)).toBe('xref')
    const size = Number(/\/Size (\d+)/.exec(s)![1]), entries = s.slice(start).split('\n').filter((l) => /^\d{10} \d{5} n $/.test(l + ' ') || /^\d{10} \d{5} n/.test(l))
    expect(entries.length).toBe(size - 1)
    entries.forEach((e, i) => expect(s.slice(Number(e.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).toBe(true))
    expect(/\/Type \/Pages[^>]*\/Count 2/.test(s) || /\/Count 2[^>]*\/Type \/Pages/.test(s)).toBe(true)
  })
  it('writes text as readable strings, escaping brackets and backslashes, and uses only the two standard fonts', () => {
    const s = latin1(sample().bytes())
    expect(s).toContain('(Hello \\(world\\) \\\\ done) Tj'); expect(s).toContain('/BaseFont /Helvetica-Bold'); expect(s).not.toContain('/FontFile')
  })
  it('keeps what Latin-1 and Windows-1252 can hold, and swaps the rest for a plain letter or a question mark', () => {
    const d = new Doc(), p = d.page(); p.text('café · a–b ★ ā', 0, 0)
    const s = latin1(d.bytes())
    expect(s).toContain('(caf\xe9 \xb7 a\x96b ? a) Tj') // é and · as they are, the en dash as Windows byte 0x96, the star as ?, ā as a
  })
  it('never writes a number or colour the reader cannot parse, whatever the data holds', () => {
    const d = new Doc(), p = d.page()
    p.rect(NaN, 10, Infinity, 20, { fill: 'red' }); p.text('x', NaN, undefined as never, { color: 'not-a-colour' }); p.arc(5, 5, 10, 0, NaN, 3, '#12')
    const s = latin1(d.bytes())
    expect(s).not.toMatch(/NaN|Infinity|undefined/)
  })
  it('draws a polyline as one path with round joins, and nothing for fewer than two points', () => {
    const d = new Doc(), p = d.page()
    p.polyline([[0, 0], [10, 5], [20, 0], [30, 8]], '#ff0000', 2); p.polyline([[1, 1]], '#00ff00'); p.polyline([], '#00ff00')
    const s = latin1(d.bytes())
    expect((s.match(/ m\n/g) ?? []).length).toBe(1); expect((s.match(/ l\n/g) ?? []).length).toBe(3); expect(s).toContain('1 J'); expect(s).toContain('1 j'); expect(s).not.toContain('0 1 0 RG')
  })
  it('cuts what is drawn inside a clip at the edge of its box, and leaves what comes after alone', () => {
    const d = new Doc(), p = d.page()
    p.clip(10, 10, 100, 50, () => p.line(0, 0, 500, 500, '#ff0000', 3))
    p.line(1, 1, 2, 2, '#00ff00', 1)
    const s = latin1(d.bytes()), clip = s.indexOf(' re W n'), inside = s.indexOf('1 0 0 RG'), end = s.indexOf('\nQ', inside), after = s.indexOf('0 1 0 RG')
    expect(clip).toBeGreaterThan(-1); expect(clip).toBeLessThan(inside); expect(inside).toBeLessThan(end); expect(end).toBeLessThan(after)
  })
  it('records the title and date, and the title is escaped too', () => {
    const s = latin1(sample().bytes())
    expect(s).toContain('/Title (Test \\(title\\))'); expect(s).toContain('/CreationDate (D:20261212100000Z)')
  })
  it('links only to web addresses', () => {
    const d = new Doc(), p = d.page()
    p.link(0, 0, 50, 10, 'https://example.com/a(b)'); p.link(0, 20, 50, 10, 'javascript:alert(1)'); p.link(0, 40, 50, 10, 'file:///c:/x')
    const s = latin1(d.bytes())
    expect(s).toContain('/URI (https://example.com/a\\(b\\))'); expect(s).not.toContain('javascript'); expect(s).not.toContain('file:')
    expect(s.match(/\/Subtype \/Link/g)!.length).toBe(1)
  })
  it('holds a JPEG photo untouched and says how big it is, and contains no scripts', () => {
    const bytes = fakeJpeg(320, 200), d = new Doc(), p = d.page(); p.image(jpegOf(dataUrl(bytes))!, 0, 0, 200, 100)
    const s = latin1(d.bytes())
    expect(s).toContain('/Filter /DCTDecode'); expect(s).toContain('/Width 320'); expect(s).toContain('/Height 200'); expect(s).toContain(latin1(new Uint8Array(bytes)))
    expect(s).not.toMatch(/\/JavaScript|\/JS |\/Launch|\/OpenAction/)
  })
})
