import { Box, Typography } from '@mui/material'
import type { Checkpoint, PlanAnswer, PlannedRoute } from '../api'
import { dayTime, duration, inches, miles } from '../format'
import { LEVEL_NAMES } from '../risk'

/** What the ranking compared, per route, in words. */
const MEASURES: Record<string, (route: PlannedRoute) => string> = {
  'Fewest No Travel miles': (route) => miles(route.miles_by_level[4]),
  'Fewest Severe miles': (route) => miles(route.miles_by_level[3]),
  'Fewest High miles': (route) => miles(route.miles_by_level[2]),
  'Lowest average risk': (route) => route.average_risk.toFixed(2),
  'Shortest travel time': (route) => duration(route.duration_min),
}

function weatherAt({ wind_mph, rain_in, snow_in, level, wind_level, rain_level }: Checkpoint): string {
  if (wind_level === level) return `wind of ${wind_mph} mph`
  return rain_level === level ? `rain of ${inches(rain_in, 2)}` : `snow of ${inches(snow_in, 1)}`
}

/** Why the fastest route lost: the first thing in the ranking that is worse than on the best route. */
function drawback(route: PlannedRoute, best: PlannedRoute): string {
  const level = ([5, 4, 3] as const).find((l) => (route.miles_by_level[l - 1] ?? 0) > (best.miles_by_level[l - 1] ?? 0))
  if (level) return `${miles(route.miles_by_level[level - 1] ?? 0)} of ${LEVEL_NAMES[level]} risk`
  return `a higher average risk, ${route.average_risk.toFixed(2)}`
}

export function describe(plan: PlanAnswer): { title: string; lines: string[] } {
  const { order, can_travel, decided_by, fastest, extra_min, extra_mi } = plan.recommendation
  const find = (id: string | undefined) => plan.routes.find((route) => route.id === id)
  const best = find(order[0])
  if (!best) return { title: 'No recommendation', lines: [] }
  const second = find(order[1])
  const measure = decided_by ? MEASURES[decided_by] : undefined
  const lines: string[] = []

  if (!can_travel) {
    const stop = best.checkpoints.find((checkpoint) => checkpoint.level === 5)
    const all = plan.routes.length > 1 ? 'Every route has No Travel miles.' : 'The route has No Travel miles.'
    lines.push(
      stop
        ? `${all} Route ${best.id} has the fewest, ${miles(best.miles_by_level[4])}. It meets ${weatherAt(stop)} at mile ${Math.round(stop.mile)}, ${dayTime(stop.eta, stop.timezone)}.`
        : all,
      'Try a later departure.',
    )
    return { title: 'Do not leave at this time', lines }
  }

  if (second && decided_by && measure) {
    lines.push(`${decided_by}: ${measure(best)}, against ${measure(second)} on route ${second.id}.`)
  } else if (second) {
    lines.push(`Routes ${best.id} and ${second.id} score the same.`)
  } else {
    lines.push(`Its highest risk is ${LEVEL_NAMES[best.worst_level]}.`)
  }
  const quickest = find(fastest)
  if (quickest && quickest !== best) {
    const distance = `${miles(Math.abs(extra_mi))} ${extra_mi < 0 ? 'shorter' : 'longer'}`
    lines.push(
      `Route ${fastest} is the fastest but has ${drawback(quickest, best)}. Route ${best.id} takes ${duration(extra_min)} more and is ${distance}.`,
    )
  } else if (second && decided_by !== 'Shortest travel time') {
    lines.push('It is also the fastest route.')
  }
  return { title: `Take route ${best.id}`, lines }
}

export function Recommendation({ plan }: { plan: PlanAnswer }) {
  const { title, lines } = describe(plan)
  const stop = !plan.recommendation.can_travel
  return (
    <Box
      component="section"
      aria-labelledby="recommendation"
      sx={{ p: 2, borderRadius: 1, bgcolor: stop ? 'error.main' : 'primary.light', color: stop ? 'common.white' : 'text.primary' }}
    >
      <Typography id="recommendation" variant="h2">
        {title}
      </Typography>
      {lines.map((line) => (
        <Typography key={line} variant="body2" sx={{ mt: 0.75 }}>
          {line}
        </Typography>
      ))}
    </Box>
  )
}
