import { CloudError, type Kind } from '../../../../tools/cloud-foundation/client.mts'
import { prepareReminderPortable } from '../reminders/reminderDomain.ts'

export const tables = {
  note:'notes', task:'tasks', reminder:'reminders', reminderOccurrence:'occurrences',
  event:'events', block:'blocks', availability:'availabilityRows',
  folder:'folders', collection:'workspaces', code:'codes', canvas:'canvases',
} as const satisfies Record<Kind, string>
export const kinds = Object.keys(tables) as Kind[]
type Fields = Record<string, any>
const valid: (ok: unknown) => asserts ok = ok => { if (!ok) throw new CloudError('protocol') }
const text = (v: unknown) => typeof v === 'string'
const strings = (v: unknown) => Array.isArray(v) && v.every(text)
const stamp = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v))
const bool = (v: unknown) => typeof v === 'boolean'
const optional = (v: unknown, fn: (x: unknown) => boolean) => v === undefined || fn(v)
const integer = (x: number) => Number.isSafeInteger(x) && x >= 0
const one = (v: unknown, options: string) => typeof v === 'string' && options.split(' ').includes(v)
function fields(v: Fields, allowed: string) {
  const keys = new Set(allowed.split(' '))
  valid(v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => keys.has(k)))
}
function interval(v: Fields) {
  valid(v && stamp(v.start) && stamp(v.end) && Date.parse(v.start) < Date.parse(v.end))
}
function timeZone(zone: string) {
  valid(text(zone) && zone && !/^[+-]/.test(zone))
  try { new Intl.DateTimeFormat('en',{timeZone:zone}) } catch { throw new CloudError('protocol') }
}
function ids(items: Fields[]) {
  valid(Array.isArray(items) && items.every(i => i && typeof i.id === 'string' && i.id))
  const result = new Set(items.map(i => i.id))
  valid(result.size === items.length)
  return result
}
function project(v: Fields) {
  valid(optional(v.status,x => one(x,'idea backlog todo doing review done blocked')) &&
    optional(v.priority,x => one(x,'low mid high critical')) && optional(v.tags,strings))
  for (const k of ['owner','dueDate','milestone','blockedReason']) valid(optional(v[k],text))
  for (const k of ['estimate','progress','effort']) valid(optional(v[k],Number.isFinite))
}
function canvas(v: Fields) {
  fields(v,'name nodes connections created updated')
  valid(text(v.name) && stamp(v.created) && stamp(v.updated))
  const nodes = ids(v.nodes)
  ids(v.connections)
  for (const n of v.nodes) {
    fields(n,'id type title x y width height nodeScale autoSize content color items codeLang linkedNoteId linkedCodeId linkedTaskId linkedReminderId pm status priority progress dueDate owner tags effort lane icon')
    valid(one(n.type,'text markdown checklist image code note codefile task reminder goal milestone decision risk project') &&
      text(n.title) && text(n.content) && [n.x,n.y,n.width,n.height].every(Number.isFinite) &&
      n.width > 0 && n.height > 0 && optional(n.nodeScale,Number.isFinite) && optional(n.autoSize,bool))
    if (n.type === 'image' && n.content) valid(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(n.content))
    for (const k of ['color','codeLang','linkedNoteId','linkedCodeId','linkedTaskId','linkedReminderId','lane','icon']) valid(optional(n[k],text))
    project(n)
    if (n.pm !== undefined) {
      fields(n.pm,'status priority owner dueDate estimate progress tags milestone blockedReason')
      project(n.pm)
    }
    if (n.items !== undefined) {
      ids(n.items)
      for (const item of n.items) {
        fields(item,'id text done')
        valid(text(item.text) && bool(item.done))
      }
    }
  }
  for (const edge of v.connections) {
    fields(edge,'id fromId toId color label')
    valid(nodes.has(edge.fromId) && nodes.has(edge.toId) && optional(edge.color,text) && optional(edge.label,text))
  }
}

// JSONB may reorder object keys. Preserve list order and strip only optional undefined properties.
function ordered(value: any): any {
  if (Array.isArray(value)) return value.map(ordered)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort()
    .filter(k => value[k] !== undefined).map(k => [k,ordered(value[k])]))
  return value
}
export function otherRecord(kind: Exclude<Kind,'note'|'task'|'event'|'reminder'>, id: string, v: Fields) {
  switch (kind) {
    case 'code':
      fields(v,'name lang content created updated lastSaved readonly pinned folderId')
      valid(text(v.name) && text(v.lang) && text(v.content) && stamp(v.created) && stamp(v.updated) &&
        optional(v.lastSaved,stamp) && optional(v.readonly,bool) && optional(v.pinned,bool) &&
        (v.folderId == null || text(v.folderId)))
      break
    case 'folder':
      fields(v,'name parentId color created')
      valid(text(v.name) && (v.parentId === null || (text(v.parentId) && v.parentId !== id)) &&
        optional(v.color,text) && stamp(v.created))
      break
    case 'collection':
      fields(v,'name icon color description created lastAccessed noteIds codeIds taskIds reminderIds canvasIds')
      valid(text(v.name) && text(v.icon) && text(v.color) && optional(v.description,text) &&
        stamp(v.created) && stamp(v.lastAccessed))
      for (const key of ['noteIds','codeIds','taskIds','reminderIds','canvasIds']) valid(strings(v[key]))
      break
    case 'block':
      fields(v,'taskId start end timeZone revision provenance locked state inactiveReason completedAt acceptedIssues')
      interval(v)
      timeZone(v.timeZone)
      valid(text(v.taskId) && v.taskId && integer(v.revision) && v.provenance === 'manual' &&
        bool(v.locked) && one(v.state,'active inactive') && optional(v.completedAt,stamp) &&
        (v.inactiveReason === undefined || v.inactiveReason === 'task-completed') && Array.isArray(v.acceptedIssues))
      for (const issue of v.acceptedIssues) {
        fields(issue,'code message entityId')
        valid(one(issue.code,'overlap unknown-coverage outside-availability blocked dependency deadline unresolved-task') &&
          text(issue.message) && optional(issue.entityId,text))
      }
      break
    case 'availability':
      fields(v,'horizon windows timeZone coverage sourceIds updatedAt')
      valid(id === 'availability' && strings(v.sourceIds) && one(v.coverage,'complete unknown') &&
        stamp(v.updatedAt) && Array.isArray(v.windows))
      timeZone(v.timeZone)
      for (const item of [v.horizon,...v.windows]) { fields(item,'start end'); interval(item) }
      break
    case 'canvas': canvas(v); break
    case 'reminderOccurrence':
      valid(v.reminderId === id)
      try { prepareReminderPortable({format:'nexus-reminder-occurrence-transfer',version:1,cadence:'UTC',occurrences:[v]}) }
      catch { throw new CloudError('protocol') }
      break
    default: throw new CloudError('protocol')
  }
  return ordered(v) as Fields
}
