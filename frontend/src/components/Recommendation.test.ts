import { expect, it } from 'vitest'
import savedFile from '../../public/examples/cheyenne-salt-lake-city.json'
import type { PlanAnswer, SavedExample } from '../api'
import { describe } from './Recommendation'

const { plan } = savedFile as unknown as SavedExample
const withAdvice = (changes: Partial<PlanAnswer['recommendation']>): PlanAnswer => ({
  ...plan,
  recommendation: { ...plan.recommendation, ...changes },
})

it('says do not leave, where the danger is and what to do', () => {
  const { title, lines } = describe(withAdvice({ order: ['A', 'B', 'C'], can_travel: false }))
  expect(title).toBe('Do not leave at this time')
  expect(lines[0]).toMatch(/It meets wind of [\d.]+ mph at mile \d+, Sun, .* MST/)
  expect(lines[1]).toBe('Try a later departure.')
})

it('says so when the best route is also the fastest', () => {
  const { lines } = describe(withAdvice({ order: ['A', 'B', 'C'], fastest: 'A', extra_min: 0, extra_mi: 0 }))
  expect(lines).toContain('It is also the fastest route.')
})

it('does not say twice that a route is the fastest', () => {
  const { lines } = describe(withAdvice({ order: ['A', 'B', 'C'], fastest: 'A', extra_min: 0, extra_mi: 0, decided_by: 'Shortest travel time' }))
  expect(lines).toEqual(['Shortest travel time: 6 h 48 min, against 9 h 40 min on route B.'])
})
