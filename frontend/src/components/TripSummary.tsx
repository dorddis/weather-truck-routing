import { Button, Stack, Typography } from '@mui/material'
import type { Trip } from '../api'
import { pounds, shortName } from '../format'

/** "2026-12-25T06:00" as "Fri, Dec 25, 6:00 AM". It is a wall clock time, so no zone is applied. */
const wallTime = (depart: string) =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`${depart}Z`))

export function TripSummary({ trip, onEdit }: { trip: Trip; onEdit: () => void }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
      <div>
        <Typography variant="h3" component="h2">
          {shortName(trip.origin.label)} to {shortName(trip.destination.label)}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Leaves {wallTime(trip.depart)} with {pounds(trip.loadLb)}, checked every {trip.everyMi} mi
          {trip.withRests && ', with rest stops'}
        </Typography>
      </div>
      <Button size="small" variant="outlined" onClick={onEdit} sx={{ flexShrink: 0 }}>
        Edit trip
      </Button>
    </Stack>
  )
}
