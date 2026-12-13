import { liveWorkplaces } from './calc'
import type { AppState, Property, PropStatus } from '../types'

/** The steps a listing goes through, in order. Rejected sits outside the track. */
export const TRACK: PropStatus[] = ['Considering', 'Contacted', 'Viewed', 'Shortlisted', 'Selected']

/** What each status is called on screen. */
export const STAGE: Record<PropStatus, string> = { Considering: 'Considering', Contacted: 'Contacted', Viewed: 'Viewed', Shortlisted: 'Shortlisted', Selected: 'Chosen', Rejected: 'Rejected' }

/** The change for moving a listing to a status. The older contacted and viewed ticks follow the track; rejecting keeps them. */
export function stage(s: PropStatus): Partial<Property> {
  const i = TRACK.indexOf(s)
  return i < 0 ? { status: s } : { status: s, contacted: i >= 1, viewed: i >= 2 }
}

/** Rejected places drop to the end of a list; everything else keeps its order (the sort is stable). */
export const rejectedLast = <T,>(xs: T[], isRejected: (x: T) => boolean): T[] => [...xs].sort((a, b) => +isRejected(a) - +isRejected(b))

/** The getting-started checklist shown on the Map until every step is done. */
export const startSteps = (st: Pick<AppState, 'workplaces' | 'tenants' | 'properties' | 'settings'>) => [
  { label: 'Add where each of you works', page: 'Workplaces', done: liveWorkplaces(st.workplaces, st.tenants, st.settings).some((w) => w.lat != null) },
  { label: 'Name your housemates and who is coming', page: 'Housemates', done: st.tenants.length > 0 && !st.tenants.some((t) => /^(Housemate \d+|New housemate)$/.test(t.name)) },
  { label: 'Save your first real listing', page: 'Listings', done: st.properties.some((p) => !p.demo) },
]

/** The quick picks in Compare: every starred place, every shortlisted or chosen one, or every open one. Never rejected ones. */
export const compareSet = (ps: Property[], kind: 'starred' | 'shortlisted' | 'all'): string[] =>
  ps.filter((p) => p.status !== 'Rejected' && (kind === 'all' || (kind === 'starred' ? p.favourite : p.status === 'Shortlisted' || p.status === 'Selected'))).map((p) => p.id)

/** Where Compare starts and which place Costs opens on: starred or shortlisted ones first, then the rest in order. Never rejected ones; at most four. */
export function comparePicks(ps: Property[]): string[] {
  const open = ps.filter((p) => p.status !== 'Rejected'), top = (p: Property) => p.favourite || p.status === 'Shortlisted' || p.status === 'Selected'
  return [...open.filter(top), ...open.filter((p) => !top(p))].slice(0, 4).map((p) => p.id)
}
