import { rm0 } from './calc'
import type { Property } from '../types'

/**
 * Listing pins for the map.
 *
 * The pin's HTML is the same for every listing, so Leaflet can share one icon object. Everything that differs per
 * listing (name, starred, rejected, selected, hovered) is applied afterwards as classes and an aria-label on the
 * marker's element. That keeps user text (listing names) out of HTML strings entirely, so there is no escaping to
 * get wrong, and it lets state changes animate with CSS instead of rebuilding the pin.
 */

/** A simple house: roof, walls and a door, drawn in a 24×24 box. Shared with the map legend. */
export const HOUSE_PATH = 'M12 3 2.5 11.2h2.8V21h5.2v-5.6h3V21h5.2v-9.8h2.8z'
/** Teardrop pin, 36×46, with its tip at (18, 45). */
export const PIN_PATH = 'M18 1.5C9.2 1.5 2 8.4 2 17.1c0 10.9 13.4 24.2 15.1 25.9a1.3 1.3 0 0 0 1.8 0C20.6 41.3 34 28 34 17.1 34 8.4 26.8 1.5 18 1.5Z'

/** Leaflet's box for the pin. 44 px wide so it is a full touch target (WCAG 2.5.5); the tip sits on the location. */
export const PIN_BOX = { size: [44, 52] as [number, number], anchor: [22, 50] as [number, number], tooltip: [0, -46] as [number, number] }

export const listingPinHtml = () =>
  '<div class="lpin">' +
  '<svg class="lpin-body" viewBox="0 0 36 46" width="36" height="46" aria-hidden="true" focusable="false">' +
  `<path class="lpin-shape" d="${PIN_PATH}"/>` +
  `<path class="lpin-house" d="${HOUSE_PATH}" transform="translate(8 6.5) scale(.833)"/>` +
  '</svg><span class="lpin-badge" aria-hidden="true"></span></div>'

/** Several listings too close to tell apart at this zoom. The count is also spelled out for screen readers. */
export const listingClusterHtml = (count: number) =>
  '<div class="lpin-cluster">' +
  `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="${HOUSE_PATH}"/></svg>` +
  `<b aria-hidden="true">${count}</b><span class="sr-only">${count} listings here. Activate to zoom in.</span></div>`

export interface PinView { classes: Record<string, boolean>; label: string }

/** What a listing pin should look like and say. Pure, so it is unit tested without a map or a DOM. */
export function pinView(p: Pick<Property, 'name' | 'rent' | 'favourite' | 'status'>, selected: boolean, hot: boolean): PinView {
  const rejected = p.status === 'Rejected'
  const label = [p.name || 'Unnamed listing', `${rm0(p.rent)} a month`, p.favourite && 'starred', rejected && 'rejected', selected && 'selected']
    .filter(Boolean).join(', ')
  return { classes: { 'is-sel': selected, 'is-hot': hot && !selected, 'is-fav': p.favourite, 'is-rej': rejected }, label }
}

/** Applies a PinView to the marker's root element (Leaflet already gives it role="button" and tabindex="0"). */
export function paintPin(markerEl: HTMLElement, v: PinView) {
  markerEl.setAttribute('aria-label', v.label)
  const pin = markerEl.firstElementChild
  if (pin) for (const [c, on] of Object.entries(v.classes)) pin.classList.toggle(c, on)
}
