import { Alert, Box, Button, LinearProgress, Skeleton, Stack, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import {
  ApiError,
  getJson,
  type HeatmapAnswer,
  heatmapUrl,
  type Place,
  type PlanAnswer,
  planUrl,
  type RoutesAnswer,
  routesUrl,
  type SavedExample,
  type Trip,
} from './api'
import { CheckpointTable } from './components/CheckpointTable'
import { Examples } from './components/Examples'
import { Problem } from './components/Problem'
import { Recommendation } from './components/Recommendation'
import { RouteCard } from './components/RouteCard'
import { TimeSlider } from './components/TimeSlider'
import { TripForm } from './components/TripForm'
import { TripSummary } from './components/TripSummary'
import { type ExampleId, EXAMPLES, exampleUrl } from './examples'
import { day, tomorrowMorning } from './format'
import type { HeatMode } from './heat'

const RouteMap = lazy(() => import('./components/RouteMap'))

const FORECAST_FRESH_MS = 15 * 60 * 1000
const NO_ROUTES: RoutesAnswer['routes'] = []

type Request = { kind: 'none' } | { kind: 'saved'; id: ExampleId } | { kind: 'live'; trip: Trip }

export function App() {
  const [request, setRequest] = useState<Request>({ kind: 'none' })
  const [ends, setEnds] = useState<{ origin: Place; destination: Place }>()
  const [editing, setEditing] = useState(true)
  const [chosen, setChosen] = useState<string>()
  const [hour, setHour] = useState(0)
  const [mode, setMode] = useState<HeatMode>('worst')

  const panel = useRef<HTMLElement>(null)

  const live = request.kind === 'live' ? request.trip : undefined
  const savedId = request.kind === 'saved' ? request.id : undefined

  const saved = useQuery({
    queryKey: ['saved', savedId],
    queryFn: ({ signal }) => getJson<SavedExample>(exampleUrl(savedId ?? EXAMPLES[0].id), signal),
    enabled: savedId !== undefined,
    staleTime: Infinity,
  })
  // The roads are asked for as soon as both places are known, before the form is sent.
  const roads = useQuery({
    queryKey: ['routes', ends && routesUrl(ends.origin, ends.destination)],
    queryFn: ({ signal }) => {
      if (!ends) throw new Error('Two places are needed.')
      return getJson<RoutesAnswer>(routesUrl(ends.origin, ends.destination), signal)
    },
    enabled: ends !== undefined && savedId === undefined,
    staleTime: Infinity,
  })
  const plan = useQuery({
    queryKey: ['plan', live && planUrl(live)],
    queryFn: ({ signal }) => {
      if (!live) throw new Error('A trip is needed.')
      return getJson<PlanAnswer>(planUrl(live), signal)
    },
    enabled: live !== undefined,
    staleTime: FORECAST_FRESH_MS,
  })
  const heatmap = useQuery({
    queryKey: ['heatmap', live && heatmapUrl(live)],
    queryFn: ({ signal }) => {
      if (!live) throw new Error('A trip is needed.')
      return getJson<HeatmapAnswer>(heatmapUrl(live), signal)
    },
    enabled: live !== undefined,
    staleTime: FORECAST_FRESH_MS,
  })

  const trip = live ?? saved.data?.trip
  const result = savedId ? saved.data?.plan : plan.data
  const heat = savedId ? saved.data?.heatmap : heatmap.data
  const drawn = result ?? (savedId ? undefined : roads.data)
  const routes = drawn?.routes ?? NO_ROUTES
  const order = result?.recommendation.order ?? routes.map((route) => route.id)
  const best = result?.recommendation.order[0]
  const selected = routes.find((route) => route.id === chosen)?.id ?? best ?? routes[0]?.id
  const selectedPlan = result?.routes.find((route) => route.id === selected)

  const show = (next: Request) => {
    setRequest(next)
    setEditing(false)
    setChosen(undefined)
    setHour(0)
    // The page scrolls on a phone, the panel on a desktop.
    document.documentElement.scrollTop = 0
    if (panel.current) panel.current.scrollTop = 0
  }
  const planLive = (next: Trip) => {
    setEnds({ origin: next.origin, destination: next.destination })
    show({ kind: 'live', trip: next })
  }
  const select = useCallback((id: string) => {
    setChosen(id)
  }, [])

  // A wrong input belongs next to its field, so the form opens again.
  const inputProblem = plan.error instanceof ApiError && plan.error.code === 'invalid_input' ? plan.error : undefined
  const roadProblem = roads.error instanceof ApiError && roads.error.code === 'invalid_input' ? undefined : roads.error
  const formOpen = editing || Boolean(inputProblem)
  const planned = request.kind !== 'none' && !formOpen
  const loading = plan.isFetching || saved.isFetching || roads.isFetching

  return (
    <Box
      sx={{
        display: 'grid',
        minHeight: '100dvh',
        height: { md: '100dvh' },
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '440px minmax(0, 1fr)' },
        gridTemplateRows: { xs: 'auto auto 1fr', md: 'auto minmax(0, 1fr)' },
        gridTemplateAreas: {
          xs: planned ? '"header" "map" "panel"' : '"header" "panel" "map"',
          md: '"header map" "panel map"',
        },
      }}
    >
      <Box component="header" sx={{ gridArea: 'header', px: 2.5, py: 1.75, bgcolor: 'secondary.main', color: 'secondary.contrastText' }}>
        <Typography variant="h1">Weather-Aware Truck Routing</Typography>
      </Box>

      <Box component="main" ref={panel} sx={{ gridArea: 'panel', position: 'relative', overflowY: { md: 'auto' }, px: 2.5, py: 2.5 }}>
        {loading && (
          <LinearProgress aria-label="Loading" sx={{ position: { xs: 'absolute', md: 'sticky' }, top: { xs: 0, md: -20 }, left: 0, right: 0, mx: { md: -2.5 }, mt: { md: -2.5 } }} />
        )}
        <Stack spacing={3}>
          {trip && !formOpen ? (
            <TripSummary
              trip={trip}
              onEdit={() => {
                setEditing(true)
              }}
            />
          ) : (
            <TripForm
              key={trip ? planUrl(trip) : 'new'}
              initial={trip}
              errors={inputProblem?.fields ?? {}}
              onEnds={(origin, destination) => {
                setRequest({ kind: 'none' })
                setChosen(undefined)
                setEnds(origin && destination ? { origin, destination } : undefined)
              }}
              onSubmit={planLive}
            />
          )}
          {formOpen && (
            <Examples
              onPick={(id) => {
                show({ kind: 'saved', id })
              }}
            />
          )}

          {planned && savedId && result && trip && (
            <Alert
              severity="info"
              variant="outlined"
              icon={false}
              action={
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    planLive({ ...trip, depart: tomorrowMorning() })
                  }}
                >
                  Run it live
                </Button>
              }
            >
              Saved result from {day(result.computed_at)}
            </Alert>
          )}
          {saved.error && savedId && <Problem text={saved.error.message} onRetry={() => void saved.refetch()} />}
          {roadProblem && !result && !savedId && (
            <Problem
              text={roadProblem.message}
              onRetry={() => {
                void roads.refetch()
                if (live) {
                  void plan.refetch()
                  void heatmap.refetch()
                }
              }}
            />
          )}
          {plan.error && live && !inputProblem && !roads.error && (
            <Problem
              text={`${plan.error.message} The risk is not calculated, so no route is recommended.`}
              onRetry={() => void plan.refetch()}
            />
          )}
          {planned && loading && !result && <Waiting />}
          {planned && result && <Recommendation plan={result} />}

          {drawn && (
            <section aria-label="Routes">
              <Stack spacing={1.25}>
                {routes.toSorted((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map((route) => (
                  <RouteCard
                    key={route.id}
                    route={route}
                    selected={route.id === selected}
                    tag={tagOf(route.id, result)}
                    onSelect={select}
                  />
                ))}
              </Stack>
              <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 1.25 }}>
                {drawn.note && `${drawn.note} `}
                {drawn.profile === 'truck'
                  ? 'Routes are for a truck 13 ft 6 in high, 8 ft 6 in wide and 72 ft long, weighing 80,000 lb.'
                  : 'Routes are for cars. Check bridge heights and truck limits yourself.'}
              </Typography>
            </section>
          )}
          {planned && selectedPlan && <CheckpointTable route={selectedPlan} />}
          {planned && result && (
            <Typography variant="caption" component="p" color="text.secondary">
              Weather by {result.weather_source}
              {heat && heat.weather_source !== result.weather_source && `, heatmap by ${heat.weather_source}`}, loaded {new Date(result.computed_at).toLocaleString('en-US')}. This is a
              planning aid. Follow road closures and official warnings.
            </Typography>
          )}
        </Stack>
      </Box>

      <Box sx={{ gridArea: 'map', display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, borderLeft: { md: 1 }, borderColor: { md: 'divider' } }}>
        <Box sx={{ height: { xs: '50dvh', md: 'auto' }, minHeight: { xs: 300, md: 0 }, flexGrow: { md: 1 } }}>
          <Suspense fallback={<Skeleton variant="rectangular" height="100%" />}>
            <RouteMap
              routes={routes}
              selected={selected}
              onSelect={select}
              heatmap={planned ? heat : undefined}
              mode={mode}
              hour={hour}
            />
          </Suspense>
        </Box>
        {planned && heat && trip && (
          <TimeSlider
            departure={heat.departure}
            timezone={trip.origin.timezone}
            lastHour={heat.hours}
            hour={hour}
            onHour={setHour}
            mode={mode}
            onMode={setMode}
          />
        )}
        {planned && heatmap.error && live && !roads.error && (
          <Problem text={`No heatmap. ${heatmap.error.message}`} onRetry={() => void heatmap.refetch()} />
        )}
      </Box>
    </Box>
  )
}

function tagOf(id: string, plan: PlanAnswer | undefined): string | undefined {
  if (!plan) return undefined
  const { order, can_travel, fastest } = plan.recommendation
  const names = [can_travel && order[0] === id && 'Recommended', plan.routes.length > 1 && fastest === id && 'Fastest']
  return names.filter(Boolean).join(', ') || undefined
}

function Waiting() {
  return (
    <Stack spacing={1.25} role="status" aria-label="Comparing routes">
      <Skeleton variant="rounded" height={104} />
      <Skeleton variant="rounded" height={148} />
    </Stack>
  )
}
