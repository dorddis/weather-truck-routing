import { Autocomplete, TextField } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { getJson, type Place, placesUrl } from '../api'

interface Props {
  label: string
  value: Place | null
  onChange: (place: Place | null) => void
  error: string | undefined
}

const TYPING_PAUSE_MS = 250

function usePlaces(typed: string) {
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(typed.trim())
    }, TYPING_PAUSE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [typed])
  const search = useQuery({
    queryKey: ['places', query],
    queryFn: ({ signal }) => getJson<{ places: Place[] }>(placesUrl(query), signal),
    enabled: query.length > 1,
    staleTime: Infinity,
  })
  return { ...search, waiting: search.isFetching || query !== typed.trim() }
}

export function PlaceField({ label, value, onChange, error }: Props) {
  const [typed, setTyped] = useState('')
  const chosen = value?.label === typed
  const { data, waiting, error: failure } = usePlaces(chosen ? '' : typed)
  const short = typed.trim().length < 2

  return (
    <Autocomplete
      options={chosen || short ? [] : (data?.places ?? [])}
      value={value}
      onChange={(_, place) => {
        onChange(place)
      }}
      inputValue={typed}
      onInputChange={(_, text) => {
        setTyped(text)
      }}
      getOptionLabel={(place) => place.label}
      getOptionKey={(place) => `${place.lat},${place.lon}`}
      isOptionEqualToValue={(a, b) => a.lat === b.lat && a.lon === b.lon}
      filterOptions={(places) => places}
      loading={!short && waiting}
      loadingText="Searching"
      noOptionsText={
        failure ? failure.message : short || chosen ? 'Type a city or an address' : `No place found for "${typed}"`
      }
      autoHighlight
      forcePopupIcon={false}
      renderInput={(params) => (
        <TextField {...params} label={label} error={Boolean(error)} helperText={error} placeholder="City or address" />
      )}
    />
  )
}
