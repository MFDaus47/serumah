/**
 * What the map should show when a listing is picked: the listing in the middle of the visible map with every workplace in
 * view. A box that simply holds all of them puts the listing wherever it falls in that box, often hard against the sheet.
 * Mirroring the farthest workplace through the listing makes the box symmetric, so the listing stays in the middle.
 * Returns [[south, west], [north, east]].
 */
export function routeFrame(pin: [number, number], others: readonly [number, number][]): [[number, number], [number, number]] {
  const dLat = Math.max(0, ...others.map((o) => Math.abs(o[0] - pin[0]))), dLng = Math.max(0, ...others.map((o) => Math.abs(o[1] - pin[1])))
  return [[pin[0] - dLat, pin[1] - dLng], [pin[0] + dLat, pin[1] + dLng]]
}
