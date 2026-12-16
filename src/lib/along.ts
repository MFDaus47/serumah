import { haversine } from './calc'

/**
 * A list order that walks across the map: it begins at the outermost pin (the one farthest from the middle of all the pins, so the walk
 * sweeps across instead of starting in the middle and doubling back), then always steps to the nearest pin not yet visited. So neighbours in
 * the list are neighbours on the map. Listings with no location follow, then rejected ones, each in the order they came. Returns a new array.
 * shortcut: nearest-next is not the shortest possible tour, but it is plenty for the few dozen listings a house hunt has; the work grows with the square of the list.
 */
export function alongMap<T>(items: T[], key: (t: T) => { at?: [number, number]; rejected: boolean }): T[] {
  const ks = items.map(key), all = items.map((_, i) => i)
  const pool = all.filter((i) => !ks[i].rejected && ks[i].at), chain: number[] = []
  const mid: [number, number] = [pool.reduce((a, i) => a + ks[i].at![0], 0) / pool.length, pool.reduce((a, i) => a + ks[i].at![1], 0) / pool.length]
  let at = ks[pool.reduce((far, i) => (haversine(mid, ks[i].at!) > haversine(mid, ks[far].at!) ? i : far), pool[0])]?.at // the pin itself is then the nearest, at distance 0
  while (pool.length) {
    const d = (i: number) => haversine(at!, ks[i].at!)
    const [next] = pool.splice(pool.reduce((best, i, j) => (d(i) < d(pool[best]) ? j : best), 0), 1)
    chain.push(next); at = ks[next].at
  }
  return [...chain, ...all.filter((i) => !ks[i].rejected && !ks[i].at), ...all.filter((i) => ks[i].rejected)].map((i) => items[i])
}
