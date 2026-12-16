import { describe, expect, it } from 'vitest'
import real from '../data/neighbourhood.json'
import stations from '../data/stations.json'
import { seed } from './seed'
import { buildReport, reportName } from './report'
import type { Snapshot } from './neighbourhood'

// the seed's workplaces are located by the app when it runs, and stations are bundled separately, so give both here
const at: Record<string, [number, number]> = { 'wp-cimb': [3.1337, 101.6866], 'wp-ctc': [3.1048, 101.6378], 'wp-isianpadu': [3.0738, 101.5183] }
const st = () => { const s = seed(); s.workplaces = s.workplaces.map((w) => ({ ...w, lat: at[w.id]?.[0], lng: at[w.id]?.[1] })); s.stations = stations as never; return s }
const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('')
const pages = (s: string) => Number(/\/Type \/Pages \/Count (\d+)/.exec(s)![1])
const jpeg = `data:image/jpeg;base64,${btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xc0, 0, 0x11, 8, 0, 100, 0, 160, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9, 0, 0, 0, 0))}`

describe('buildReport (the listing report, as a PDF)', () => {
  it('covers the cost, getting to work, the place and what is nearby', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    const t = latin1(buildReport(p, s, real as Snapshot, new Date('2026-12-12')))
    expect(t.startsWith('%PDF-1.4')).toBe(true)
    for (const x of [p.name, 'Where the money goes', 'Getting to work', 'Around here', 'Food and cafes', 'A month, each', 'Move-in, each', 'Made 2026-12-12']) expect(t).toContain(x)
    for (const w of s.workplaces.filter((w) => w.active)) expect(t).toContain(w.name)
    expect(t).toContain('timetable'); expect(t).toContain('up to') // the train times came from the timetable, with the worst case if you just miss one
    expect(t).toContain('OpenStreetMap'); expect(t).toContain('Prasarana') // the sources it must credit
  })
  it('draws each train line in its own colour (the timetable stores them without a #)', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    const t = latin1(buildReport(p, s, real as Snapshot))
    expect(t).toContain('0.835 0 0.196 rg') // Kelana Jaya Line, D50032
    expect(t).toContain('0.518 0.741 0 rg') // KL Monorail Line, 84bd00
  })
  it('stays short: two pages, even with six workplaces', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    s.workplaces = [...s.workplaces, ...s.workplaces].map((w, i) => ({ ...w, id: `${w.id}-${i}`, name: `${w.name} ${i}` }))
    expect(pages(latin1(buildReport(p, s, real as Snapshot)))).toBeLessThanOrEqual(2)
  })
  it('has no route for a workplace whose housemates are not participating', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    const gone = s.workplaces[0]
    s.tenants = s.tenants.map((t) => (t.workplaceId === gone.id ? { ...t, status: 'Not Participating' as const } : t))
    const t = latin1(buildReport(p, s, real as Snapshot))
    expect(t).not.toContain(gone.name); expect(t).toContain(s.workplaces[1].name)
  })
  it('leaves out the group’s private notes and status', () => {
    const s = st(), p = { ...s.properties[0], notes: 'SECRET-NOTE', status: 'Shortlisted' as const }
    const t = latin1(buildReport(p, s, real as Snapshot))
    expect(t).not.toContain('SECRET-NOTE'); expect(t).not.toContain('Shortlisted')
  })
  it('escapes what it prints, links only to web addresses, and holds only JPEG photos', () => {
    const s = st(), evil = 'Evil (name) \\ <b>'
    const bad = latin1(buildReport({ ...s.properties[0], name: evil, address: evil, area: evil, facilities: [evil], url: 'javascript:alert(1)', photos: ['data:text/html;base64,PHNjcmlwdD4='] }, s))
    expect(bad).toContain('Evil \\(name\\) \\\\ <b>'); expect(bad).not.toContain('javascript'); expect(bad).not.toContain('/DCTDecode'); expect(bad).not.toContain('/Subtype /Link')
    const good = latin1(buildReport({ ...s.properties[0], url: 'https://example.com/listing/1', photos: [jpeg] }, s))
    expect(good).toContain('/URI (https://example.com/listing/1)'); expect(good).toContain('/Filter /DCTDecode')
  })
  it('still works for a listing with no pin and without the nearby data', () => {
    const s = st(), p = { ...s.properties[0], lat: undefined, lng: undefined }
    const t = latin1(buildReport(p, s))
    expect(t).toContain('Place the pin'); expect(t).not.toContain('Around here')
  })
  it('says a private room is not divided, and which costs the listing includes', () => {
    const s = st(), p = { ...s.properties[0], arrangement: 'room' as const, utilitiesIncluded: true }
    const t = latin1(buildReport(p, s))
    expect(t).toContain('not divided'); expect(t).toContain('included')
  })
})

describe('reportName', () => {
  it('is a safe file name ending in .pdf', () => {
    expect(reportName('DEMO Brickfields Condo')).toBe('serumah-demo-brickfields-condo.pdf')
    expect(reportName('../../etc/passwd <x>')).toBe('serumah-etc-passwd-x.pdf')
    expect(reportName('')).toBe('serumah-listing.pdf')
  })
})
