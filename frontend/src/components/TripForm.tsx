import {
  Button,
  FormControl,
  FormControlLabel,
  FormHelperText,
  FormLabel,
  InputAdornment,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material'
import { type SubmitEvent, useState } from 'react'
import type { FormField, Place, Trip } from '../api'
import { shortName, tomorrowMorning } from '../format'
import { PlaceField } from './PlaceField'

interface Props {
  initial: Trip | undefined
  errors: Partial<Record<FormField, string>>
  onEnds: (origin: Place | null, destination: Place | null) => void
  onSubmit: (trip: Trip) => void
}

const DISTANCES = [10, 25, 50] as const
const MAX_LOAD_LB = 100_000

export function TripForm({ initial, errors, onEnds, onSubmit }: Props) {
  const [origin, setOrigin] = useState<Place | null>(initial?.origin ?? null)
  const [destination, setDestination] = useState<Place | null>(initial?.destination ?? null)
  const [depart, setDepart] = useState(initial?.depart ?? tomorrowMorning)
  const [load, setLoad] = useState(String(initial?.loadLb ?? 35_000))
  const [everyMi, setEveryMi] = useState<Trip['everyMi']>(initial?.everyMi ?? 25)
  const [withRests, setWithRests] = useState(initial?.withRests ?? false)
  const [missing, setMissing] = useState<Partial<Record<FormField, string>>>({})
  const problems = { ...errors, ...missing }

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    const loadLb = load.trim() === '' ? NaN : Number(load.replaceAll(',', ''))
    const loadIsValid = loadLb >= 0 && loadLb <= MAX_LOAD_LB
    setMissing({
      ...(!origin && { origin: 'Choose a place from the list.' }),
      ...(!destination && { destination: 'Choose a place from the list.' }),
      ...(!depart && { depart: 'Choose a departure time.' }),
      ...(!loadIsValid && { load: 'Enter a load from 0 to 100,000 lb.' }),
    })
    if (origin && destination && depart && loadIsValid) {
      onSubmit({ origin, destination, depart, loadLb, everyMi, withRests })
    }
  }

  return (
    <Stack component="form" onSubmit={submit} noValidate spacing={2} aria-label="Trip">
      <PlaceField
        label="From"
        value={origin}
        onChange={(place) => {
          setOrigin(place)
          onEnds(place, destination)
        }}
        error={problems.origin}
      />
      <PlaceField
        label="To"
        value={destination}
        onChange={(place) => {
          setDestination(place)
          onEnds(origin, place)
        }}
        error={problems.destination}
      />
      <TextField
        label="Departure"
        type="datetime-local"
        value={depart}
        onChange={(event) => {
          setDepart(event.target.value)
        }}
        error={Boolean(problems.depart)}
        helperText={problems.depart ?? (origin ? `Local time in ${shortName(origin.label)}` : 'Local time at the start')}
        slotProps={{ inputLabel: { shrink: true } }}
      />
      <TextField
        label="Load weight"
        value={load}
        onChange={(event) => {
          setLoad(event.target.value)
        }}
        error={Boolean(problems.load)}
        helperText={problems.load ?? 'Wind limits are stricter above 30,000 lb and 40,000 lb'}
        slotProps={{
          input: { endAdornment: <InputAdornment position="end">lb</InputAdornment> },
          htmlInput: { inputMode: 'numeric' },
        }}
      />
      <FormControl error={Boolean(problems.every)}>
        <FormLabel id="every-label" sx={{ mb: 0.75, typography: 'body2' }}>
          Check the weather every
        </FormLabel>
        <ToggleButtonGroup
          exclusive
          fullWidth
          size="small"
          color="primary"
          value={everyMi}
          onChange={(_, value: Trip['everyMi'] | null) => {
            if (value) setEveryMi(value)
          }}
          aria-labelledby="every-label"
        >
          {DISTANCES.map((distance) => (
            <ToggleButton key={distance} value={distance}>
              {distance} miles
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        {problems.every && <FormHelperText>{problems.every}</FormHelperText>}
      </FormControl>
      <FormControlLabel
        control={
          <Switch
            checked={withRests}
            onChange={(event) => {
              setWithRests(event.target.checked)
            }}
          />
        }
        label="Add a 10 h rest after every 11 h of driving"
        slotProps={{ typography: { variant: 'body2' } }}
      />
      <Button type="submit" variant="contained" size="large">
        Compare routes
      </Button>
    </Stack>
  )
}
