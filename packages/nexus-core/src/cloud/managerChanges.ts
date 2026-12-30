import type { ApplicationSnapshot } from '../application/applicationCommands'
import { instantEpoch, intervalValid, planningIssues, civilDeadlineInterval, type TaskRecord } from '../planning/domain'
import { tables } from './catalog'

export const managerKinds = ['note','task','reminder','event','block','code','canvas','collection','folder'] as const
export type ManagerKind = typeof managerKinds[number]
export type ManagerChange = {
  kind: ManagerKind
  id?: string
  title?: string
  content?: string
  status?: 'todo'|'doing'|'done'
  priority?: 'low'|'mid'|'high'
  start?: string
  end?: string
  lang?: string
  tags?: string[]
  target?: string
  minutes?: number
  repeat?: 'none'|'daily'|'weekly'|'monthly'
  subtasks?: string[]
}
export type ManagerFailure = 'invalid'|'stale'|'inactive'|'conflict'|'storage'|'duplicate'|'unknown'
export class EditFailure extends Error {
  constructor(public readonly code: ManagerFailure) { super(code) }
}
export function ensure(test: unknown, code: ManagerFailure = 'invalid'): asserts test {
  if (!test) throw new EditFailure(code)
}

// This allowlist is intentionally narrower than the runtime records. Only named
// fields below can be changed. Dates are instants, except a civil task deadline.
const writable: Record<ManagerKind, string> = {
  note: 'title content tags target',
  task: 'title content status priority start minutes tags target subtasks',
  reminder: 'title content start status repeat target',
  event: 'title start end',
  block: 'start minutes target',
  code: 'title content lang target',
  canvas: 'title content target',
  collection: 'title content target',
  folder: 'title target',
}
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !value.includes('\0')
const label = (value: unknown, max: number) => text(value,max) && !!value.trim() && !/[\u0001-\u001f\u007f]/.test(value)
const instant = (value: unknown) => text(value,40) && Number.isFinite(instantEpoch(value))

export function checkChange(c: ManagerChange) {
  ensure(c && typeof c === 'object' && !Array.isArray(c) && managerKinds.includes(c.kind))
  const allowed = writable[c.kind].split(' ')
  const keys = Object.keys(c).filter(k => k !== 'id' && k !== 'kind')
  ensure(keys.length && keys.every(k => allowed.includes(k)))
  for (const [k,v] of Object.entries(c)) {
    switch (k) {
      case 'id': case 'target': ensure(label(v,256)); break
      case 'title': ensure(label(v,160)); break
      case 'content': ensure(text(v,16000) && new TextEncoder().encode(v).length <= 16000); break
      case 'priority': ensure(typeof v === 'string' && ['low','mid','high'].includes(v)); break
      case 'status': ensure(typeof v === 'string' && (c.kind === 'task' ? ['todo','doing','done'] : ['todo','done']).includes(v)); break
      case 'repeat': ensure(typeof v === 'string' && ['none','daily','weekly','monthly'].includes(v)); break
      case 'lang': ensure(text(v,40) && /^[a-zA-Z0-9._+#-]+$/.test(v)); break
      case 'minutes': ensure(typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 10080); break
      case 'end': case 'start':
        ensure(instant(v) || (c.kind === 'task' && text(v,10) && /^\d{4}-\d\d-\d\d$/.test(v)))
        break
      case 'tags': case 'subtasks':
        ensure(Array.isArray(v) && v.length <= 32 && v.every(item => label(item,k === 'tags' ? 64 : 160)))
        ensure(new Set(v.map(item => item.trim())).size === v.length)
        if (k === 'subtasks') ensure(v.length)
        break
    }
  }
  if (!c.id && c.kind !== 'block') ensure(c.title)
  if (c.id && c.content !== undefined) ensure(c.content.trim())
  if (c.title && (c.kind === 'code' || c.kind === 'folder')) {
    ensure(!/[\\/:*?"<>|]/.test(c.title) && !/[. ]$/.test(c.title))
  }
}

// RuntimeState carries opaque extension metadata; only explicit, validated
// projections enter a proposal. Preserve the rest of each record on edits.
export type Row = { id: string, [key:string]: any }
type State = Pick<ApplicationSnapshot['state'],'notes'|'codes'|'tasks'|'reminders'|'folders'|'canvases'|'workspaces'>
export type Source = { state: State, planning: ApplicationSnapshot['planning'] }
export function rows(source: Source, kind: ManagerKind): Row[] {
  return kind === 'event' ? source.planning.events :
    kind === 'block' ? source.planning.blocks : source.state[tables[kind]]
}
type Target = { kind: ManagerKind, row: Row }
function denyCycle(list: Row[], id: string, target: string, next: (row: Row) => string[]) {
  const links = new Map(list.map(row => [row.id, next(row)]))
  const seen = new Set<string>()
  const queue = [target]
  while (queue.length) {
    const current = queue.pop()!
    ensure(current !== id, 'conflict')
    if (seen.has(current)) continue
    seen.add(current)
    for (const key of links.get(current) ?? []) queue.push(key)
  }
}
function connect(row: Row, kind: ManagerKind, target: Target, source: Source) {
  const id = target.row.id
  if (target.kind === 'folder' && ['task','reminder','note','code','folder'].includes(kind)) {
    if (kind === 'folder') denyCycle(rows(source,kind),row.id,id,r => r.parentId ? [r.parentId] : [])
    row[kind === 'folder' ? 'parentId' : 'folderId'] = id
  } else if (target.kind === 'note' && (kind === 'task' || kind === 'reminder')) {
    ensure(!row.linkedNoteId || row.linkedNoteId === id,'conflict')
    row.linkedNoteId = id
  } else if (target.kind === 'task' && kind === 'reminder') {
    ensure(!row.linkedTaskId || row.linkedTaskId === id,'conflict')
    row.linkedTaskId = id
  } else if (target.kind === 'task' && kind === 'task') {
    denyCycle(rows(source,kind),row.id,id,r => r.dependsOnTaskIds ?? [])
    row.dependsOnTaskIds = [...new Set([...(row.dependsOnTaskIds ?? []),id])]
  } else if (kind === 'collection' && ['note','code','task','reminder','canvas'].includes(target.kind)) {
    const field = target.kind + 'Ids'
    row[field] = [...new Set([...row[field],id])]
  } else throw new EditFailure('invalid')
}

function appendCard(board: Row, content: string, target?: Target) {
  const x = board.nodes.reduce((right: number, n: Row) => Math.max(right,n.x + n.width + 32),48)
  const node: Row = { id:crypto.randomUUID(), x, y:48, width:300, height:180,
    type:'text', title:board.name, content }
  if (target) {
    ensure(['note','task','code','reminder'].includes(target.kind))
    node.type = target.kind === 'code' ? 'codefile' : target.kind
    node.title = target.row.title ?? target.row.name
    node['linked' + target.kind[0].toUpperCase() + target.kind.slice(1) + 'Id'] = target.row.id
  }
  board.nodes = [...board.nodes,node]
}

function editTime(source: Source, c: ManagerChange, row: Row, target: Target | undefined, allowUnknown: boolean) {
  const { planning } = source
  const snapshot = { tasks: source.state.tasks as TaskRecord[], planning }
  const timeZone = row.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const start = c.start ?? row.start
  ensure(instant(start))
  if (c.kind === 'event') {
    ensure(!c.id || row.source?.kind === 'manual', 'conflict')
    if (row.allDay && (c.start || c.end)) throw new EditFailure('conflict')
    const end = c.end ?? (c.start && c.id
      ? new Date(instantEpoch(start) + instantEpoch(row.end) - instantEpoch(row.start)).toISOString()
      : row.end)
    ensure(instant(end) && intervalValid({start,end}))
    if (c.start || c.end) {
      const checks = planningIssues(snapshot, { start,end }, timeZone, undefined, c.id)
      ensure(!checks.some(issue => issue.code === 'overlap'),'conflict')
    }
    return { ...row, start, end, timeZone, revision:(row.revision ?? 0)+1,
      source:row.source ?? {kind:'manual'}, allDay:row.allDay ?? false }
  }
  ensure(!c.id || (row.state === 'active' && !row.locked), 'conflict')
  ensure(!target || (target.kind === 'task' && (!c.id || target.row.id === row.taskId)))
  const taskId = target?.row.id ?? row.taskId
  const task = snapshot.tasks.find(t => t.id === taskId)
  ensure(task && task.status !== 'done', 'conflict')
  const minutes = c.minutes ?? (c.id ? (instantEpoch(row.end)-instantEpoch(row.start))/60000 : task.durationMinutes)
  ensure(minutes && Number.isFinite(minutes) && minutes > 0 && minutes <= 10080)
  const end = new Date(instantEpoch(start) + minutes*60000).toISOString()
  const issues = planningIssues(snapshot, { start,end }, timeZone, task, c.id)
  ensure(!issues.some(issue => issue.code !== 'unknown-coverage'),'conflict')
  ensure(!issues.length || allowUnknown === true,'unknown')
  if (!c.id) Object.defineProperty(planning.durations,task.id,{value:minutes,enumerable:true,writable:true,configurable:true})
  return { ...row, start, end, taskId, timeZone, revision:(row.revision ?? 0)+1,
    provenance:'manual', locked:false, state:'active', acceptedIssues:issues }
}

function updateTask(source: Source, c: ManagerChange, row: Row, now: string) {
  if (!c.id) Object.assign(row,{ desc:'', tags:[], subtasks:[], status:'todo', priority:'mid', created:now })
  row.updated = now
  if (c.content !== undefined) row.desc = c.content
  if (c.priority) row.priority = c.priority
  if (c.tags) row.tags = c.tags
  if (c.minutes) row.durationMinutes = c.minutes
  if (c.subtasks) {
    const titles = new Set(row.subtasks.map((v: Row) => v.title.trim()))
    ensure(!c.subtasks.some(value => titles.has(value.trim())),'duplicate')
    row.subtasks = [...row.subtasks,...c.subtasks.map(value => ({
      id:crypto.randomUUID(), title:value.trim(), done:false,
    }))]
  }
  if (c.start) {
    row.deadline = c.start
    if (c.start.length === 10) {
      row.deadlineTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      ensure(civilDeadlineInterval(row as TaskRecord))
    } else delete row.deadlineTimeZone
  }
  if (c.status === 'done' && row.status !== 'done') {
    // Match complete-task. Never cancel an independent, linked reminder.
    source.planning.blocks = source.planning.blocks.map(b =>
      b.taskId === row.id && b.state === 'active' && instantEpoch(b.end) > instantEpoch(now)
        ? { ...b, state:'inactive', inactiveReason:'task-completed', completedAt:now, revision:b.revision+1 }
        : b)
  }
  if (c.status) row.status = c.status
}

function updateReminder(c: ManagerChange, row: Row, now: string) {
  if (!c.id) Object.assign(row,{ msg:'', repeat:'none', done:false })
  if (c.content !== undefined) row.msg = c.content
  if (c.status === 'done') ensure((c.repeat ?? row.repeat) === 'none','conflict')
  if (c.status) row.done = c.status === 'done'
  if (c.repeat) row.repeat = c.repeat
  if (c.start) row.datetime = new Date(instantEpoch(c.start)).toISOString()
  if (!c.id || c.start || c.status === 'todo' || c.repeat) {
    ensure(instant(row.datetime) && instantEpoch(row.datetime) > instantEpoch(now))
  }
  if (c.start || c.status || c.repeat) delete row.snoozeUntil
}

export function amend(source: Source, c: ManagerChange, existing: Row | undefined, target: Target | undefined,
    now: string, allowUnknown: boolean): string {
  const list = rows(source,c.kind)
  const id = c.id ?? crypto.randomUUID()
  const index = list.findIndex(item => item.id === id)
  ensure(existing ? index !== -1 : index === -1,'stale')
  let row: Row = existing ? { ...existing } : { id }
  if (c.title) row[['code','canvas','folder','collection'].includes(c.kind) ? 'name' : 'title'] = c.title.trim()
  switch (c.kind) {
    case 'note':
    case 'code': {
      ensure(!row.readonly,'conflict')
      if (!existing) Object.assign(row,{ created:now, content:'', dirty:false })
      if (c.content !== undefined) row.content = c.content
      if (c.kind === 'code') {
        row.lang = c.lang ?? row.lang ?? 'plaintext'
        if (!existing) row.lastSaved = now
      } else row.tags = c.tags ?? row.tags ?? []
      row.updated = now
      break
    }
    case 'task': updateTask(source,c,row,now); break
    case 'reminder': updateReminder(c,row,now); break
    case 'event':
    case 'block': row = editTime(source,c,row,target,allowUnknown); break
    case 'folder':
      if (!existing) Object.assign(row,{ parentId:null, created:now })
      break
    case 'collection':
      if (!existing) Object.assign(row,{ created:now,lastAccessed:now,icon:'◈',color:'#32bce6',
        noteIds:[], codeIds:[], taskIds:[], reminderIds:[], canvasIds:[] })
      if (c.content !== undefined) row.description = c.content
      break
    case 'canvas':
      if (!existing) Object.assign(row,{ created:now,nodes:[],connections:[] })
      row.updated = now
      if (target || c.content) appendCard(row,c.content ?? '',target)
      break
    default: throw new EditFailure('invalid')
  }
  if (target && c.kind !== 'canvas' && c.kind !== 'block') connect(row,c.kind,target,source)
  if (existing) list[index] = row
  else list.push(row)
  return id
}
