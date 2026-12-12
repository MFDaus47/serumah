import stations from '../data/stations.json'
import type { AppState, Station, Property, Settings, Tenant } from '../types'

export const defaultSettings: Settings = {
  allowance: 1200, changeMin: 5, start: '2027-02-01', end: '2027-07-16', utilities: 150, internet: 100,
  headcount: 5, pool: ['Confirmed', 'Likely', 'Conditional'],
  roomB: { rent: 700, utilities: 60, internet: 40, deposit: 700, advance: 350 },
}

const t = (id: string, name: string, status: Tenant['status'], workplaceId = '', notes = ''): Tenant => ({ id, name, status, workplaceId, notes })

const demo = (o: Partial<Property> & Pick<Property, 'id' | 'name' | 'area' | 'rent'>): Property => ({
  address: 'DEMO — placeholder', lat: undefined, lng: undefined, url: '', platform: 'DEMO', type: 'Condominium', arrangement: 'whole',
  bedrooms: 3, bathrooms: 2, furnishing: 'Fully furnished', facilities: ['Security', 'Pool', 'Gym'], utilitiesIncluded: false, internetIncluded: false,
  depositSecurity: o.rent * 2, depositAdvance: o.rent, depositUtility: 200, otherCharges: 0, minTenancy: 6, available: '2027-01-15',
  photos: [], notes: 'DEMO DATA — not a real listing. Delete me.', status: 'Considering', favourite: false, contacted: false, viewed: false,
  demo: true, updatedAt: new Date().toISOString(), ...o,
})

export const seed = (): AppState => ({
  tenants: [
    t('h1', 'Housemate 1', 'Not Participating', '', 'Not seeking accommodation this time.'),
    t('h2', 'Housemate 2', 'Likely', '', 'Core participant.'),
    t('h3', 'Housemate 3', 'Conditional', 'wp-isianpadu', 'Workplace in Shah Alam.'),
    t('h4', 'Housemate 4', 'Likely', '', 'Core participant.'),
    t('h5', 'Housemate 5', 'Unlikely', '', 'Lives with family nearby.'),
    t('h6', 'Housemate 6', 'Likely', '', 'Core participant.'),
    t('h7', 'Housemate 7', 'Unlikely', '', 'Has family in KL.'),
    t('h8', 'Housemate 8', 'Likely', 'wp-cimb', 'Core participant.'),
    t('h9', 'Housemate 9', 'Unlikely', '', 'Has family in KL.'),
    t('h10', 'Housemate 10', 'Conditional', 'wp-ctc', 'Potential participant; accommodation not assumed secured.'),
    t('h11', 'Housemate 11', 'Conditional', 'wp-ctc', 'Potential participant; accommodation not assumed secured.'),
  ],
  // Coordinates intentionally blank: use "Find on map" (Nominatim) or click the map to set them.
  workplaces: [
    { id: 'wp-cimb', name: 'Menara CIMB', company: 'CIMB', address: 'Menara CIMB, Jalan Stesen Sentral 2, Kuala Lumpur Sentral, 50470 Kuala Lumpur, Malaysia', description: '', hours: '', active: true, color: '#e11d48' },
    { id: 'wp-ctc', name: 'CTC Global', company: 'CTC Global', address: 'Tower A, Plaza 33, No. 1 Jalan Kemajuan, Section 13, 46200 Petaling Jaya, Selangor, Malaysia', description: '', hours: '', active: true, color: '#7c3aed' },
    { id: 'wp-isianpadu', name: 'Isianpadu', company: 'Isianpadu', address: 'Shah Alam, Selangor, Malaysia (exact office address to be confirmed)', description: 'Exact address must be confirmed before commute calculations.', hours: '', active: true, color: '#ea580c' },
  ],
  // Approximate neighbourhood-centre coordinates, DEMO only.
  properties: [
    demo({ id: 'demo-1', name: 'DEMO Brickfields Condo', area: 'Brickfields / KL Sentral', rent: 1500, lat: 3.1285, lng: 101.6865 }),
    demo({ id: 'demo-2', name: 'DEMO Bangsar South Apartment', area: 'Bangsar South', rent: 1900, lat: 3.1100, lng: 101.6650, utilitiesIncluded: true }),
    demo({ id: 'demo-3', name: 'DEMO Section 13 PJ Flat', area: 'Section 13, Petaling Jaya', rent: 1300, lat: 3.1000, lng: 101.6400, type: 'Apartment', furnishing: 'Partially furnished', facilities: ['Security'] }),
    demo({ id: 'demo-4', name: 'DEMO Private room (Bangsar)', area: 'Bangsar', rent: 750, lat: 3.1290, lng: 101.6710, arrangement: 'room', bedrooms: 1, bathrooms: 1, depositSecurity: 750, depositAdvance: 375 }),
  ],
  commutes: {}, scenarios: [4, 5, 6, 7].map((n) => ({ id: 'sc' + n, name: `${n} tenants`, headcount: n })),
  settings: defaultSettings, stations: stations as Station[], walk: {},
})
