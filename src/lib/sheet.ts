/**
 * Pure maths for the phone's bottom sheet. Kept apart from the component so it can be unit tested without a DOM.
 *
 * Heights are "how many pixels of the sheet are visible", measured from the bottom of the map area. Thinking in
 * visible height (not in translateY) keeps the numbers the same as what a person sees: peek = the summary strip,
 * half = half the map, full = everything up to just under the filter chips.
 */

export type Snap = 'peek' | 'half' | 'full'
export const SNAPS: readonly Snap[] = ['peek', 'half', 'full']
export type SnapHeights = Record<Snap, number>

/**
 * The three resting heights for a map area of `areaH` pixels.
 * `peekH` is the measured height of the sheet's header (handle + summary), `topReserve` is what must stay visible above
 * the sheet when it is fully open (the filter chips). Heights never cross, even in a very short landscape window.
 */
export function snapHeights(areaH: number, peekH: number, topReserve: number): SnapHeights {
  const peek = Math.min(peekH, areaH)
  const full = Math.max(peek, areaH - topReserve)
  const half = Math.min(full, Math.max(peek, Math.round(areaH * 0.5)))
  return { peek, half, full }
}

/**
 * Past the ends the sheet should feel elastic, not stop dead (that is how iOS tells you "that's the end").
 * Inside [min, max] the height is returned unchanged; past an end only a fraction of the extra distance is applied,
 * and that fraction shrinks the further you pull, so it can never run away.
 */
export function rubberBand(h: number, min: number, max: number, give = 60): number {
  const damp = (over: number) => give * (1 - 1 / (over / give + 1))
  if (h > max) return max + damp(h - max)
  if (h < min) return min - damp(min - h)
  return h
}

/**
 * Where the sheet comes to rest after a drag.
 * `velocity` is in px per ms, positive when moving up (opening). We project where the sheet *would* coast to if it
 * kept decelerating (the trick UIKit's scroll views use), then pick the nearest snap to that point. A clear flick
 * (|v| above `flick`) always moves at least one step in its direction, so a short fast swipe still feels obeyed.
 */
export function pickSnap(heights: SnapHeights, h: number, velocity: number, opts: { coastMs?: number; flick?: number } = {}): Snap {
  const { coastMs = 180, flick = 0.45 } = opts
  const projected = h + velocity * coastMs
  let best: Snap = 'peek'
  for (const s of SNAPS) if (Math.abs(heights[s] - projected) < Math.abs(heights[best] - projected)) best = s
  if (Math.abs(velocity) >= flick) {
    // the step the finger was heading towards, measured from where the finger let go
    const dir = Math.sign(velocity)
    const ahead = SNAPS.filter((s) => (dir > 0 ? heights[s] > h + 1 : heights[s] < h - 1))
    if (ahead.length) {
      const next = dir > 0 ? ahead[0] : ahead[ahead.length - 1]
      const bestAhead = dir > 0 ? heights[best] >= heights[next] : heights[best] <= heights[next]
      if (!bestAhead) best = next
    }
  }
  return best
}

/** Velocity from recent pointer samples (px/ms, positive = finger moving up). Only the last `windowMs` count, so a
 *  drag that pauses before letting go is treated as a slow release, not a flick. */
export function velocityOf(samples: readonly { t: number; y: number }[], windowMs = 100): number {
  if (samples.length < 2) return 0
  const last = samples[samples.length - 1]
  let first = last
  for (let i = samples.length - 1; i >= 0 && last.t - samples[i].t <= windowMs; i--) first = samples[i]
  const dt = last.t - first.t
  return dt > 0 ? (first.y - last.y) / dt : 0
}

/** Keyboard / button fallback: the next snap up or down (WCAG 2.5.7 asks for a non-drag way to do any drag). */
export const stepSnap = (s: Snap, dir: 1 | -1): Snap => SNAPS[Math.min(SNAPS.length - 1, Math.max(0, SNAPS.indexOf(s) + dir))]
/** A single press on the handle: open one step, and from full go back down to peek. */
export const cycleSnap = (s: Snap): Snap => (s === 'full' ? 'peek' : stepSnap(s, 1))

/**
 * How far (px, downwards) to move the map's centre so a point lands in the middle of the part of the map that is not
 * covered: `top` px are covered by the chips, `bottom` px by the sheet and the card strip.
 */
export const visibleCentreShift = (top: number, bottom: number) => (bottom - top) / 2
