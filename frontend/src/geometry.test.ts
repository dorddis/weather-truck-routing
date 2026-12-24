import { expect, it } from 'vitest'
import type { PathPoint } from './api'
import { bounds, labelPoints, positionAt, slice } from './geometry'

const path: PathPoint[] = [
  [-100, 40, 0, 0],
  [-99, 40, 50, 60],
  [-99, 40, 50, 660], // a rest of 10 hours
  [-98, 41, 100, 720],
]

it('finds the truck between two points, and keeps it still during a rest', () => {
  expect(positionAt(path, 3, 30)).toEqual([-99.5, 40])
  expect(positionAt(path, 3, 300)).toEqual([-99, 40])
  expect(positionAt(path, 3, 690)).toEqual([-98.5, 40.5])
})

it('stays at the ends before departure and after arrival', () => {
  expect(positionAt(path, 3, -5)).toEqual([-100, 40])
  expect(positionAt(path, 3, 9999)).toEqual([-98, 41])
})

it('cuts out the part between two mile marks', () => {
  expect(slice(path, 25, 75)).toEqual([
    [-99.5, 40],
    [-99, 40],
    [-99, 40],
    [-98.5, 40.5],
  ])
})

it('puts a label where the routes are far apart', () => {
  const detour: PathPoint[] = [
    [-100, 40, 0, 0],
    [-99, 44, 50, 60],
    [-98, 41, 100, 720],
  ]
  const [, label] = labelPoints([path, detour])
  expect(label?.[1]).toBeGreaterThan(43)
})

it('covers all paths', () => {
  expect(bounds([path])).toEqual([-100, 40, -98, 41])
})
