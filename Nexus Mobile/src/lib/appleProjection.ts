import type { PlanningDocument, PlanningInterval } from '@nexus/core/planning/domain'
import type { Reminder } from '../store/appStore'
import type { ScheduledTask } from '../views/tasks/taskModel'

export type AppleTarget = 'calendar' | 'reminders'
export type AppleItem = {
  target: AppleTarget
  key: string
  title: string
  notes: string
  completed: boolean
  start?: string
  end?: string
  timeZone?: string
  allDay?: boolean
  repeat?: Reminder['repeat']
}

type Sources = {
  workspaceId: string
  tasks: ScheduledTask[]
  reminders: Reminder[]
  planning: Pick<PlanningDocument, 'blocks' | 'events' | 'durations'>
  dayRange: (day: string, zone: string) => PlanningInterval
  zone: string
}
const joinNotes = (...parts: unknown[]) => Array.from(new Set(parts
  .filter((part): part is string => typeof part === 'string' && !!part.trim()))).join('\n\n')
const timed = (at: string, minutes: number) => {
  const ms = Date.parse(at)
  if (!Number.isFinite(ms)) return null
  return { start: new Date(ms).toISOString(), end: new Date(ms + minutes * 60_000).toISOString() }
}

export function projectApple(target: AppleTarget, { workspaceId, tasks, reminders, planning, dayRange, zone }: Sources) {
  const items: AppleItem[] = []
  const key = (kind: string, id: string) => JSON.stringify([workspaceId, kind, id])
  const blocks = new Map<string, typeof planning.blocks>()
  for (const block of planning.blocks) {
    const list = blocks.get(block.taskId) ?? []
    list.push(block)
    blocks.set(block.taskId, list)
  }
  for (const task of tasks) {
    if (task.id.startsWith('ios-inbox-') || task.id === 'task-welcome-1' || task.id === 'task-welcome-2') continue
    const base = { target, title: task.title, notes: joinNotes(task.desc, task.notes), completed: task.status === 'done' }
    const slots = (blocks.get(task.id) || [])
      .filter(block => block.state === 'active' || base.completed)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id))
    const primary = { ...base, key: key('task', task.id) }
    // A rescheduled task replaces its own first appointment, including when
    // switching from a simple due date to explicit calendar blocks.
    if (target === 'calendar' && slots.length) {
      slots.forEach(({ id, start, end, timeZone }, index) => items.push({
        ...primary, key: index === 0 ? primary.key : key('block', id), start, end, timeZone,
      }))
    } else if (task.deadline) {
      const timeZone = task.deadlineTimeZone || zone
      const allDay = task.deadline.length === 10
      const minutes = planning.durations[task.id] || task.durationMinutes || 30
      const range = allDay ? dayRange(task.deadline, timeZone) : timed(task.deadline, minutes)
      if (range) items.push({ ...primary, ...range, timeZone, allDay })
    } else if (target === 'reminders') {
      items.push({ ...primary, start: slots[0]?.start, timeZone: slots[0]?.timeZone })
    }
  }
  for (const reminder of reminders) {
    if (reminder.id.startsWith('ios-inbox-') || reminder.id === 'rem-welcome-1') continue
    const range = timed(reminder.snoozeUntil || reminder.datetime, 15)
    if (!range) continue
    items.push({ target, key: key('reminder', reminder.id), title: reminder.title,
      notes: joinNotes(reminder.msg, reminder.notes), ...range, completed: reminder.done,
      repeat: reminder.done ? 'none' : reminder.repeat,
      timeZone: reminder.repeat === 'none' ? undefined : 'UTC' })
  }
  if (target === 'calendar') {
    for (const event of planning.events) {
      if (event.source.kind !== 'manual') continue
      items.push({ target, key: key('event', event.id), title: event.title,
        notes: joinNotes(event.description, event.notes), start: event.start, end: event.end,
        timeZone: event.timeZone, allDay: event.allDay, completed: false })
    }
  }
  return items
}

// The disk ledger contains change fingerprints only, never titles or bodies.
export async function fingerprint(item: AppleItem) {
  const bytes = new TextEncoder().encode(JSON.stringify(item))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

export type AppleLedger = Record<string, string>
export async function sendChanges(items: AppleItem[], known: AppleLedger, valid: () => boolean,
  write: (item: AppleItem) => Promise<void>, hash = fingerprint) {
  const confirmed: AppleLedger = {}
  let error = ''
  for (const item of items) {
    if (!valid()) return
    const digest = await hash(item)
    if (!valid()) return
    if (digest !== known[item.key]) {
      try { await write(item) } catch (reason) {
        error ||= reason instanceof Error ? reason.message : 'Übertragung fehlgeschlagen.'
        // Retrying a failed item must not delay unrelated tasks.
        if (known[item.key]) confirmed[item.key] = known[item.key]
        continue
      }
    }
    confirmed[item.key] = digest
  }
  if (valid()) return { confirmed, error }
}
