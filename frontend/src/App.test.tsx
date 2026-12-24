import { ThemeProvider } from '@mui/material'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import savedFile from '../public/examples/cheyenne-salt-lake-city.json'
import type { SavedExample } from './api'
import { App } from './App'
import { theme } from './theme'

// jsdom has no WebGL. The map is checked in a real browser instead.
vi.mock('./components/RouteMap', () => ({ default: () => <div>map</div> }))

const example = savedFile as unknown as SavedExample
const { origin, destination } = example.trip

type Answer = [status: number, body: unknown]
let answers: Record<string, Answer>
let requests: string[]

const failure = (code: string, message: string, fields?: Record<string, string>): unknown => ({
  error: { code, message, fields },
})

beforeEach(() => {
  requests = []
  answers = {
    '/api/routes': [200, { profile: 'truck', note: null, routes: example.plan.routes }],
    '/api/plan': [200, example.plan],
    '/api/heatmap': [200, example.heatmap],
    '/examples/': [200, example],
  }
  vi.spyOn(window, 'fetch').mockImplementation((input) => {
    const url = input as string
    requests.push(url)
    if (url.startsWith('/api/places')) {
      const query = new URLSearchParams(url.split('?')[1]).get('q') ?? ''
      const places = [origin, destination].filter(({ label }) => label.toLowerCase().includes(query.toLowerCase()))
      return Promise.resolve(Response.json({ places }))
    }
    const [status, body] = Object.entries(answers).find(([path]) => url.startsWith(path))?.[1] ?? [404, {}]
    return Promise.resolve(Response.json(body, { status }))
  })
})

function open() {
  render(
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <App />
      </QueryClientProvider>
    </ThemeProvider>,
  )
  return userEvent.setup()
}

async function planTrip(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('From'), 'Cheyenne')
  await user.click(await screen.findByRole('option', { name: origin.label }))
  await user.type(screen.getByLabelText('To'), 'Salt Lake')
  await user.click(await screen.findByRole('option', { name: destination.label }))
  await user.click(screen.getByRole('button', { name: 'Compare routes' }))
}

it('plans a trip from the form', async () => {
  const user = open()
  await planTrip(user)
  expect(await screen.findByRole('heading', { name: 'Take route C' })).toBeVisible()
  const plan = requests.find((url) => url.startsWith('/api/plan')) ?? ''
  const sent = new URLSearchParams(plan.split('?')[1])
  expect(sent.get('origin')).toBe(`${origin.lat},${origin.lon}`)
  expect(sent.get('load')).toBe('35000')
  expect(sent.get('every')).toBe('25')
})

it('says why the fastest route lost and what the safer one costs', async () => {
  const user = open()
  await user.click(screen.getByRole('button', { name: /Cheyenne to Salt Lake City/ }))
  const box = await screen.findByRole('region', { name: 'Take route C' })
  expect(within(box).getByText(/Route A is the fastest but has 25 mi of No Travel risk/)).toBeVisible()
  expect(within(box).getByText(/Route C takes 3 h 7 min more and is 185 mi longer/)).toBeVisible()
})

it('labels an example as saved, with its date, and asks no service', async () => {
  const user = open()
  await user.click(screen.getByRole('button', { name: /Cheyenne to Salt Lake City/ }))
  expect(await screen.findByText(/Saved result from December \d+, 2026/)).toBeVisible()
  expect(requests.every((url) => url.startsWith('/examples/'))).toBe(true)
})

it('shows the checkpoints of the route that is picked', async () => {
  const user = open()
  await user.click(screen.getByRole('button', { name: /Cheyenne to Salt Lake City/ }))
  await user.click(await screen.findByRole('button', { name: /^Route A/ }))
  const table = screen.getByRole('region', { name: 'Checkpoints on route A' })
  expect(within(table).getAllByRole('row')).toHaveLength(1 + (example.plan.routes[0]?.checkpoints.length ?? 0))
  expect(within(table).getByText('No Travel')).toBeVisible()
})

it('moves through time without asking the server', async () => {
  const user = open()
  await user.click(screen.getByRole('button', { name: /Cheyenne to Salt Lake City/ }))
  const slider = await screen.findByRole('slider', { name: 'Hours after departure' })
  const before = requests.length
  slider.focus()
  await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}')
  expect(screen.getByText(/3 h after departure/)).toBeVisible()
  expect(requests).toHaveLength(before)
})

it('keeps the routes but gives no advice when the weather is missing', async () => {
  answers['/api/plan'] = [502, failure('service_down', 'Weather is not answering.')]
  answers['/api/heatmap'] = [502, failure('service_down', 'Weather is not answering.')]
  const user = open()
  await planTrip(user)
  expect(await screen.findByText(/The risk is not calculated, so no route is recommended/)).toBeVisible()
  expect(screen.queryByText(/Take route/)).toBeNull()
  expect(screen.getByText(/No heatmap/)).toBeVisible()
  expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(2)
})

it('puts an input problem next to its field', async () => {
  const message = 'The departure time has passed.'
  answers['/api/plan'] = [400, failure('invalid_input', message, { depart: message })]
  const user = open()
  await planTrip(user)
  await waitFor(() => {
    expect(screen.getByLabelText('Departure')).toHaveAccessibleDescription(message)
  })
})

it('asks for the missing places before it sends anything', async () => {
  const user = open()
  await user.click(screen.getByRole('button', { name: 'Compare routes' }))
  expect(screen.getAllByText('Choose a place from the list.')).toHaveLength(2)
  expect(requests).toHaveLength(0)
})

it('says when a place is not found', async () => {
  const user = open()
  await user.type(screen.getByLabelText('From'), 'Qwertyville')
  expect(await screen.findByText('No place found for "Qwertyville"')).toBeVisible()
})
