import { describe, expect, it } from 'vitest'
import type { HeatmapAnswer } from './api'
import { blend, curveWeights, nearestKnown, severityByHour } from './heat'

const scale = (moderate: number, high: number, severe: number, no_travel: number, no_travel_is_above: boolean) => ({
  moderate,
  high,
  severe,
  no_travel,
  no_travel_is_above,
})

/** Two rows of three grid points. Only the first row has a forecast. */
const heat: HeatmapAnswer = {
  departure: '2026-12-25T12:00:00Z',
  weather_source: 'Test',
  hours: 1,
  corridor_mi: 30,
  scales: {
    wind: scale(25, 35, 45, 55, false),
    rain: scale(0.1, 0.25, 0.5, 1, true),
    snow: scale(0.5, 1, 2, 3, true),
  },
  south: 40,
  west: -100,
  step: 0.5,
  rows: 2,
  cols: 3,
  cells: [0, 1, 2],
  wind_mph: [
    [10, 40],
    [60, 60],
    [0, 0],
  ],
  rain_in_x100: [
    [0, 0],
    [0, 0],
    [25, 0],
  ],
  snow_in_x10: [
    [0, 0],
    [0, 0],
    [0, 40],
  ],
}

describe('severityByHour', () => {
  it('takes the worst of wind, rain and snow', () => {
    const [first, second] = severityByHour(heat, 'worst')
    expect(Array.from(first ?? []).map(Math.floor)).toEqual([0, 4, 2, NaN, NaN, NaN])
    expect(Array.from(second ?? []).map(Math.floor)).toEqual([2, 4, 4, NaN, NaN, NaN])
  })

  it('shows one kind of weather alone', () => {
    const [first] = severityByHour(heat, 'rain')
    expect(Array.from(first ?? []).slice(0, 3)).toEqual([0, 0, 2])
  })
})

describe('blend', () => {
  it('moves evenly from one hour to the next', () => {
    const hours = [Float32Array.of(0, 4), Float32Array.of(2, 0)]
    const out = new Float32Array(2)
    blend(hours, 0.25, out)
    expect(Array.from(out)).toEqual([0.5, 3])
    blend(hours, 1, out)
    expect(Array.from(out)).toEqual([2, 0])
  })
})

describe('curveWeights', () => {
  it('goes through the forecast value at a grid point', () => {
    expect(curveWeights(0).map(Math.abs)).toEqual([0, 1, 0, 0])
  })

  it.each([0.1, 0.5, 0.9])('always adds up to 1 (%f)', (t) => {
    expect(curveWeights(t).reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1)
  })
})

it('uses the nearest forecast outside the corridor', () => {
  expect(nearestKnown(heat)).toEqual([0, 1, 2, 0, 1, 2])
})
