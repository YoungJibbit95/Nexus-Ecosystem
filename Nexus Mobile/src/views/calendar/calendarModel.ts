import type { Task, Reminder } from '../../store/appStore'
import type { PlanningBlock, PlanningDocument } from '@nexus/core/planning/domain'

export const periods = ['agenda','day','week','month'] as const
export type Period = typeof periods[number]
export const periodLabel = { agenda: 'Agenda', day: 'Tag', week: 'Woche', month: 'Monat' }
export const kindLabel = { task: 'Frist', reminder: 'Erinnerung', block: 'Fokuszeit', event: 'Termin' }
export type CalendarFilter = { kind: keyof typeof kindLabel | 'all'; priority: Task['priority'] | 'all'; done: boolean; query: string }
export const defaultFilter: CalendarFilter = { kind: 'all', priority: 'all', done: false, query: '' }

// Civil navigation must not skip or duplicate a date at a daylight-saving boundary.
const civil = (day: string) => new Date(day + 'T12:00:00Z')
const key = (date: Date) => date.toISOString().slice(0, 10)
export const dateLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
  civil(day).toLocaleDateString('de-DE', { ...options, timeZone: 'UTC' })
export function shift(day: string, step: number, period: Period = 'day') {
  const date = civil(day)
  if (period === 'month') {
    const original = date.getUTCDate()
    date.setUTCMonth(date.getUTCMonth() + step + 1, 0)
    date.setUTCDate(Math.min(original, date.getUTCDate()))
  } else date.setUTCDate(date.getUTCDate() + step * (period === 'week' ? 7 : 1))
  return date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999 ? day : key(date)
}

export function visibleDates(day: string, period: Period) {
  if (period === 'day') return [day]
  const first = period === 'month' ? day.slice(0, 8) + '01' : day
  const offset = (civil(first).getUTCDay() + 6) % 7
  const days = period === 'month' ? Number(shift(shift(first, 1, 'month'), -1).slice(-2)) : 7
  const count = period === 'month' ? Math.ceil((days + offset) / 7) * 7 : 7
  return Array.from({ length: count }, (_, index) => shift(first, index - offset))
}

export type CalendarEntry = {
  id: string
  title: string
  kind: keyof typeof kindLabel
  day: string
  lastDay: string
  start?: string
  end?: string
  done?: boolean
  allDay?: boolean
  priority?: Task['priority']
  block?: PlanningBlock
}
export function collectDates(tasks: Task[], reminders: Reminder[], planning: PlanningDocument, zone: string, filter: CalendarFilter) {
  const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const dayOf = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : formatter.format(new Date(value))
  const entries: CalendarEntry[] = []
  const byId = new Map(tasks.map(task => [task.id, task]))
  const query = filter.query.trim().toLocaleLowerCase()
  function add(item: Omit<CalendarEntry,'day'|'lastDay'> & {start: string}) {
    if (item.done && !filter.done || filter.kind !== 'all' && item.kind !== filter.kind) return
    if (filter.priority !== 'all' && item.priority !== filter.priority) return
    if (query && !item.title.toLocaleLowerCase().includes(query)) return
    if (!Number.isFinite(Date.parse(item.start)) || item.end && !Number.isFinite(Date.parse(item.end))) return
    const day = dayOf(item.start)
    // An event ending at local midnight belongs to the preceding day.
    const lastDay = item.end ? dayOf(new Date(Date.parse(item.end) - 1).toISOString()) : day
    entries.push({ ...item, day, lastDay })
  }
  for (const task of tasks) if (task.deadline) add({ id: task.id, title: task.title, kind: 'task', start: task.deadline, allDay: task.deadline.length === 10, done: task.status === 'done', priority: task.priority })
  for (const reminder of reminders) add({ id: reminder.id, title: reminder.title, kind: 'reminder', start: reminder.snoozeUntil || reminder.datetime, done: reminder.done })
  for (const event of planning.events) add({ id: event.id, title: event.title, kind: 'event', start: event.start, end: event.end, allDay: event.allDay })
  for (const block of planning.blocks) {
    const task = byId.get(block.taskId)
    add({ id: block.id, kind: 'block', title: task?.title || 'Verknüpfte Aufgabe fehlt', priority: task?.priority, start: block.start, end: block.end, done: block.state === 'inactive', block })
  }
  return entries.sort((a,b) => Number(Boolean(b.allDay)) - Number(Boolean(a.allDay)) || Date.parse(a.start!) - Date.parse(b.start!))
}

export const onDay = (entries: CalendarEntry[], day: string) => entries.filter(item => item.day <= day && item.lastDay >= day)
