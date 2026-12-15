/**
 * A sideways finger move on the listing details: -1 previous listing, 1 next, 0 not a swipe.
 * It must be mostly horizontal (a vertical move is the sheet being dragged) and either long enough or quick enough.
 * Moving the finger left brings the next listing in from the right, like turning a page.
 */
export function swipeOf(dx: number, dy: number, ms: number): -1 | 0 | 1 {
  const ax = Math.abs(dx)
  if (ax < 1.5 * Math.abs(dy)) return 0
  if (ax < 56 && !(ax >= 28 && ax / Math.max(ms, 1) >= 0.3)) return 0
  return dx < 0 ? 1 : -1
}

/** The listing a swipe moves to: the next or previous one in the list's order, or null at either end. */
export function neighbour(ids: readonly string[], current: string, dir: -1 | 1): string | null {
  const i = ids.indexOf(current)
  if (i < 0) return dir > 0 ? (ids[0] ?? null) : null
  return ids[i + dir] ?? null
}
