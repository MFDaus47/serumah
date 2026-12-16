import { describe, expect, it } from 'vitest'
import { flowRuns, journeySteps, type Run } from './journey'
import { textWidth } from './pdf'
import type { TrainRoute } from './calc'
import type { TimedTrip } from './timetable'
import type { Station } from '../types'

const stn = (id: string, name: string, kind: Station['kind'] = 'LRT', kinds?: Station['kinds']): Station => ({ id, name, kind, kinds, lat: 3.1, lng: 101.7 })
const text = (runs: Run[]) => runs.map((r) => r.t).join(' ')
const leg = (line: string, color: string, to: string, stops = 6, ride = 12, wait = 3, waitMax = 6) => ({ line, color, kind: 'LRT', from: 'x', to, stops, ride, wait, waitMax })
const wp = { name: 'CTC Global', color: '#7c3aed' }

describe('journeySteps (the train journey as the Map card tells it: walk, ride, change, ride, walk)', () => {
  const A = stn('a', 'Jalan Templer', 'KTM'), B = stn('b', 'Kuala Lumpur Sentral', 'LRT', ['LRT', 'KTM']), C = stn('c', 'KLCC')
  const o: TrainRoute = { a: A, b: C, dA: 1670, dB: 131, transfers: 1, legs: [{ line: 'Port Klang Line', from: A, to: B }, { line: 'Kelana Jaya line', from: B, to: C }] }

  it('without a timetable: the route only, with each line in its system colour', () => {
    const s = journeySteps(o, null, wp, 5)
    expect(s.map((x) => text(x.runs))).toEqual([
      'Walk to Jalan Templer KTM (1.67 km straight line)', 'Ride the Port Klang Line', 'Change at Kuala Lumpur Sentral (allow 5 min)', 'Ride the Kelana Jaya line', 'Get off at KLCC', 'Walk to CTC Global (131 m straight line)',
    ])
    expect(s[1]).toMatchObject({ ride: true, color: '#2563eb' }) // KTM blue
    expect(s[3]).toMatchObject({ ride: true, color: '#f97316' }) // LRT orange
    expect(s[2]).toMatchObject({ color: '#2563eb', below: { color: '#f97316' } }) // the ring is the line you leave, the way on is the line you join
  })
  it('with a timetable: the minutes, the wait, and the line colours from the timetable', () => {
    const tt = { legs: [leg('Port Klang Line', '0057B8', 'Kuala Lumpur Sentral', 1, 4, 2.5, 5), leg('Kelana Jaya Line', 'D50032', 'KLCC', 6, 12)], changes: 1, ride: 16, wait: 5, waitMax: 11, change: 5, total: 26, totalMax: 32 } as TimedTrip
    const s = journeySteps(o, tt, wp, 5)
    expect(text(s[1].runs)).toBe('Ride the Port Klang Line (1 stop, 4 min, wait about 2.5)')
    expect(text(s[3].runs)).toBe('Ride the Kelana Jaya Line (6 stops, 12 min, wait about 3)')
    expect(s[1].color).toBe('#0057B8'); expect(s[3].color).toBe('#D50032') // the timetable stores them without a #
  })
  it('tags the station you walk to with every system it serves, and the last walk ends in the workplace colour', () => {
    const s = journeySteps({ ...o, a: B }, null, wp, 5)
    expect(s[0].runs.filter((r) => r.tag).map((r) => r.t)).toEqual(['LRT', 'KTM'])
    expect(s[s.length - 1]).toMatchObject({ color: '#7c3aed' }); expect(s[s.length - 1].below).toBeUndefined()
  })
  it('never calls a straight-line distance a walk of that length', () => {
    for (const x of journeySteps(o, null, wp, 5)) expect(text(x.runs)).not.toMatch(/\d (m|km) walk/i)
  })
  it('a line that is not in the table gets the neutral colour instead of nothing', () => {
    const s = journeySteps({ ...o, legs: [{ line: 'Some New Line', from: A, to: C }] }, null, wp, 5)
    expect(s[1].color).toBe('#64748b')
  })
})

describe('flowRuns (text that wraps like a paragraph, with bold names and tags inside it)', () => {
  const size = 7.5
  const lineW = (l: Run[]) => l.reduce((w, r) => w + (r.tag ? textWidth(r.t, size * 0.85, true) + 7 : textWidth(r.t, size, !!r.bold)), 0) + (l.length - 1) * textWidth(' ', size)
  const runs: Run[] = [{ t: 'Walk to' }, { t: 'Kuala Lumpur Sentral', bold: true }, { t: 'LRT', tag: '#f97316' }, { t: '· 614 m straight line', muted: true }]
  it('keeps everything on one line when it fits', () => expect(flowRuns(runs, 400, size)).toHaveLength(1))
  it('wraps to a width, in order, never splitting a word or a tag', () => {
    const lines = flowRuns(runs, 90, size)
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(lineW(l)).toBeLessThanOrEqual(90)
    expect(lines.flat().map((r) => r.t).join(' ').replace(/\s+/g, ' ')).toBe('Walk to Kuala Lumpur Sentral LRT · 614 m straight line')
    expect(lines.flat().filter((r) => r.tag)).toHaveLength(1)
  })
  it('keeps a phrase marked as one piece together, moving it whole to the next line instead of splitting it', () => {
    const lines = flowRuns([{ t: 'Walk to' }, { t: 'Tun Sambanthan', bold: true }, { t: '(554 m straight line)', muted: true, keep: true }], 120, size)
    expect(lines).toHaveLength(2); expect(lines[1]).toEqual([{ t: '(554 m straight line)', muted: true, keep: true }])
  })
  it('joins neighbouring words of the same style into one piece of text', () => {
    const l = flowRuns([{ t: 'Walk to' }, { t: 'the' }, { t: 'station', bold: true }], 400, size)[0]
    expect(l).toEqual([{ t: 'Walk to the' }, { t: 'station', bold: true }])
  })
  it('shortens one word that is wider than the line, instead of running off the card', () => {
    const lines = flowRuns([{ t: 'Supercalifragilisticexpialidocious', bold: true }], 60, size)
    expect(lines).toHaveLength(1); expect(lineW(lines[0])).toBeLessThanOrEqual(60); expect(lines[0][0].t.endsWith('…')).toBe(true)
  })
})
