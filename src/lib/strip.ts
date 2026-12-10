/**
 * Pure maths for the swipeable card strip (a CSS scroll-snap row). The browser does the snapping; these work out
 * which card ended up in the middle and where to scroll to show a given card, from measured card boxes.
 */
export interface Box { left: number; width: number }

/** Index of the card whose centre is closest to the centre of the visible part of the strip, or -1 if empty. */
export function centredIndex(cards: readonly Box[], scrollLeft: number, viewportW: number): number {
  const mid = scrollLeft + viewportW / 2
  let best = -1, dist = Infinity
  cards.forEach((c, i) => { const d = Math.abs(c.left + c.width / 2 - mid); if (d < dist) { dist = d; best = i } })
  return best
}

/** scrollLeft that puts `card` in the middle, clamped to what the strip can actually scroll. */
export function scrollToCentre(card: Box, viewportW: number, scrollWidth: number): number {
  const max = Math.max(0, scrollWidth - viewportW)
  return Math.min(max, Math.max(0, Math.round(card.left + card.width / 2 - viewportW / 2)))
}

/**
 * What a settled swipe should do. Selecting is idempotent: if the centred card is already selected (because the strip
 * was scrolled *by* a pin tap) nothing happens, so pin → strip → pin can never loop.
 */
export function settleSelection(ids: readonly string[], centred: number, selected: string): string | null {
  const id = ids[centred]
  return id && id !== selected ? id : null
}
