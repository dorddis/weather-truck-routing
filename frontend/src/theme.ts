import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow-semi-condensed/latin-600.css'
import '@fontsource/barlow-semi-condensed/latin-700.css'
import { createTheme } from '@mui/material/styles'

/** Barlow is drawn after highway signs and license plates. All fonts and colors are set here. */
const text = '"Barlow", "Barlow Fallback", sans-serif'
const heading = { fontFamily: '"Barlow Semi Condensed", "Barlow Fallback", sans-serif', fontWeight: 700 }

export const theme = createTheme({
  cssVariables: true,
  palette: {
    primary: { main: '#17609c', dark: '#0f4675', light: '#dce9f3', contrastText: '#ffffff' },
    secondary: { main: '#14304a', contrastText: '#ffffff' },
    text: { primary: '#15212b', secondary: '#4d5b67' },
    background: { default: '#eff3f6', paper: '#fcfdfe' },
    divider: '#d3dbe1',
    grey: { 600: '#5b6c7a' },
    info: { main: '#17609c' },
    error: { main: '#a81e18' },
    warning: { main: '#8a5200' },
  },
  shape: { borderRadius: 6 },
  typography: {
    fontFamily: text,
    h1: { ...heading, fontSize: '1.375rem', lineHeight: 1.2 },
    h2: { ...heading, fontSize: '1.75rem', lineHeight: 1.15 },
    h3: { ...heading, fontSize: '1.25rem', lineHeight: 1.25 },
    body1: { fontSize: '1rem', lineHeight: 1.45 },
    body2: { fontSize: '0.9375rem', lineHeight: 1.45 },
    caption: { fontSize: '0.875rem', lineHeight: 1.4 },
    button: { fontWeight: 600, fontSize: '1rem', textTransform: 'none' },
  },
  components: {
    MuiButtonBase: {
      styleOverrides: {
        root: { '&.Mui-focusVisible': { outline: '3px solid #17609c', outlineOffset: 2, zIndex: 1 } },
      },
    },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiToggleButton: { styleOverrides: { root: { fontSize: '0.9375rem', fontWeight: 500 } } },
    MuiCssBaseline: {
      styleOverrides: {
        body: { fontVariantNumeric: 'tabular-nums' },
      },
    },
  },
})
