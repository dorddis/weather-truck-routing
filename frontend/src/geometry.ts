import type { PathPoint } from './api'

export type LonLat = [number, number]

/** The place on the path where column `by` (2 = miles, 3 = minutes) reaches `value`. */
export function positionAt(path: PathPoint[], by: 2 | 3, value: number): LonLat {
  const after = path.findIndex((point) => point[by] >= value)
  const next = path[after === -1 ? path.length - 1 : after]
  const previous = path[after - 1]
  if (!next) throw new Error('A route needs at least one point.')
  if (after === -1 || !previous) return [next[0], next[1]]
  const part = (value - previous[by]) / (next[by] - previous[by])
  return [previous[0] + (next[0] - previous[0]) * part, previous[1] + (next[1] - previous[1]) * part]
}

/** The part of a path between two mile marks. */
export function slice(path: PathPoint[], fromMile: number, toMile: number): LonLat[] {
  const inside = path.filter((point) => point[2] > fromMile && point[2] < toMile)
  return [
    positionAt(path, 2, fromMile),
    ...inside.map((point): LonLat => [point[0], point[1]]),
    positionAt(path, 2, toMile),
  ]
}

const SAMPLES = 60

const sample = (path: PathPoint[]): LonLat[] => {
  const length = path.at(-1)?.[2] ?? 0
  return Array.from({ length: SAMPLES }, (_, i) => positionAt(path, 2, ((i + 0.5) / SAMPLES) * length))
}

/** For each path, the point that is farthest from the other paths. Labels go there. */
export function labelPoints(paths: PathPoint[][]): LonLat[] {
  const samples = paths.map(sample)
  return samples.map((points, i) => {
    const others = samples.filter((_, j) => j !== i).flat()
    const middle = points[SAMPLES / 2] ?? [0, 0]
    if (others.length === 0) return middle
    const gap = (point: LonLat) =>
      Math.min(...others.map((other) => Math.hypot((point[0] - other[0]) * 0.78, point[1] - other[1])))
    return points.reduce((best, point) => (gap(point) > gap(best) ? point : best), middle)
  })
}

export function bounds(paths: PathPoint[][]): [number, number, number, number] {
  const lons = paths.flatMap((path) => path.map((point) => point[0]))
  const lats = paths.flatMap((path) => path.map((point) => point[1]))
  const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b), Infinity)
  const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity)
  return [least(lons), least(lats), most(lons), most(lats)]
}

export interface ScreenBox {
  left: number
  top: number
  width: number
  height: number
}

const LABEL_GAP_PX = 4

/** How many pixels each box must move up or down so that none covers another. Earlier boxes keep the better place. */
export function verticalShifts(boxes: ScreenBox[]): number[] {
  const placed: ScreenBox[] = []
  const overlaps = (a: ScreenBox, b: ScreenBox) =>
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
  return boxes.map((box) => {
    const shifts = placed
      .flatMap((other) => [
        other.top - LABEL_GAP_PX - box.height - box.top,
        other.top + other.height + LABEL_GAP_PX - box.top,
      ])
      .sort((a, b) => Math.abs(a) - Math.abs(b))
    const shift =
      [0, ...shifts].find((by) => !placed.some((other) => overlaps({ ...box, top: box.top + by }, other))) ?? 0
    placed.push({ ...box, top: box.top + shift })
    return shift
  })
}
