import { array, boolean, enumeration, integer, literal, object, string, union, validateSchema, type Infer } from '@nexus/core/local-integration/schema'
import { NOTES_MAGIC_DEFINITIONS } from '@nexus/core/notes/magicRegistry'
import { validTimeZone } from '@nexus/core/planning/domain'
import { planningDayHorizon } from '@nexus/core/planning/planningTime'
import type { View } from '../../components/Sidebar'

export const maxPlanBytes = 4 * 1024 * 1024
const key = string(40, { pattern: '^[a-z][a-z0-9-]{0,39}$' })
const title = string(200, { pattern: '\\S' })
const body = string(12000)
const tags = array(string(64, { minLength: 1 }), 20, 0, true)
const date = string(10, { format: 'date' })
const instant = string(40, { format: 'date-time' })
const magic = union(...NOTES_MAGIC_DEFINITIONS.map(definition => object({
  template: literal(definition.id),
  values: object(Object.fromEntries(definition.fields.map(field => [
    field.key, field.multiline ? string(4000) : string(250, { pattern: '^[^\\r\\n]*$' }),
  ]))),
})))
const node = object({
  key, title, type: enumeration('text', 'markdown', 'checklist', 'note', 'task', 'reminder', 'goal', 'milestone', 'decision', 'risk', 'project'),
  content: body, items: array(title, 30), ref: key, owner: string(120), dueDate: date, tags,
  status: enumeration('todo', 'doing', 'blocked', 'done'), priority: enumeration('low', 'mid', 'high', 'critical'), progress: integer(0, 100),
}, ['content', 'items', 'ref', 'owner', 'dueDate', 'tags', 'status', 'priority', 'progress'])
const schema = object({
  format: literal('nexus-assistant-draft'), version: literal(1),
  bundleId: string(36, { pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' }),
  title, timeZone: string(100, { minLength: 1 }),
  notes: array(object({ key, title, markdown: body, tags, magic: array(magic, 12) }, ['markdown', 'tags', 'magic']), 30),
  tasks: array(object({
    key, title, description: body, status: enumeration('todo', 'doing', 'done'), priority: enumeration('low', 'mid', 'high'),
    deadline: union(date, instant), durationMinutes: integer(1, 10080), tags, noteKey: key, dependsOn: array(key, 40, 0, true), subtasks: array(title, 30),
  }, ['description', 'status', 'priority', 'deadline', 'durationMinutes', 'tags', 'noteKey', 'dependsOn', 'subtasks']), 60),
  reminders: array(object({
    key, title, datetime: instant, message: body, repeat: enumeration('none', 'daily', 'weekly', 'monthly'), noteKey: key, taskKey: key,
  }, ['message', 'repeat', 'noteKey', 'taskKey']), 40),
  events: array(object({ key, title, start: instant, end: instant, allDay: boolean }, ['allDay']), 40),
  blocks: array(object({ key, taskKey: key, start: instant, end: instant, locked: boolean }, ['locked']), 60),
  canvases: array(object({
    key, title, nodes: array(node, 50, 1), connections: array(object({ from: key, to: key, label: string(120) }, ['label']), 100),
  }, ['connections']), 8),
}, ['notes', 'tasks', 'reminders', 'events', 'blocks', 'canvases'])
export type Plan = Infer<typeof schema>
export const collections = ['notes', 'tasks', 'reminders', 'events', 'blocks', 'canvases'] as const
export const requiredViews: Record<typeof collections[number], View> = {
  notes: 'notes', tasks: 'tasks', reminders: 'reminders', events: 'calendar', blocks: 'calendar', canvases: 'canvas',
}

export class PlanError extends Error {}
export function check(value: unknown, message: string): asserts value {
  if (!value) throw new PlanError(message)
}

function validateTimes(plan: Plan) {
  check(validTimeZone(plan.timeZone), 'Die IANA-Zeitzone ist ungültig.')
  const local = new Intl.DateTimeFormat('en-GB', {
    timeZone: plan.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  function verify(value: string, key: string, allDay = false) {
    if (value.length === 10) {
      try { planningDayHorizon(value, plan.timeZone) }
      catch { throw new PlanError('Ungültiger Kalendertag bei „' + key + '“.') }
      return
    }
    const millis = Date.parse(value)
    check(Number.isFinite(millis), 'Ungültige Zeit bei „' + key + '“.')
    const parts = Object.fromEntries(local.formatToParts(millis).map(part => [part.type, part.value]))
    const day = [parts.year.padStart(4, '0'), parts.month, parts.day].join('-')
    const time = [parts.hour, parts.minute, parts.second].join(':')
    check(value.endsWith('Z') || value.slice(0, 19) === day + 'T' + time, 'Der Zeitversatz bei „' + key + '“ passt nicht zu ' + plan.timeZone + '.')
    check(!allDay || time === '00:00:00' && millis % 1000 === 0, 'Ganztagstermine beginnen und enden um Mitternacht in der gewählten Zeitzone.')
  }
  for (const task of plan.tasks || []) if (task.deadline) verify(task.deadline, task.key)
  for (const reminder of plan.reminders || []) verify(reminder.datetime, reminder.key)
  for (const entry of [...plan.events || [], ...plan.blocks || []]) {
    const allDay = 'allDay' in entry && entry.allDay
    verify(entry.start, entry.key, allDay)
    verify(entry.end, entry.key, allDay)
    check(Date.parse(entry.start) < Date.parse(entry.end), 'Das Ende muss nach dem Beginn liegen bei „' + entry.key + '“.')
  }
}

export function readPlan(text: string, available: readonly View[]): Plan {
  check(text.length <= maxPlanBytes && new TextEncoder().encode(text).length <= maxPlanBytes, 'Der Plan darf höchstens 4 MiB groß sein.')
  let input: unknown
  try { input = JSON.parse(text.trim()) }
  catch { throw new PlanError('Ungültiges JSON. Füge nur den vollständigen Entwurf ein.') }
  const validation = validateSchema(schema, input, {})
  if (!validation.valid && 'issues' in validation) {
    const first = validation.issues[0]
    throw new PlanError('Ungültiger Plan bei ' + (first.path || 'der Kopfzeile') + '. Bitte Felder, Pflichtangaben und Format prüfen.')
  }
  const plan = input as Plan
  const keys = new Map<string, string>()
  function register(key: string, kind: string) {
    check(!keys.has(key), 'Doppelter Schlüssel „' + key + '“.')
    keys.set(key, kind)
  }
  for (const group of collections) {
    check(!plan[group]?.length || available.includes(requiredViews[group]), 'Der Bereich für „' + group + '“ ist in dieser Sitzung nicht freigeschaltet.')
    for (const entry of plan[group] || []) register(entry.key, group)
  }
  check(keys.size, 'Der Plan enthält keine neuen Einträge.')
  validateTimes(plan)
  function checkRef(key: string, kind: string) {
    check(keys.get(key) === kind, 'Das Ziel „' + key + '“ fehlt oder hat den falschen Typ.')
  }
  const tasks = new Map((plan.tasks || []).map(task => [task.key, task]))
  const visited = new Set<string>(), path = new Set<string>()
  function checkDependencies(key: string) {
    if (visited.has(key)) return
    checkRef(key, 'tasks')
    check(!path.has(key), 'Zirkuläre Abhängigkeit bei „' + key + '“.')
    path.add(key)
    for (const other of tasks.get(key)!.dependsOn || []) checkDependencies(other)
    path.delete(key)
    visited.add(key)
  }
  for (const task of tasks.values()) {
    if (task.noteKey) checkRef(task.noteKey, 'notes')
    checkDependencies(task.key)
  }
  for (const entry of plan.reminders || []) {
    if (entry.noteKey) checkRef(entry.noteKey, 'notes')
    if (entry.taskKey) checkRef(entry.taskKey, 'tasks')
  }
  for (const block of plan.blocks || []) {
    checkRef(block.taskKey, 'tasks')
    check(tasks.get(block.taskKey)!.status !== 'done', 'Arbeitsblöcke brauchen eine offene Aufgabe.')
  }
  for (const board of plan.canvases || []) {
    const nodes = new Set<string>()
    for (const item of board.nodes) {
      register(item.key, 'nodes')
      nodes.add(item.key)
      const linked = item.type === 'task' || item.type === 'note' || item.type === 'reminder'
      check(linked === Boolean(item.ref), 'Verknüpfung bei „' + item.key + '“ prüfen.')
      if (item.ref) checkRef(item.ref, item.type + 's')
      check(!item.items || item.type === 'checklist', 'Nur Checklisten unterstützen „items“.')
    }
    const links = new Set<string>()
    for (const edge of board.connections || []) {
      const pair = edge.from + ':' + edge.to
      check(nodes.has(edge.from) && nodes.has(edge.to) && edge.from !== edge.to && !links.has(pair), 'Ungültige Verbindung in „' + board.title + '“.')
      links.add(pair)
    }
  }
  for (const item of plan.notes || []) {
    check(!/(?:~{3,}|`{3,})\s*nexus-(?:task|reminder)/i.test(item.markdown || ''), 'Für verknüpfte Aufgaben und Erinnerungen bitte noteKey verwenden.')
    for (const block of item.magic || []) {
      check(!Object.values(block.values).some(value => value.includes('```')), 'Ein Magic-Feld darf keinen Block schließen.')
      if (block.template === 'nexus-card') check(/^https?:\/\/\S+$/i.test(block.values.url), 'Für Bildkarten sind nur HTTP- und HTTPS-Adressen erlaubt.')
    }
  }
  return plan
}
