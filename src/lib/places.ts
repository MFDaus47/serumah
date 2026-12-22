import { searchOsm } from './geo'
import { api } from './api'

/** One match for a typed place. `from` says who found it, so the page can say so. */
export interface Place { lat: number; lng: number; label: string; from: 'osm' | 'tomtom' }

// Words people put after a building's name that OpenStreetMap's own name for it rarely has: "Mont Kiara Aman condominium"
// finds nothing, "Mont Kiara Aman" does. Only used on a retry. Words that belong to names (Residences, Suites) stay.
const FILLER = /\b(condominiums?|condos?|kondominium|serviced apartments?|service apartments?|apartments?|apartmen)\b/gi
export const stripFiller = (s: string) => s.replace(FILLER, ' ').replace(/\s*,\s*(?:,\s*)*/g, ', ').replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '')

/** What to ask, in order: as typed, then without filler words, then just the part before the first comma. */
export function searchVariants(q: string): string[] {
  const typed = q.replace(/\s+/g, ' ').trim()
  return [...new Set([typed, stripFiller(typed), stripFiller(typed.split(',')[0])])].filter((x) => x.length > 1)
}

// The map only covers the Klang Valley (KL, PJ, Shah Alam, Klang, Putrajaya), so a match elsewhere could not be shown on it.
const inValley = (p: Place) => p.lat >= 2.6 && p.lat <= 3.7 && p.lng >= 101.2 && p.lng <= 102.0
const same = (a: Place, b: Place) => a.lat.toFixed(4) === b.lat.toFixed(4) && a.lng.toFixed(4) === b.lng.toFixed(4)
const clean = (ps: Place[]) => ps.filter(inValley).filter((p, i, all) => all.findIndex((q) => same(p, q)) === i).slice(0, 5)

/** The name and its district, without the postcode and country that OpenStreetMap adds. */
export const shortLabel = (label: string) => label.split(', ').slice(0, 2).join(', ')

export interface Sources { osm: (q: string) => Promise<Place[]>; backup: (q: string) => Promise<Place[]> }

/** Up to five matches. OpenStreetMap first, retried without filler words; the backup (TomTom) only when it found nothing,
 *  or was out of reach. The backup is optional, so its failure is "no matches", not an error. */
export async function findPlaces(q: string, { osm, backup }: Sources): Promise<Place[]> {
  const tries = searchVariants(q)
  if (!tries.length) return []
  let down: unknown
  for (const t of tries) {
    try { const hit = clean(await osm(t)); if (hit.length) return hit } catch (e) { down = e; break }
  }
  try { const hit = clean(await backup(tries[0])); if (hit.length || !down) return hit } catch { /* off, refused or busy: carry on without it */ }
  if (down) throw down
  return []
}

export const searchPlaces = (q: string) => findPlaces(q, { osm: searchOsm, backup: api.search })

const uniq = (l: string[]) => [...new Set(l)].filter((x) => x.length > 3)
const STREET = /\b(jalan|jln|lorong|persiaran|lebuh|lebuhraya|lingkungan|changkat|no)\b/i
/** A listing's name down to what a map calls the building: "Sri Putramas II, Jalan Kuching" is "Sri Putramas". */
const building = (name: string) => stripFiller(name.split(',')[0]).replace(/\s+(\d+|[IVX]+)$/, '')

/** Candidate address searches for a home or workplace, most specific first. OpenStreetMap sometimes lacks full addresses but
 *  knows the building. An address without a street is never asked for alone: it would pin the middle of the area. */
export function queries(name: string, address: string) {
  const parts = address.split(',').map((x) => x.trim()).filter((x) => x && !/^malaysia$/i.test(x)), full = /malaysia\s*$/i.test(address) ? [...parts, 'Malaysia'] : parts
  const drops = [0, 1, 2].map((k) => full.slice(k).join(', ')).filter((_, k) => full.length - k >= 4)
  const words = parts.map((x) => x.replace(/\b\d{5}\b/, '').trim()).filter(Boolean) // without postcodes
  const town = words.slice(/^(selangor|wilayah persekutuan.*)$/i.test(words.at(-1) ?? '') ? -2 : -1).join(', ')
  const names = uniq([name, stripFiller(name), stripFiller(name.split(',')[0])])
  return uniq([...drops, ...drops.map((d) => d.replace(/\bSection\b/gi, 'Seksyen')),
    ...(parts.length > 2 && words.length === parts.length ? names.slice(0, 2).map((n) => `${n}, ${parts.slice(-2).join(', ')}`) : []),
    ...names.map((n) => (town ? `${n}, ${town}` : n)), ...(!drops.length && STREET.test(address) ? [address.trim()] : [])])
}

/** Where a home or workplace is. The backup (TomTom) guesses freely, so its match counts only when it names the building. */
export async function findHome(name: string, address: string, { osm, backup }: Sources = { osm: searchOsm, backup: api.search }): Promise<Place | null> {
  let down: unknown
  const tries = queries(name, address)
  for (const q of tries) {
    try { const hit = clean(await osm(q)); if (hit.length) return hit[0] } catch (e) { down = e; break }
  }
  const b = building(name).toLowerCase()
  if (b.length > 3) {
    try { const hit = clean(await backup(tries.find((q) => q.toLowerCase().startsWith(b)) ?? name)).find((p) => p.label.toLowerCase().includes(b)); if (hit) return hit } catch { /* off, refused or busy: carry on without it */ }
  }
  if (down) throw down
  return null
}
