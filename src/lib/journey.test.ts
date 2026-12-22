import { describe, expect, it } from 'vitest'
import { flowRuns, journeySteps, type Run } from './journey'
import { textWidth } from './pdf'
import { finder, makeNet, type Raw } from './transit'

const text = (runs: Run[]) => runs.map((r) => r.t).join(' ')
const wp = { name: 'CTC Global', color: '#7c3aed' }
const at = (k: number): [number, number] => [3.1, +(101.6 + k * 0.02).toFixed(5)]
const net = (runs: Raw['runs']) => makeNet({ v: 2, source: '', until: '', nodes: [0, 1, 2, 3].map((k) => [`S${k}`, ...at(k)]), lines: [['Port Klang Line', '0057B8', 'KTM'], ['Kelana Jaya Line', 'D50032', 'LRT'], ['Bus 750', '0a7d5a', 'Bus']], runs })
const trip = (runs: Raw['runs'], from: number, to: number, off = 0) => finder(net(runs), { lat: at(to)[0] + 0.003, lng: at(to)[1] }, { by: 540, changeMin: 5 })(at(from)[0] + off, at(from)[1])!
const ktm = { l: 0, s: [0, 1], t: [0, 4], d: [500, 505] }, lrt = { l: 1, s: [1, 2, 3], t: [0, 6, 12], f: [[360, 1380, 6]] as [number, number, number][] }

describe('journeySteps (the trip as the Map card tells it: walk, ride, change, ride, walk)', () => {
  it('tells every step with its minutes, the exact train where the timetable has one, and the wait where it does not', () => {
    const s = journeySteps(trip([ktm, lrt], 0, 3, 0.003), wp)
    expect(s.map((x) => text(x.runs))).toEqual(['Walk to S0 (about 5 min)', 'KTM Port Klang Line (08:25, 1 stop, 4 min)', 'Change at S1 (allow 5 min)', expect.stringMatching(/^LRT Kelana Jaya Line \(every 6 min, 2 stops, 12 min\)$/), 'Get off at S3', 'Walk to CTC Global (about 5 min)'])
    expect(s[1]).toMatchObject({ ride: true, color: '#0057B8' }); expect(s[3]).toMatchObject({ ride: true, color: '#D50032' })
    expect(s[2]).toMatchObject({ color: '#0057B8', below: { color: '#D50032' } }) // the ring is the line you leave, the way on is the line you join
  })
  it('marks a bus as a bus, and the last walk ends in the workplace colour', () => {
    const s = journeySteps(trip([{ ...lrt, l: 2 }], 1, 3), wp)
    expect(s.flatMap((x) => x.runs).filter((r) => r.tag).map((r) => r.t)).toEqual(['BUS'])
    expect(s[s.length - 1]).toMatchObject({ color: '#7c3aed' }); expect(s[s.length - 1].below).toBeUndefined()
  })
  it('says a Grab is a Grab', () => expect(text(journeySteps(trip([ktm, { ...lrt, t: [0, 6, 15] }], 1, 3, 0.02), wp)[0].runs)).toMatch(/^Grab or a lift to S1 \(about \d+ min\)$/))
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
