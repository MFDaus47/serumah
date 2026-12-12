import { useState } from 'react'
import { useApp } from '../store'
import { startSteps } from '../lib/progress'

const KEY = 'serumah-start-hidden'

/** Getting started: three steps in order, shown at the top of the Map's list until they are done or put away. */
export function StartList() {
  const { st } = useApp()
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === '1')
  const steps = startSteps(st), left = steps.filter((s) => !s.done).length
  if (hidden || !left) return null
  return (
    <section className="start" aria-label="Getting started">
      <div className="flex items-center justify-between gap-2"><h2 className="text-[15px]">Getting started</h2>
        <button className="btn btn-quiet !px-2.5 !py-1 text-xs" onClick={() => { localStorage.setItem(KEY, '1'); setHidden(true) }}>Hide</button></div>
      <ol>{steps.map((s, i) => (
        <li key={s.label} data-done={s.done || undefined}>
          <span className="start-n" aria-hidden>{s.done ? '✓' : i + 1}</span>
          {s.done ? <s>{s.label}</s> : <a href={'#' + s.page}>{s.label}</a>}
          <span className="sr-only">{s.done ? ' (done)' : ''}</span>
        </li>))}</ol>
    </section>)
}
