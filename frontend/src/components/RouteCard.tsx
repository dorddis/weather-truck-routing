import { Box, ButtonBase, Stack, Typography } from '@mui/material'
import type { PlannedRoute, Route } from '../api'
import { dayTime, duration, miles } from '../format'
import { RiskStrip } from './RiskStrip'

interface Props {
  route: Route | PlannedRoute
  selected: boolean
  tag: string | undefined
  onSelect: (id: string) => void
}

export function RouteCard({ route, selected, tag, onSelect }: Props) {
  const plan = 'checkpoints' in route ? route : undefined
  const last = plan?.checkpoints.at(-1)
  return (
    <ButtonBase
      onClick={() => {
        onSelect(route.id)
      }}
      aria-pressed={selected}
      disableRipple
      sx={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        p: 1.75,
        borderRadius: 1,
        border: 2,
        borderColor: selected ? 'primary.main' : 'divider',
        bgcolor: 'background.paper',
        '&:hover': { borderColor: selected ? 'primary.main' : 'text.secondary' },
        '&:focus-visible': { outline: 3, outlineColor: 'primary.main', outlineOffset: 2 },
      }}
    >
      <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
        <Typography component="h3" variant="h3">
          Route {route.id}
        </Typography>
        {tag && (
          <Typography variant="caption" sx={{ fontWeight: 600, color: 'primary.dark' }}>
            {tag}
          </Typography>
        )}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {route.roads}
        {route.via && ` through ${route.via}`}
      </Typography>
      <Typography sx={{ mt: 0.75, fontWeight: 600 }}>
        {duration(route.duration_min)}, {miles(route.distance_mi)}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {route.rest_min > 0 && `Includes ${duration(route.rest_min)} of rest. `}
        {last && `Arrives ${dayTime(last.eta, last.timezone)}`}
      </Typography>
      {plan && (
        <Box sx={{ mt: 1.25 }}>
          <RiskStrip route={plan} />
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
            Average risk {plan.average_risk.toFixed(2)} (1 is Low, 5 is No Travel)
          </Typography>
        </Box>
      )}
    </ButtonBase>
  )
}
