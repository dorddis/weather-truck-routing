import { Box, Button, Slider, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import { fullTime } from '../format'
import { type HeatMode, HOUR_MS } from '../heat'
import { LEVEL_COLORS, LEVEL_NAMES, LEVELS } from '../risk'
import { LevelTag } from './RiskStrip'

interface Props {
  departure: string
  timezone: string
  lastHour: number
  hour: number
  onHour: (hour: number) => void
  mode: HeatMode
  onMode: (mode: HeatMode) => void
}

const MODES: Record<HeatMode, string> = { worst: 'Worst', wind: 'Wind', rain: 'Rain', snow: 'Snow' }
const HOUR = 3600 * 1000

export function TimeSlider({ departure, timezone, lastHour, hour, onHour, mode, onMode }: Props) {
  const [playing, setPlaying] = useState(false)
  const running = playing && hour < lastHour

  useEffect(() => {
    if (!running) return
    const timer = setTimeout(() => {
      onHour(hour + 1)
    }, HOUR_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [running, hour, onHour])

  const shown = new Date(new Date(departure).getTime() + hour * HOUR).toISOString()
  const marks = [0, 12, 24, 36, 48].filter((at) => at <= lastHour).map((at) => ({ value: at, label: `${at} h` }))

  return (
    <Box component="section" aria-label="Weather over time" sx={{ px: 2, pt: 1.5, pb: 1.25, bgcolor: 'background.paper' }}>
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', gap: 1.5, rowGap: 1 }}>
        <Button
          variant="outlined"
          size="small"
          sx={{ minWidth: 76 }}
          onClick={() => {
            if (!running && hour >= lastHour) onHour(0)
            setPlaying(!running)
          }}
        >
          {running ? 'Pause' : 'Play'}
        </Button>
        <Typography aria-live={running ? 'off' : 'polite'} sx={{ fontWeight: 600, flexGrow: 1, order: { xs: -1, sm: 0 }, flexBasis: { xs: '100%', sm: 0 } }}>
          {fullTime(shown, timezone)}
          <Typography component="span" variant="body2" color="text.secondary">
            {hour === 0 ? ' at departure' : `, ${hour} h after departure`}
          </Typography>
        </Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          value={mode}
          onChange={(_, value: HeatMode | null) => {
            if (value) onMode(value)
          }}
          aria-label="Weather shown on the map"
          sx={{ '& .MuiToggleButton-root': { py: 0.4, px: 1.25 } }}
        >
          {Object.entries(MODES).map(([key, name]) => (
            <ToggleButton key={key} value={key}>
              {name}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Stack>
      <Box sx={{ px: 1.5 }}>
        <Slider
          aria-label="Hours after departure"
          value={hour}
          min={0}
          max={lastHour}
          marks={marks}
          onChange={(_, value) => {
            setPlaying(false)
            onHour(value)
          }}
          getAriaValueText={(value) => `${value} hours after departure`}
          sx={{ mb: 2, '& .MuiSlider-thumb, & .MuiSlider-track': { transition: 'none' } }}
        />
      </Box>
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 0.25 }}>
        {LEVELS.map((level) => (
          <LevelTag key={level} color={LEVEL_COLORS[level]} text={LEVEL_NAMES[level]} />
        ))}
      </Stack>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 0.5 }}>
        Road colors show the risk when the truck gets there. The shading shows the weather at the hour above.
      </Typography>
    </Box>
  )
}
