// A small PDF writer: A4 pages of text, shapes, arcs, JPEG photos and web links, so a report can be a real PDF without a library.
// Text uses the two standard Helvetica fonts that every PDF reader has, so nothing is embedded; only Latin-1 characters are kept.
// Positions are in points from the top-left of the page (y runs down); the file itself counts from the bottom, so we flip here.
export const PAGE = { w: 595.28, h: 841.89 }
export type Color = string // '#rrggbb'

// Helvetica and Helvetica-Bold widths (1000 units to the em) for the characters 32 to 126, from Adobe's published font metrics.
const REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975,
  722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333,
  556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584]
const QUOTES: Record<number, [number, number]> = { 0x91: [222, 278], 0x92: [222, 278], 0x93: [333, 500], 0x94: [333, 500] } // ‘ ’ “ ”, regular and bold
const WIDE: Record<number, number> = { 0xb7: 278, 0x96: 556, 0x97: 1000, 0x95: 350, 0x85: 1000, 0xa9: 737, 0xb0: 400, 0xb1: 584 } // · – — • … © ° ±
const WIN: Record<number, number> = { 0x2013: 0x96, 0x2014: 0x97, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2026: 0x85, 0x20ac: 0x80 }

/** The byte a character is stored as: Latin-1 and Windows-1252 as they are, an accented letter outside them as its plain letter, anything else "?". */
function byteOf(ch: string): number {
  const c = ch.codePointAt(0)!
  if (c < 32) return 32
  if (c <= 126 || (c >= 160 && c <= 255)) return c
  if (WIN[c]) return WIN[c]
  const base = ch.normalize('NFD')[0].charCodeAt(0)
  return base !== c && base >= 32 && base <= 126 ? base : 63
}
/** Whether every letter can be written: Chinese or Tamil, say, would come out as question marks. */
export const writable = (s: string) => Array.from(s).every((ch) => ch === '?' || byteOf(ch) !== 63)
const bytesOf = (s: string) => Array.from(s, byteOf)
const esc = (s: string) => bytesOf(s).map((b) => (b === 40 || b === 41 || b === 92 ? '\\' : '') + String.fromCharCode(b)).join('')

/** Big text is set a little tighter, as headlines are. */
const tight = (size: number) => (size >= 16 ? -0.02 * size : 0)
export function textWidth(s: string, size: number, bold = false): number {
  const table = bold ? BOLD : REG
  return (bytesOf(s).reduce((w, b) => w + (b >= 32 && b <= 126 ? table[b - 32] : QUOTES[b]?.[+bold] ?? WIDE[b] ?? (bold ? 611 : 556)), 0) * size) / 1000 + tight(size) * Array.from(s).length
}
/** The text cut short with an ellipsis so it is no wider than `max`. */
export function fitText(s: string, size: number, bold: boolean, max: number): string {
  if (textWidth(s, size, bold) <= max) return s
  let t = s.trimEnd()
  while (t.length > 1 && textWidth(t + '…', size, bold) > max) t = t.slice(0, -1).trimEnd()
  return t + '…'
}
/** The text broken into lines no wider than `max`, at spaces; a single word that is too wide is broken where it has to be. */
export function wrapText(s: string, size: number, bold: boolean, max: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (let word of s.split(/\s+/).filter(Boolean)) {
    while (textWidth(word, size, bold) > max) { // too long for a line of its own
      let k = word.length - 1
      while (k > 1 && textWidth(word.slice(0, k), size, bold) > max) k--
      if (cur) { lines.push(cur); cur = '' }
      lines.push(word.slice(0, k)); word = word.slice(k)
    }
    const next = cur ? `${cur} ${word}` : word
    if (!cur || textWidth(next, size, bold) <= max) cur = next
    else { lines.push(cur); cur = word }
  }
  return cur ? [...lines, cur] : lines
}

export interface Jpeg { bytes: Uint8Array; w: number; h: number; comps: 1 | 3 }
/** A JPEG data link as a photo the PDF can hold untouched (grey or colour; not CMYK). undefined for anything else. */
export function jpegOf(dataUrl: string): Jpeg | undefined {
  const m = /^data:image\/jpe?g;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
  if (!m) return
  let b: Uint8Array
  try { b = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)) } catch { return }
  if (b[0] !== 0xff || b[1] !== 0xd8) return
  for (let i = 2; i + 9 < b.length;) {
    const k = b[i + 1]
    if (b[i] !== 0xff || k === 0xff) { i++; continue }
    if (k === 0x01 || k === 0xd8 || (k >= 0xd0 && k <= 0xd7)) { i += 2; continue } // markers with no length
    if (k >= 0xc0 && k <= 0xcf && k !== 0xc4 && k !== 0xc8 && k !== 0xcc) { // the frame header: size and channels
      const comps = b[i + 9]
      return comps === 1 || comps === 3 ? { bytes: b, h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps } : undefined
    }
    i += 2 + ((b[i + 2] << 8) | b[i + 3])
  }
}

const n = (x: number) => String(Number.isFinite(x) ? +x.toFixed(2) : 0) // a stray NaN in the data must never reach the file
const rgb = (c: Color) => (/^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map((i) => +(parseInt(c.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ') : '0 0 0')
const K = 0.5523 // a quarter circle as one Bézier curve

export class Page {
  ops: string[] = []
  photos: Jpeg[] = []
  links: { x: number; y: number; w: number; h: number; url: string }[] = []
  private pt = (x: number, y: number) => `${n(x)} ${n(PAGE.h - y)}`

  private paint(o: { fill?: Color; stroke?: Color; line?: number }) {
    if (o.fill) this.ops.push(`${rgb(o.fill)} rg`)
    if (o.stroke) this.ops.push(`${rgb(o.stroke)} RG ${n(o.line ?? 1)} w`)
    this.ops.push(o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S')
  }
  private box(x: number, y: number, w: number, h: number, round = 0) {
    const r = Math.min(round, w / 2, h / 2), k = r * K, P = this.pt
    return r > 0 ? [`${P(x + r, y)} m`, `${P(x + w - r, y)} l`, `${P(x + w - r + k, y)} ${P(x + w, y + r - k)} ${P(x + w, y + r)} c`, `${P(x + w, y + h - r)} l`,
      `${P(x + w, y + h - r + k)} ${P(x + w - r + k, y + h)} ${P(x + w - r, y + h)} c`, `${P(x + r, y + h)} l`, `${P(x + r - k, y + h)} ${P(x, y + h - r + k)} ${P(x, y + h - r)} c`,
      `${P(x, y + r)} l`, `${P(x, y + r - k)} ${P(x + r - k, y)} ${P(x + r, y)} c h`].join(' ') : `${P(x, y + h)} ${n(w)} ${n(h)} re`
  }
  /** A rectangle, with rounded corners when `r` is given. */
  rect(x: number, y: number, w: number, h: number, o: { fill?: Color; stroke?: Color; line?: number; r?: number }) { this.ops.push(this.box(x, y, w, h, o.r)); this.paint(o) }
  line(x1: number, y1: number, x2: number, y2: number, color: Color, width = 1) {
    this.ops.push(`${this.pt(x1, y1)} m ${this.pt(x2, y2)} l`); this.paint({ stroke: color, line: width })
  }
  /** A stroked arc, in degrees clockwise from 12 o'clock. */
  arc(cx: number, cy: number, r: number, from: number, to: number, width: number, color: Color, round = false) {
    const a0 = (from * Math.PI) / 180, a1 = (to * Math.PI) / 180, steps = Math.max(1, Math.ceil((a1 - a0) / (Math.PI / 2) - 1e-9)), d = (a1 - a0) / steps, k = (4 / 3) * Math.tan(d / 4) * r
    const at = (a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)] as const
    this.ops.push(`${round ? 1 : 0} J ${this.pt(...at(a0))} m`)
    for (let i = 0, a = a0; i < steps; i++, a += d) {
      const [x0, y0] = at(a), [x1, y1] = at(a + d)
      this.ops.push(`${this.pt(x0 + k * Math.cos(a), y0 + k * Math.sin(a))} ${this.pt(x1 - k * Math.cos(a + d), y1 - k * Math.sin(a + d))} ${this.pt(x1, y1)} c`)
    }
    this.paint({ stroke: color, line: width }); this.ops.push('0 J')
  }
  /** One line of text; `y` is its baseline. */
  text(s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: Color; align?: 'left' | 'right' | 'center' } = {}) {
    const size = o.size ?? 10, w = textWidth(s, size, o.bold), t = tight(size), left = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x
    this.ops.push(`${rgb(o.color ?? '#14204a')} rg BT /${o.bold ? 'F2' : 'F1'} ${n(size)} Tf ${t ? `${n(t)} Tc ` : ''}${this.pt(left, y)} Td (${esc(s)}) Tj${t ? ' 0 Tc' : ''} ET`)
  }
  /** A photo filling the box (cropped to fit, never stretched), with rounded corners when `r` is given. */
  image(j: Jpeg, x: number, y: number, w: number, h: number, r = 0) {
    const s = Math.max(w / j.w, h / j.h), dw = j.w * s, dh = j.h * s
    this.ops.push(`q ${this.box(x, y, w, h, r)} W n ${n(dw)} 0 0 ${n(dh)} ${this.pt(x + (w - dw) / 2, y + (h + dh) / 2)} cm /Im${this.photos.push(j) - 1} Do Q`)
  }
  /** Connected line segments as one path, with round joins and ends. */
  polyline(pts: readonly (readonly [number, number])[], color: Color, width = 1) {
    if (pts.length < 2) return
    this.ops.push('1 J 1 j', ...pts.map(([x, y], i) => `${this.pt(x, y)} ${i ? 'l' : 'm'}`)); this.paint({ stroke: color, line: width }); this.ops.push('0 J 0 j')
  }
  /** A small line drawing from SVG path data (absolute M, L, C and Z only), `s` points to one unit, with round joins and ends. */
  icon(d: string, x: number, y: number, s: number, color: Color, width = 1) {
    const path = d.replace(/([MLCZ])([^MLCZ]*)/g, (_, c: string, v: string) => { const q = v.trim().split(/[\s,]+/).filter(Boolean).map(Number); return `${Array.from({ length: q.length / 2 }, (_, i) => this.pt(x + q[2 * i] * s, y + q[2 * i + 1] * s)).join(' ')} ${{ M: 'm', L: 'l', C: 'c', Z: 'h' }[c]} ` })
    this.ops.push(`1 J 1 j ${path.trim()}`); this.paint({ stroke: color, line: width }); this.ops.push('0 J 0 j')
  }
  /** Everything `draw` paints is cut off at the edge of this box. */
  clip(x: number, y: number, w: number, h: number, draw: () => void, r = 0) {
    this.ops.push(`q ${this.box(x, y, w, h, r)} W n`); draw(); this.ops.push('Q')
  }
  /** A clickable box that opens a web address (other kinds of link are ignored). */
  link(x: number, y: number, w: number, h: number, url: string) {
    if (/^https?:\/\//i.test(url)) this.links.push({ x, y, w, h, url })
  }
}

export class Doc {
  pages: Page[] = []
  title: string
  date: Date
  constructor(title = '', date = new Date()) { this.title = title; this.date = date }
  page() { const p = new Page(); this.pages.push(p); return p }

  bytes(): Uint8Array {
    const objs: (string | Uint8Array)[][] = [[], []] // object 1 is the catalog and 2 the page list, filled in last
    const add = (...parts: (string | Uint8Array)[]) => objs.push(parts)
    const stream = (dict: string, data: string | Uint8Array) => [`<< ${dict} /Length ${data.length} >>\nstream\n`, data, '\nendstream']
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>') // 3 = F1
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>') // 4 = F2
    add(`<< /Title (${esc(this.title)}) /Producer (Serumah) /CreationDate (D:${this.date.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`) // 5
    const kids: number[] = []
    for (const p of this.pages) {
      const content = p.ops.join('\n')
      add(...stream('', Uint8Array.from(Array.from(content, (c) => c.charCodeAt(0) & 255)))); const contentId = objs.length
      const imgs = p.photos.map((j) => (add(...stream(`/Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace /${j.comps === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode`, j.bytes)), objs.length))
      const annots = p.links.map((l) => (add(`<< /Type /Annot /Subtype /Link /Rect [${n(l.x)} ${n(PAGE.h - l.y - l.h)} ${n(l.x + l.w)} ${n(PAGE.h - l.y)}] /Border [0 0 0] /A << /S /URI /URI (${esc(l.url)}) >> >>`), objs.length))
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${imgs.map((id, i) => `/Im${i} ${id} 0 R`).join(' ')} >> >>${annots.length ? ` /Annots [${annots.map((id) => `${id} 0 R`).join(' ')}]` : ''} >>`)
      kids.push(objs.length)
    }
    objs[0] = ['<< /Type /Catalog /Pages 2 0 R >>']
    objs[1] = [`<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`]

    const out: (string | Uint8Array)[] = ['%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'], at: number[] = []
    let len = out[0].length
    const put = (x: string | Uint8Array) => { out.push(x); len += x.length }
    objs.forEach((parts, i) => { at.push(len); put(`${i + 1} 0 obj\n`); parts.forEach(put); put('\nendobj\n') })
    const xref = len
    put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
    const file = new Uint8Array(len)
    let k = 0
    for (const x of out) { if (typeof x === 'string') for (let i = 0; i < x.length; i++) file[k++] = x.charCodeAt(i) & 255; else { file.set(x, k); k += x.length } }
    return file
  }
}
