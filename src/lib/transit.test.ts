import { describe, expect, it } from 'vitest'
import rail from '../data/timetable.json'
import bus from '../data/bus.json'
import stations from '../data/stations.json'
import { finder, lastHome, lastMile, makeNet, stepsOf, type Raw, type Transit, timetableEnd } from './transit'

// A straight road running east. Stops are about 2.2 km apart, so nothing but the stop you stand at is within a walk.
const at = (k: number, lat = 3.1): [number, number] => [lat, +(101.6 + k * 0.02).toFixed(5)]
const place = ([lat, lng]: [number, number]) => ({ lat, lng })
const net = (runs: Raw['runs'], kinds = ['LRT', 'Bus', 'KTM'], nodes = [0, 1, 2, 3, 4, 5].map((k) => [`S${k}`, ...at(k)] as Raw['nodes'][number])) =>
  makeNet({ v: 2, source: '', until: '', nodes, lines: kinds.map((k, i) => [`${k} line`, `00000${i}`, k]), runs })
const every10: Raw['runs'][number] = { l: 0, s: [0, 1, 2], t: [0, 5, 10], f: [[360, 1380, 10]] }
const go = (n: ReturnType<typeof net>, from: number, to: number, by = 540, changeMin = 5) => finder(n, place(at(to)), { by, changeMin })(...at(from))
const total = (t: Transit) => stepsOf(t, 'Work').reduce((a, s) => a + s.min + (s.wait ?? 0), 0)

describe('finder (home to work by train and bus, arriving by a time)', () => {
  it('waits half the gap on average when all we know is how often it comes', () => {
    const t = go(net([every10]), 0, 2)!
    expect(t.min).toBeCloseTo(15, 5); expect(t.leave).toBeCloseTo(525, 5) // 10 min riding, 5 waiting
    expect(stepsOf(t, 'Work').find((s) => s.kind === 'ride')).toMatchObject({ line: 'LRT line', from: 'S0', to: 'S2', stops: 2, min: 10, wait: 5, every: 10 })
  })
  it('catches the last run that gets there in time when the exact times are known, and counts being early', () => {
    const t = go(net([{ l: 2, s: [0, 1, 2], t: [0, 5, 10], d: [480, 522, 531] }]), 0, 2)!
    expect(t.leave).toBe(522); expect(t.min).toBe(18)
    expect(stepsOf(t, 'Work').find((s) => s.kind === 'ride')).toMatchObject({ dep: 522, wait: 0, min: 10 }); expect(t.early).toBeCloseTo(8, 5)
  })
  it('only rides the way the run goes', () => expect(go(net([every10]), 2, 0)).toBeNull())
  it('changes: the allowance, the next wait, and the longer walk when the stops are apart', () => {
    const second: Raw['runs'][number] = { l: 1, s: [2, 3], t: [0, 6], f: [[360, 1380, 8]] }
    const t = go(net([every10, second]), 0, 3)!
    expect(t.min).toBeCloseTo(5 + 10 + 5 + 4 + 6, 5); expect(t.changes).toBe(1); expect(total(t) + t.early).toBeCloseTo(t.min, 5)
    // the bus stop is about 330 m down the road from the station: a 5.4 min walk at 4.8 km/h with a 30% detour
    const apart = net([every10, { ...second, s: [6, 3] }], undefined, [...[0, 1, 2, 3, 4, 5].map((k) => [`S${k}`, ...at(k)] as Raw['nodes'][number]), ['Stop', 3.103, at(2)[1]]])
    expect(go(apart, 0, 3, 540, 2)!.min - (5 + 10 + 4 + 6)).toBeCloseTo(5.4, 0)
  })
  it('walks all the way when work is close, and says nothing when there is no way', () => {
    const t = finder(net([every10]), place([3.1, 101.7]), { by: 540, changeMin: 5 })(3.1, 101.705)!
    expect(t.walkAll).toBeCloseTo(9, 0); expect(stepsOf(t, 'Work')).toMatchObject([{ kind: 'walk', to: 'Work' }])
    expect(go(net([every10]), 5, 2)).toBeNull(); expect(go(net([every10]), 0, 2, 200)).toBeNull() // nothing runs at 3 am
  })
  it('takes a Grab only to or from a train, only for a real train ride, and only when it saves more than 15 minutes', () => {
    const far = (k: number): [number, number] => [3.115, at(k)[1]] // 1.7 km north of the line: too far to walk
    const home = far(0), w = place(at(2))
    const t = finder(net([every10]), w, { by: 540, changeMin: 5 })(...home)!
    expect(t.lift).toBe(true); expect(stepsOf(t, 'Work')[0]).toMatchObject({ kind: 'lift', to: expect.stringMatching(/^S[01]$/) })
    expect(finder(net([{ ...every10, l: 1 }]), w, { by: 540, changeMin: 5 })(...home)).toBeNull() // no Grab to a bus stop
    expect(finder(net([{ ...every10, t: [0, 2, 4] }]), w, { by: 540, changeMin: 5 })(...home)).toBeNull() // a 4 min ride is just a Grab to work
    const nodes = [...[0, 1, 2, 3, 4, 5].map((k) => [`S${k}`, ...at(k)] as Raw['nodes'][number]), ['By home', ...home] as Raw['nodes'][number]]
    const slowBus = (mins: number): Raw['runs'][number] => ({ l: 1, s: [6, 2], t: [0, mins], f: [[360, 1380, 4]] })
    expect(finder(net([every10, slowBus(30)], undefined, nodes), w, { by: 540, changeMin: 5 })(...home)!.lift).toBe(false) // 32 min by bus, about 24 with a Grab
    expect(finder(net([every10, slowBus(60)], undefined, nodes), w, { by: 540, changeMin: 5 })(...home)!.lift).toBe(true)
  })
})

describe('lastHome (the last way home by train or bus)', () => {
  it('is the last run that still gets you home, by its real start time', () => {
    const back: Raw['runs'][number] = { l: 0, s: [2, 1, 0], t: [0, 5, 10], f: [[360, 1380, 10]] }
    const t = lastHome(net([back]), place(at(2)), place(at(0)), 5)!
    expect(t.hop!.dep).toBe(1370); expect(stepsOf(t, 'Home')[0]).toMatchObject({ kind: 'ride', dep: 1370, from: 'S2' })
  })
  it('allows for the change: a late train is no use when the bus it meets has stopped', () => {
    const train: Raw['runs'][number] = { l: 0, s: [3, 2], t: [0, 10], d: [1300, 1320, 1400] }, lastBus: Raw['runs'][number] = { l: 1, s: [2, 1], t: [0, 9], d: [1200, 1336] }
    expect(lastHome(net([train, lastBus]), place(at(3)), place(at(1)), 5)!.hop!.dep).toBe(1320)
    expect(lastHome(net([train, lastBus]), place(at(3)), place(at(1)), 7)!.hop!.dep).toBe(1300)
  })
  it('never needs a Grab, and is null when nothing goes there', () => expect(lastHome(net([every10]), place(at(2)), place(at(0)), 5)).toBeNull())
})

describe('the real timetables', () => {
  const trains = makeNet(rail as unknown as Raw), all = makeNet(rail as unknown as Raw, bus as unknown as Raw)
  const pos = (id: string) => { const s = (stations as { id: string; lat: number; lng: number }[]).find((x) => x.id === id)!; return { lat: s.lat, lng: s.lng } }
  const HUKUM = pos('Q4666008'), JAMEK = pos('Q1055044') // LRT Abdullah Hukum and Masjid Jamek
  it('only names stations we have, and every run moves forward in time', () => {
    const ours = new Set((stations as { id: string }[]).map((s) => s.id))
    for (const n of (rail as unknown as Raw).nodes) if (n[3]) expect(ours.has(n[3])).toBe(true)
    for (const r of [...(rail as unknown as Raw).runs, ...(bus as unknown as Raw).runs]) { expect(r.s).toHaveLength(r.t.length); r.t.forEach((t, i) => i && expect(t).toBeGreaterThanOrEqual(r.t[i - 1])); expect((r.d ?? r.f)!.length).toBeGreaterThan(0) }
  })
  it('knows a ride checked by hand: KJ17 to KJ13 takes 12 minutes, every 4 in the morning rush', () => {
    const r = stepsOf(finder(trains, JAMEK, { by: 8 * 60 + 30, changeMin: 5 })(HUKUM.lat, HUKUM.lng)!, 'Work').find((s) => s.kind === 'ride')!
    expect(r).toMatchObject({ line: 'Kelana Jaya Line', every: 4, wait: 2, stops: 4 }); expect(r.min).toBeCloseTo(12, 0)
  })
  it('has KTM and buses: places no LRT, MRT or Monorail reaches are measured', () => {
    const serdang = { lat: 3.0233, lng: 101.7159 }, inSs15 = { lat: 3.0757, lng: 101.5866 }
    expect(finder(trains, JAMEK, { by: 540, changeMin: 5 })(serdang.lat, serdang.lng)).not.toBeNull()
    expect(finder(all, JAMEK, { by: 540, changeMin: 5 })(inSs15.lat, inSs15.lng)!.min).toBeLessThan(90)
    expect(stepsOf(finder(all, pos('Q4666008'), { by: 540, changeMin: 5 })(3.1466, 101.6958 - 0.03)!, 'Work').length).toBeGreaterThan(0)
  })
  it('adds up: the steps, the waits and being early make the total, from anywhere to anywhere', () => {
    let seen = 0
    for (let i = 0; i < 40; i++) {
      const w = { lat: 3.02 + ((i * 37) % 20) / 100, lng: 101.55 + ((i * 53) % 20) / 100 }, f = finder(all, w, { by: 540, changeMin: 5 })
      for (let k = 0; k < 8; k++) {
        const t = f(3.0 + ((i * 13 + k * 29) % 25) / 100, 101.5 + ((i * 17 + k * 31) % 25) / 100)
        if (!t) continue
        seen++; expect(total(t) + t.early).toBeCloseTo(t.min, 3); expect(t.early).toBeGreaterThanOrEqual(-1e-6)
        for (const s of stepsOf(t, 'x')) { expect(s.min).toBeGreaterThanOrEqual(0); expect(s.wait ?? 0).toBeGreaterThanOrEqual(-1e-6) }
      }
    }
    expect(seen).toBeGreaterThan(100)
  })
  it('has a last way home in the late evening on the LRT', () => {
    const t = lastHome(all, JAMEK, HUKUM, 5)!
    expect(t.hop!.dep).toBeGreaterThan(22.5 * 60); expect(t.hop!.dep).toBeLessThan(25 * 60)
  })
})

describe('lastMile', () => {
  it('walks when close, rides when allowed, and gives up when too far', () => {
    expect(lastMile(800, true)).toMatchObject({ mode: 'walk' }); expect(lastMile(800, true)!.min).toBeCloseTo(13)
    expect(lastMile(2000, true)).toMatchObject({ mode: 'ride' }); expect(lastMile(2000, false)).toBeUndefined(); expect(lastMile(6000, true)).toBeUndefined()
  })
})

describe('timetableEnd', () => {
  it('gives the date in words, and says it is over only from the day after', () => {
    expect(timetableEnd(new Date('2026-12-31T10:00:00'), '2026-12-31')).toEqual({ date: '31 Dec 2026', over: false })
    expect(timetableEnd(new Date('2027-01-01T10:00:00'), '2026-12-31')).toEqual({ date: '31 Dec 2026', over: true })
  })
})
