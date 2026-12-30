import { resolveReminderTimeEdit, reminderInstantToLocalInput } from '../time/reminderTimeEdit'

/** Shared round-trip temporal resolver; no inferred start or implicit reminder commitment. */
export const resolvePlanningLocal = (local: string, timeZone: string, occurrence = '') =>
  resolveReminderTimeEdit({ timeZone, initialLocal: '', sourceInstant: '' }, local, occurrence)
export const planningInstantToLocal = reminderInstantToLocalInput
export const nextCivilDay = (day: string) => {
  const date = new Date(`${day}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}
const dayBoundaries = new Map<string, string>()
function dayBoundary(date: string, timeZone: string) {
  const key = timeZone + ':' + date
  const cached = dayBoundaries.get(key)
  if (cached !== undefined) return cached
  // A day boundary is the first actual minute of the civil day, including zones
  // whose clock transition skips/folds midnight. Explicit work inputs stay strict.
  for (let minute = 0; minute < 1440; minute++) {
    const local = `${date}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
    const result = resolvePlanningLocal(local, timeZone)
    if (result.ok === true || result.code === 'AMBIGUOUS_LOCAL_TIME') {
      const instant = result.ok === true ? result.instant : result.choices[0].instant
      if (dayBoundaries.size >= 256) dayBoundaries.delete(dayBoundaries.keys().next().value!)
      dayBoundaries.set(key, instant)
      return instant
    }
    if (result.code !== 'NONEXISTENT_LOCAL_TIME') throw new Error(result.message)
  }
  throw new Error(`The civil date ${date} does not exist in ${timeZone}. Choose another day.`)
}
export function planningDayHorizon(day: string, timeZone: string) {
  return { start: dayBoundary(day, timeZone), end: dayBoundary(nextCivilDay(day), timeZone) }
}

// Compare only in memory. A confirmation belongs to one form and one version of the calendar.
export function conflictConsentScope(fields: {
  mode: string; taskId: string; blockId: string; title: string; duration: string
  start: string; end: string; fold: string; endFold: string; zone: string; day: string
  requestId?: string | number; generation: string; revision: number; taskVersion: string
}) {
  const { mode, taskId, blockId, title, duration, start, end, fold, endFold, zone, day, requestId, generation, revision, taskVersion } = fields
  return JSON.stringify([mode, taskId, blockId, title, duration, start, end, fold, endFold, zone, day, requestId, generation, revision, taskVersion])
}
