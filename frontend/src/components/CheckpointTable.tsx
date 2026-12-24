import { Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import type { PlannedRoute } from '../api'
import { dayTime } from '../format'
import { LEVEL_COLORS, LEVEL_NAMES } from '../risk'
import { LevelTag } from './RiskStrip'

export function CheckpointTable({ route }: { route: PlannedRoute }) {
  return (
    <section aria-labelledby="checkpoints">
      <Typography id="checkpoints" variant="h3" component="h2" sx={{ mb: 0.5 }}>
        Checkpoints on route {route.id}
      </Typography>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ mb: 1 }}>
        Weather when the truck gets there, in local time. Wind in mph with gusts in brackets, rain and snow in inches
        per hour. Gusts do not count for the risk level.
      </Typography>
      <TableContainer
        tabIndex={0}
        aria-label={`Checkpoints on route ${route.id}`}
        sx={{ maxHeight: 380, border: 1, borderColor: 'divider', borderRadius: 1 }}
      >
        <Table
          size="small"
          stickyHeader
          sx={{
            '& th': { fontWeight: 600, bgcolor: 'background.default' },
            '& th, & td': { px: 1, fontSize: '0.875rem' },
          }}
        >
          <TableHead>
            <TableRow>
              <TableCell align="right">Mile</TableCell>
              <TableCell>Arrival</TableCell>
              <TableCell align="right">Wind</TableCell>
              <TableCell align="right">Rain</TableCell>
              <TableCell align="right">Snow</TableCell>
              <TableCell>Risk</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {route.checkpoints.map((checkpoint) => (
              <TableRow key={checkpoint.mile}>
                <TableCell align="right">{Math.round(checkpoint.mile)}</TableCell>
                <TableCell>{dayTime(checkpoint.eta, checkpoint.timezone)}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {checkpoint.wind_mph}
                  {checkpoint.gust_mph !== null && ` (${Math.round(checkpoint.gust_mph)})`}
                </TableCell>
                <TableCell align="right">{checkpoint.rain_in === 0 ? '0' : checkpoint.rain_in.toFixed(2)}</TableCell>
                <TableCell align="right">{checkpoint.snow_in === 0 ? '0' : checkpoint.snow_in.toFixed(2)}</TableCell>
                <TableCell>
                  <LevelTag color={LEVEL_COLORS[checkpoint.level]} text={LEVEL_NAMES[checkpoint.level]} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </section>
  )
}
