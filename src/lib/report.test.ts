import { describe, expect, it } from 'vitest'
import real from '../data/neighbourhood.json'
import stations from '../data/stations.json'
import { seed } from './seed'
import { buildReport, esc } from './report'
import type { Snapshot } from './neighbourhood'

// the seed's workplaces are located by the app when it runs, and stations are bundled separately, so give both here
const at: Record<string, [number, number]> = { 'wp-cimb': [3.1337, 101.6866], 'wp-ctc': [3.1048, 101.6378], 'wp-isianpadu': [3.0738, 101.5183] }
const st = () => { const s = seed(); s.workplaces = s.workplaces.map((w) => ({ ...w, lat: at[w.id]?.[0], lng: at[w.id]?.[1] })); s.stations = stations as never; return s }

describe('buildReport', () => {
  it('covers cost, getting to work, the place and what is nearby', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    const h = buildReport(p, s, real as Snapshot, new Date('2026-12-12'))
    for (const t of [p.name, 'Cost', 'Getting to work', 'The place', 'Around here', 'Food and cafes', 'a month each', 'Report made 2026-12-12']) expect(h).toContain(t)
    for (const w of s.workplaces.filter((w) => w.active)) expect(h).toContain(w.name)
    expect(h).toContain('on trains') // the train time came from the timetable
    expect(h).not.toContain('<script')
  })
  it('has no route for a workplace whose housemates are not participating', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    const gone = s.workplaces[0]
    s.tenants = s.tenants.map((t) => (t.workplaceId === gone.id ? { ...t, status: 'Not Participating' as const } : t))
    const h = buildReport(p, s, real as Snapshot)
    expect(h).not.toContain(gone.name)
    expect(h).toContain(s.workplaces[1].name)
  })
  it('leaves out the group’s private notes and status', () => {
    const s = st(), p = { ...s.properties[0], notes: 'SECRET-NOTE', status: 'Shortlisted' as const }
    const h = buildReport(p, s, real as Snapshot)
    expect(h).not.toContain('SECRET-NOTE'); expect(h).not.toContain('Shortlisted')
  })
  it('escapes everything it prints and only links to web addresses', () => {
    const s = st(), evil = '<img src=x onerror=alert(1)>"'
    const p = { ...s.properties[0], name: evil, address: evil, area: evil, facilities: [evil], url: 'javascript:alert(1)', photos: ['data:text/html;base64,PHNjcmlwdD4='] }
    const h = buildReport(p, s)
    expect(h).not.toContain('<img src=x'); expect(h).not.toContain('javascript:'); expect(h).not.toContain('text/html;base64'); expect(h).toContain(esc(evil))
  })
  it('still works for a listing with no pin and without the nearby data', () => {
    const s = st(), p = { ...s.properties[0], lat: undefined, lng: undefined }
    const h = buildReport(p, s)
    expect(h).toContain('Place the pin'); expect(h).not.toContain('Around here')
  })
})
