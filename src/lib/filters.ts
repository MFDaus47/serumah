import { rm0 } from './calc'
import type { Property } from '../types'

/** Everything the map's list can be narrowed by. One object, so the phone chips, the tablet list and the desktop list
 *  all read and write the same state. */
export interface Filters {
  maxRent: string // kept as typed, so the box can be empty
  minRooms: number // 0 = any
  starred: boolean
  rejected: boolean // show rejected listings too
  area: Bounds | null // "Search this area": [south, west, north, east]
}
export type Bounds = [number, number, number, number]
export const NO_FILTERS: Filters = { maxRent: '', minRooms: 0, starred: false, rejected: false, area: null }

export const inBounds = ([s, w, n, e]: Bounds, lat: number, lng: number) => lat >= s && lat <= n && lng >= w && lng <= e

export function matches(p: Pick<Property, 'rent' | 'bedrooms' | 'favourite' | 'status' | 'lat' | 'lng'>, f: Filters): boolean {
  if (!f.rejected && p.status === 'Rejected') return false
  if (f.starred && !p.favourite) return false
  if (+f.maxRent > 0 && p.rent > +f.maxRent) return false
  if (f.minRooms > 0 && (p.bedrooms || 0) < f.minRooms) return false
  // a listing without a location cannot be "in this area"
  if (f.area && (p.lat == null || p.lng == null || !inBounds(f.area, p.lat, p.lng))) return false
  return true
}

/** Price steps for the chip: round numbers around what the listings actually cost, plus whatever was typed. */
export function rentSteps(rents: readonly number[], current: string): number[] {
  const set = new Set<number>()
  const max = Math.max(0, ...rents)
  for (let r = 1000; r <= Math.max(3000, Math.ceil(max / 500) * 500); r += 500) set.add(r)
  if (+current > 0) set.add(+current)
  return [...set].sort((a, b) => a - b)
}

export const rentLabel = (maxRent: string) => (+maxRent > 0 ? `Up to ${rm0(+maxRent)}` : 'Any price')
export const roomsLabel = (n: number) => (n > 0 ? `${n}+ room${n > 1 ? 's' : ''}` : 'Any rooms')
export const activeCount = (f: Filters) => [+f.maxRent > 0, f.minRooms > 0, f.starred, f.rejected, !!f.area].filter(Boolean).length
