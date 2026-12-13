import type { Reminder } from '../../store/appStore'

export type ReminderFilter = 'all' | 'upcoming' | 'overdue' | 'soon' | 'done'
const soonWindow = 30 * 60_000

// Keep dates, text and sort order stable across the 30-second clock ticks.
export function indexReminders(reminders: Reminder[]) {
  const rows = reminders.map(reminder => {
    const time = reminder.snoozeUntil || reminder.datetime
    return {
      reminder, time, ms: Date.parse(time),
      title: reminder.title.toLowerCase(), message: reminder.msg?.toLowerCase(),
    }
  })
  const chronological = (a: typeof rows[number], b: typeof rows[number]) => a.ms - b.ms
  const open = rows.filter(row => !row.reminder.done).sort(chronological)
  const done = rows.filter(row => row.reminder.done).sort((a, b) => b.reminder.datetime.localeCompare(a.reminder.datetime))
  const all = done.length ? [...rows].sort(chronological) : open
  return { open, done, all, nextReminder: open[0]?.time ?? null }
}

export function reminderBuckets(index: ReturnType<typeof indexReminders>, now: number) {
  const upcoming = [], overdue = [], soon = []
  for (const row of index.open) {
    if (row.ms < now) overdue.push(row)
    else if (row.ms >= now) {
      upcoming.push(row)
      if (row.ms - now <= soonWindow) soon.push(row)
    }
  }
  return { all: index.all, upcoming, overdue, soon, done: index.done }
}

export function searchReminders(rows: ReturnType<typeof indexReminders>['all'], search: string) {
  const query = search.toLowerCase()
  const matches: Reminder[] = []
  for (const row of rows) {
    if (!query || row.title.includes(query) || row.message?.includes(query)) matches.push(row.reminder)
  }
  return matches
}

export function groupRemindersByDay(reminders: Reminder[], now: Date) {
  const groups = new Map<string, Reminder[]>()
  const labels = new Map<string, string>()
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  labels.set(now.toDateString(), 'Today')
  labels.set(tomorrow.toDateString(), 'Tomorrow')
  const format = new Intl.DateTimeFormat([], { weekday: 'long', month: 'long', day: 'numeric' })
  for (const reminder of reminders) {
    const date = new Date(reminder.snoozeUntil || reminder.datetime)
    const day = date.toDateString()
    let label = labels.get(day)
    if (!label) {
      label = Number.isFinite(date.getTime()) ? format.format(date) : day
      labels.set(day, label)
    }
    const group = groups.get(label)
    if (group) group.push(reminder)
    else groups.set(label, [reminder])
  }
  return groups
}
