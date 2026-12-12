import type { Property } from '../types'
import type { PreviewFields } from './api'

/** Quick check in the browser so the button only offers to read links the server will accept (the server checks again). */
export function isListingLink(v: string) {
  try {
    const u = new URL(v.trim())
    return u.protocol === 'https:' && /^(www\.)?propertyguru\.com\.my$/i.test(u.hostname) && /^\/(?:property-listing|bm\/senarai-hartanah)\/[^/]+/.test(u.pathname)
  } catch { return false }
}

const LABEL: Record<string, string> = {
  name: 'name', rent: 'rent', bedrooms: 'bedrooms', bathrooms: 'bathrooms', address: 'address', lat: 'location', type: 'type',
  furnishing: 'furnishing', facilities: 'facilities', photo: 'photo',
}

/**
 * Put what the listing page said into the form, without ever overwriting something the person typed.
 * A field counts as "untouched" if it is empty, or (for a brand-new listing) still has the blank form's default:
 * a new form starts at 3 bedrooms, so a 1-bedroom listing should replace that, but an edited listing's 3 should stay.
 * Returns the new property and the human names of the fields that were filled, for the status message.
 */
export function mergePreview(cur: Property, f: PreviewFields, defaults: Property | null): { next: Property; filled: string[] } {
  const next: Property = { ...cur }, filled: string[] = []
  const untouched = <K extends keyof Property>(k: K) => {
    const v = cur[k]
    return v === undefined || v === '' || v === 0 || (Array.isArray(v) && v.length === 0) || (defaults !== null && v === defaults[k])
  }
  const put = <K extends keyof Property>(k: K, v: Property[K] | undefined, label = LABEL[k as string]) => {
    if (v === undefined || !untouched(k)) return
    next[k] = v; if (label) filled.push(label)
  }
  put('name', f.name); put('rent', f.rent); put('bedrooms', f.bedrooms); put('bathrooms', f.bathrooms); put('address', f.address)
  put('type', f.type); put('furnishing', f.furnishing); put('facilities', f.facilities)
  // Coordinates come as a pair and are marked 'auto', so the card says "Location auto-found. Check it on the map."
  if (f.lat != null && f.lng != null && cur.lat == null && cur.lng == null) { next.lat = f.lat; next.lng = f.lng; next.geo = 'auto'; filled.push(LABEL.lat) }
  if (f.photo && !cur.photos.includes(f.photo)) { next.photos = [...cur.photos, f.photo]; filled.push(LABEL.photo) }
  // The cleaned link (tracking tags removed) replaces the pasted one: it is the same page.
  if (f.url) next.url = f.url
  if (f.platform && !cur.platform) next.platform = f.platform
  return { next, filled }
}

/** "name, rent and 3 more" style list for a short status line. */
export function listWords(xs: string[]) {
  if (xs.length <= 1) return xs.join('')
  return xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]
}
