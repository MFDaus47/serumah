// Reads a listing out of whatever was pasted: a copied listing page, an agent's message, or a link. Everything stays in this browser.
// It only reports what the text says: anything not found is left out, never guessed. Agents' names and numbers are not looked for.
import type { Furnishing } from '../types'
import type { PreviewFields } from './api'
import { parseCoords } from './geo'
import { cleanLink } from './links'

const MAX_TEXT = 60_000, MAX_HTML = 5_000_000, MAX_PHOTOS = 12
const MESSAGE_LINES = 40 // longer than this is a copied page: its first lines are menus and its links lead elsewhere
const num = (s: string) => parseFloat(s.replace(/,/g, ''))

/** "½", "1/2" and "half a month" all become 0.5, so one number pattern reads them. */
const plain = (s: string) => s.replace(/\r/g, '').replace(/^\[?\d{1,2}[/.]\d{1,2}[^\n\]-]{0,25}(?:\]|\s-)\s*[^:\n]{1,40}:\s*/gm, '') // "[22/12, 14:03] Someone: " before a copied WhatsApp message
  .replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/(\d)\s*½/g, '$1.5').replace(/½|(?<![\d/])1\/2(?![\d/])/g, '0.5').replace(/\bhalf(?=\s+(?:a\s+)?(?:month|mth))/gi, '0.5')

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (s: string) => s.replace(/&(?:#(\d{1,6})|(\w{2,6}));/g, (m, n, w) => (n ? String.fromCodePoint(Math.min(+n, 0x10ffff)) : ENTITY[w] ?? m))

function readRent(t: string) {
  if (/\b(?:for sale|untuk dijual)\b/i.test(t) && !/\b(?:for rent|to let|di ?sewa|sewa)\b/i.test(t)) return undefined
  const rent = (n: string, k?: string) => { const v = num(n) * (k ? 1000 : 1); return v >= 100 && v <= 50_000 ? Math.round(v) : undefined }
  const before = (m: RegExpMatchArray) => t.slice(Math.max(0, m.index! - 25), m.index)
  const first = (re: RegExp, read: (m: RegExpMatchArray) => number | undefined) => { for (const m of t.matchAll(re)) { const v = read(m); if (v) return v } }
  return first(/(?:RM|MYR)\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?\s*(?:\/|per\s|a\s|se)\s*(?:mo|mth|bulan)/gi, (m) => rent(m[1], m[2]))
    ?? first(/\b(?:rent(?:al)?|sewa|price|harga|asking)\b(\D{0,25}?)(?:(?:RM|MYR)\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?|(\d{3,4})(?![\d,]|\s*(?:sq|sf|psf)))/gi, (m) =>
      /deposit|advance/i.test(before(m).split(/[\n,;]/).pop() + m[1]) || /^20[23]\d$/.test(m[4] ?? '') ? undefined : rent(m[2] ?? m[4], m[3]))
    ?? first(/(?:RM|MYR)\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/gi, (m) => (/deposit|advance|booking|card/i.test(before(m)) ? undefined : rent(m[1], m[2])))
}

/** Bedrooms and bathrooms. Sites write "3 Beds" or "Bedrooms 3", often on separate lines; the first one found says which way round this text is. */
function readRooms(t: string): [number | undefined, number | undefined] {
  const short = t.match(/\b(\d{1,2})\s*R\s*(\d{1,2})\s*B\b/i)
  if (short) return [+short[1], +short[2]]
  const BED = 'bed(?:room)?s?|bilik tidur|br', BATH = 'bath(?:room)?s?|bilik air|tandas'
  const before = (w: string) => t.match(new RegExp(String.raw`(?<![\d.,+])(\d{1,2})\s*(?:\+\s*\d\s*)?(?:${w})\b`, 'i'))
  const after = (w: string) => t.match(new RegExp(String.raw`\b(?:${w})\b\s*:?\s*(\d{1,2})\b(?!\s*(?:sq|months?\b))`, 'i'))
  const numberFirst = (w: string) => { const b = before(w), a = after(w); return !!b && (!a || b.index! < a.index!) }
  const way = before(BED) || after(BED) ? numberFirst(BED) : numberFirst(BATH)
  const read = (w: string) => { const m = way ? before(w) ?? after(w) : after(w) ?? before(w); return m && +m[1] <= 20 ? +m[1] : undefined }
  return [read(BED) ?? (before('rooms?|bilik') ? +before('rooms?|bilik')![1] : undefined), read(BATH)]
}

/** Deposits in ringgit. Months are turned into money with the rent, so without a rent only amounts in RM are read. */
function readDeposits(t: string, rent: number | undefined) {
  const out: { depositSecurity?: number; depositAdvance?: number; depositUtility?: number } = {}
  const put = (k: keyof typeof out, v: number | undefined) => { if (v && v <= 100_000 && out[k] === undefined) out[k] = Math.round(v) }
  const months = (n: number | undefined) => (rent && n && n <= 6 ? n * rent : undefined)
  // "2+1+0.5" next to the word deposit: security, advance, and the part below one month is for utilities
  for (const m of t.matchAll(/(?<![\d.])([1-3](?:\.5)?)\s*\+\s*([0-3](?:\.\d)?)(?:\s*\+\s*([0-3](?:\.\d)?))?(?![\d.]|\s*(?:bed|room|bilik|br?\b|r\b))/gi)) {
    if (!/deposit/i.test(t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40))) continue
    const parts = m.slice(1).filter(Boolean).map(Number), whole = parts.filter((x) => x >= 1)
    put('depositSecurity', months(whole[0])); put('depositAdvance', months(whole[1])); put('depositUtility', months(parts.find((x) => x < 1)))
  }
  const amount = (s: string) => {
    const m = s.match(/(?:RM|MYR)\s*(\d[\d,]*(?:\.\d+)?)|(\d+(?:\.\d+)?|one|two|three)\s*(?:a\s+)?(?:months?|mths?|bulan)\b/i)
    return m && (m[1] ? num(m[1]) : months({ one: 1, two: 2, three: 3 }[m[2].toLowerCase()] ?? +m[2]))
  }
  const kind = (s: string): keyof typeof out | undefined => {
    if (/booking|earnest|card|key|remote|notice/i.test(s)) return undefined
    if (/\badvance|pendahuluan/i.test(s)) return 'depositAdvance'
    if (/utilit|electric|water/i.test(s)) return /deposit/i.test(s) || /\d\s*(?:months?|mths?|bulan)/i.test(s) ? 'depositUtility' : undefined
    return /deposit/i.test(s) ? 'depositSecurity' : undefined
  }
  const parts = t.split(/\n|,(?!\d)|[+;&]|\.(?!\d)|\band\b/i).filter((s) => s.trim())
  parts.forEach((s, i) => { const k = kind(s); if (k) put(k, amount(s) ?? (parts[i + 1] && !kind(parts[i + 1]) ? amount(parts[i + 1]) ?? undefined : undefined)) })
  return out
}

const MONTHS = ['jan', 'feb', 'mar|mac', 'apr', 'may|mei', 'jun', 'jul', 'aug|ogo', 'sep', 'oct|okt', 'nov', 'dec|dis'].map((m) => new RegExp(`^(?:${m})`, 'i'))
function readAvailable(t: string) {
  const lead = String.raw`\bavailable(?:\s+(?:from|on|starting|date|by))*\s*:?\s*`
  const iso = (y: string, m: number, d: string) => (m >= 1 && m <= 12 && +d >= 1 && +d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}` : undefined)
  const a = t.match(new RegExp(lead + String.raw`(20\d\d)-(\d\d)-(\d\d)`, 'i')); if (a) return iso(a[1], +a[2], a[3])
  const b = t.match(new RegExp(lead + String.raw`(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d)`, 'i')); if (b) return iso(b[3], +b[2], b[1]) // day first, as in Malaysia
  const c = t.match(new RegExp(lead + String.raw`(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(20\d\d)`, 'i')); if (c) return iso(c[3], MONTHS.findIndex((m) => m.test(c[2])) + 1, c[1])
}

const TYPES: [RegExp, string][] = [[/\bserviced? (?:residence|apartment|suite)s?\b/i, 'Serviced Residence'], [/\bcondo(?:minium)?s?\b/i, 'Condominium'], [/\b(?:apartments?|pangsapuri)\b/i, 'Apartment'], [/\bflats?\b/i, 'Flat'],
  [/\b(?:terrace|link) house|\bteres\b/i, 'Terrace house'], [/\bsemi-?\s?d(?:etached)?\b/i, 'Semi-detached house'], [/\btown ?house\b/i, 'Townhouse'], [/\bbungalow\b/i, 'Bungalow'], [/\bstudio\b/i, 'Studio']]
const FACILITIES: [RegExp, string][] = [[/\b(?:swimming pool|pool|kolam renang)\b/i, 'Swimming pool'], [/\bgym(?:nasium)?\b/i, 'Gym'], [/\bsecurity\b(?!\s+deposit)|\bguarded\b/i, 'Security'], [/\b(?:car ?park|parking)\b/i, 'Parking'],
  [/\b(?:bbq|barbe[cq]ue)\b/i, 'BBQ'], [/\bplayground\b/i, 'Playground'], [/\bsauna\b/i, 'Sauna'], [/\btennis\b/i, 'Tennis court'], [/\bbadminton\b/i, 'Badminton court'], [/\bjogging\b/i, 'Jogging track'],
  [/\b(?:laundry|laundrette|dobi)\b/i, 'Laundry'], [/\b(?:mini ?mart|mini ?market|convenience store)\b/i, 'Mini market'], [/\bsurau\b/i, 'Surau'], [/\blifts?\b/i, 'Lift']]
/** What the text mentions, in the order it mentions it. */
const mentions = (t: string, list: [RegExp, string][]) => list.map(([re, name]) => ({ name, at: t.search(re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).map((x) => x.name)

function readFurnishing(t: string): Furnishing | undefined {
  const w = t.match(/\b(un|fully|full|partially|partly|partial|semi)[\s-]*furnish/i)?.[1].toLowerCase()
  return !w ? undefined : w === 'un' ? 'Unfurnished' : w.startsWith('full') ? 'Fully furnished' : 'Partially furnished'
}

function readAddress(lines: string[]) {
  const labelled = lines.map((l) => l.match(/^(?:full )?(?:address|alamat|location|lokasi)\s*[:-]\s*(.{6,200})$/i)?.[1]).find((l) => l && !/https?:/i.test(l))
  const written = (re: RegExp) => lines.find((l) => l.length <= 200 && l.includes(',') && re.test(l) && !/RM\s*\d|https?:/i.test(l))
  return labelled ?? written(/\b\d{5}\b/) ?? written(/\b(?:jalan|jln|lorong|persiaran|lebuh(?:raya)?)\b/i)
}

const AT = /\b(?:for rent|to let|for sale|disewa)\s+(?:at|in|di)\s+(.+?)(?:\s+-\s+[^-]+)?$/i
/** The building's name from an agent's message: the first line that says more than "condo for rent". */
function readName(lines: string[]) {
  const words = (s: string) => s.replace(/[*_~]|\p{Extended_Pictographic}|\ufe0f/gu, '').trim()
  const label = lines.map((l) => words(l).match(/^(?:name|condo|project|building|property|unit|nama)\s*:\s*(.{3,80})$/i)?.[1]).find(Boolean)
  if (label) return label
  for (const l of lines.slice(0, 6)) {
    if (/https?:/i.test(l) || /^\W*(?:hi|hello|hey|salam|assalam\w*|good (?:morning|afternoon|evening)|dear)\b/i.test(l)) continue
    const s = words(words(l).match(AT)?.[1] ?? words(l)).replace(/\b(?:for rent|to let|to rent|(?:untuk )?disewa|untuk sewa)\b/gi, '').split(/\bRM\s*\d|\b\d+\s*(?:\+\s*\d\s*)?(?:bed|room|bilik|R\s*\d|sq)/i)[0].replace(/^[\s,:|-]+|[\s.,:|(-]+$/g, '').replace(/\s+/g, ' ')
    const rest = s.replace(/\b(?:property|types?|details?|overview|rent(?:al)?|sewa|price|only|asking|nego\w*|available|now|from|new|units?|condo(?:minium)?s?|apartments?|flat|house|studio|serviced?|residence|master|middle|medium|single|small|big|rooms?|bilik|bed(?:room)?s?|bath(?:room)?s?|fully|partially|furnished|deposit|security|zero|months?|including|excluding|utilities|wifi|not|included|and|with|min)\b/gi, '')
    if ((rest.match(/\p{L}/gu)?.length ?? 0) >= 3 && s.length <= 80 && !/^[\w ]{2,20}:|\b(?:deposit|advance|min(?:imum)?|tenancy|contract|available)\b/i.test(s)) return s
  }
}

/** The listing's own photos in a copied page. The listing's photos sit together in one folder, so other listings' single photos fall away. */
function readPhotos(html: string) {
  const found = new Map<string, { src: string; size: number; dir: string }>()
  for (const [tag] of html.matchAll(/<img\b[^<>]*>/gi)) {
    if ([...tag.matchAll(/\s(?:width|height)\s*=\s*["']?(\d+)/gi)].some((m) => +m[1] < 100)) continue
    for (const m of tag.matchAll(/\s(?:data-)?src\s*=\s*["']([^"']+)["']/gi)) {
      let u: URL; try { u = new URL(decode(m[1])) } catch { continue }
      if (u.protocol !== 'https:' || u.href.length > 1000 || /\.(?:svg|gif)$/i.test(u.pathname) || /[/_-](?:logo|icon|avatar|agent|profile|sprite|badge|flag|placeholder|emoji|captcha|pixel|qr)s?\b/i.test(u.pathname)) continue
      const key = u.href.replace(/\.V\d+(?=\.)|\d{2,4}x\d{2,4}|[?&](?:w|h|width|height|q|quality)=\d+/gi, ''), size = +(u.href.match(/\.V(\d+)\.|(\d{2,4})x\d{2,4}/i)?.slice(1).find(Boolean) ?? 0)
      const had = found.get(key)
      if (!had) found.set(key, { src: u.href, size, dir: key.slice(0, key.split('?')[0].lastIndexOf('/')) })
      else if (size > had.size) { had.src = u.href; had.size = size } // the same photo, larger
    }
  }
  const all = [...found.values()], count = new Map<string, number>()
  for (const p of all) count.set(p.dir, (count.get(p.dir) ?? 0) + 1)
  const [main, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
  return (n >= 3 ? all.filter((p) => p.dir === main) : all).slice(0, MAX_PHOTOS).map((p) => p.src)
}

/** Form fields from pasted text, and its HTML when there is any. Only what was found is present. */
export function readListing(text: string, html = ''): PreviewFields {
  const all = plain(text.slice(0, MAX_TEXT)), page = html.slice(0, MAX_HTML), f: PreviewFields = {}
  const h1 = decode((page.match(/<h1\b[^<>]*>([\s\S]{1,2000}?)<\/h1>/i)?.[1] ?? '').replace(/<[^<>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 120)
  const from = h1 ? all.indexOf(h1.split(/ & /)[0]) : -1, t = from > 0 ? all.slice(from) : all // skip the site's menus above the listing
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean), message = lines.length <= MESSAGE_LINES

  f.rent = readRent(t);[f.bedrooms, f.bathrooms] = readRooms(t)
  f.type = mentions(t, TYPES)[0]; f.furnishing = readFurnishing(t)
  const fac = mentions(t, FACILITIES); if (fac.length) f.facilities = fac
  if (/\b(?:master|middle|medium|single|small)?\s*(?:bed)?room\s+(?:for|to)\s+(?:rent|let)\b|\bbilik\s+(?:untuk\s+)?(?:di)?sewa\b/i.test(t)) f.arrangement = 'room'
  Object.assign(f, readDeposits(t, f.rent))
  if (/\b(?:zero|no)\s+deposit\b/i.test(t)) f.depositsExact = true
  const ten = t.match(/\bmin(?:imum)?\b[^\d\n]{0,30}?(\d{1,2}|one|two)\s*(month|mth|bulan|year|yr|tahun)/i) ?? t.match(/\b(\d{1,2}|one|two)[\s-]*(month|year|yr)s?\s*(?:contract|tenancy|lease)\b/i)
  if (ten) f.minTenancy = ({ one: 1, two: 2 }[ten[1].toLowerCase()] ?? +ten[1]) * (/^[yt]/i.test(ten[2]) ? 12 : 1)
  f.available = readAvailable(t)
  for (const l of t.split(/\n|\.(?!\d)/)) if (/\b(?:incl\w*|free|termasuk)\b/i.test(l) && !/\b(?:not|no|excl\w*|tidak)\b/i.test(l)) {
    if (/utilit|electric.*water|water.*electric/i.test(l)) f.utilitiesIncluded = true
    if (/wi-?fi|internet|unifi/i.test(l)) f.internetIncluded = true
  }
  f.address = readAddress(lines)

  const photos = readPhotos(page), links: string[] = []
  if (message) for (const [raw] of all.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const link = cleanLink(raw.replace(/[).,*]+$/, '')); if (!link) continue
    const u = new URL(link)
    if (/(^|\.)google\.[a-z.]+$|(^|\.)goo\.gl$/i.test(u.hostname)) {
      const c = parseCoords(decodeURIComponent(link.replace(/%(?![\da-f]{2})/gi, '')))
      if (c && c[0] > 0.8 && c[0] < 7.5 && c[1] > 99 && c[1] < 120) [f.lat, f.lng] = c
    } else if (/\.(?:jpe?g|png|webp)$/i.test(u.pathname)) { if (u.protocol === 'https:') photos.push(link) }
    else if (!/(^|\.)(wa\.me|whatsapp\.com|t\.me)$/i.test(u.hostname)) links.push(link) // those are the agent's number
  }
  const sure = Object.values(f).some((v) => v !== undefined)
  f.name = (h1.match(AT)?.[1] ?? h1) || (message && sure ? readName(lines) : undefined)
  if (photos.length) f.photos = [...new Set(photos)]
  if (links.length) f.links = [...new Set(links)]
  for (const k of Object.keys(f) as (keyof PreviewFields)[]) if (f[k] === undefined) delete f[k]
  return f
}
