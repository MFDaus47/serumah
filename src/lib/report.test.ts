import { describe, expect, it } from 'vitest'
import real from '../data/neighbourhood.json'
import stations from '../data/stations.json'
import { seed } from './seed'
import { buildReport, reportName } from './report'
import { putRush } from './rush'
import { mercatorView } from './mercator'
import { CW, MAP_H } from './reportdraw'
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
    for (const x of [p.name, 'trip to work', 'Getting to work', 'Every route', 'What it costs', 'The home', 'Around here', 'Food and cafes', 'A month, each', 'Move-in, each', 'Against your other homes', 'About these numbers', '12 Dec 2026']) expect(t).toContain(x)
    for (const w of s.workplaces.filter((w) => w.active)) expect(t).toContain(w.name)
    expect(t).toContain('timetable'); expect(t).toContain('Leave home by'); expect(t).toContain('Last way home') // the train times came from the timetable
    expect(t).toContain('OpenStreetMap'); expect(t).toContain('Prasarana') // the sources it must credit
  })
  it('leaves out nearby places whose names the PDF letters cannot write', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!, snap = structuredClone(real) as Snapshot
    const near = around(snap, p.lat!, p.lng!), odd = near[CATS[0][0]].list[0].name
    const t = latin1(buildReport(p, s, JSON.parse(JSON.stringify(snap).replaceAll(JSON.stringify(odd), '"\u8336\u9910\u5ba4"')) as Snapshot))
    expect(t).toContain('Food and cafes'); expect(t).not.toContain('???')
  })
  it('writes the names of the nearest stations in full', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!, name = 'Taman Perindustrian Puchong Utama'
    s.stations = [...s.stations, { ...s.stations[0], name, lat: p.lat! + 0.0005, lng: p.lng! }]
    expect(latin1(buildReport(p, s, real as Snapshot))).toContain(`(${name}) Tj`)
  })
  it('draws each train line in its own colour (the timetable stores them without a #)', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    const t = latin1(buildReport(p, s, real as Snapshot))
    expect(t).toContain('0.835 0 0.196 rg') // Kelana Jaya Line, D50032
    expect(t).toContain('1 0 1 rg') // Shah Alam Line, FF00FF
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
      expect(t).toContain('(57 min)'); expect(t).toContain('A normal morning'); expect(t).toContain('10 to 57 min'); expect(t).toContain('12 to 61 min'); expect(t).toContain('TomTom'); expect(t).toContain('08:00')
      expect(t).toContain('Empty road, no rush-hour time yet') // the other workplaces have no rush-hour time yet, and must not read as if they did
    })
    it('shows each person against their own limits, distance included', () => {
      const { s, p, text } = withDrives('e')
      Object.assign(s.commutes[ckey(p.id, 'wp-ctc', 'driving')], { minutes: 24, distKm: 7 }); Object.assign(s.commutes[ckey(p.id, 'wp-isianpadu', 'driving')], { minutes: 22, distKm: 25 })
      const t = text(); expect(t).toContain('(5 km too far) Tj'); expect(t).toContain('(Fine) Tj'); expect(t).toContain('is 5 km too far for Housemate 3'); expect(t).toMatch(/\(Works for \d of \d\) Tj/)
      s.tenants = s.tenants.map((x) => (x.workplaceId === 'wp-isianpadu' ? { ...x, maxKm: 30 } : x)); expect(text()).not.toContain('km too far')
    })
    it('says each workplace\'s own hours, not one workplace\'s for all', () => {
      const { s, put, text } = withDrives('f'); put('wp-cimb', 20, 20); putRush(ckey(s.properties.find((x) => x.lat != null)!.id, 'wp-ctc', 'driving'), 'f-wp-ctc', { toWork: 57, free: 10, home: 61, homeFree: 12, arrive: '09:30', leave: '19:00' })
      s.workplaces = s.workplaces.map((w) => (w.id === 'wp-ctc' ? { ...w, arrive: '09:30', leave: '19:00' } : w))
      expect(text()).toContain('There by 09:30'); expect(text()).toContain('Home from 19:00'); expect(text()).toContain('09:30 to 19:00')
    })
    it('falls back to the empty-road time, and says nothing about TomTom, when no rush-hour time has arrived', () => {
      const t = withDrives('c').text()
      expect(t).toContain('empty road'); expect(t).not.toContain('TomTom')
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
      expect(t).toContain('Badges mark the nearest stations'); expect(t).toContain('in a straight line')
      expect(t).not.toContain(' RG 2.8 w') // the stroke the old train lines were drawn with
      expect(latin1(buildReport(p, { ...s, stations: [] }, real as Snapshot))).not.toContain('Badges mark')
    })
    it('keeps workplace names off the map: they are in the key under it, once each before the cards', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      const t = latin1(buildReport(p, s, real as Snapshot))
      for (const w of s.workplaces.filter((w) => w.active)) expect(t.split(`(${w.name}) Tj`).length - 1).toBeGreaterThanOrEqual(2) // the key, and its card
    })
    it('tells each train journey step by step, with walks called estimates', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      const t = latin1(buildReport(p, s, real as Snapshot))
      for (const x of ['Walk to', 'Kelana Jaya Line', 'Get off at', '\\(about ']) expect(t).toContain(x)
      expect(t).not.toMatch(/\d (m|km) walk/) // an earlier wording that read a straight line as a walk
    })
    it('says so where no train or bus goes, and whether each person drives', () => {
      const s = st(), p = { ...s.properties.find((x) => x.lat != null)!, lat: 2.72, lng: 101.25 }
      s.tenants = s.tenants.map((x) => ({ ...x, way: x.workplaceId === 'wp-ctc' ? 'train' : undefined }))
      const t = latin1(buildReport(p, s, real as Snapshot)); expect(t).toContain('No route'); expect(t).toContain('by train or bus'); expect(t).toContain('by car')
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
      const clips = (t: string) => (t.match(/ W n/g) ?? []).length
      expect(clips(make({ jpeg, view, roads: [] }).t)).toBeGreaterThanOrEqual(2) // the picture's own crop, and the clip over the lines and labels
      expect(clips(make().t)).toBe(0)
    })
    it('falls back to the schematic map when the picture cannot be used', () => {
      const { t } = make({ jpeg: 'data:text/html;base64,AAAA', view, roads: [] })
      expect(t).toContain('Schematic map'); expect(t).not.toContain('Street map')
    })
    it('still fits five pages with the street map, for the usual three workplaces', () => {
      const s = st(), p = s.properties.find((x) => x.lat != null)!
      expect(pages(latin1(buildReport(p, s, real as Snapshot, undefined, { jpeg, view, roads: [road, road, road] } as never)))).toBeLessThanOrEqual(5)
    })
  })
  it('stays short: five pages for the usual three workplaces, six even with six', () => {
    const s = st(), p = s.properties.find((x) => x.lat != null)!
    expect(pages(latin1(buildReport(p, s, real as Snapshot)))).toBeLessThanOrEqual(5)
    s.workplaces = [...s.workplaces, ...s.workplaces].map((w, i) => ({ ...w, id: `${w.id}-${i}`, name: `${w.name} ${i}` }))
    expect(pages(latin1(buildReport(p, s, real as Snapshot)))).toBeLessThanOrEqual(6)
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
    expect(t).toContain('(partly estimated) Tj'); expect(t).toContain('Security deposit \\(estimate\\)')
  })
  it('credits the street photo when that is the picture shown, and only then', () => {
    const s = st(), p = { ...s.properties[0], url: '', photos: [], street: jpeg, streetCredit: 'Photo: amy on Mapillary (CC BY-SA 4.0) https://www.mapillary.com/app/?pKey=12' }
    const t = latin1(buildReport(p, s))
    expect(t).toContain('/Filter /DCTDecode'); expect(t).toContain('Street photo: amy on Mapillary \\(CC BY-SA 4.0\\)'); expect(t).toContain('/URI (https://www.mapillary.com/app/?pKey=12)')
    expect(latin1(buildReport({ ...p, photos: [jpeg] }, s))).not.toContain('Mapillary')
  })
  it('never writes over the page number at the bottom of a page', () => {
    const s = st(), p = { ...s.properties.find((x) => x.lat != null)!, facilities: Array.from({ length: 30 }, (_, i) => `Facility number ${i}`), name: 'A very long name for a condominium that needs more than one line to write it all out' }
    const view = mercatorView([[3.1337, 101.6866], [3.0738, 101.5183]], { w: CW, h: MAP_H }, 22)
    for (const k of [1, 2, 3]) for (const art of [undefined, { jpeg, view, roads: [] }]) {
      const many = { ...s, workplaces: Array.from({ length: k }, (_, j) => s.workplaces.map((w) => ({ ...w, id: `${w.id}${j}` }))).flat() }
      for (const pg of latin1(buildReport(p, many, real as Snapshot, undefined, art)).split('/Type /Page /Parent')) {
        const low = [...pg.matchAll(/ [\d.]+ ([\d.]+) Td \(([^)]*)/g)].filter((m) => +m[1] < 46).map((m) => m[2]) // points from the bottom of the page
        for (const x of low) expect(x).toMatch(/^Serumah|^Page \d/)
      }
    }
  })
  it('shows what each person pays when somebody joins or drops out, but not for a private room', () => {
    const s = st(), p = { ...s.properties[0], rent: 2000, utilitiesIncluded: true, internetIncluded: true }
    const t = latin1(buildReport(p, s)); expect(t).toContain('If the group changes'); expect(t).toContain('(RM400) Tj'); expect(t).toContain('(RM500) Tj') // five people, then four
    expect(latin1(buildReport({ ...p, arrangement: 'room' }, s))).not.toContain('If the group changes')
  })
  it('puts it among the other saved homes, best first, without the rejected ones; and leaves that out when it is the only home', () => {
    const s = st(), [a, b, c, d] = s.properties; c.status = 'Rejected'
    const t = latin1(buildReport(a, s, real as Snapshot)), part = t.slice(t.indexOf('(Against your other homes) Tj'), t.indexOf('(About these numbers) Tj'))
    expect(part).toContain(a.name); expect(part).toContain(b.name); expect(part).toContain('Private room'); expect(part).not.toContain(c.name); expect(d.status).not.toBe('Rejected')
    expect(latin1(buildReport(a, { ...s, properties: [a] }, real as Snapshot))).not.toContain('Against your other homes')
  })
  it('gives the verdict and says what is good and what to know', () => {
    const s = st(), p = { ...s.properties.find((x) => x.lat != null)!, minTenancy: 12 }
    for (const w of ['wp-cimb', 'wp-ctc', 'wp-isianpadu']) s.commutes[ckey(p.id, w, 'driving')] = { minutes: 12, distKm: 6, source: 'routing', updatedAt: '', sig: 'z' }
    const t = latin1(buildReport(p, s, real as Snapshot))
    for (const x of ['(Good fit) Tj', 'good about it', 'Worth knowing', 'Minimum tenancy is 12 months']) expect(t).toContain(x)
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
