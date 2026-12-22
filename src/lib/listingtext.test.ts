import { describe, expect, it } from 'vitest'
import { readListing } from './listingtext'

// Made up, but written the way agents write. Nothing here is a real listing or person.
const WHATSAPP = `Hi, still available 😊
*Residensi Contoh, Bandar Contoh*
🏠 Condo for rent
3R2B, 950 sqft, fully furnished
Rental: RM1,800 nego
Deposit 2+1+0.5
Include wifi
Facilities: swimming pool, gym, 24 hr security
Min 1 year contract
Available from 1 Feb 2027
Address: Jalan Contoh 1, Bandar Contoh, 47100 Puchong, Selangor
https://www.mudah.my/residensi-contoh-116000000.htm?utm_source=wa
https://maps.google.com/?q=3.0501,101.6402
Ali 012-3456789`

// The text of a copied page: menus first, numbers on their own lines, other listings at the end.
const PAGE = `Skip to main content
Buy
Rent
Log in
Menara Contoh
12, Jalan Contoh, Bangsar South, 59200, Kuala Lumpur
RM 2,500 /mo
Negotiable
3
Beds
2
Baths
1,012 sqft
RM 2.47 psf
Property details
Serviced Residence
Partially Furnished
Minimum tenancy: 12 months
Security Deposit
RM 5,000
Common facilities
Barbeque area
Covered car park
Gymnasium room
Swimming pool
${'Some more text about the place\n'.repeat(30)}
Other listings nearby
Another Place
RM 9,900 /mo
5
Beds`
const img = (src: string, more = '') => `<img ${more} src="${src}">`
const cdn = (id: string, n: number, v = 'V550') => `https://cdn.test/listing/${id}/UPHO.${n}.${v}.jpg`
const HTML = `<a href="/"><img src="https://cdn.test/assets/logo.png"></a><h1 class="t">Menara Contoh &amp; Suites</h1>
${img(cdn('500', 1))}${img(cdn('500', 1, 'V120'))}<picture><source srcset="${cdn('500', 2)} 1x"><img src="${cdn('500', 2)}"></picture>${img(cdn('500', 3), 'width="600"')}
${img('https://cdn.test/agent/77/APHO.77.jpg')}${img(cdn('500', 4), 'width="24" height="24"')}${img('data:image/png;base64,AAAA')}${img('http://cdn.test/listing/500/plain.jpg')}
${img(cdn('901', 9))}${img(cdn('902', 10))}`

describe('readListing: an agent’s message', () => {
  const f = readListing(WHATSAPP)
  it('reads the name, rent, rooms and the rest', () => {
    expect(f).toMatchObject({ name: 'Residensi Contoh, Bandar Contoh', rent: 1800, bedrooms: 3, bathrooms: 2, type: 'Condominium', furnishing: 'Fully furnished', minTenancy: 12, available: '2027-02-01', internetIncluded: true,
      address: 'Jalan Contoh 1, Bandar Contoh, 47100 Puchong, Selangor', facilities: ['Swimming pool', 'Gym', 'Security'] })
    expect(f.utilitiesIncluded).toBeUndefined()
  })
  it('turns "2+1+0.5" into ringgit from the rent', () => expect(f).toMatchObject({ depositSecurity: 3600, depositAdvance: 1800, depositUtility: 900 }))
  it('keeps the listing link without tracking, and uses a Google Maps link as the location, not as a listing', () => {
    expect(f.links).toEqual(['https://www.mudah.my/residensi-contoh-116000000.htm']); expect(f).toMatchObject({ lat: 3.0501, lng: 101.6402 })
  })
  it('never keeps the agent’s name or number', () => expect(JSON.stringify(f)).not.toMatch(/Ali|3456789/))
})

describe('readListing: a copied page', () => {
  const f = readListing(PAGE, HTML)
  it('reads numbers that sit on their own lines, and the first price, not a neighbour’s', () => {
    expect(f).toMatchObject({ name: 'Menara Contoh & Suites', rent: 2500, bedrooms: 3, bathrooms: 2, type: 'Serviced Residence', furnishing: 'Partially furnished', minTenancy: 12, depositSecurity: 5000,
      address: '12, Jalan Contoh, Bangsar South, 59200, Kuala Lumpur', facilities: ['BBQ', 'Parking', 'Gym', 'Swimming pool'] })
    expect(f.depositAdvance).toBeUndefined() // not on the page, so it stays an estimate
  })
  it('takes the listing’s own photos once each: no logo, agent, tiny icon, plain http or other listings', () => {
    expect(f.photos).toEqual([cdn('500', 1), cdn('500', 2), cdn('500', 3)])
  })
  it('reads labels that come before their numbers too', () => {
    expect(readListing('Property Type\nApartment\nBedrooms\n3\nBathrooms\n2\nMonthly Rent\nRM 1,650\nRental Deposit\nRM 3,300\nUtility Deposit\nRM 500')).toMatchObject({ bedrooms: 3, bathrooms: 2, rent: 1650, depositSecurity: 3300, depositUtility: 500, type: 'Apartment' })
  })
})

describe('readListing: other ways people write', () => {
  const r = (t: string) => readListing(t)
  it('reads rent in its common spellings', () => {
    expect(['RM1.8k/month', 'Sewa RM 1800 sebulan', 'rent 1800 only', 'RM1800 per month', 'Asking RM1,800', 'RM1800 nego'].map((t) => r(t).rent)).toEqual(Array(6).fill(1800))
  })
  it('does not mistake a deposit, a year, a size, a postcode or a sale price for the rent', () => {
    expect(['Rental deposit RM5,400', 'For rent from Feb 2027', 'For rent 950 sqft', 'For rent, 47100 Puchong', 'For sale RM 550,000', '3 bedrooms'].map((t) => r(t).rent)).toEqual(Array(6).fill(undefined))
    expect(r('Rental deposit RM5,400\nRental RM2,700')).toMatchObject({ rent: 2700, depositSecurity: 5400 })
    expect(r('Rental Deposit\nRM 3,300').rent).toBeUndefined()
  })
  it('reads rooms in English, Malay and shorthand', () => {
    expect(r('3 bilik tidur 2 bilik air')).toMatchObject({ bedrooms: 3, bathrooms: 2 })
    expect(r('3+1 bedrooms, 2 bathrooms, deposit 2+1')).toMatchObject({ bedrooms: 3, bathrooms: 2 })
    expect(r('Bedrooms: 4, Bathrooms: 3')).toMatchObject({ bedrooms: 4, bathrooms: 3 })
  })
  it('reads a Malay message', () => {
    expect(r('Unit: Contoh Residency\nSewa: RM1500\n3 bilik 2 tandas\nDeposit 2 bulan, advance 1 bulan, utiliti 0.5 bulan\nLokasi: Setapak, Kuala Lumpur')).toMatchObject({ name: 'Contoh Residency', rent: 1500, bedrooms: 3, bathrooms: 2, depositSecurity: 3000, depositAdvance: 1500, depositUtility: 750, address: 'Setapak, Kuala Lumpur' })
  })
  it('drops the time and sender WhatsApp puts before copied messages', () => {
    const f = r('[22/12, 14:03] Ejen Contoh: Vista Lavender\n[22/12, 14:04] Ejen Contoh: rental 1900 fully furnished')
    expect(f).toMatchObject({ name: 'Vista Lavender', rent: 1900 }); expect(JSON.stringify(f)).not.toContain('Ejen')
    expect(r('22/12/2026, 14:03 - Ejen Contoh: Vista Lavender\nRM1900').name).toBe('Vista Lavender')
  })
  it('never takes a line about money or terms as the name, but reads one that starts with it', () => {
    expect(r('Deposit 2 months, rent RM1000\nMin 1 year').name).toBeUndefined()
    expect(r('Contoh Heights, Wangsa Maju. RM1.6k. 3BR 2 bath. Min 6 months.')).toMatchObject({ name: 'Contoh Heights, Wangsa Maju', rent: 1600, minTenancy: 6 })
  })
  it('knows a private room from a whole unit', () => {
    expect(r('Master room for rent RM800').arrangement).toBe('room'); expect(r('Bilik untuk disewa RM500').arrangement).toBe('room')
    expect(r('Condo for rent, big master room').arrangement).toBeUndefined()
  })
  it('reads deposits given in months or in ringgit, and "zero deposit"', () => {
    expect(r('Rent RM1000. 2 months security deposit, 1 month advance and half month utility deposit')).toMatchObject({ depositSecurity: 2000, depositAdvance: 1000, depositUtility: 500 })
    expect(r('Rent RM1000\nSecurity deposit: 1.5 months\nUtility deposit: RM300')).toMatchObject({ depositSecurity: 1500, depositUtility: 300 })
    expect(r('Rent RM1000, booking deposit RM200, access card deposit RM100').depositSecurity).toBeUndefined()
    expect(r('RM1000/month zero deposit')).toMatchObject({ depositsExact: true })
  })
  it('knows included from not included', () => {
    expect(r('Rent RM900 including utilities and wifi')).toMatchObject({ utilitiesIncluded: true, internetIncluded: true })
    const no = r('Rent RM900 excluding utilities. Wifi not included'); expect(no.utilitiesIncluded).toBeUndefined(); expect(no.internetIncluded).toBeUndefined()
  })
  it('reads dates day first, and leaves "available now" blank', () => {
    expect(['Available 15/01/2027', 'available on 3 Mac 2027', 'Available from 2027-02-10', 'Available now'].map((t) => r(t).available)).toEqual(['2027-01-15', '2027-03-03', '2027-02-10', undefined])
  })
  it('takes a link or a picture link pasted on its own', () => {
    expect(r('https://www.ibilik.my/rooms/1')).toEqual({ links: ['https://www.ibilik.my/rooms/1'] })
    expect(r('https://cdn.test/a/room.jpg?x=1')).toEqual({ photos: ['https://cdn.test/a/room.jpg?x=1'] })
  })
  it('finds nothing in text about something else, and copes with a huge or odd paste', () => {
    expect(r('hello')).toEqual({}); expect(r('')).toEqual({})
    const t0 = Date.now(); readListing('RM '.repeat(200_000), '<img '.repeat(200_000)); expect(Date.now() - t0).toBeLessThan(3000)
  })
})
