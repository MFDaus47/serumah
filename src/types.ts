export type TenantStatus = 'Confirmed' | 'Likely' | 'Conditional' | 'Unlikely' | 'Not Participating'
export const TENANT_STATUSES: TenantStatus[] = ['Confirmed', 'Likely', 'Conditional', 'Unlikely', 'Not Participating']
/** How somebody gets to work: driving, or by train and bus. */
export type Way = 'car' | 'train'
export interface Tenant {
  id: string; name: string; status: TenantStatus; workplaceId: string; notes: string
  way?: Way // undefined = car
  maxMin?: number // the longest trip they accept; undefined = the usual limit for how they travel (lib/trips.ts)
  maxKm?: number // the farthest they accept to drive each way, however quick; undefined = the usual limit
}

export interface Workplace {
  id: string; name: string; company: string; address: string
  lat?: number; lng?: number; geo?: 'auto' | 'manual'; description: string; active: boolean; color: string
  hours: string // free text from before there were two times; still read when they are not set (lib/hours.ts)
  arrive?: string; leave?: string // "HH:MM"
}

export type PropStatus = 'Considering' | 'Shortlisted' | 'Contacted' | 'Viewed' | 'Rejected' | 'Selected'
export const PROP_STATUSES: PropStatus[] = ['Considering', 'Shortlisted', 'Contacted', 'Viewed', 'Rejected', 'Selected']
export type Furnishing = 'Fully furnished' | 'Partially furnished' | 'Unfurnished'

export interface Property {
  id: string; name: string; address: string; area: string; areaAuto?: boolean; areaSig?: string; lat?: number; lng?: number; geo?: 'auto' | 'manual'
  url: string; links?: string[] // the first link, then any others
  platform: string; rent: number; type: string; arrangement: 'whole' | 'room'
  bedrooms: number; bathrooms: number; furnishing: Furnishing; facilities: string[]
  utilitiesIncluded: boolean; internetIncluded: boolean
  utilities?: number; internet?: number // monthly overrides; undefined = use settings estimate
  depositSecurity: number; depositAdvance: number; depositUtility: number; otherCharges: number // 0 = not given, so it is estimated from the rent (see depositsOf)
  depositsExact?: boolean // blank deposits really are RM0
  minTenancy: number; available: string; photos: string[]; notes: string
  street?: string; streetCredit?: string; streetSig?: string // a street photo picked by itself, its credit, and the pin it was looked up for
  status: PropStatus; favourite: boolean; contacted: boolean; viewed: boolean
  demo: boolean; updatedAt: string
}

export type Mode = 'walking' | 'driving'
export interface Commute { minutes: number; walkM?: number; distKm?: number; sig?: string; source: 'routing' | 'manual'; updatedAt: string }
// key: `${propertyId}|${workplaceId}|${mode}`
export type Commutes = Record<string, Commute>

export type StationKind = 'LRT' | 'MRT' | 'KTM' | 'Monorail' | 'ERL' | 'Other'
export interface Station { id: string; name: string; kind: StationKind; kinds?: StationKind[]; lat: number; lng: number; lines?: string[] }

export interface Settings {
  allowance: number; start: string; end: string; utilities: number; internet: number
  changeMin: number // minutes to walk between platforms when changing trains; the timetable data does not include it
  headcount: number | null // null = size of the participating group
  pool: TenantStatus[] // statuses counted as participating
  roomB: { rent: number; utilities: number; internet: number; deposit: number; advance: number }
}
export interface Scenario { id: string; name: string; headcount: number }
export interface WalkInfo { m: number; min: number; sig?: string }

/** What gets saved (to the server's CSV files, or this browser). Stations are bundled with the app, not saved. */
export interface Saved {
  tenants: Tenant[]; workplaces: Workplace[]; properties: Property[]; commutes: Commutes
  scenarios: Scenario[]; settings: Settings
  walk: Record<string, WalkInfo> // `${propId}|${stationId}`
}
export interface AppState extends Saved { stations: Station[] }
