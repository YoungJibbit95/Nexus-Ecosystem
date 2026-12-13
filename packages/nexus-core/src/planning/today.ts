import {
  civilDeadlineInterval, createDayIssueReader, instantEpoch, intervalContains, intervalsOverlap, zonedDate,
  type PlanningBlock, type PlanningDocument, type TaskRecord,
} from './domain'

export type TodayReminder = { id: string; title: string; datetime: string; snoozeUntil?: string; done: boolean; linkedTaskId?: string }
export function selectPlanningToday(input: { tasks: TaskRecord[]; planning: PlanningDocument; reminders: TodayReminder[]; day: string; timeZone: string; horizon: { start: string; end: string }; now: string }) {
  const { tasks, planning, reminders, day, timeZone, horizon, now } = input
  const nowMs = instantEpoch(now)
  const taskById = new Map<string, TaskRecord>()
  // Retain the first match, as with the previous Array.find lookups.
  for (const task of tasks) if (!taskById.has(task.id)) taskById.set(task.id, task)

  const blocks = planning.blocks.filter(block => intervalsOverlap(block, horizon))
  const events = planning.events.filter(event => intervalsOverlap(event, horizon))
  const active = blocks.filter(block => block.state === 'active')
  const byTask = new Map<string, PlanningBlock[]>()
  for (const block of active) {
    const group = byTask.get(block.taskId)
    if (group) group.push(block)
    else byTask.set(block.taskId, [block])
  }

  let dueReminderCount = 0
  const points = []
  const occurrences = new Set<string>()
  for (const reminder of reminders) {
    if (reminder.done) continue
    const time = reminder.snoozeUntil || reminder.datetime
    const ms = instantEpoch(time)
    if (!Number.isFinite(ms)) continue
    const today = zonedDate(time, timeZone) === day
    const overdue = ms < nowMs
    if (!today && !overdue) continue
    if (today) dueReminderCount++
    const occurrenceId = `${reminder.id}@${time}`
    occurrences.add(occurrenceId)
    points.push({ ...reminder, kind: 'reminder' as const, overdue, occurrenceId })
  }

  let dueTaskCount = 0, overdueTaskCount = 0
  const taskItems = []
  for (const task of tasks) {
    if (task.status === 'done') continue
    const scheduled = byTask.get(task.id)
    let today = false, overdue = false, unresolved = false
    if (task.deadline) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(task.deadline)) {
        const civil = civilDeadlineInterval(task)
        unresolved = !civil
        today = civil ? intervalsOverlap(civil, horizon) : task.deadline === day
        overdue = civil ? nowMs >= instantEpoch(civil.end) : task.deadline < day
      } else {
        const ms = instantEpoch(task.deadline)
        today = Number.isFinite(ms) && zonedDate(task.deadline, timeZone) === day
        overdue = ms < nowMs
      }
    }
    if (!today && !overdue && !scheduled) continue
    const reasons: string[] = []
    if (today) { dueTaskCount++; reasons.push('Frist heute') }
    if (overdue) { overdueTaskCount++; reasons.push('überfällige Frist') }
    if (unresolved) reasons.push('Frist-Zeitzone / Datum ungeklärt')
    if (scheduled) reasons.push('Arbeitsblock heute')
    taskItems.push({
      task, reasons, scheduled: scheduled ?? [],
      durationMinutes: task.durationMinutes ?? (Object.prototype.hasOwnProperty.call(planning.durations, task.id) ? planning.durations[task.id] : undefined),
      blocked: Boolean(task.blocked || (task.dependsOnTaskIds || []).some(id => taskById.get(id)?.status !== 'done')),
    })
  }
  const unresolved = planning.blocks.filter(block => !taskById.has(block.taskId))
  const issues = []
  if (active.length || events.length) {
    const readIssues = createDayIssueReader(planning, taskById)
    for (const block of active) {
      for (const issue of readIssues(block, true, taskById.get(block.taskId))) issues.push({ ...issue, blockId: block.id })
    }
    for (const event of events) {
      for (const issue of readIssues(event, false)) issues.push({ ...issue, blockId: event.id })
    }
  }
  return {
    tasks: taskItems, events, blocks, reminderPoints: points, unresolvedBlocks: unresolved, issues,
    coverage: planning.availability?.coverage === 'complete' && intervalContains(planning.availability.horizon, horizon) ? 'complete' : 'unknown',
    openTaskCount: taskItems.length, dueTaskCount, overdueTaskCount,
    commitmentCount: events.length + active.length, reminderCount: occurrences.size, dueReminderCount,
  }
}
