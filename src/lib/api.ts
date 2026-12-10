import type { Saved } from '../types'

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
export const inviteLink = () => getCode() ? `${location.origin}${location.pathname}#join=${encodeURIComponent(getCode())}` : ''
export class Conflict extends Error { rev = 0 }
export class NoServer extends Error {}

async function call(path: string, init: RequestInit = {}) {
  const r = await fetch('/api' + path, { ...init, headers: { 'x-access-code': getCode(), 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000) })
  if (r.status === 401 || r.status === 429) throw new Locked((await r.json().catch(() => ({}))).error ?? 'Locked')
  return r
}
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
  async csv(table: string): Promise<Blob> { const r = await call('/csv/' + table); if (!r.ok) throw new Error('Download failed'); return r.blob() },
}
