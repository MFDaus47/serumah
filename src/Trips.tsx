import { Fragment, type CSSProperties, type ReactNode } from 'react'
import { KINDS, TAG } from './lib/geo'
import { clock, hoursOf } from './lib/hours'
import { stepsOf, type Transit } from './lib/transit'
import { TONE_COLOR, feels, kmText, toneOf, type Beaten, type Trip, type WayPick } from './lib/trips'
import type { StationKind, Way, Workplace } from './types'

const PATH: Record<Way, ReactNode> = {
  car: <><path d="M4 16v-4.2l1.9-4.6A2 2 0 0 1 7.8 6h8.4a2 2 0 0 1 1.9 1.2L20 11.8V16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1ZM4.4 11.5h15.2" /><path d="M7 17v1.6M17 17v1.6" /></>,
  train: <><rect x="6" y="3.5" width="12" height="13" rx="3" /><path d="M6 10.5h12M9 13.6h.01M15 13.6h.01M8.5 16.5 6.5 20M15.5 16.5l2 3.5" /></>,
}
export const WayIcon = ({ way, size = 15 }: { way: Way; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" role="img" aria-label={way === 'car' ? 'By car' : 'By train or bus'}>{PATH[way]}</svg>
)

/** Whose way of travelling the trips use. */
export const WayToggle = ({ pick, setPick, label = 'Trips' }: { pick: WayPick; setPick: (w: WayPick) => void; label?: string }) => (
  <div className="seg" role="radiogroup" aria-label={label}>
    {([['own', 'Own way'], ['car', 'All drive'], ['train', 'All train or bus']] as const).map(([w, t]) => <button key={w} type="button" role="radio" aria-checked={pick === w} onClick={() => setPick(w)}>{t}</button>)}</div>
)
export const BARS_NOTE = 'Arriving when work starts. Past 10 km, distance makes a bar longer too.'

const names = (t: Trip) => t.who.map((g) => g.name).filter(Boolean).join(', ')
/** "29 min" and "20 km", or why there is neither. */
const minText = (t: Trip) => (t.none ? 'No route' : t.min == null ? '…' : `${Math.round(t.min)} min`)
/** A drive whose rush-hour time has not come (yet): it assumes an empty road, so it is shown paler. */
const empty = (t: Trip) => t.way === 'car' && t.min != null && !t.rush

/** One line per trip: who goes where and how, a bar for how much of a trip it is, and the real minutes and kilometres. */
export function TripRows({ trips, dense }: { trips: Trip[]; dense?: boolean }) {
  return (
    <span className={dense ? 'trips dense' : 'trips'} role="list" aria-label="Each trip to work">
      {trips.map((t) => (
        <span key={t.key} role="listitem" className="trip" title={empty(t) ? 'Empty road. The rush-hour time is not known yet.' : undefined}>
          <span className="trip-who"><i className="dot" style={{ background: t.w.color }} /><WayIcon way={t.way} size={13} /><span className="truncate">{dense && names(t) && trips.some((o) => o !== t && o.w.id === t.w.id) && `${names(t)}, `}{t.w.name}{!dense && names(t) && <small> {names(t)}</small>}</span></span>
          <span className="bar" aria-hidden>{t.min != null && <i style={{ width: `${Math.min(100, (feels(t.min, t.km) / 75) * 100)}%`, background: TONE_COLOR[toneOf(t)] }} />}</span>
          <b data-empty={empty(t) || undefined}>{minText(t)}</b><small>{kmText(t.km)}</small>
        </span>))}
    </span>)
}

/** "Beaten by": another saved home costs no more and is no worse for anybody. */
export const BeatenLine = ({ b, onOpen, action }: { b?: Beaten; onOpen?: () => void; action?: string }) => b ? (
  <div className="beaten"><span><b>{b.name}</b> beats this one: {b.why}.</span>{onOpen && <button type="button" onClick={(e) => { e.stopPropagation(); onOpen() }}>{action}</button>}</div>
) : null

const n = (x: number) => Math.max(1, Math.round(x))
const style = (i: number, c: string) => ({ '--i': i, '--c': c } as CSSProperties)
const GREY = '#94a3b8'
const Tag = ({ kind }: { kind: StationKind | 'Bus' }) => <span className="ltag" style={{ background: kind === 'Bus' ? '#0a7d5a' : KINDS[kind] }}>{kind === 'Bus' ? 'BUS' : TAG[kind]}</span>

/** A train and bus trip, step by step. */
export function TransitSteps({ t, place, color }: { t: Transit; place: string; color: string }) {
  const steps = stepsOf(t, place)
  return (
    <div className="steps">
      {steps.map((s, i) => {
        const next = steps[i + 1], on = next?.kind === 'ride' ? next.color : GREY
        if (s.kind === 'walk' || s.kind === 'lift') return <div key={i} className="step walk" style={style(2 * i, GREY)}><b className="node" style={!next ? { borderColor: color } : undefined} /><span>{s.kind === 'walk' ? 'Walk' : 'Grab or a lift,'} {s.min < 1 ? 'under 1' : `about ${n(s.min)}`} min to <b>{s.to}</b></span></div>
        if (s.kind === 'change') return <div key={i} className="step" style={style(2 * i, on)}><b className="node" /><span>Change at <b>{s.at}</b>{s.to !== s.at && <> to <b>{s.to}</b></>} <span className="text-xs text-ink/50">allow {n(s.min)} min</span></span></div>
        return (
          <Fragment key={i}>
            <div className="step ride" style={style(2 * i, s.color)}><b className="node" /><span className="text-xs text-ink/65"><Tag kind={s.mode} /> <b className="text-ink">{s.line}</b> {s.every ? <>about every {n(s.every)} min, so wait about {n(s.wait)}</> : <>at <b className="text-ink">{clock(s.dep)}</b>{s.wait >= 2 && <>, after a {n(s.wait)} min wait</>}</>}, then {s.stops} {s.stops === 1 ? 'stop' : 'stops'}, {n(s.min)} min</span></div>
            {next?.kind !== 'change' && <div className="step" style={style(2 * i + 1, GREY)}><b className="node" style={{ borderColor: s.color }} /><span>Get off at <b>{s.to}</b></span></div>}
          </Fragment>)
      })}
    </div>)
}

/** The last train or bus home on a weekday night. `null`: nothing gets there without a Grab. */
export function LastHome({ last, w }: { last: Transit | null; w: Workplace }) {
  if (!last?.hop) return <p className="text-xs text-ink/60"><b className="font-semibold">Last way home:</b> no train or bus stops within a walk of home at night, so the end is a Grab or a lift.</p>
  const rides = stepsOf(last, 'home').filter((s) => s.kind === 'ride'), early = last.leave < Number(hoursOf(w).leave.slice(0, 2)) * 60 + Number(hoursOf(w).leave.slice(3)) + 90
  return <p className={`text-xs ${early ? 'text-amber-800' : 'text-ink/60'}`}><b className="font-semibold">Last way home:</b> leave work by {clock(last.leave - 0.5)} for the {rides.map((r) => r.line).join(', then the ')} at {rides[0].every ? 'about ' : ''}{clock(last.hop.dep)}. Weekdays.</p>
}
