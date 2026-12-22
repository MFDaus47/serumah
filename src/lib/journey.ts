// The train journey as steps (walk, ride, change, ride, walk), the way the Map card tells it, plus a small paragraph flow so the PDF can wrap them.
import { KINDS, TAG } from './geo'
import { clock } from './hours'
import { fitText, textWidth } from './pdf'
import { stepsOf, type Transit } from './transit'

/** A piece of text in a step. `tag` makes it a small coloured label (its text is the label, `tag` is its colour). `keep` never splits it across lines. */
export interface Run { t: string; bold?: boolean; color?: string; muted?: boolean; tag?: string; keep?: boolean }
/**
 * One row of the journey. A ride is a coloured bar (`ride`, in `color`); anything else is a ring in `color`,
 * and `below` is how the way on to the next step is drawn (dotted for a walk).
 */
export interface Step { runs: Run[]; ride?: boolean; color: string; below?: { color: string; dotted?: boolean } }

export const GREY = '#94a3b8'
/** A colour with its #. */
export const hex = (c: string) => (/^[0-9a-f]{6}$/i.test(c) ? `#${c}` : c)

export function journeySteps(t: Transit, w: { name: string; color: string }): Step[] {
  const all = stepsOf(t, w.name), out: Step[] = [], n = (x: number) => Math.max(1, Math.round(x)), aside = (s: string): Run => ({ t: `(${s})`, muted: true, keep: true })
  all.forEach((s, i) => {
    const next = all[i + 1], on = next?.kind === 'ride' ? { color: next.color } : { color: GREY, dotted: true }
    if (s.kind === 'walk' || s.kind === 'lift') out.push({ runs: [{ t: s.kind === 'walk' ? 'Walk to' : 'Grab or a lift to' }, { t: s.to, bold: true }, aside(`about ${n(s.min)} min`)], color: next ? GREY : w.color, below: next && { color: GREY, dotted: true } })
    else if (s.kind === 'change') {
      const last = all[i - 1]
      out.push({ runs: [{ t: 'Change at' }, { t: s.at, bold: true }, ...(s.to !== s.at ? [{ t: 'to' }, { t: s.to, bold: true }] : []), aside(`allow ${n(s.min)} min`)], color: last?.kind === 'ride' ? last.color : GREY, below: on })
    } else {
      out.push({ runs: [{ t: s.mode === 'Bus' ? 'BUS' : TAG[s.mode], tag: s.mode === 'Bus' ? '#0a7d5a' : KINDS[s.mode] }, { t: s.line, bold: true, color: s.color }, aside(`${s.every ? `every ${n(s.every)} min` : clock(s.dep)}, ${s.stops} ${s.stops === 1 ? 'stop' : 'stops'}, ${n(s.min)} min`)], ride: true, color: s.color })
      if (next?.kind !== 'change') out.push({ runs: [{ t: 'Get off at' }, { t: s.to, bold: true }], color: s.color, below: { color: GREY, dotted: true } })
    }
  })
  if (out.length) delete out[out.length - 1].below
  return out
}

const same = (a: Run, b: Run) => !a.tag && !b.tag && !!a.bold === !!b.bold && a.color === b.color && !!a.muted === !!b.muted
/** Width of one piece of a line. A tag is drawn at 85% of the text size, with 3.5 pt either side (the PDF draws it the same way). */
export const runWidth = (r: Run, size: number) => (r.tag ? textWidth(r.t, size * 0.85, true) + 7 : textWidth(r.t, size, !!r.bold))

/** Wraps runs to a width like a paragraph. Words are separated by one space, whatever style they are in; a tag, or a run marked `keep`, is one word. */
export function flowRuns(runs: Run[], width: number, size: number): Run[][] {
  const sp = textWidth(' ', size), lines: Run[][] = [[]]
  let x = 0
  for (const r of runs) {
    for (const word of r.tag || r.keep ? [r.t] : r.t.split(/\s+/).filter(Boolean)) {
      const piece: Run = { ...r, t: r.tag ? word : textWidth(word, size, !!r.bold) > width ? fitText(word, size, !!r.bold, width) : word }
      const w = runWidth(piece, size), line = lines[lines.length - 1]
      if (line.length && x + sp + w > width) { lines.push([piece]); x = w; continue }
      const prev = line[line.length - 1]
      if (prev && same(prev, piece)) { prev.t += ` ${piece.t}`; x += sp + w } else { line.push(piece); x += (line.length > 1 ? sp : 0) + w }
    }
  }
  return lines.filter((l) => l.length)
}
