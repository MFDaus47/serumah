// Tiny RFC 4180 CSV reader/writer. Cells that look like spreadsheet formulas get a leading ' on write
// (so Excel/Sheets never run them) and lose it again on read.
const FORMULA = /^[=+\-@\t\r]/
const NUMERIC = /^-?\d+(\.\d+)?$/

export const cell = (v) => {
  let s = v == null ? '' : String(v)
  if (FORMULA.test(s) && !NUMERIC.test(s)) s = "'" + s
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
const uncell = (s) => (s[0] === "'" && FORMULA.test(s.slice(1)) ? s.slice(1) : s)

export function parseCsv(text) {
  // Fields are cut out with slice() instead of being built one character at a time (f += c).
  // f += c makes V8 keep a rope of one small node per character, so a 1 MB photo cell cost tens of MB.
  const rows = []; let row = [], parts = [], q = false, i = text.charCodeAt(0) === 0xfeff ? 1 : 0, s = i
  const field = (to) => { parts.push(text.slice(s, to)); const f = parts.length === 1 ? parts[0] : parts.join(''); parts = []; return f }
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (q) {
      if (c !== 34) continue // 34 is "
      parts.push(text.slice(s, i))
      if (text.charCodeAt(i + 1) === 34) { parts.push('"'); i++ } else q = false
      s = i + 1
    } else if (c === 34) { parts.push(text.slice(s, i)); q = true; s = i + 1 }
    else if (c === 44) { row.push(field(i)); s = i + 1 } // 44 is ,
    else if (c === 10 || c === 13) { // \n or \r
      row.push(field(i)); rows.push(row); row = []
      if (c === 13 && text.charCodeAt(i + 1) === 10) i++
      s = i + 1
    }
  }
  const f = field(text.length)
  if (f !== '' || row.length) { row.push(f); rows.push(row) }
  return rows.filter((r) => r.length > 1 || r[0] !== '')
}

/** Column types: s text, o optional text, n number, N optional number, b boolean, j JSON. */
export function toCsv(cols, rows) {
  const head = cols.map(([n]) => n).join(',')
  const body = rows.map((r) => cols.map(([n, t]) => cell(t === 'j' ? JSON.stringify(r[n] ?? []) : r[n])).join(','))
  return [head, ...body].join('\r\n') + '\r\n'
}

export function fromCsv(cols, text) {
  const [head, ...data] = parseCsv(text)
  if (!head) return []
  const idx = Object.fromEntries(head.map((h, i) => [h.trim(), i]))
  return data.map((r) => {
    const o = {}
    for (const [n, t] of cols) {
      const raw = idx[n] == null ? '' : uncell(r[idx[n]] ?? '')
      if (t === 's') o[n] = raw
      else if (t === 'o') { if (raw !== '') o[n] = raw }
      else if (t === 'n') o[n] = Number.isFinite(+raw) && raw !== '' ? +raw : 0
      else if (t === 'N') { if (raw !== '' && Number.isFinite(+raw)) o[n] = +raw }
      else if (t === 'b') o[n] = raw === 'true'
      else if (t === 'j') { try { o[n] = raw ? JSON.parse(raw) : [] } catch { o[n] = [] } }
    }
    return o
  })
}
