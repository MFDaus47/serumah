import { useEffect, useRef } from 'react'

export default function Backdrop() {
  const glow = useRef<HTMLDivElement>(null)
  // a soft light that trails the pointer; skipped for people who asked for less motion
  useEffect(() => {
    const el = glow.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches || !matchMedia('(pointer: fine)').matches) return
    let tx = innerWidth / 2, ty = innerHeight / 3, x = tx, y = ty, raf = 0
    const tick = () => {
      x += (tx - x) * 0.08; y += (ty - y) * 0.08
      el.style.transform = `translate3d(${x - 360}px, ${y - 360}px, 0)`
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.5 ? requestAnimationFrame(tick) : 0
    }
    const move = (e: PointerEvent) => { tx = e.clientX; ty = e.clientY; if (!raf) raf = requestAnimationFrame(tick) }
    addEventListener('pointermove', move, { passive: true })
    return () => { removeEventListener('pointermove', move); cancelAnimationFrame(raf) }
  }, [])

  return (
    <div className="backdrop-art" aria-hidden>
      <i className="blob b1" /><i className="blob b2" /><i className="blob b3" /><i className="blob b4" />
      <div className="dots" />
      <div className="glow" ref={glow} />
    </div>
  )
}
