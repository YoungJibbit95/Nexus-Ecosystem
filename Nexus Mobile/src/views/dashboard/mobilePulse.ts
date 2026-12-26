import type { Note, Task } from '../../store/appStore'

export function localDay(date: Date) {
  const part = (value: number) => String(value).padStart(2, '0')
  return date.getFullYear() + '-' + part(date.getMonth() + 1) + '-' + part(date.getDate())
}

export function relativeDay(day: string, delta: number) {
  const date = new Date(day + 'T12:00:00')
  date.setDate(date.getDate() + delta)
  return localDay(date)
}

export function weekPulse(day: string, notes: Note[], tasks: Task[]) {
  const week = Array.from({ length: 7 }, (_, index) => ({
    day: relativeDay(day, index - 6), notes: 0, done: 0,
  }))
  const byDay = new Map(week.map(row => [row.day, row]))
  for (const note of notes) {
    const row = byDay.get(localDay(new Date(note.updated || note.created)))
    if (row) row.notes++
  }
  for (const task of tasks) {
    if (task.status !== 'done') continue
    const row = byDay.get(localDay(new Date(task.updated || task.created)))
    if (row) row.done++
  }
  return week
}
