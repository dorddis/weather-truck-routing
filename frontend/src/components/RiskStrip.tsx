import { Box, Stack } from '@mui/material'
import type { PlannedRoute } from '../api'
import { miles } from '../format'
import { LEVEL_COLORS, LEVEL_NAMES, LEVELS } from '../risk'

/** The route from start to end, coloured by risk, with the miles per level written out. */
export function RiskStrip({ route }: { route: PlannedRoute }) {
  return (
    <>
      <Box sx={{ display: 'flex', height: 10, borderRadius: 0.5, overflow: 'hidden' }} aria-hidden>
        {route.checkpoints.map(({ mile, from_mile, to_mile, level }) => (
          <Box key={mile} sx={{ flexGrow: to_mile - from_mile, flexBasis: 0, bgcolor: LEVEL_COLORS[level] }} />
        ))}
      </Box>
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', columnGap: 1.75, rowGap: 0.25, mt: 0.75 }}>
        {LEVELS.map((level) => {
          const length = route.miles_by_level[level - 1] ?? 0
          return length > 0 ? <LevelTag key={level} color={LEVEL_COLORS[level]} text={`${LEVEL_NAMES[level]} ${miles(length)}`} /> : null
        })}
      </Stack>
    </>
  )
}

export function LevelTag({ color, text }: { color: string; text: string }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, typography: 'caption', whiteSpace: 'nowrap' }}>
      <Box component="span" aria-hidden sx={{ width: 11, height: 11, borderRadius: 0.4, bgcolor: color, flexShrink: 0 }} />
      {text}
    </Box>
  )
}
