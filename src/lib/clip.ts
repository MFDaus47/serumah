import { safeUrl } from './calc'
import type { PreviewFields } from './api'
import { isListingLink } from './preview'

/**
 * One-tap saving. On a computer, a bookmark made by this app reads the listing page that is open and hands it over in the address
 * (after the #, so it never reaches any server). On an Android phone with Serumah installed, the Share menu hands over a link and some text.
 */
export interface Clip { url: string; title: string; text: string; images: string[]; auto: boolean; place?: Place }
/** Where the listing is, as its page's structured data (JSON-LD) says: about the listing itself, the same for every visitor. */
export interface Place { address: string; lat?: number; lng?: number }
const MAX_TEXT = 12_000, MAX_IMAGES = 12

/** What was handed over when the app was opened, or null. `auto`: it came from the bookmark made in this browser, so it may save by itself. */
export function takeClip({ hash, search }: { hash: string; search: string }, key: string): Clip | null {
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max).trim() : '')
  if (hash.startsWith('#save=')) {
    try {
      const c = JSON.parse(decodeURIComponent(hash.slice(6))) as Record<string, unknown>
      const images = (Array.isArray(c.i) ? c.i : []).filter((x): x is string => typeof x === 'string' && x.startsWith('https://')).slice(0, MAX_IMAGES)
      const clip: Clip = { url: safeUrl(str(c.u, 2000)) ?? '', title: str(c.h, 200), text: str(c.t, MAX_TEXT), images, auto: !!key && c.k === key }
      const p = (c.p && typeof c.p === 'object' ? c.p : {}) as Record<string, unknown>, lat = Number(p.y), lng = Number(p.x)
      const pin = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)
      const address = str(p.a, 300)
      if (address || pin) clip.place = { address, ...(pin && { lat, lng }) }
      return clip.url || clip.text ? clip : null
    } catch { return null }
  }
  const q = new URLSearchParams(search), text = str(q.get('text'), MAX_TEXT), url = safeUrl(str(q.get('url'), 2000)) ?? ''
  return text || url ? { url, title: str(q.get('title'), 200), text, images: [], auto: false } : null
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** The heading and photos in the form the paste reader understands. */
export const clipHtml = (c: Clip) => `${c.title ? `<h1>${esc(c.title)}</h1>` : ''}${c.images.map((i) => `<img src="${esc(i)}">`).join('')}`

/**
 * The text of a page is not only about the listing: PropertyGuru shows a signed-in person their own saved places (usually work),
 * address and all. So where the page's own data gives the place, that wins; and on PropertyGuru an address is never guessed from
 * the text (without one, the pin is found from the building's name).
 */
export function withPlace(found: PreviewFields, { url, place }: Clip): PreviewFields {
  if (!place && !isListingLink(url)) return found
  const f = { ...found }
  delete f.address; delete f.lat; delete f.lng
  if (place?.address) f.address = place.address
  if (place?.lat != null) { f.lat = place.lat; f.lng = place.lng }
  return f
}

const KEY = 'serumah-clip'
export const clipKey = () => localStorage.getItem(KEY) ?? ''
const makeKey = () => { const k = clipKey() || crypto.randomUUID(); localStorage.setItem(KEY, k); return k }

/** The bookmark's address: a small script that runs on the listing page when it is pressed. */
export function clipperCode(origin: string, key = makeKey()) {
  const js = `(()=>{const h=((document.querySelector('h1')||{}).innerText||document.title).trim().slice(0,200),b=document.body.innerText,p=Math.max(0,h?b.indexOf(h):0),i=[...document.images].filter(x=>x.naturalWidth>=300&&x.naturalHeight>=200).map(x=>x.currentSrc||x.src).filter(x=>/^https:/.test(x)),n=[...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(s=>{try{return[].concat(JSON.parse(s.textContent)).flatMap(x=>x['@graph']||x)}catch(e){return[]}}),id=u=>(String(u||'').split(/[?#]/)[0].match(/(\\d{6,})\\/?$/)||[])[1],me=id(location.pathname),w=n.find(x=>x&&(x.geo||x.address)&&/^(Apartment|House|SingleFamilyResidence|Accommodation|Residence|Room|Suite|ApartmentComplex)\\b/.test(x['@type'])&&!(me&&id(x['@id'])&&id(x['@id'])!==me)),a=w&&w.address,g=(w&&w.geo)||{},l=w&&{a:typeof a==='string'?a:a&&(a.streetAddress||[a.addressLocality,a.addressRegion].filter(Boolean).join(', ')),y:g.latitude,x:g.longitude};if(!open(${JSON.stringify(`${origin}/#save=`)}+encodeURIComponent(JSON.stringify({u:location.href,h,t:b.slice(p,p+${MAX_TEXT}),i:[...new Set(i)].slice(0,${MAX_IMAGES}),p:l,k:${JSON.stringify(key)}}))))alert('Allow pop-ups for this site, then press Save to Serumah again.')})()`
  return 'javascript:' + encodeURIComponent(js)
}
