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
  const last = civil(first)
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  const days = last.getUTCDate()
  const count = period === 'month' ? Math.ceil((days + offset) / 7) * 7 : 7
  // The last week of year 9999 can end before Sunday. Don't duplicate the last available day.
  return [...new Set(Array.from({ length: count }, (_, index) => shift(first, index - offset)))]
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
  source?: 'manual' | 'ics'
  timeZone?: string
  endsAtBoundary?: boolean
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
    const endsAtBoundary = !!item.end && dayOf(item.end) > lastDay
    entries.push({ ...item, day, lastDay, endsAtBoundary })
  }
  for (const task of tasks) if (task.deadline) add({ id: task.id, title: task.title, kind: 'task', start: task.deadline, allDay: task.deadline.length === 10, done: task.status === 'done', priority: task.priority })
  for (const reminder of reminders) add({ id: reminder.id, title: reminder.title, kind: 'reminder', start: reminder.snoozeUntil || reminder.datetime, done: reminder.done })
  for (const event of planning.events) add({ id: event.id, title: event.title, kind: 'event', start: event.start, end: event.end, allDay: event.allDay, source: event.source?.kind, timeZone: event.timeZone })
  for (const block of planning.blocks) {
    const task = byId.get(block.taskId)
    add({ id: block.id, kind: 'block', title: task?.title || 'Verknüpfte Aufgabe fehlt', priority: task?.priority, start: block.start, end: block.end, done: block.state === 'inactive', block })
  }
  return entries.sort((a,b) => Number(Boolean(b.allDay)) - Number(Boolean(a.allDay)) || Date.parse(a.start!) - Date.parse(b.start!))
}

export const onDay = (entries: CalendarEntry[], day: string) => entries.filter(item => item.day <= day && item.lastDay >= day)

export type CalendarDate = { value: string; items: CalendarEntry[] }
export const longDate = (day: string) => dateLabel(day, { weekday:'long', day:'numeric', month:'long' })

// Clip to the actual elapsed length of the day. On clock changes the repeated or
// skipped hour is reflected in the scale, without changing any source timestamp.
export type TimeSlot = { entry: CalendarEntry; minute: number; height: number; lane: number }
export type TimeGroup = { start: number; end: number; columns: number; slots: TimeSlot[] }
export const hourPixels = 76
export function layoutDay(items: CalendarEntry[], horizon: { start: string; end: string }) {
  const start = Date.parse(horizon.start)
  const minutes = (Date.parse(horizon.end) - start) / 60000
  const offset = (value: string) => Math.min(minutes, Math.max(0, (Date.parse(value) - start) / 60000))
  const groups: TimeGroup[] = []
  let ends: number[] = []
  const timed = items.filter(item => !item.allDay && item.start).sort((a,b) => Date.parse(a.start!) - Date.parse(b.start!))
  for (const entry of timed) {
    const minute = offset(entry.start!)
    const end = entry.end ? offset(entry.end) : minute
    // Reserve tap space for points and short appointments, without inventing a duration.
    const height = Math.max(46, (end - minute) * hourPixels / 60)
    const visualEnd = minute + height * 60 / hourPixels
    let group = groups[groups.length - 1]
    if (!group || minute >= group.end) {
      ends = []
      group = { start: minute, end: visualEnd, columns: 0, slots: [] }
      groups.push(group)
    }
    const free = ends.findIndex(value => value <= minute)
    const lane = free < 0 ? ends.length : free
    ends[lane] = visualEnd
    group.end = Math.max(group.end, visualEnd)
    group.columns = ends.length
    group.slots.push({ entry, minute, height, lane })
  }
  return { start, minutes, groups }
}

// Week columns share a civil clock, so a 9am appointment stays on the 9am line
// even if a daylight-saving transition falls inside the week.
export function weekRange(entry: CalendarEntry, day: string, localTime: (instant: string) => string) {
  function minute(instant: string) {
    const [hour, min] = localTime(instant).split(':').map(Number)
    return hour * 60 + min
  }
  const start = entry.day < day ? 0 : minute(entry.start!)
  let end = entry.end ? minute(entry.end) : start
  if (entry.lastDay > day || entry.endsAtBoundary) end = 1440
  return { start, end: Math.max(start, end) }
}
