import { describe, expect, it } from 'vitest'
import real from '../data/neighbourhood.json'
import stations from '../data/stations.json'
import { seed } from './seed'
import { buildReport, reportName } from './report'
import { putRush } from './rush'
import { mercatorView } from './mercator'
import { ckey, metres } from './calc'
import { around, CATS, type Snapshot } from './neighbourhood'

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
  describe('car times from TomTom (kept in memory by the app, so only there when they have arrived)', () => {
    const now = '2026-12-12T00:00:00Z'
    // the rush store lives for the whole test file, so each test gets its own pin position signature and cannot see another's times
    const withDrives = (tag: string) => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      for (const [w, min] of [['wp-cimb', 14], ['wp-ctc', 38], ['wp-isianpadu', 22]] as const) s.commutes[ckey(p.id, w, 'driving')] = { minutes: min, distKm: min / 2, source: 'routing', updatedAt: now, sig: `${tag}-${w}` }
      const put = (w: string, toWork: number, home: number, sig = `${tag}-${w}`) => putRush(ckey(p.id, w, 'driving'), sig, { toWork, free: 10, home, homeFree: 12, arrive: '08:00', leave: '18:00' })
      return { s, p, put, text: () => latin1(buildReport(p, s, real as Snapshot)) }
    }
    it('shows the typical rush-hour time, the empty-road time, the drive home and who it came from', () => {
      const { put, text } = withDrives('a'); put('wp-ctc', 57, 61)
      const t = text()
      expect(t).toContain('(57 min)'); expect(t).toContain('Empty road 10'); expect(t).toContain('home 61'); expect(t).toContain('TomTom'); expect(t).toContain('08:00')
      expect(t).toContain('Empty road only') // the other workplaces have no rush-hour time yet, and must not read as if they did
    })
    it('names the longest drive, by rush hour where known', () => {
      const { put, text } = withDrives('b') // empty-road times are 14, 38 and 22, so CTC is the longest until CIMB's rush hour (45) overtakes it
      expect(text()).toContain('Longest drive'); expect(text()).toContain('38 min to CTC Global')
      put('wp-cimb', 45, 50)
      expect(text()).toContain('45 min to Menara CIMB'); expect(text()).not.toContain('38 min to CTC Global')
    })
    it('falls back to the empty-road time, and says nothing about TomTom, when no rush-hour time has arrived', () => {
      const t = withDrives('c').text()
      expect(t).toContain('Longest drive'); expect(t).toContain('empty roads'); expect(t).not.toContain('TomTom')
    })
    it('does not use a time stored under an old pin position', () => {
      const { put, text } = withDrives('d'); put('wp-ctc', 99, 99, 'an-old-position')
      expect(text()).not.toContain('99 min')
    })
  })
  describe('the map and the journeys', () => {
    it('draws a schematic map of the listing and the workplaces, labelled as having no streets or routes', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      const t = latin1(buildReport(p, s, real as Snapshot))
      expect(t).toContain('Schematic map'); expect(t).toContain('This listing'); expect(t).toContain('no streets or routes')
    })
    it('marks the nearest stations with a badge each, and draws no train line between stations', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      const t = latin1(buildReport(p, s, real as Snapshot))
      expect(t).toContain('Badges mark the nearest stations'); expect(t).toContain('straight-line distance')
      expect(t).not.toContain(' RG 2.8 w') // the stroke the old train lines were drawn with
      expect(latin1(buildReport(p, { ...s, stations: [] }, real as Snapshot))).not.toContain('Badges mark')
    })
    it('keeps workplace names off the map: they are in the key under it, once each before the cards', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      const t = latin1(buildReport(p, s, real as Snapshot))
      for (const w of s.workplaces.filter((w) => w.active)) expect(t.split(`(${w.name}) Tj`).length - 1).toBeGreaterThanOrEqual(2) // the key, and its card
    })
    it('tells each train journey step by step, with straight-line walks called straight-line', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      const t = latin1(buildReport(p, s, real as Snapshot))
      for (const x of ['Walk to', 'Ride the', 'Get off at', 'straight line']) expect(t).toContain(x)
      expect(t).not.toMatch(/\d (m|km) walk/) // an earlier wording that read a straight line as a walk
    })
    it('still tells the route where the timetable has no times for the lines (KTM and the airport line)', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      s.workplaces = s.workplaces.filter((w) => w.id === 'wp-isianpadu')
      const t = latin1(buildReport(p, s, real as Snapshot))
      expect(t).toContain('no timetable'); expect(t).toContain('Ride the'); expect(t).toContain('Get off at')
    })
    it('has no map without a pin, and none when there is no workplace to go to', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      expect(latin1(buildReport({ ...p, lat: undefined, lng: undefined }, s))).not.toContain('Schematic')
      expect(latin1(buildReport(p, { ...s, workplaces: [] }))).not.toContain('Schematic')
    })
  })
  describe('Around here (a list of the nearest places for each kind, never cut off)', () => {
    const section = (t: string) => t.slice(t.indexOf('(Around here) Tj'), t.indexOf('Straight-line distances, not walking'))
    const words = (name: string) => name.split(/\s+/).filter((w) => /^[A-Za-z0-9]+$/.test(w)) // plain words only: a name with brackets or accents is written differently in the file
    it('lists the three nearest named places of each kind, in full, with their distances', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!, t = section(latin1(buildReport(p, s, real as Snapshot))), a = around(real as Snapshot, p.lat!, p.lng!)
      let shown = 0
      for (const [k] of CATS) for (const x of a[k].list.slice(0, 3)) { shown++; for (const w of words(x.name)) expect(t).toContain(w); expect(t).toContain(metres(x.m)) }
      expect(shown).toBeGreaterThan(5)
      expect(t).not.toContain('\x85') // no "..." where a name was cut
    })
    it('writes a very long name over more than one line instead of cutting it', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!, snap = JSON.parse(JSON.stringify(real)) as Snapshot
      const name = 'Pusat Kecergasan dan Gimnasium Antarabangsa Bukit Jalil Sdn Bhd Cawangan Utama Tingkat Tiga'
      snap.cats[CATS[2][0]] = { p: [Math.round((p.lat! - snap.south) / snap.unit), Math.round((p.lng! - snap.west) / snap.unit)], n: [name] }
      const t = section(latin1(buildReport(p, s, snap)))
      for (const w of words(name)) expect(t).toContain(w)
      expect(t).not.toContain('\x85')
    })
  })
  describe('the street map (when the picture and the car routes have been fetched)', () => {
    const view = mercatorView([[3.1337, 101.6866], [3.0738, 101.5183]], { w: 523.28, h: 170 }, 22)
    const road: [number, number][] = [[3.1337, 101.6866], [3.12, 101.6], [3.0738, 101.5183]]
    const rgbOf = (c: string) => [1, 3, 5].map((i) => +(parseInt(c.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ')
    const make = (art?: object) => { const s = st(), p = s.properties.find((x) => x.lat != null)!; return { s, p, t: latin1(buildReport(p, s, undefined, undefined, art as never)) } }
    it('draws the picture with its credit, and stops calling the map schematic', () => {
      const { t } = make({ jpeg, view, roads: [] })
      expect(t).toContain('/DCTDecode'); expect(t).toContain('Street map'); expect(t).toContain('\u00a9 OpenStreetMap contributors'); expect(t).not.toContain('Schematic')
    })
    it('has no credit on the page when there is no street map, because then no OpenStreetMap picture is on it', () => {
      expect(make().t).not.toContain('OpenStreetMap contributors')
    })
    it('draws the car route to each workplace in that workplace’s colour, and says where the routes are from', () => {
      const { s, p } = make(), roads = s.workplaces.map(() => road)
      const t = latin1(buildReport(p, s, undefined, undefined, { jpeg, view, roads } as never)), first = s.workplaces.find((w) => w.lat != null)!
      const roadStroke = `${rgbOf(first.color)} RG 2.6 w` // a road is 2.6 pt wide; the dotted straight line a workplace gets without one is not
      expect(t).toContain(roadStroke); expect(t).toContain('OSRM')
      const bare = latin1(buildReport(p, s, undefined, undefined, { jpeg, view, roads: [] } as never))
      expect(bare).not.toContain(roadStroke); expect(bare).not.toContain('OSRM')
    })
    it('cuts everything drawn on the map at its edge, so a route that wanders off cannot spill onto the page', () => {
      const clips = (t: string) => (t.match(/re W n/g) ?? []).length
      expect(clips(make({ jpeg, view, roads: [] }).t)).toBeGreaterThanOrEqual(2) // the picture's own crop, and the clip over the lines and labels
      expect(clips(make().t)).toBe(0)
    })
    it('falls back to the schematic map when the picture cannot be used', () => {
      const { t } = make({ jpeg: 'data:text/html;base64,AAAA', view, roads: [] })
      expect(t).toContain('Schematic map'); expect(t).not.toContain('Street map')
    })
    it('still fits two pages with the street map, for the usual three workplaces', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      expect(pages(latin1(buildReport(p, s, real as Snapshot, undefined, { jpeg, view, roads: [road, road, road] } as never)))).toBeLessThanOrEqual(2)
    })
  })
  it('stays short: two pages for the usual three workplaces, three even with six', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    expect(pages(latin1(buildReport(p, s, real as Snapshot)))).toBeLessThanOrEqual(2)
    s.workplaces = [...s.workplaces, ...s.workplaces].map((w, i) => ({ ...w, id: `${w.id}-${i}`, name: `${w.name} ${i}` }))
    expect(pages(latin1(buildReport(p, s, real as Snapshot)))).toBeLessThanOrEqual(3)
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
  it('links every site the listing is on, and labels estimated deposits', () => {
    const s = st(), p = { ...s.properties.find((x) => x.arrangement === 'whole')!, depositSecurity: 0, depositAdvance: 0, depositUtility: 0, url: 'https://www.mudah.my/a.htm', links: ['https://www.ibilik.my/b'] }
    const t = latin1(buildReport(p, s))
    expect(t).toContain('/URI (https://www.mudah.my/a.htm)'); expect(t).toContain('/URI (https://www.ibilik.my/b)')
    expect(t).toContain('(Mudah) Tj'); expect(t).toContain('(iBilik) Tj')
    expect(t).toContain('(estimated deposits) Tj'); expect(t).toContain('Security deposit \\(estimate\\)')
  })
  it('credits the street photo when that is the picture shown, and only then', () => {
    const s = st(), p = { ...s.properties[0], url: '', photos: [], street: jpeg, streetCredit: 'Photo: amy on Mapillary (CC BY-SA 4.0) https://www.mapillary.com/app/?pKey=12' }
    const t = latin1(buildReport(p, s))
    expect(t).toContain('/Filter /DCTDecode'); expect(t).toContain('Street photo: amy on Mapillary \\(CC BY-SA 4.0\\)'); expect(t).toContain('/URI (https://www.mapillary.com/app/?pKey=12)')
    expect(latin1(buildReport({ ...p, photos: [jpeg] }, s))).not.toContain('Mapillary')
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
