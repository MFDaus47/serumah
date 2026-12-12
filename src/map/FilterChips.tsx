import { NO_FILTERS, activeCount, rentLabel, rentSteps, roomsLabel, type Filters } from '../lib/filters'
import { rm0 } from '../lib/calc'

/**
 * Quick filters as a row of chips at the top of the phone map. They read and write the same Filters object as the
 * full filter card in the list, so the two can never disagree.
 *
 * Price and rooms are native <select>s laid invisibly over a chip: tapping anywhere on the chip opens the system
 * picker (big rows, thumb friendly, already accessible) instead of a hand-made popover we would have to make
 * accessible ourselves. The chip's visible text is aria-hidden because the select already announces its value.
 */
export function FilterChips({ f, set, rents, shown, total, extra }: { f: Filters; set: (p: Partial<Filters>) => void; rents: number[]; shown: number; total: number; extra?: React.ReactNode }) {
  return (
    <div className="fchips" role="toolbar" aria-label={`Filters. ${shown} of ${total} listings shown`}>
      <label className="chip chip-sel" data-on={+f.maxRent > 0 || undefined}>
        <span aria-hidden="true">{rentLabel(f.maxRent)}</span>
        <select aria-label="Maximum rent" value={+f.maxRent > 0 ? String(+f.maxRent) : ''} onChange={(e) => set({ maxRent: e.target.value })}>
          <option value="">{rentLabel('')}</option>
          {rentSteps(rents, f.maxRent).map((r) => <option key={r} value={r}>Up to {rm0(r)}</option>)}
        </select>
      </label>
      <label className="chip chip-sel" data-on={f.minRooms > 0 || undefined}>
        <span aria-hidden="true">{roomsLabel(f.minRooms)}</span>
        <select aria-label="Bedrooms" value={f.minRooms} onChange={(e) => set({ minRooms: +e.target.value })}>
          {[0, 1, 2, 3, 4].map((r) => <option key={r} value={r}>{roomsLabel(r)}</option>)}
        </select>
      </label>
      <button type="button" className="chip" aria-pressed={f.starred} onClick={() => set({ starred: !f.starred })}>★ Starred</button>
      {f.area && <button type="button" className="chip" aria-pressed="true" onClick={() => set({ area: null })} aria-label="In this map area only. Press to show all areas">This area ✕</button>}
      {activeCount(f) > 1 && <button type="button" className="chip" onClick={() => set(NO_FILTERS)}>Clear all</button>}
      {extra}
    </div>
  )
}
