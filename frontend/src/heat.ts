/** Draws the weather grid as a smooth picture. No server call is needed to move in time. */

import type { HeatmapAnswer, PathPoint } from './api'
import { LEVEL_COLORS, severity } from './risk'

export type HeatMode = 'worst' | 'wind' | 'rain' | 'snow'

/** Time the map takes to glide over one hour. */
export const HOUR_MS = 320

const WIDTH = 480
const COLOR_STEPS = 256
const TOP_SEVERITY = 5

/** Severity of every grid point at every hour. Points without a forecast are NaN. */
export function severityByHour(heat: HeatmapAnswer, mode: HeatMode): Float32Array[] {
  const { wind, rain, snow } = heat.scales
  return Array.from({ length: heat.hours + 1 }, (_, hour) => {
    const field = new Float32Array(heat.rows * heat.cols).fill(NaN)
    heat.cells.forEach((cell, i) => {
      const levels = {
        wind: severity(wind, heat.wind_mph[i]?.[hour] ?? NaN),
        rain: severity(rain, (heat.rain_in_x100[i]?.[hour] ?? NaN) / 100),
        snow: severity(snow, (heat.snow_in_x10[i]?.[hour] ?? NaN) / 10),
      }
      field[cell] = mode === 'worst' ? Math.max(levels.wind, levels.rain, levels.snow) : levels[mode]
    })
    return field
  })
}

/** Mixes two hours into `out`. */
export function blend(hours: Float32Array[], hour: number, out: Float32Array): void {
  const before = Math.min(Math.floor(hour), hours.length - 1)
  const a = hours[before]
  const b = hours[Math.min(before + 1, hours.length - 1)]
  if (!a || !b) return
  const part = hour - before
  for (let i = 0; i < out.length; i++) out[i] = (a[i] ?? NaN) * (1 - part) + (b[i] ?? NaN) * part
}

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

/** Solid colour inside a level, a short fade where the next one starts. */
function colorTable(): Uint8ClampedArray {
  const colors = Object.values(LEVEL_COLORS).map(channels)
  const table = new Uint8ClampedArray(COLOR_STEPS * 4)
  for (let i = 0; i < COLOR_STEPS; i++) {
    const value = (i / (COLOR_STEPS - 1)) * TOP_SEVERITY
    const position = Math.min(Math.max(value - 0.5, 0), colors.length - 1)
    const lower = Math.floor(position)
    const fade = Math.min(Math.max((position - lower - 0.35) / 0.3, 0), 1)
    for (let c = 0; c < 3; c++) {
      const from = colors[lower]?.[c] ?? 0
      table[i * 4 + c] = from + ((colors[lower + 1]?.[c] ?? from) - from) * fade
    }
    // Calm weather stays faint, so the map below can be read.
    table[i * 4 + 3] = 255 * (value < 1 ? 0.16 + 0.34 * value : Math.min(0.5 + 0.16 * (value - 1), 0.85))
  }
  return table
}

const clamp = (value: number, most: number) => Math.min(Math.max(value, 0), most)

/** Catmull-Rom weights. The curve goes through the forecast values, without the edges of straight lines. */
export function curveWeights(t: number): [number, number, number, number] {
  return [
    ((2 - t) * t - 1) * t * 0.5,
    ((3 * t - 5) * t * t + 2) * 0.5,
    ((4 - 3 * t) * t + 1) * t * 0.5,
    (t - 1) * t * t * 0.5,
  ]
}

/** For every grid point the nearest one that has a forecast, which is itself inside the corridor. */
export function nearestKnown({ rows, cols, cells }: HeatmapAnswer): number[] {
  return Array.from({ length: rows * cols }, (_, at) => {
    const away = (cell: number) =>
      (Math.floor(cell / cols) - Math.floor(at / cols)) ** 2 + ((cell % cols) - (at % cols)) ** 2
    return cells.reduce((best, cell) => (away(cell) < away(best) ? cell : best), cells[0] ?? 0)
  })
}

const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const latitude = (y: number) => (Math.atan(Math.exp(y)) * 360) / Math.PI - 90

export interface Corners {
  west: number
  east: number
  south: number
  north: number
}

export class HeatRenderer {
  readonly canvas = document.createElement('canvas')
  readonly corners: Corners
  private readonly context: CanvasRenderingContext2D
  private readonly image: ImageData
  private readonly colors = colorTable()
  private readonly now: Float32Array
  private readonly hours: Record<HeatMode, Float32Array[]>
  /** For each visible pixel: its place in the image, its opacity, and 16 grid points with weights. */
  private readonly pixels: Uint32Array
  private readonly opacity: Float32Array
  private readonly corner: Uint32Array
  private readonly weight: Float32Array

  constructor(heat: HeatmapAnswer, paths: PathPoint[][]) {
    const { south, west, step, rows, cols } = heat
    this.corners = { west, south, east: west + (cols - 1) * step, north: south + (rows - 1) * step }
    const top = mercatorY(this.corners.north)
    const span = top - mercatorY(south)
    const radians = ((this.corners.east - west) * Math.PI) / 180
    this.canvas.width = WIDTH
    this.canvas.height = Math.min(Math.max(Math.round((WIDTH * span) / radians), 32), 960)
    const context = this.canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('This browser cannot draw on a canvas.')
    this.context = context
    const { height } = this.canvas

    const mask = this.drawMask(heat, paths, top, span)
    this.image = context.createImageData(WIDTH, height)
    this.now = new Float32Array(rows * cols)
    this.hours = {
      worst: severityByHour(heat, 'worst'),
      wind: severityByHour(heat, 'wind'),
      rain: severityByHour(heat, 'rain'),
      snow: severityByHour(heat, 'snow'),
    }

    const source = nearestKnown(heat)
    const pixels: number[] = []
    const opacity: number[] = []
    const corner: number[] = []
    const weight: number[] = []
    for (let y = 0; y < height; y++) {
      const gridY = (latitude(top - ((y + 0.5) / height) * span) - south) / step
      for (let x = 0; x < WIDTH; x++) {
        const alpha = (mask[(y * WIDTH + x) * 4 + 3] ?? 0) / 255
        if (alpha === 0) continue
        pixels.push((y * WIDTH + x) * 4)
        opacity.push(alpha)
        const gridX = ((x + 0.5) / WIDTH) * (cols - 1)
        const row = Math.floor(gridY)
        const col = Math.floor(gridX)
        const across = curveWeights(gridX - col)
        curveWeights(gridY - row).forEach((up, i) => {
          across.forEach((side, j) => {
            const r = clamp(row - 1 + i, rows - 1)
            const c = clamp(col - 1 + j, cols - 1)
            corner.push(source[r * cols + c] ?? 0)
            weight.push(up * side)
          })
        })
      }
    }
    this.pixels = Uint32Array.from(pixels)
    this.opacity = Float32Array.from(opacity)
    this.corner = Uint32Array.from(corner)
    this.weight = Float32Array.from(weight)
  }

  /** The corridor: wide strokes along the routes, with a soft edge. */
  private drawMask(heat: HeatmapAnswer, paths: PathPoint[][], top: number, span: number): Uint8ClampedArray {
    const { width, height } = this.canvas
    const { west, east, south, north } = this.corners
    const middle = ((south + north) / 2) * (Math.PI / 180)
    const pixelsPerMile = width / ((east - west) * 69 * Math.cos(middle))
    const line = new Path2D()
    for (const path of paths) {
      path.forEach(([lon, lat], i) => {
        const x = ((lon - west) / (east - west)) * width
        const y = ((top - mercatorY(lat)) / span) * height
        if (i === 0) line.moveTo(x, y)
        else line.lineTo(x, y)
      })
    }
    this.context.lineJoin = 'round'
    this.context.lineCap = 'round'
    const rings = 12
    for (let ring = 0; ring < rings; ring++) {
      this.context.strokeStyle = `rgba(0, 0, 0, ${1 / (rings - ring)})`
      this.context.lineWidth = 2 * heat.corridor_mi * pixelsPerMile * (1 - (0.35 * ring) / rings)
      this.context.stroke(line)
    }
    return this.context.getImageData(0, 0, width, height).data
  }

  draw(mode: HeatMode, hour: number): void {
    const { now, corner, weight, colors, opacity } = this
    const { data } = this.image
    blend(this.hours[mode], hour, now)
    for (let i = 0; i < this.pixels.length; i++) {
      const at = i * 16
      let value = 0
      for (let k = at; k < at + 16; k++) value += (now[corner[k] ?? 0] ?? 0) * (weight[k] ?? 0)
      const color = Math.round((clamp(value, TOP_SEVERITY) / TOP_SEVERITY) * (COLOR_STEPS - 1)) * 4
      const pixel = this.pixels[i] ?? 0
      data[pixel] = colors[color] ?? 0
      data[pixel + 1] = colors[color + 1] ?? 0
      data[pixel + 2] = colors[color + 2] ?? 0
      data[pixel + 3] = (colors[color + 3] ?? 0) * (opacity[i] ?? 0)
    }
    this.context.putImageData(this.image, 0, 0)
  }
}
