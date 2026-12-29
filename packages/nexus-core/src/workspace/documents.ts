import { canonicalContent, instantEpoch, intervalValid, validTimeZone } from '../planning/domain'
import { CANVAS_ALLOWED_NODE_TYPES, CANVAS_LIMITS } from '../canvas/model/canvasSchema'

export const formats = {
  notes: { suffix: '.md', label: 'Notiz', fields: ['title', 'content', 'tags', 'pinned'] },
  tasks: { suffix: '.nxtask', label: 'Aufgabe', fields: ['title', 'desc', 'status', 'priority', 'tags', 'deadline', 'deadlineTimeZone', 'durationMinutes', 'subtasks'] },
  reminders: { suffix: '.nxreminder', label: 'Erinnerung', fields: ['title', 'msg', 'datetime', 'repeat', 'done'] },
  canvases: { suffix: '.nxcanvas', label: 'Canvas', fields: ['name', 'nodes', 'connections'] },
  events: { suffix: '.nxevent', label: 'Termin', fields: ['title', 'start', 'end', 'timeZone', 'allDay'] },
  blocks: { suffix: '.nxblock', label: 'Arbeitsblock', fields: ['start', 'end', 'timeZone', 'locked'] },
} as const
export type Section = keyof typeof formats
export const sections = Object.keys(formats) as Section[]
export type Item = { id: string; folderId?: string } & Record<string, any>
export type Folder = { id: string; name: string; parentId: string | null; created?: string }
export type Records = Record<Section, Item[]> & { folders: Folder[] }
export const keyFor = (section: Section, id: string) => section + ':' + id
export const titleFor = (item: Item): string => item.title || item.name || (item.start ? 'Fokus ' + item.start.slice(0, 16).replace('T', ' ') : 'Ohne Titel')
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i
const invalid = /[<>:"/\\|?*\x00-\x1f]/g

export function cleanSegment(value: string) {
  const clean = Array.from(value.normalize('NFC').replace(invalid, '-').trim()).slice(0, 68).join('').replace(/^[.]+|[. ]+$/g, '')
  return clean && !reserved.test(clean) ? clean : '_' + (clean || 'Ohne Titel')
}

export function ensureFolder(folders: Folder[], path: string, now: string) {
  if (path === '') return null
  if (typeof path !== 'string' || path.length > 240 || path.split('/').length > 12) throw Error('Ungültiger Ordnerpfad.')
  let parentId: string | null = null
  for (const name of path.split('/')) {
    if (cleanSegment(name) !== name) throw Error('Ungültiger Ordnername. Verwende einfache Namen ohne Sonderzeichen.')
    const matches = folders.filter(f => f.parentId === parentId && f.name.toLowerCase() === name.toLowerCase())
    if (matches.length > 1) throw Error('Mehrdeutiger Ordnerpfad.')
    if (!matches.length) {
      const folder = { id: crypto.randomUUID(), name, parentId, created: now }
      folders.push(folder)
      parentId = folder.id
    } else parentId = matches[0].id
  }
  return parentId
}

export function folderPaths(folders: Folder[]) {
  const byId = new Map(folders.map(f => [f.id, f]))
  const result = new Map<string, string>()
  const used = new Set<string>()
  function visit(id: string, depth: number): string {
    if (result.has(id)) return result.get(id)!
    const current = byId.get(id)
    if (!current || depth > 64) throw Error('Ordner fehlt oder enthält einen Zyklus.')
    const prefix = current.parentId ? visit(current.parentId, depth + 1) + '/' : ''
    const stem = prefix + cleanSegment(current.name)
    let name = stem
    for (let i = 2; used.has(name.toLowerCase()); i++) name = stem + ' (' + i + ')'
    result.set(id, name)
    used.add(name.toLowerCase())
    return name
  }
  for (const id of [...byId.keys()].sort()) visit(id, 0)
  return result
}

function contextFor(section: Section, item: Item) {
  const context: Record<string, unknown> = {}
  const fields = section === 'blocks' ? ['taskId', 'state'] : section === 'events' ? ['source']
    : section === 'tasks' ? ['linkedNoteId', 'dependsOnTaskIds', 'blocked'] : section === 'reminders' ? ['linkedNoteId', 'linkedTaskId'] : []
  for (const field of fields) if (item[field] !== undefined) context[field] = item[field]
  return Object.keys(context).length ? context : undefined
}

export function encodeDocument(section: Section, item: Item) {
  if (section === 'notes') return item.content as string
  const data = Object.fromEntries(formats[section].fields.map(field => [field, item[field]]))
  return JSON.stringify({ format: 'nexus-' + section, version: 1, id: item.id, context: contextFor(section, item), data }, null, 2) + '\n'
}

export function decodeDocument(section: Section, id: string, text: string, current?: Item) {
  if (section === 'notes') return { content: text }
  const doc = JSON.parse(text)
  if (doc?.format !== 'nexus-' + section || doc.version !== 1 || doc.id !== id ||
      Object.keys(doc).some(k => !['format', 'version', 'id', 'context', 'data'].includes(k))) {
    throw Error('Dateiformat, Version oder ID stimmen nicht überein.')
  }
  if (current && canonicalContent(doc.context ?? null) !== canonicalContent(contextFor(section, current) ?? null)) {
    throw Error('Verknüpfungen und Status im Feld context sind schreibgeschützt.')
  }
  return doc.data
}

export function patchItem(section: Section, previous: Item, fields: Record<string, unknown>, now: string): Item {
  const keys: readonly string[] = formats[section].fields
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) ||
      Object.keys(fields).some(key => !keys.includes(key))) throw Error('Unbekannte oder schreibgeschützte Felder.')
  const next = { ...previous, ...fields } as Item
  function check(ok: unknown, detail: string) { if (!ok) throw Error('Ungültiges Feld in ' + section + ' · ' + detail) }
  for (const key of ['title', 'name', 'content', 'desc', 'msg']) {
    if (key in fields) check(typeof next[key] === 'string' && (!['title', 'name'].includes(key) || next[key].trim().length > 0), key)
  }
  for (const key of ['pinned', 'locked', 'allDay', 'done']) if (key in fields) check(typeof next[key] === 'boolean', key)
  if ('tags' in fields) check(Array.isArray(next.tags) && next.tags.every((t: unknown) => typeof t === 'string'), 'tags')
  if (section === 'tasks') {
    check(['todo', 'doing', 'done'].includes(next.status) && ['low', 'mid', 'high'].includes(next.priority), 'status / priority')
    if ('deadline' in fields && next.deadline === null) { delete next.deadline; delete next.deadlineTimeZone }
    if ('deadline' in fields && next.deadline !== undefined) check(typeof next.deadline === 'string' && next.deadline.length > 0, 'deadline')
    if (next.deadline && ('deadline' in fields || 'deadlineTimeZone' in fields)) {
      check(typeof next.deadline === 'string' && (Number.isFinite(instantEpoch(next.deadline)) ||
        (/^\d{4}-\d\d-\d\d$/.test(next.deadline) && Number.isFinite(Date.parse(next.deadline)) &&
          new Date(next.deadline).toISOString().slice(0, 10) === next.deadline &&
          (next.deadline === previous.deadline || validTimeZone(next.deadlineTimeZone)))), 'deadline')
    }
    if ('deadlineTimeZone' in fields && next.deadlineTimeZone !== undefined) check(typeof next.deadlineTimeZone === 'string' && validTimeZone(next.deadlineTimeZone), 'deadlineTimeZone')
    if ('durationMinutes' in fields) check(Number.isInteger(next.durationMinutes) && next.durationMinutes > 0 && next.durationMinutes <= 10080, 'durationMinutes')
    if ('subtasks' in fields) check(Array.isArray(next.subtasks) && next.subtasks.every((s: Item) =>
      typeof s?.id === 'string' && s.id && typeof s.title === 'string' && typeof s.done === 'boolean'), 'subtasks')
  }
  if (section === 'reminders') {
    check(typeof next.datetime === 'string' && Number.isFinite(instantEpoch(next.datetime)), 'datetime')
    check(['none', 'daily', 'weekly', 'monthly'].includes(next.repeat), 'repeat')
    if (previous.datetime !== next.datetime || previous.done !== next.done) delete next.snoozeUntil
  }
  if (section === 'events' || section === 'blocks') {
    check(typeof next.start === 'string' && typeof next.end === 'string' &&
      intervalValid({ start: next.start, end: next.end }) && typeof next.timeZone === 'string' && validTimeZone(next.timeZone), 'Zeitraum')
    next.revision = previous.revision + 1
  }
  if (section === 'canvases') {
    check(Array.isArray(next.nodes) && next.nodes.length <= CANVAS_LIMITS.maxNodes &&
      Array.isArray(next.connections) && next.connections.length <= CANVAS_LIMITS.maxConnections, 'Canvas-Größe')
    const ids = new Set(next.nodes.map((n: Item) => n.id))
    check(ids.size === next.nodes.length && next.nodes.every((n: Item) =>
      CANVAS_ALLOWED_NODE_TYPES.includes(n.type) && [n.x, n.y, n.width, n.height].every(Number.isFinite) &&
      n.width > 0 && n.height > 0 && typeof n.title === 'string' && typeof n.content === 'string'), 'nodes')
    check(next.connections.every((edge: Item) => ids.has(edge.fromId) && ids.has(edge.toId)), 'connections')
  }
  if (['notes', 'tasks', 'canvases'].includes(section)) next.updated = now
  return next
}
