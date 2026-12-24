import { Button, Stack, Typography } from '@mui/material'
import { type ExampleId, EXAMPLES } from '../examples'

export function Examples({ onPick }: { onPick: (id: ExampleId) => void }) {
  return (
    <section aria-labelledby="examples">
      <Typography id="examples" variant="h3" component="h2">
        Saved examples
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Real results that open at once.
      </Typography>
      <Stack component="ul" spacing={1} sx={{ m: 0, p: 0, listStyle: 'none' }}>
        {EXAMPLES.map(({ id, title, about }) => (
          <li key={id}>
            <Button
              variant="outlined"
              fullWidth
              sx={{ display: 'block', textAlign: 'left', lineHeight: 1.4 }}
              onClick={() => {
                onPick(id)
              }}
            >
              {title}
              <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>
                {about}
              </Typography>
            </Button>
          </li>
        ))}
      </Stack>
    </section>
  )
}
