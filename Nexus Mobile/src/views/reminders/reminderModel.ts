import type { Reminder } from '../../store/appStore'
import type { ReminderFilter } from '@nexus/core/reminders/templates'

export const filterLabels: Record<ReminderFilter,string> = {
  all:'Alle', upcoming:'Anstehend', overdue:'Überfällig', soon:'In 30 Minuten', done:'Erledigt',
}
export const repeatLabels: Record<Reminder['repeat'],string> = {none:'Einmalig', daily:'Täglich',weekly:'Wöchentlich',monthly:'Monatlich'}
export function indexReminders(reminders: Reminder[]) {
  return reminders.map(reminder => ({
    reminder, at: Date.parse(reminder.snoozeUntil || reminder.datetime),
    search: [reminder.title, reminder.msg, reminder.notes].join('\n').toLocaleLowerCase(),
  })).sort((a,b) => a.at - b.at)
}
export function reminderBuckets(index: ReturnType<typeof indexReminders>, now: number) {
  const values: Record<ReminderFilter, typeof index> = { all:index, done:[], overdue:[], upcoming:[], soon:[] }
  for (const row of index) {
    if (row.reminder.done) values.done.push(row)
    else if (row.at < now) values.overdue.push(row)
    else if (row.at >= now) {
      values.upcoming.push(row)
      if (row.at <= now + 30 * 60000) values.soon.push(row)
    }
  }
  values.done.reverse()
  return values
}
export function groupReminders(rows: ReturnType<typeof indexReminders>, now: Date) {
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const format = new Intl.DateTimeFormat('de-DE',{ weekday:'long',day:'numeric',month:'long',year:'numeric' })
  const groups = new Map<string, Reminder[]>()
  for (const {reminder,at} of rows) {
    const key = new Date(at).toDateString()
    const label = key === now.toDateString() ? 'Heute' : key === tomorrow.toDateString() ? 'Morgen' :
      Number.isFinite(at) ? format.format(at) : 'Datum prüfen'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label)!.push(reminder)
  }
  return [...groups]
}
