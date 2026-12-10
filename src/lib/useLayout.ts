import { useSyncExternalStore } from 'react'

/**
 * Which layout the Map page uses. One source of truth in JS (rendering decisions such as where the details card
 * goes) that the CSS also keys off (via data-layout), so the two can never disagree about the breakpoint.
 *
 * - desktop: 1024 px and wider (Tailwind's lg). Unchanged from before.
 * - split:   tablets and landscape phones. List on the left, map on the right.
 * - phone:   portrait phones. Map fills the screen, list lives in a bottom sheet.
 *
 * useSyncExternalStore reads matchMedia during render, so the very first paint already has the right layout (a
 * useEffect + useState version would paint the wrong one first and then jump).
 */
export type Layout = 'phone' | 'split' | 'desktop'
const DESKTOP = '(min-width: 64rem)'
const SPLIT = '(min-width: 700px), (orientation: landscape) and (min-width: 560px)'

const read = (): Layout => (matchMedia(DESKTOP).matches ? 'desktop' : matchMedia(SPLIT).matches ? 'split' : 'phone')
function subscribe(cb: () => void) {
  const qs = [matchMedia(DESKTOP), matchMedia(SPLIT)]
  qs.forEach((q) => q.addEventListener('change', cb))
  return () => qs.forEach((q) => q.removeEventListener('change', cb))
}
export const useLayout = () => useSyncExternalStore(subscribe, read, () => 'desktop' as Layout)

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
