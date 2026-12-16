// The train journey as steps (walk, ride, change, ride, walk), the way the Map card tells it, plus a small paragraph flow so the PDF can wrap them.
import { KINDS, LINE_KIND, TAG } from './geo'
import { metres, type TrainRoute } from './calc'
import { fitText, textWidth } from './pdf'
import type { TimedTrip } from './timetable'

/** A piece of text in a step. `tag` makes it a small coloured label (its text is the label, `tag` is its colour). `keep` never splits it across lines. */
export interface Run { t: string; bold?: boolean; color?: string; muted?: boolean; tag?: string; keep?: boolean }
/**
 * One row of the journey. A ride is a coloured bar (`ride`, in `color`); anything else is a ring in `color`,
 * and `below` is how the way on to the next step is drawn (dotted for a walk).
 */
export interface Step { runs: Run[]; ride?: boolean; color: string; below?: { color: string; dotted?: boolean } }

export const GREY = '#94a3b8'
/** The timetable stores line colours without the #. */
export const hex = (c: string) => (/^[0-9a-f]{6}$/i.test(c) ? `#${c}` : c)

export function journeySteps(o: TrainRoute, tt: TimedTrip | null, w: { name: string; color: string }, changeMin: number): Step[] {
  const sys = (line: string) => KINDS[LINE_KIND[line] ?? 'Other']
  const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1))
  const legs = tt
    ? tt.legs.map((l) => ({ line: l.line, color: hex(l.color), to: l.to, info: `${l.stops} ${l.stops === 1 ? 'stop' : 'stops'}, ${Math.round(l.ride)} min, wait about ${n(l.wait)}` }))
    : o.legs.map((l) => ({ line: l.line, color: sys(l.line), to: l.to.name, info: '' }))
  const steps: Step[] = [{
    runs: [{ t: 'Walk to' }, { t: o.a.name, bold: true }, ...(o.a.kinds?.length ? o.a.kinds : [o.a.kind]).map((k) => ({ t: TAG[k], tag: KINDS[k] })), { t: `(${metres(o.dA)} straight line)`, muted: true, keep: true }],
    color: GREY, below: { color: GREY, dotted: true },
  }]
  legs.forEach((l, k) => {
    const last = k === legs.length - 1
    steps.push({ runs: [{ t: 'Ride the' }, { t: l.line, bold: true, color: l.color }, ...(l.info ? [{ t: `(${l.info})`, muted: true, keep: true }] : [])], ride: true, color: l.color })
    steps.push({
      runs: last ? [{ t: 'Get off at' }, { t: l.to, bold: true }] : [{ t: 'Change at' }, { t: l.to, bold: true }, { t: `(allow ${changeMin} min)`, muted: true, keep: true }],
      color: l.color, below: last ? { color: GREY, dotted: true } : { color: legs[k + 1].color },
    })
  })
  steps.push({ runs: [{ t: 'Walk to' }, { t: w.name, bold: true }, { t: `(${metres(o.dB)} straight line)`, muted: true, keep: true }], color: w.color })
  return steps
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
