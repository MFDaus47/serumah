import type { Property } from '../types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2027-02-01" as "1 Feb 2027", read by hand so the time zone can never move the day. Anything else is shown as typed. */
export const day = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : s
}

/** What a person weighs up first, in reading order. Whatever is not filled in is left out. */
export function facts(p: Property): string[] {
  const available = p.available.trim(), type = p.type.trim()
  return [
    p.arrangement === 'room' ? 'Private room' : p.bedrooms > 0 && `${p.bedrooms} bed`,
    p.bathrooms > 0 && `${p.bathrooms} bath`,
    p.furnishing.replace('Fully furnished', 'Furnished').replace('Partially', 'Partly'),
    type,
    available && `From ${day(available)}`,
    p.minTenancy > 0 && `Min ${p.minTenancy} month${p.minTenancy === 1 ? '' : 's'}`,
    p.utilitiesIncluded && 'Utilities included',
    p.internetIncluded && 'Internet included',
  ].filter((x): x is string => !!x)
}

/** A plain Google Maps link that opens Street View at a point. It needs no key and nothing is stored. */
export const streetViewUrl = (lat: number, lng: number) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`
