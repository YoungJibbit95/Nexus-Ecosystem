import type { ReminderTimeResolution } from '@nexus/core/time/reminderTimeEdit'
import type { ScheduledTask } from './taskModel'

type Change = Pick<ScheduledTask,'deadline'|'deadlineTimeZone'>

/** null means the time needs an explicit correction before save. */
export function deadlineChange(original: ScheduledTask | undefined, day: string, zone: string, time: ReminderTimeResolution | null): Change | null {
  if (time) {
    if (time.ok === false || !day) return null
    if (time.instant === original?.deadline) return {}
    return { deadline: time.instant, deadlineTimeZone: undefined }
  }
  if (day === (original?.deadline || '') && (!day || original?.deadlineTimeZone)) return {}
  return { deadline: day || undefined, deadlineTimeZone: day ? zone : undefined }
}

export function deadlineMessage(result: ReminderTimeResolution) {
  if (result.ok === true) return ''
  return {
    AMBIGUOUS_LOCAL_TIME: 'Diese Uhrzeit kommt zweimal vor. Wähle den gewünschten Zeitpunkt.',
    NONEXISTENT_LOCAL_TIME: 'Diese Uhrzeit entfällt bei der Zeitumstellung. Wähle eine andere Uhrzeit.',
    INVALID_DATE_TIME: 'Gib ein gültiges Datum und eine Uhrzeit ein.',
    INVALID_TIME_ZONE: 'Die Zeitzone ist ungültig.',
  }[result.code]
}

export function reminderInstant(point: ReminderTimeResolution | null, now = Date.now()) {
  if (!point) return new Date(now + 3600000).toISOString()
  return point.ok === true ? point.instant : null
}

export function formatDeadline(task: ScheduledTask) {
  if (!task.deadline) return ''
  if (task.deadline.length === 10) {
    const date = task.deadline.split('-').reverse().join('.')
    const zone = task.deadlineTimeZone
    return zone && zone !== Intl.DateTimeFormat().resolvedOptions().timeZone ? date + ' · ' + zone : date
  }
  const instant = new Date(task.deadline)
  if (!Number.isFinite(+instant)) return 'Frist prüfen'
  return instant.toLocaleString('de-DE', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' }) + ' Uhr'
}
