/** The backend's answers and how to ask for them. */

export interface Place {
  label: string
  lat: number
  lon: number
  timezone: string
}

export interface Trip {
  origin: Place
  destination: Place
  /** Wall clock time at the origin, for example 2026-12-25T06:00. */
  depart: string
  loadLb: number
  everyMi: 10 | 25 | 50
  withRests: boolean
}

export type Level = 1 | 2 | 3 | 4 | 5

/** Longitude, latitude, miles from the start, minutes since departure. */
export type PathPoint = [number, number, number, number]

export interface Route {
  id: string
  roads: string
  via: string | null
  distance_mi: number
  duration_min: number
  rest_min: number
  path: PathPoint[]
}

export interface RoutesAnswer {
  profile: 'truck' | 'car'
  note: string | null
  routes: Route[]
}

export interface Checkpoint {
  mile: number
  from_mile: number
  to_mile: number
  lat: number
  lon: number
  eta: string
  timezone: string
  wind_mph: number
  gust_mph: number | null
  rain_in: number
  snow_in: number
  level: Level
  wind_level: Level
  rain_level: Level
  snow_level: Level
}

export interface PlannedRoute extends Route {
  arrival: string
  worst_level: Level
  average_risk: number
  /** Low, Moderate, High, Severe, No Travel. */
  miles_by_level: [number, number, number, number, number]
  checkpoints: Checkpoint[]
}

export interface Recommendation {
  order: string[]
  can_travel: boolean
  decided_by: string | null
  fastest: string
  extra_min: number
  extra_mi: number
}

export interface PlanAnswer extends RoutesAnswer {
  computed_at: string
  departure: string
  departure_timezone: string
  load_lb: number
  every_mi: number
  with_rests: boolean
  weather_source: string
  routes: PlannedRoute[]
  recommendation: Recommendation
}

/** Where Moderate, High, Severe and No Travel start, for the load of this trip. */
export interface Scale {
  moderate: number
  high: number
  severe: number
  no_travel: number
  no_travel_is_above: boolean
}

export interface HeatmapAnswer {
  departure: string
  weather_source: string
  hours: number
  corridor_mi: number
  scales: Record<'wind' | 'rain' | 'snow', Scale>
  south: number
  west: number
  step: number
  rows: number
  cols: number
  /** Position in the grid, row times cols plus column. Row 0 is the southern edge. */
  cells: number[]
  wind_mph: number[][]
  rain_in_x100: number[][]
  snow_in_x10: number[][]
}

/** A complete answer kept as a file, so it opens without waiting for any service. */
export interface SavedExample {
  trip: Trip
  plan: PlanAnswer
  heatmap: HeatmapAnswer
}

export type FormField = 'origin' | 'destination' | 'depart' | 'load' | 'every'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly fields: Partial<Record<FormField, string>> = {},
  ) {
    super(message)
  }
}

interface ErrorAnswer {
  error?: { code: string; message: string; fields?: Partial<Record<FormField, string>> }
}

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError('The server cannot be reached. Check your connection.', 'offline')
  }
  const answer = (await response.json().catch(() => null)) as (T & ErrorAnswer) | null
  if (response.ok && answer) return answer
  const { code = 'server', message = 'The server had a problem. Please try again.', fields } = answer?.error ?? {}
  throw new ApiError(message, code, fields)
}

const point = (place: Place) => `${place.lat},${place.lon}`

const ends = (origin: Place, destination: Place) => ({ origin: point(origin), destination: point(destination) })

const url = (path: string, params: Record<string, string>) =>
  `/api/${path}?${new URLSearchParams(params).toString()}`

export const placesUrl = (query: string) => url('places', { q: query })

export const routesUrl = (origin: Place, destination: Place) => url('routes', ends(origin, destination))

export const heatmapUrl = (trip: Trip) =>
  url('heatmap', { ...ends(trip.origin, trip.destination), depart: trip.depart, load: String(trip.loadLb) })

export const planUrl = (trip: Trip) =>
  url('plan', {
    ...ends(trip.origin, trip.destination),
    depart: trip.depart,
    load: String(trip.loadLb),
    every: String(trip.everyMi),
    ...(trip.withRests && { rests: '1' }),
  })
