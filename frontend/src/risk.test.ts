import { describe, expect, it } from 'vitest'
import { severity } from './risk'

const wind = { moderate: 25, high: 35, severe: 45, no_travel: 55, no_travel_is_above: false }
const heavyLoad = { ...wind, severe: 35, no_travel: 45 }
const rain = { moderate: 0.1, high: 0.25, severe: 0.5, no_travel: 1, no_travel_is_above: true }

describe('severity', () => {
  it.each([
    [0, 0],
    [24.9, 0],
    [25, 1],
    [34.9, 1],
    [35, 2],
    [45, 3],
    [54.9, 3],
    [55, 4],
    [200, 4],
  ])('puts %f mph in band %i', (mph, band) => {
    expect(Math.floor(severity(wind, mph))).toBe(band)
  })

  it('skips High for a load over 40,000 lb', () => {
    expect(Math.floor(severity(heavyLoad, 34.9))).toBe(1)
    expect(Math.floor(severity(heavyLoad, 35))).toBe(3)
    expect(Math.floor(severity(heavyLoad, 45))).toBe(4)
  })

  it('keeps exactly 1.00 in/hr of rain in Severe', () => {
    expect(Math.floor(severity(rain, 1))).toBe(3)
    expect(Math.floor(severity(rain, 1.01))).toBe(4)
  })

  it('does not turn a missing value into calm weather', () => {
    expect(severity(wind, NaN)).toBeNaN()
  })
})
