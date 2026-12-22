import { afterEach, describe, expect, it, vi } from 'vitest'

describe('OpenStreetMap lookups', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const load = async () => { vi.resetModules(); return import('./geo') } // each test starts with nobody waiting for a turn

  it('start at least a second apart, however many are asked for at once (the free search allows one a second)', async () => {
    const { geocode, searchOsm, reverseArea } = await load()
    vi.useFakeTimers()
    const starts: number[] = []
    vi.stubGlobal('fetch', vi.fn(async () => { starts.push(Date.now()); return new Response('[]') }))
    const all = Promise.all([geocode('a'), searchOsm('b'), reverseArea(3.1, 101.6).catch(() => null)])
    await vi.runAllTimersAsync(); await all
    expect(starts).toHaveLength(3)
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1000); expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(1000)
  })

  it('searchOsm asks for five matches in Malaysia, leaning towards the Klang Valley, and names each one', async () => {
    const urls: URL[] = []
    vi.stubGlobal('fetch', vi.fn(async (u: string) => { urls.push(new URL(u)); return new Response(JSON.stringify([{ lat: '3.17', lon: '101.65', display_name: 'Mont Kiara Aman, Mont Kiara, Kuala Lumpur' }])) }))
    const { searchOsm } = await load()
    const r = await searchOsm('Mont Kiara Aman')
    expect(r).toEqual([{ lat: 3.17, lng: 101.65, label: 'Mont Kiara Aman, Mont Kiara, Kuala Lumpur', from: 'osm' }])
    const p = urls[0].searchParams
    expect(p.get('q')).toBe('Mont Kiara Aman'); expect(p.get('limit')).toBe('5'); expect(p.get('countrycodes')).toBe('my'); expect(p.get('viewbox')).toBe('101.2,3.7,102,2.6')
    expect(p.has('bounded')).toBe(false) // a lean, not a wall: the page drops matches outside the valley itself
  })
})
