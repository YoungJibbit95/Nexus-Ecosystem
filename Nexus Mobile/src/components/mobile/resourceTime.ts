const clock = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' })
const date = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })

/** A date-only deadline is a calendar day. Parsing it as UTC moves it back
 * a day in some time zones. Timed entries follow the device's time zone. */
export function resourceTime(value?: string, now = new Date()) {
  if (!value) return ''
  const civil = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const when = new Date(civil ? value + 'T12:00:00' : value)
  if (!Number.isFinite(when.getTime())) return ''
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const label = when.toDateString() === now.toDateString() ? 'Heute'
    : when.toDateString() === tomorrow.toDateString() ? 'Morgen'
    : when.getFullYear() === now.getFullYear() ? day.format(when) : date.format(when)
  return civil ? label : label + ', ' + clock.format(when)
}
