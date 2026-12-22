import type { Workplace } from '../types'

export interface Hours { arrive: string; leave: string } // "HH:MM"
export const DEFAULT_HOURS: Hours = { arrive: '08:00', leave: '18:00' } // the server's defaults too (server/index.mjs)

const TIME = String.raw`(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?`
const SPAN = new RegExp(String.raw`(?<![\d:.])${TIME}\s*(?:-|–|—|to|until|till|hingga|sampai)\s*${TIME}(?![\d:.])`, 'i')
const two = (n: number) => String(n).padStart(2, '0')

/** "9am-6pm", "8.30 to 5.30": the working hours people used to type as free text. {} when it does not clearly say both times. */
export function readHours(text: string): Partial<Hours> {
  const m = SPAN.exec(text)
  if (!m) return {}
  const at = (h: string, min = '00', half = '') => (+h > (half ? 12 : 23) || +min > 59 ? NaN : ((half ? +h % 12 : +h) + (/pm/i.test(half) ? 12 : 0)) * 60 + +min)
  const a = at(m[1], m[2], m[3]); let b = at(m[4], m[5], m[6])
  if (!m[6] && b <= a && b < 720) b += 720 // "9 to 5" ends at 17:00
  return Number.isNaN(a) || Number.isNaN(b) ? {} : { arrive: `${two(Math.floor(a / 60))}:${two(a % 60)}`, leave: `${two(Math.floor(b / 60))}:${two(b % 60)}` }
}

type W = Pick<Workplace, 'hours' | 'arrive' | 'leave'>
/** Only what somebody typed; the server fills in the rest with its own times. */
export function setHours(w: W): Partial<Hours> {
  const old = readHours(w.hours), arrive = w.arrive || old.arrive, leave = w.leave || old.leave
  return { ...(arrive && { arrive }), ...(leave && { leave }) }
}
export const hoursOf = (w: W): Hours => ({ ...DEFAULT_HOURS, ...setHours(w) })
/** "HH:MM" as minutes after midnight, and back. Times after midnight count on past 24:00. */
export const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5)
export const clock = (m: number) => { const r = Math.round(m); return `${two(Math.floor(r / 60) % 24)}:${two(r % 60)}` }
