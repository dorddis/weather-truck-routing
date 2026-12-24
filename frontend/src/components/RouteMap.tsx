import 'maplibre-gl/dist/maplibre-gl.css'
import '../map.css'
import { Alert, Box } from '@mui/material'
import {
  type CanvasSource,
  type ExpressionSpecification,
  type GeoJSONSource,
  Map as MapLibre,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Checkpoint, HeatmapAnswer, PlannedRoute, Route } from '../api'
import { duration, fullTime, inches, miles } from '../format'
import { bounds, labelPoints, positionAt, slice, verticalShifts } from '../geometry'
import { type HeatMode, HeatRenderer, HOUR_MS } from '../heat'
import { LEVEL_COLORS, LEVEL_NAMES } from '../risk'
import { theme } from '../theme'

setWorkerUrl(workerUrl)

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
const PLAIN_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': theme.palette.background.default } }],
}
const UNITED_STATES: [number, number, number, number] = [-122, 27, -72, 48]
const INK = theme.palette.text.primary
const PAPER = theme.palette.background.paper
const SMALL_MAP_PX = 600
const LABEL_OFFSET_PX = 10
const NO_FEATURES: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

interface Props {
  routes: (Route | PlannedRoute)[]
  selected: string | undefined
  onSelect: (id: string) => void
  heatmap: HeatmapAnswer | undefined
  mode: HeatMode
  /** Hours since departure. The map glides to a new value. */
  hour: number
}

const isPlanned = (route: Route | PlannedRoute): route is PlannedRoute => 'checkpoints' in route

function lineFeatures(route: Route | PlannedRoute): GeoJSON.Feature[] {
  const parts = isPlanned(route)
    ? route.checkpoints.map(({ from_mile, to_mile, level }) => ({ from_mile, to_mile, level }))
    : [{ from_mile: 0, to_mile: route.distance_mi, level: 0 }]
  return parts.map(({ from_mile, to_mile, level }) => ({
    type: 'Feature',
    properties: { route: route.id, level },
    geometry: { type: 'LineString', coordinates: slice(route.path, from_mile, to_mile) },
  }))
}

function pointFeatures(route: Route | PlannedRoute): GeoJSON.Feature[] {
  if (!isPlanned(route)) return []
  return route.checkpoints.map((checkpoint, index) => ({
    type: 'Feature',
    properties: { route: route.id, index, level: checkpoint.level },
    geometry: { type: 'Point', coordinates: [checkpoint.lon, checkpoint.lat] },
  }))
}

const LEVEL_COLOR: ExpressionSpecification = [
  'match',
  ['get', 'level'],
  1,
  LEVEL_COLORS[1],
  2,
  LEVEL_COLORS[2],
  3,
  LEVEL_COLORS[3],
  4,
  LEVEL_COLORS[4],
  5,
  LEVEL_COLORS[5],
  theme.palette.grey[600],
]

function addLayers(map: MapLibre): void {
  map.addSource('routes', { type: 'geojson', data: NO_FEATURES })
  map.addSource('checkpoints', { type: 'geojson', data: NO_FEATURES })
  const belowLabels = map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  map.addLayer({ id: 'route-edge', type: 'line', source: 'routes', layout: round }, belowLabels)
  map.addLayer(
    { id: 'route-line', type: 'line', source: 'routes', layout: round, paint: { 'line-color': LEVEL_COLOR } },
    belowLabels,
  )
  map.addLayer({
    id: 'checkpoints',
    type: 'circle',
    source: 'checkpoints',
    paint: { 'circle-color': LEVEL_COLOR, 'circle-stroke-color': PAPER },
  })
}

function showSelection(map: MapLibre, selected: string | undefined): void {
  const pick = (yes: number | string, no: number | string): ExpressionSpecification => [
    'case',
    ['==', ['get', 'route'], selected ?? ''],
    yes,
    no,
  ]
  const order = pick(1, 0)
  map.setLayoutProperty('route-edge', 'line-sort-key', order)
  map.setLayoutProperty('route-line', 'line-sort-key', order)
  map.setLayoutProperty('checkpoints', 'circle-sort-key', order)
  map.setPaintProperty('route-edge', 'line-color', pick(INK, PAPER))
  map.setPaintProperty('route-edge', 'line-width', pick(8.5, 6))
  map.setPaintProperty('route-line', 'line-width', pick(5, 3.5))
  map.setPaintProperty('checkpoints', 'circle-radius', pick(5.5, 3))
  map.setPaintProperty('checkpoints', 'circle-stroke-width', pick(1.5, 0.75))
}

function element(tag: string, text: string, parent?: HTMLElement): HTMLElement {
  const made = document.createElement(tag)
  made.textContent = text
  parent?.append(made)
  return made
}

function popupContent(route: PlannedRoute, checkpoint: Checkpoint): HTMLElement {
  const { wind_mph, gust_mph, rain_in, snow_in, wind_level, rain_level, snow_level } = checkpoint
  const box = document.createElement('div')
  box.className = 'map-popup'
  element('h4', `Route ${route.id}, mile ${Math.round(checkpoint.mile)}: ${LEVEL_NAMES[checkpoint.level]}`, box)
  element('div', fullTime(checkpoint.eta, checkpoint.timezone), box)
  const list = element('dl', '', box)
  const gusts = gust_mph === null ? '' : `, gusts ${Math.round(gust_mph)}`
  const rows = [
    ['Wind', `${wind_mph} mph${gusts}`, LEVEL_NAMES[wind_level]],
    ['Rain', inches(rain_in, 2), LEVEL_NAMES[rain_level]],
    ['Snow', inches(snow_in, 2), LEVEL_NAMES[snow_level]],
  ] as const
  for (const [name, value, level] of rows) {
    element('dt', name, list)
    element('dd', value, list)
    element('dd', level, list)
  }
  return box
}

export default function RouteMap({ routes, selected, onSelect, heatmap, mode, hour }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibre>()
  const [problem, setProblem] = useState<string>()
  const shownHour = useRef(hour)

  // One map for the life of the page.
  useEffect(() => {
    const node = container.current
    if (!node) return
    const abort = new AbortController()
    let made: MapLibre | undefined
    const start = async () => {
      let style: StyleSpecification
      try {
        const response = await fetch(STYLE_URL, { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]) })
        if (!response.ok) throw new Error(`status ${response.status}`)
        style = (await response.json()) as StyleSpecification
      } catch {
        if (abort.signal.aborted) return
        style = PLAIN_STYLE
        setProblem('The background map is not available right now. Routes and weather still work.')
      }
      try {
        made = new MapLibre({
          container: node,
          style,
          bounds: UNITED_STATES,
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          maxZoom: 14,
        })
      } catch {
        setProblem('This browser cannot show the map, because WebGL is switched off. The table still works.')
        return
      }
      const created = made
      created.touchZoomRotate.disableRotation()
      created.addControl(new NavigationControl({ showCompass: false }), 'top-right')
      created.addControl(new ScaleControl({ unit: 'imperial' }), 'bottom-left')
      created.once('idle', () => {
        // On a phone the open credits would cover the map. The button to open them stays.
        if (node.clientWidth < SMALL_MAP_PX) {
          node.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
        }
      })
      created.once('style.load', () => {
        addLayers(created)
        setMap(created)
      })
    }
    void start()
    return () => {
      abort.abort()
      made?.remove()
      setMap(undefined)
    }
  }, [])

  // Lines and checkpoints.
  useEffect(() => {
    if (!map) return
    const collection = (features: GeoJSON.Feature[]) => ({ type: 'FeatureCollection' as const, features })
    void map.getSource<GeoJSONSource>('routes')?.setData(collection(routes.flatMap(lineFeatures)))
    void map.getSource<GeoJSONSource>('checkpoints')?.setData(collection(routes.flatMap(pointFeatures)))
  }, [map, routes])

  // Move the camera only when the roads change, not when the weather arrives.
  const roads = routes.map((route) => `${route.id}:${route.path[0]?.join()}:${route.distance_mi}`).join('|')
  const latestRoutes = useRef(routes)
  useEffect(() => {
    latestRoutes.current = routes
  }, [routes])
  useEffect(() => {
    if (!map || !roads) return
    const fit = () => {
      const small = map.getContainer().clientWidth < SMALL_MAP_PX
      map.fitBounds(bounds(latestRoutes.current.map((route) => route.path)), {
        padding: small ? 36 : { top: 60, bottom: 60, left: 70, right: 90 },
        duration: 0,
      })
    }
    fit()
    // The time slider appears later and makes the map shorter. Fit again, unless the user moved the map.
    const resize = map.on('resize', fit)
    const move = map.on('movestart', (event) => {
      if ('originalEvent' in event && event.originalEvent instanceof UIEvent) resize.unsubscribe()
    })
    return () => {
      resize.unsubscribe()
      move.unsubscribe()
    }
  }, [map, roads])

  useEffect(() => {
    if (map) showSelection(map, selected)
  }, [map, selected, routes])

  // Route labels, and trucks that follow the time slider.
  const trucks = useRef<{ marker: Marker; path: Route['path'] }[]>([])
  useEffect(() => {
    if (!map) return
    const paths = routes.map((route) => route.path)
    const places = labelPoints(paths)
    const [west, , east] = bounds(paths)
    const labels = routes.map((route, i) => {
      const label = document.createElement('button')
      label.type = 'button'
      label.className = 'map-label'
      element('b', route.id, label)
      element('span', duration(route.duration_min), label)
      element('span', miles(route.distance_mi), label).className = 'map-label-miles'
      label.setAttribute('aria-pressed', String(route.id === selected))
      label.addEventListener('click', () => {
        onSelect(route.id)
      })
      const place = places[i] ?? [0, 0]
      // Labels point to the middle of the map, so they are not cut off at its edge.
      const toTheLeft = place[0] > (west + east) / 2
      const marker = new Marker({ element: label, anchor: toTheLeft ? 'right' : 'left' }).setLngLat(place).addTo(map)
      return { marker, label, toTheLeft, isSelected: route.id === selected }
    })
    const spread = () => {
      const inOrder = labels.toSorted((a, b) => Number(b.isSelected) - Number(a.isSelected))
      const shifts = verticalShifts(
        inOrder.map(({ marker, label, toTheLeft }) => {
          const { x, y } = map.project(marker.getLngLat())
          const { offsetWidth: width, offsetHeight: height } = label
          return { left: toTheLeft ? x - LABEL_OFFSET_PX - width : x + LABEL_OFFSET_PX, top: y - height / 2, width, height }
        }),
      )
      inOrder.forEach(({ marker, toTheLeft }, i) => {
        marker.setOffset([toTheLeft ? -LABEL_OFFSET_PX : LABEL_OFFSET_PX, shifts[i] ?? 0])
      })
    }
    spread()
    const moved = map.on('moveend', spread)
    trucks.current = routes.filter(isPlanned).map((route) => {
      const truck = document.createElement('div')
      truck.className = 'map-truck'
      truck.textContent = route.id
      truck.dataset.selected = String(route.id === selected)
      const at = positionAt(route.path, 3, shownHour.current * 60)
      return { marker: new Marker({ element: truck }).setLngLat(at).addTo(map), path: route.path }
    })
    return () => {
      moved.unsubscribe()
      labels.forEach(({ marker }) => marker.remove())
      trucks.current.forEach(({ marker }) => marker.remove())
      trucks.current = []
    }
  }, [map, routes, selected, onSelect])

  // Details of a checkpoint on hover or tap.
  useEffect(() => {
    if (!map) return
    const popup = new Popup({ closeButton: false, maxWidth: '300px', offset: 10 })
    const show = (event: { features?: GeoJSON.Feature[] }) => {
      const { route: id, index } = (event.features?.[0]?.properties ?? {}) as { route?: string; index?: number }
      const route = routes.find((candidate) => candidate.id === id)
      const checkpoint = route && isPlanned(route) ? route.checkpoints[index ?? -1] : undefined
      if (!route || !isPlanned(route) || !checkpoint) return
      map.getCanvas().style.cursor = 'pointer'
      popup.setLngLat([checkpoint.lon, checkpoint.lat]).setDOMContent(popupContent(route, checkpoint)).addTo(map)
    }
    const hide = () => {
      map.getCanvas().style.cursor = ''
      popup.remove()
    }
    const subscriptions = [
      map.on('mousemove', 'checkpoints', show),
      map.on('mouseleave', 'checkpoints', hide),
      map.on('click', 'checkpoints', show),
      map.on('click', 'route-line', (event) => {
        const id = (event.features?.[0]?.properties as { route?: string } | undefined)?.route
        if (id) onSelect(id)
      }),
    ]
    return () => {
      subscriptions.forEach((subscription) => {
        subscription.unsubscribe()
      })
      hide()
    }
  }, [map, routes, onSelect])

  const renderer = useMemo(
    () => (heatmap && routes.length > 0 ? new HeatRenderer(heatmap, routes.map((route) => route.path)) : undefined),
    // The corridor depends on the roads only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [heatmap, roads],
  )

  useEffect(() => {
    if (!map || !renderer) return
    const { west, east, south, north } = renderer.corners
    map.addSource('heat', {
      type: 'canvas',
      canvas: renderer.canvas,
      animate: false,
      coordinates: [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ],
    })
    map.addLayer(
      { id: 'heat', type: 'raster', source: 'heat', paint: { 'raster-fade-duration': 0 } },
      'route-edge',
    )
    return () => {
      // React also runs this after the map itself is gone.
      if (!map.getLayer('heat')) return
      map.removeLayer('heat')
      map.removeSource('heat')
    }
  }, [map, renderer])

  // Glide from the hour on screen to the new one. Only the canvas is redrawn, nothing is loaded.
  useEffect(() => {
    if (!map) return
    const source = map.getSource<CanvasSource>('heat')
    const from = shownHour.current
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const length = still ? 0 : HOUR_MS
    let started: number | undefined
    let frame = 0
    const step = (now: number) => {
      started ??= now
      const part = length === 0 ? 1 : Math.min((now - started) / length, 1)
      shownHour.current = from + (hour - from) * part
      renderer?.draw(mode, shownHour.current)
      for (const { marker, path } of trucks.current) marker.setLngLat(positionAt(path, 3, shownHour.current * 60))
      if (part < 1) frame = requestAnimationFrame(step)
      else {
        source?.pause()
        map.triggerRepaint()
      }
    }
    source?.play()
    frame = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [map, renderer, mode, hour])

  return (
    <Box sx={{ position: 'relative', width: '100%', height: '100%', bgcolor: 'background.default' }}>
      <Box
        ref={container}
        role="region"
        aria-label="Map with the routes, their checkpoints and the weather"
        sx={{ position: 'absolute', inset: 0 }}
      />
      {problem && (
        <Alert severity="warning" sx={{ position: 'absolute', top: 12, left: 12, right: 60, zIndex: 2 }}>
          {problem}
        </Alert>
      )}
    </Box>
  )
}

