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
  const rows = []; let row = [], f = '', q = false, i = 0
  if (text.charCodeAt(0) === 0xfeff) i = 1
  for (; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c }
    else if (c === '"') q = true
    else if (c === ',') { row.push(f); f = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = '' }
    else f += c
  }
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
