/** The part of a place's name a listing site is likely to know: "Bangsar South, Kuala Lumpur" -> "Bangsar South", "KL Gateway–Universiti" -> "Universiti". */
export const areaWords = (name: string) => name.split(',')[0].split('–').pop()!.replace(/^(?:LRT|MRT|KTM|BRT|Monorail)\s+/i, '').trim()

/** Searches for homes to rent in an area, one per site. They only open when pressed; Serumah never reads the results. */
export function findLinks(area: string): { site: string; href: string }[] {
  const q = area.replace(/"/g, '').trim(), of = (base: string, params: Record<string, string>) => `${base}?${new URLSearchParams(params)}`
  if (!q) return []
  return [
    { site: 'PropertyGuru', href: of('https://www.propertyguru.com.my/property-for-rent', { freetext: q }) },
    { site: 'Mudah', href: of('https://www.mudah.my/malaysia/properties-for-rent', { q }) },
    { site: 'Other sites', href: of('https://www.google.com/search', { q: `"${q}" for rent (site:iproperty.com.my OR site:speedhome.com OR site:ibilik.my)` }) },
  ]
}
