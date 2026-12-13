import { planningDayHorizon } from './planningTime'

export type TaskRecord = Record<string, unknown> & {
  id: string; title: string; desc: string; status: 'todo' | 'doing' | 'done'; priority: 'low' | 'mid' | 'high'
  created: string; updated: string; deadline?: string; deadlineTimeZone?: string; durationMinutes?: number
  blocked?: boolean; blockedReason?: string; dependsOnTaskIds?: string[]
}
export type PlanningInterval = { start: string; end: string }
export type PlanningEvent = Record<string, unknown> & PlanningInterval & {
  id: string; title: string; timeZone: string; allDay: boolean; revision: number
  source: { kind: 'manual' | 'ics'; uid?: string; rule?: string; [key: string]: unknown }
}
export type PlanningBlock = Record<string, unknown> & PlanningInterval & {
  id: string; taskId: string; timeZone: string; revision: number; provenance: 'manual'; locked: boolean
  state: 'active' | 'inactive'; inactiveReason?: 'task-completed'; completedAt?: string
  acceptedIssues: PlanningIssue[]
}
export type Availability = Record<string, unknown> & {
  horizon: PlanningInterval; windows: PlanningInterval[]; timeZone: string
  coverage: 'unknown' | 'complete'; sourceIds: string[]; updatedAt: string
}
export type PlanningIssue = { code: 'overlap' | 'unknown-coverage' | 'outside-availability' | 'blocked' | 'dependency' | 'deadline' | 'unresolved-task'; message: string; entityId?: string }
export type PlanningReceipt = { command: string; ids: string[]; revision: number; issues: PlanningIssue[] }
export type PlanningDocument = Record<string, unknown> & {
  format: 'nexus-planning'; schemaVersion: 1; generation: string; revision: number
  events: PlanningEvent[]; blocks: PlanningBlock[]; durations: Record<string, number>
  availability: Availability | null; receipts: Record<string, PlanningReceipt>
}
export type PlanningSnapshot = { tasks: TaskRecord[]; planning: PlanningDocument }

export const emptyPlanningDocument = (generation: string): PlanningDocument => ({
  format: 'nexus-planning', schemaVersion: 1, generation, revision: 0,
  events: [], blocks: [], durations: {}, availability: null, receipts: {},
})
export const instantEpoch = (instant: string) => {
  const fields = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(instant)
  if (!fields) return NaN
  const [, year, month, day, hour, minute, second = '0', offsetHour = '0', offsetMinute = '0'] = fields
  const civil = new Date(0); civil.setUTCFullYear(Number(year), Number(month) - 1, Number(day))
  if (Number(year) < 1 || civil.getUTCFullYear() !== Number(year) || civil.getUTCMonth() + 1 !== Number(month) || civil.getUTCDate() !== Number(day) || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59 || Number(offsetHour) > 23 || Number(offsetMinute) > 59) return NaN
  return Date.parse(instant)
}
const dateFormatters = new Map<string, Intl.DateTimeFormat>()
function dateFormatter(zone: string) {
  let formatter = dateFormatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA-u-ca-iso8601', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    if (dateFormatters.size >= 32) dateFormatters.delete(dateFormatters.keys().next().value!)
    dateFormatters.set(zone, formatter)
  }
  return formatter
}
export const validTimeZone = (zone: string) => {
  if (!zone || /^[+-]/.test(zone)) return false
  try { dateFormatter(zone); return true } catch { return false }
}
export const intervalValid = (value: PlanningInterval) => instantEpoch(value.end) > instantEpoch(value.start)
export const intervalsOverlap = (left: PlanningInterval, right: PlanningInterval) => instantEpoch(left.start) < instantEpoch(right.end) && instantEpoch(right.start) < instantEpoch(left.end)
export const intervalContains = (outer: PlanningInterval, inner: PlanningInterval) => instantEpoch(outer.start) <= instantEpoch(inner.start) && instantEpoch(outer.end) >= instantEpoch(inner.end)
export const civilDeadlineInterval = (task: TaskRecord): PlanningInterval | null => {
  if (!task.deadline || !/^\d{4}-\d{2}-\d{2}$/.test(task.deadline) || !task.deadlineTimeZone || !validTimeZone(task.deadlineTimeZone)) return null
  try { return planningDayHorizon(task.deadline, task.deadlineTimeZone) } catch { return null }
}
export const zonedDate = (instant: string, zone: string) => {
  const parts = dateFormatter(zone).formatToParts(instantEpoch(instant))
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}
/** Content identity, not an authentication checksum. Binds every supplied command field. */
export function canonicalContent(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalContent).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().filter(key => (value as Record<string, unknown>)[key] !== undefined).map(key => `${JSON.stringify(key)}:${canonicalContent((value as Record<string, unknown>)[key])}`).join(',')}}`
  return JSON.stringify(value)
}
export const taskRevision = (task: TaskRecord) => canonicalContent(task)

type Commitment = PlanningEvent | PlanningBlock
function overlapIssue(entity: Commitment): PlanningIssue {
  return { code: 'overlap', entityId: entity.id, message: `Overlaps ${'taskId' in entity ? 'work block' : 'fixed event'} ${entity.id}.` }
}

export function planningIssues(snapshot: PlanningSnapshot, interval: PlanningInterval, zone: string, task?: TaskRecord, excludingBlockId?: string): PlanningIssue[] {
  const issues: PlanningIssue[] = []
  for (const event of snapshot.planning.events) {
    if (event.id !== excludingBlockId && intervalsOverlap(event, interval)) issues.push(overlapIssue(event))
  }
  for (const block of snapshot.planning.blocks) {
    if (block.state === 'active' && block.id !== excludingBlockId && intervalsOverlap(block, interval)) issues.push(overlapIssue(block))
  }
  return appendPlanningChecks(issues, snapshot.planning.availability, interval, task, id => snapshot.tasks.find(item => item.id === id))
}

/** A read-only index for one agenda projection. Include commitments outside
 * the day, since an overnight block can collide on either side of midnight.
 * The command path above always validates against its current snapshot. */
export function createDayIssueReader(planning: PlanningDocument, tasks: ReadonlyMap<string, TaskRecord>) {
  const entries = [...planning.events, ...planning.blocks.filter(block => block.state === 'active')]
    .map((entity, order) => ({
      entity, order, start: instantEpoch(entity.start), end: instantEpoch(entity.end), maxEnd: -Infinity,
    }))
    .filter(row => Number.isFinite(row.start) && Number.isFinite(row.end))
    .sort((a, b) => a.start - b.start)
  let maxEnd = -Infinity
  for (const row of entries) {
    maxEnd = Math.max(maxEnd, row.end)
    row.maxEnd = maxEnd
  }
  return (interval: Commitment, checkBlock: boolean, task?: TaskRecord) => {
    const start = instantEpoch(interval.start), end = instantEpoch(interval.end)
    let low = 0, high = entries.length
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      if (entries[mid].start < end) low = mid + 1
      else high = mid
    }
    // At or before this point no earlier interval reaches the query.
    const matches: typeof entries = []
    for (let i = low - 1; i >= 0 && entries[i].maxEnd > start; i--) {
      const row = entries[i]
      if (row.end > start && row.entity.id !== interval.id) matches.push(row)
    }
    // Preserve the original events-first document order, including ties.
    const issues = matches.sort((a, b) => a.order - b.order).map(row => overlapIssue(row.entity))
    return checkBlock ? appendPlanningChecks(issues, planning.availability, interval, task, id => tasks.get(id)) : issues
  }
}

function appendPlanningChecks(issues: PlanningIssue[], availability: Availability | null,
  interval: PlanningInterval, task: TaskRecord | undefined, findTask: (id: string) => TaskRecord | undefined) {
  if (!availability || availability.coverage !== 'complete' || !intervalContains(availability.horizon, interval)) {
    issues.push({ code: 'unknown-coverage', message: 'Calendar coverage is unknown for this interval; this is not a confirmed free slot.' })
  }
  if (availability && !availability.windows.some(window => intervalContains(window, interval))) issues.push({ code: 'outside-availability', message: 'Outside the explicitly supplied working windows.' })
  if (task) {
    if (task.blocked) issues.push({ code: 'blocked', entityId: task.id, message: task.blockedReason || 'This task is blocked.' })
    for (const id of task.dependsOnTaskIds || []) {
      if (findTask(id)?.status !== 'done') issues.push({ code: 'dependency', entityId: id, message: 'A prerequisite is unfinished or unresolved.' })
    }
    if (task.deadline) {
      const deadline = instantEpoch(task.deadline)
      const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(task.deadline), civil = dateOnly ? civilDeadlineInterval(task) : null
      if (dateOnly && !civil) issues.push({ code: 'deadline', entityId: task.id, message: 'The civil deadline has no resolved IANA zone/date. Its original value is retained; completion cannot be confirmed against it.' })
      else if (dateOnly ? instantEpoch(interval.end) > instantEpoch(civil!.end) : !Number.isFinite(deadline) || instantEpoch(interval.end) > deadline) issues.push({ code: 'deadline', entityId: task.id, message: 'This block ends after the deadline, or its legacy deadline cannot be interpreted.' })
    }
  }
  return issues
}
