export function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = Math.round(minutes % 60)
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

export const miles = (value: number) => `${Math.round(value).toLocaleString('en-US')} mi`

export const pounds = (value: number) => `${value.toLocaleString('en-US')} lb`

const clock = (timeZone: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { timeZone, ...options })

/** "Fri, 7:42 AM CST", in the time zone of the place. */
export const dayTime = (iso: string, timeZone: string) =>
  clock(timeZone, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso))

/** "Fri, Dec 25, 7:42 AM CST" */
export const fullTime = (iso: string, timeZone: string) =>
  clock(timeZone, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso))

export const day = (iso: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(iso))

export const inches = (value: number, digits: number) => `${value.toFixed(value === 0 ? 0 : digits)} in/hr`

/** "Chicago" for "Chicago, Illinois". */
export const shortName = (label: string) => label.split(',', 1)[0] ?? label

/** A wall clock time as a datetime-local input wants it. */
export function wallClock(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const dayPart = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
  return `${dayPart}T${two(date.getHours())}:${two(date.getMinutes())}`
}

export function tomorrowMorning(now = new Date()): string {
  return wallClock(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 6))
}
