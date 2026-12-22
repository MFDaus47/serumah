import type { Property } from '../types'
import type { PreviewFields } from './api'
import { cleanLink, linksOf, withLinks } from './links'

/** Quick check in the browser so the button only offers to read links the server will accept (the server checks again). */
export function isListingLink(v: string) {
  try {
    const u = new URL(v.trim())
    return u.protocol === 'https:' && /^(www\.)?propertyguru\.com\.my$/i.test(u.hostname) && /^\/(?:property-listing|bm\/senarai-hartanah)\/[^/]+/.test(u.pathname)
  } catch { return false }
}

const LABEL: Record<string, string> = {
  name: 'name', rent: 'rent', bedrooms: 'bedrooms', bathrooms: 'bathrooms', address: 'address', lat: 'location', type: 'type',
  furnishing: 'furnishing', facilities: 'facilities', arrangement: 'whole unit or room', minTenancy: 'minimum stay', available: 'available date',
  depositSecurity: 'deposits', depositAdvance: 'deposits', depositUtility: 'deposits', depositsExact: 'deposits', utilitiesIncluded: 'what is included', internetIncluded: 'what is included',
}

/**
 * Put what the listing page or the pasted text said into the form, without ever overwriting something the person typed.
 * A field counts as "untouched" if it is empty, or (for a brand-new listing) still has the blank form's default:
 * a new form starts at 3 bedrooms, so a 1-bedroom listing should replace that, but an edited listing's 3 should stay.
 * Returns the new property and the human names of the fields that were filled, for the status message.
 */
export function mergePreview(cur: Property, f: PreviewFields, defaults: Property | null): { next: Property; filled: string[] } {
  const next: Property = { ...cur }, filled: string[] = []
  const untouched = <K extends keyof Property>(k: K) => {
    const v = cur[k]
    return v === undefined || v === '' || v === 0 || v === false || (Array.isArray(v) && v.length === 0) || (defaults !== null && v === defaults[k])
  }
  const put = <K extends keyof Property>(k: K, v: Property[K] | undefined, label = LABEL[k as string]) => {
    if (v === undefined || v === cur[k] || !untouched(k)) return
    next[k] = v; if (label && !filled.includes(label)) filled.push(label)
  }
  put('name', f.name); put('rent', f.rent); put('bedrooms', f.bedrooms); put('bathrooms', f.bathrooms); put('address', f.address)
  put('type', f.type); put('furnishing', f.furnishing); put('facilities', f.facilities)
  for (const k of ['arrangement', 'depositSecurity', 'depositAdvance', 'depositUtility', 'depositsExact', 'minTenancy', 'available', 'utilitiesIncluded', 'internetIncluded'] as const) put(k, f[k])
  // Coordinates come as a pair and are marked 'auto', so the card says "Location auto-found. Check it on the map."
  if (f.lat != null && f.lng != null && cur.lat == null && cur.lng == null) { next.lat = f.lat; next.lng = f.lng; next.geo = 'auto'; filled.push(LABEL.lat) }
  const fresh = [...(f.photos ?? []), ...(f.photo ? [f.photo] : [])].filter((x) => !cur.photos.includes(x))
  if (fresh.length) { next.photos = [...cur.photos, ...fresh]; filled.push(fresh.length === 1 ? 'photo' : `${fresh.length} photos`) }
  if (f.platform && !cur.platform) next.platform = f.platform
  // Links add up: the same place is often on several sites. Cleaned first, so one page is not listed twice.
  const had = linksOf(cur).map(cleanLink), links = [...new Set([...had, ...(f.url ? [f.url] : []), ...(f.links ?? [])])]
  if (links.length > had.length) filled.push('link')
  return { next: links.join() === linksOf(cur).join() ? next : withLinks(next, links), filled }
}

/** "name, rent and 3 more" style list for a short status line. */
export function listWords(xs: string[]) {
  if (xs.length <= 1) return xs.join('')
  return xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]
}
