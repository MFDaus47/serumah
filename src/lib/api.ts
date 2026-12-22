import type { Furnishing, Property, Saved } from '../types'
import type { Rush } from './rush'
import type { Hours } from './hours'
import type { Range } from './areas'
import type { Place } from './places'
import type { StreetPhoto } from './streetphotos'

const KEY = 'rentfriend-code'
export const getCode = () => localStorage.getItem(KEY) ?? ''
export const setCode = (c: string) => localStorage.setItem(KEY, c)
export class Locked extends Error {}
/** An invite link looks like /#join=CODE. Take the code out of the address bar so it is not left in view or in a screenshot. */
export function takeInvite(): string {
  const m = /^#join=(.*)$/.exec(location.hash)
  if (!m) return ''
  history.replaceState(null, '', location.pathname + location.search)
  try { return decodeURIComponent(m[1]).trim() } catch { return '' }
}
export const shareUrl = (token: string) => `${location.origin}/share/${token}`
export const inviteLink = () => getCode() ? `${location.origin}${location.pathname}#join=${encodeURIComponent(getCode())}` : ''
export class Conflict extends Error { rev = 0 }
export class NoServer extends Error {}
export class TrafficOff extends Error { code = '' } // 'off' = no key on the server, 'refused' = TomTom rejected it, 'busy' = TomTom did not answer

const send = (path: string, init: RequestInit = {}) =>
  fetch('/api' + path, { signal: AbortSignal.timeout(20000), ...init, headers: { 'x-access-code': getCode(), 'content-type': 'application/json' } })
async function call(path: string, init: RequestInit = {}) {
  const r = await send(path, init)
  if (r.status === 401 || r.status === 429) throw new Locked((await r.json().catch(() => ({}))).error ?? 'Locked')
  return r
}

/** What could be read from a listing page or a pasted text. Only the keys that were found are present. */
export interface PreviewFields extends Partial<Pick<Property, 'links' | 'photos' | 'arrangement' | 'depositSecurity' | 'depositAdvance' | 'depositUtility' | 'depositsExact' | 'minTenancy' | 'available' | 'utilitiesIncluded' | 'internetIncluded'>> {
  url?: string; platform?: string; name?: string; rent?: number; bedrooms?: number; bathrooms?: number
  address?: string; lat?: number; lng?: number; type?: string; furnishing?: Furnishing; facilities?: string[]; photo?: string
}
export type Preview =
  | { outcome: 'ok' | 'partial' | 'empty' | 'blocked'; fields: PreviewFields; note?: string }
  | { outcome: 'failed'; fields: PreviewFields; reason: string }
  | { outcome: 'refused' | 'busy'; message: string } // our own server said no: not a listing link, or too many tries
const body = async (r: Response) => { try { return await r.json() } catch { throw new NoServer() } } // a static host answers /api with HTML

export const api = {
  async health(): Promise<{ ok: boolean; locked: boolean }> { return body(await call('/health')) },
  async load(): Promise<{ rev: number; state: Saved | null }> { const r = await call('/state'); if (!r.ok) throw new Error('Could not load'); return body(r) },
  async rev(): Promise<number> { return (await body(await call('/rev'))).rev },
  async save(rev: number, state: Saved): Promise<number> {
    const r = await call('/state', { method: 'PUT', body: JSON.stringify({ rev, state }) })
    const j = await body(r)
    if (r.status === 409) throw Object.assign(new Conflict(j.error), { rev: j.rev })
    if (!r.ok) throw new Error(j.error ?? 'Save failed')
    return j.rev
  },
  /** Ask the server to read one listing page. A 429 here is the preview limit, not a wrong access code, so it does not lock the app. */
  async preview(url: string, signal?: AbortSignal): Promise<Preview> {
    const r = await send('/preview', { method: 'POST', body: JSON.stringify({ url }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) })
    if (r.status === 401) throw new Locked((await r.json().catch(() => ({}))).error ?? 'Locked')
    const j = await body(r)
    if (r.status === 400) return { outcome: 'refused', message: j.error }
    if (r.status === 429) return { outcome: 'busy', message: j.error }
    if (!r.ok) throw new Error(j.error ?? 'Preview failed')
    return j
  },
  async traffic(from: { lat: number; lng: number }, to: { lat: number; lng: number }, hours: Partial<Hours> = {}): Promise<Rush & { cached?: boolean }> {
    const r = await call('/traffic', { method: 'POST', body: JSON.stringify({ from, to, ...hours }) }), j = await body(r)
    if (j.off) throw Object.assign(new TrafficOff('Rush-hour times are not set up'), { code: 'off' })
    if (r.status === 503) throw Object.assign(new TrafficOff(j.error), { code: j.code as string })
    if (!r.ok) throw new Error(j.error ?? 'Could not get rush-hour times')
    return j
  },
  /** How far you can drive from a point in each of `minutes`, leaving work at `leave` (TomTom, through the server). */
  async reach(from: { lat: number; lng: number }, minutes: number[], leave?: string): Promise<Range[]> {
    const r = await call('/reach', { method: 'POST', body: JSON.stringify({ from, minutes, leave }) }), j = await body(r)
    if (j.off) throw Object.assign(new TrafficOff('Car times need a TomTom key on the server'), { code: 'off' })
    if (r.status === 503) throw Object.assign(new TrafficOff(j.error), { code: j.code as string })
    if (!r.ok) throw new Error(j.error ?? 'Could not get drive ranges')
    return j.ranges
  },
  /** Matches for a typed place from TomTom, through the server. Only asked when OpenStreetMap finds nothing. Nothing is kept. */
  async search(q: string): Promise<Place[]> {
    const r = await call('/search', { method: 'POST', body: JSON.stringify({ q }) }), j = await body(r)
    if (j.off) throw Object.assign(new TrafficOff('Place search needs a TomTom key on the server'), { code: 'off' })
    if (r.status === 503) throw Object.assign(new TrafficOff(j.error), { code: j.code as string })
    if (!r.ok) throw new Error(j.error ?? 'Could not search')
    return (j.results as { lat: number; lng: number; label: string }[]).map((x) => ({ ...x, from: 'tomtom' as const }))
  },
  /** Street photos looking at a spot (Mapillary, through the server). Nothing is kept on the server. `best`: only the one that shows the building best, or none. */
  async streetPhotos(lat: number, lng: number, best = false): Promise<StreetPhoto[]> {
    const r = await call('/streetphotos', { method: 'POST', body: JSON.stringify({ lat, lng, best }) }), j = await body(r)
    if (j.off) throw Object.assign(new TrafficOff('Street photos need a Mapillary token on the server'), { code: 'off' })
    if (r.status === 503) throw Object.assign(new TrafficOff(j.error), { code: j.code as string })
    if (!r.ok) throw new Error(j.error ?? 'Could not look for street photos')
    return j.results
  },
  /** One street photo as an image, to save with a listing. */
  async streetPhoto(id: string): Promise<Blob> {
    const r = await call('/streetphoto', { method: 'POST', body: JSON.stringify({ id }) })
    if (r.ok && /^image\//.test(r.headers.get('content-type') ?? '')) return r.blob()
    const j = await body(r)
    if (j.off) throw Object.assign(new TrafficOff('Street photos need a Mapillary token on the server'), { code: 'off' })
    if (r.status === 503) throw Object.assign(new TrafficOff(j.error), { code: j.code as string })
    throw new Error(j.error ?? 'Could not get that photo')
  },
  /** Share links: listing id -> secret address. The address opens a read-only page for anyone, no code needed. */
  async shares(): Promise<Record<string, string>> { const r = await call('/share'); if (!r.ok) throw new Error('Could not load share links'); return body(r) },
  async share(propertyId: string): Promise<string> {
    const r = await call('/share', { method: 'POST', body: JSON.stringify({ propertyId }) }), j = await body(r)
    if (!r.ok) throw new Error(j.error ?? 'Could not make a link')
    return j.token
  },
  async unshare(propertyId: string): Promise<void> { const r = await call('/share', { method: 'DELETE', body: JSON.stringify({ propertyId }) }); if (!r.ok) throw new Error('Could not stop sharing') },
  async csv(table: string): Promise<Blob> { const r = await call('/csv/' + table); if (!r.ok) throw new Error('Download failed'); return r.blob() },
}
