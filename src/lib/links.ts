import type { Property } from '../types'
import { safeUrl } from './calc'

type Linked = Pick<Property, 'url' | 'links'>
/** Every web link of a listing. The first is kept in `url`, the only one older data has. */
export const linksOf = (p: Linked) => [...new Set([p.url, ...(p.links ?? [])].map(safeUrl).filter(Boolean))]
export const withLinks = <P extends Linked>(p: P, links: string[]): P => ({ ...p, url: links[0] ?? '', links: links.slice(1) })

const SITES: [RegExp, string][] = [[/(^|\.)propertyguru\./, 'PropertyGuru'], [/(^|\.)iproperty\./, 'iProperty'], [/(^|\.)mudah\.my$/, 'Mudah'], [/(^|\.)ibilik\.my$/, 'iBilik'],
  [/(^|\.)speedhome\.com$/, 'SPEEDHOME'], [/(^|\.)(facebook\.com|fb\.com|fb\.watch)$/, 'Facebook'], [/(^|\.)carousell\./, 'Carousell'], [/(^|\.)edgeprop\.my$/, 'EdgeProp']]
/** The site's name as people say it, or its address for one we do not know. */
export function siteName(link: string) {
  try { const h = new URL(link).hostname.toLowerCase(); return SITES.find(([re]) => re.test(h))?.[1] ?? h.replace(/^www\./, '') } catch { return 'Link' }
}

/** A pasted link without its tracking tags, or '' if it is not a web link. PropertyGuru variants become one address, as the server writes it. */
export function cleanLink(v: string) {
  const href = safeUrl(v.trim()); if (!href) return ''
  const u = new URL(href)
  if (/^(www\.)?propertyguru\.com\.my$/.test(u.hostname)) return `https://www.propertyguru.com.my${u.pathname.replace(/\/(?:markdown\/?)?$/, '')}`
  for (const k of [...u.searchParams.keys()]) if (/^(utm_.*|fbclid|gclid)$/.test(k)) u.searchParams.delete(k)
  return u.href
}
