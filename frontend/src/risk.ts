import type { Level, Scale } from './api'

export const LEVELS: readonly Level[] = [1, 2, 3, 4, 5]

export const LEVEL_NAMES: Record<Level, string> = {
  1: 'Low',
  2: 'Moderate',
  3: 'High',
  4: 'Severe',
  5: 'No Travel',
}

/** Each level is darker than the one before, so the order also reads without colour vision. */
export const LEVEL_COLORS: Record<Level, string> = {
  1: '#58b08c',
  2: '#f0c02e',
  3: '#e8791a',
  4: '#c1261f',
  5: '#4b0e1c',
}

/**
 * Puts a value on one line from 0 to 5, where a new level starts at 1, 2, 3 and 4.
 * This makes wind, rain and snow comparable on the heatmap.
 */
export function severity(scale: Scale, value: number): number {
  const starts = [0, scale.moderate, scale.high, scale.severe, scale.no_travel]
  if (scale.no_travel_is_above && value === scale.no_travel) return 3.99
  const reached = starts.findLastIndex((start) => value >= start)
  const start = starts[Math.max(reached, 0)] ?? 0
  const next = starts[reached + 1] ?? scale.no_travel * 1.5
  return Math.max(reached, 0) + Math.min((value - start) / (next - start), 0.99)
}
