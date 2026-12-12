import type { Plan } from '../lib/areas'

/** The colour covers the best 15% of the spots that can be scored, so the map shows where is better even when most places are close. */
export const SHOWN = 0.15

/** The plan's scores as a translucent picture, one pixel per grid cell, for the map to stretch over the valley. Deep green = quickest for everyone, fading through amber to nothing at the edge of the best 15%. */
export function heatUrl(p: Plan): string | null {
  const { cols, rows, cells } = p.grid
  if (!cols || !rows) return null
  const c = document.createElement('canvas'); c.width = cols; c.height = rows
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const sorted = cells.filter((v): v is number => v !== undefined).sort((a, b) => a - b)
  if (!sorted.length) return null
  const edge = sorted[Math.floor((sorted.length - 1) * SHOWN)], span = Math.max(edge - p.best, 1) // minutes between the best spot and where the colour ends
  const img = ctx.createImageData(cols, rows)
  for (let r = 0; r < rows; r++) for (let x = 0; x < cols; x++) {
    const v = cells[r * cols + x]
    if (v === undefined) continue
    const k = 1 - Math.min(1, (v - p.best) / span)
    if (k <= 0) continue
    const i = ((rows - 1 - r) * cols + x) * 4 // row 0 is the south edge; the picture's top is north
    const m = 1 - k // 0 = best (deep green) ... 1 = barely worth it (amber)
    img.data[i] = Math.round(16 + 229 * m); img.data[i + 1] = Math.round(160 + 20 * m); img.data[i + 2] = Math.round(110 - 70 * m); img.data[i + 3] = Math.round(235 * k ** 1.2)
  }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL()
}
