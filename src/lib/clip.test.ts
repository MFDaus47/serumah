import { describe, expect, it } from 'vitest'
import { clipHtml, clipperCode, takeClip, withPlace } from './clip'
import { readListing } from './listingtext'

const hash = (o: object) => '#save=' + encodeURIComponent(JSON.stringify(o))
describe('takeClip (a listing handed over by the bookmark or the phone’s share menu)', () => {
  it('reads what the bookmark sends, and trusts it to save by itself only with this browser’s own key', () => {
    const c = { u: 'https://www.mudah.my/x-1.htm', h: 'Vista Condo', t: 'RM 1,500 per month', i: ['https://img.mudah.my/a.jpg'], k: 'abc' }
    expect(takeClip({ hash: hash(c), search: '' }, 'abc')).toMatchObject({ url: 'https://www.mudah.my/x-1.htm', title: 'Vista Condo', text: 'RM 1,500 per month', images: ['https://img.mudah.my/a.jpg'], auto: true })
    expect(takeClip({ hash: hash(c), search: '' }, 'other')!.auto).toBe(false); expect(takeClip({ hash: hash({ ...c, k: '' }), search: '' }, '')!.auto).toBe(false)
  })
  it('reads an Android share, where the link is often inside the text, and never saves that by itself', () => {
    expect(takeClip({ hash: '', search: '?title=Vista&text=Check+this+out+https%3A%2F%2Fwww.propertyguru.com.my%2Fproperty-listing%2Fvista-1' }, 'abc'))
      .toMatchObject({ url: '', title: 'Vista', text: 'Check this out https://www.propertyguru.com.my/property-listing/vista-1', auto: false })
  })
  it('ignores a normal start, junk, and things that are not web links or text', () => {
    expect(takeClip({ hash: '#Map', search: '' }, 'k')).toBeNull(); expect(takeClip({ hash: '#save=%7Bbad', search: '' }, 'k')).toBeNull(); expect(takeClip({ hash: '#save=%', search: '' }, 'k')).toBeNull()
    expect(takeClip({ hash: hash({ u: 'javascript:alert(1)', t: 'RM 900', i: ['data:image/png;base64,xx', 'http://a.b/c.jpg', 5] }), search: '' }, 'k')).toMatchObject({ url: '', images: [] })
    expect(takeClip({ hash: hash({ t: 5 }), search: '' }, 'k')).toBeNull()
  })
})

describe('clipHtml (handed to the same reader as a copied page)', () => {
  it('gives the reader the heading and the photos, with nothing the page could sneak in', () => {
    const html = clipHtml({ url: '', title: 'Vista <b>&</b> Co', text: '', images: ['https://img.x.my/a.jpg?w=800&h=600'], auto: false })
    expect(html).toContain('<h1>Vista &lt;b&gt;&amp;&lt;/b&gt; Co</h1>')
    const f = readListing('Vista <b>&</b> Co\nRM 1,500 per month\n3 bedrooms', html)
    expect(f.rent).toBe(1500); expect(f.photos).toEqual(['https://img.x.my/a.jpg?w=800&h=600'])
  })
})

describe('clipperCode (the bookmark itself)', () => {
  it('is one line of working script that opens this app with the page’s details', () => {
    const code = clipperCode('https://home.test', 'k1'); expect(code.startsWith('javascript:')).toBe(true); expect(code).not.toMatch(/\n/)
    const opened: string[] = [], el = (tag: string, text = '') => ({ tagName: tag, innerText: text })
    const doc = { title: 'Tab title', querySelectorAll: () => [], body: el('BODY', 'menu\nVista Condo\nRM 1,500 per month\n' + 'x'.repeat(50_000)), querySelector: (q: string) => (q === 'h1' ? el('H1', 'Vista Condo') : null),
      images: [{ currentSrc: 'https://img.x.my/big.jpg', naturalWidth: 900, naturalHeight: 600 }, { currentSrc: 'https://img.x.my/icon.png', naturalWidth: 32, naturalHeight: 32 }] }
    new Function('document', 'location', 'window', 'open', decodeURIComponent(code.slice('javascript:'.length)))(doc, { href: 'https://www.mudah.my/x-1.htm' }, {}, (u: string) => { opened.push(u); return {} })
    expect(opened[0].startsWith('https://home.test/#save=')).toBe(true)
    const c = takeClip({ hash: opened[0].slice('https://home.test/'.length), search: '' }, 'k1')!
    expect(c).toMatchObject({ url: 'https://www.mudah.my/x-1.htm', title: 'Vista Condo', images: ['https://img.x.my/big.jpg'], auto: true })
    expect(c.text.startsWith('Vista Condo\nRM 1,500')).toBe(true); expect(c.text.length).toBeLessThanOrEqual(12_000) // the menus above the heading are left out
  })
})

describe('the pin comes from the listing’s own data, not from whatever else the page shows you', () => {
  const PG = 'https://www.propertyguru.com.my/property-listing/vista-for-rent-by-a-500000001'
  // PropertyGuru shows a signed-in person their own saved places (usually work) above the listing's address.
  const BODY = 'Vista Condo\nRM 1,500 /mo\n20 min to Office\n1, Jalan Kerja, 50470 Kuala Lumpur\nAddress\nBangsar South, Kuala Lumpur\n' + 'more\n'.repeat(60)
  const own = { '@type': 'Apartment', '@id': PG + '#property', address: { streetAddress: 'Jalan Rumah 2, Bangsar South' }, geo: { latitude: 3.11, longitude: 101.66 } }
  const run = (nodes: object[], href = PG, body = BODY) => {
    const opened: string[] = []
    const scripts = [{ textContent: '{bad' }, { textContent: JSON.stringify({ '@graph': [{ '@type': 'Organization', address: 'HQ' }, ...nodes] }) }]
    const doc = { title: 'Tab', body: { innerText: body }, querySelector: () => ({ innerText: 'Vista Condo' }), querySelectorAll: () => scripts, images: [] }
    new Function('document', 'location', 'open', decodeURIComponent(clipperCode('https://home.test', 'k').slice('javascript:'.length)))(doc, { href, pathname: new URL(href).pathname }, (u: string) => { opened.push(u); return {} })
    const c = takeClip({ hash: opened[0].slice('https://home.test/'.length), search: '' }, 'k')!
    return withPlace(readListing(c.text, clipHtml(c)), c)
  }
  it('takes the address and pin from the page’s structured data', () => {
    expect(run([own])).toMatchObject({ address: 'Jalan Rumah 2, Bangsar South', lat: 3.11, lng: 101.66, rent: 1500 })
  })
  it('ignores data left over from the listing viewed before, and then guesses no PropertyGuru address at all', () => {
    const f = run([{ ...own, '@id': PG.replace('500000001', '500000999') + '#property' }])
    expect(f.address).toBeUndefined(); expect(f.lat).toBeUndefined(); expect(f.rent).toBe(1500)
  })
  it('guesses no address on a PropertyGuru page without structured data, so the pin is found by the building’s name', () => {
    expect(run([]).address).toBeUndefined()
  })
  it('still reads the address from the text on other sites', () => {
    expect(run([], 'https://www.mudah.my/x-1.htm').address).toBe('1, Jalan Kerja, 50470 Kuala Lumpur')
  })
  it('refuses coordinates that are not real ones', () => {
    for (const geo of [{ latitude: 'x', longitude: 101 }, { latitude: 0, longitude: 0 }, { latitude: 300, longitude: 101 }]) expect(run([{ ...own, geo }]).lat).toBeUndefined()
  })
})
