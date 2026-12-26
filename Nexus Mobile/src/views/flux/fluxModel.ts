import type { AttentionItem, AttentionReason } from '../product/productAttention'
import type { Activity } from '../../store/appStore'

export const presets = ['all', 'overdue', 'due-soon', 'high-priority', 'blocked', 'unresolved', 'conflict', 'focus', 'reminder-triage', 'task-backlog'] as const
export type Preset = typeof presets[number]
export const presetLabels: Record<Preset, string> = {
  all: 'Alles', overdue: 'Überfällig', 'due-soon': 'Nächste 48 Stunden', 'high-priority': 'Hohe Priorität',
  blocked: 'Blockiert', unresolved: 'Klärung nötig', conflict: 'Zeitkonflikt', focus: 'Handlungsfähig',
  'reminder-triage': 'Erinnerungen', 'task-backlog': 'Noch nicht eingeplant',
}
export const kinds = ['all', 'task', 'reminder', 'planning'] as const
export const sources = ['all', 'note', 'code', 'task', 'reminder', 'system'] as const
export const sourceLabels = {
  all: 'Alle Quellen', task: 'Aufgaben', reminder: 'Erinnerungen', planning: 'Planung',
  note: 'Notizen', code: 'Code', system: 'System',
}

export type FluxFilters = {
  preset: Preset
  kind: typeof kinds[number]
  sort: 'severity' | 'time'
  focus: boolean
  source: typeof sources[number]
}
export function readFilters(raw: string | null): FluxFilters {
  let saved
  try { saved = JSON.parse(raw || '{}') } catch { /* Invalid settings fall back to the full feed. */ }
  return {
    preset: presets.includes(saved?.preset) ? saved.preset : 'all',
    kind: kinds.includes(saved?.kind) ? saved.kind : 'all',
    sort: saved?.sort === 'time' ? 'time' : 'severity',
    focus: saved?.focus === true,
    source: sources.includes(saved?.source) ? saved.source : 'all',
  }
}

/** Counts reflect source, focus and search, independent of the selected preset.
 * Core already orders by severity. Stable time sorting keeps that order on ties. */
export function selectAttention(items: readonly AttentionItem[], filters: FluxFilters, needle: string, labels: Record<AttentionReason, string>) {
  const counts = Object.fromEntries(presets.map(key => [key, 0])) as Record<Preset, number>
  const rows: AttentionItem[] = []
  for (const item of items) {
    if (filters.kind !== 'all' && item.kind !== filters.kind) continue
    const actionable = item.kind === 'task' && !item.reasons.includes('blocked') && !item.reasons.includes('unresolved')
    if (filters.focus && !actionable) continue
    if (needle && ![item.title, item.detail, ...item.reasons.map(reason => labels[reason])].join(' ').toLocaleLowerCase().includes(needle)) continue
    const matches: Preset[] = ['all']
    if (actionable) matches.push('focus')
    if (item.kind === 'reminder') matches.push('reminder-triage')
    for (const reason of item.reasons) matches.push(reason === 'unplanned' ? 'task-backlog' : reason)
    for (const key of matches) counts[key]++
    if (matches.includes(filters.preset)) rows.push(item)
  }
  if (filters.sort === 'time') rows.sort((a, b) => a.time === b.time ? 0 : a.time < b.time ? -1 : 1)
  return { counts, rows }
}

const actions = new Map([
  ['created', 'Erstellt'], ['updated', 'Bearbeitet'], ['deleted', 'Gelöscht'],
  ['completed', 'Erledigt'], ['occurrence-completed', 'Wiederholung erledigt'],
])
const taskStates = new Map([['todo', 'Offen'], ['doing', 'In Arbeit'], ['done', 'Erledigt']])
export function actionLabel(action: string) {
  const change = /^status:(\w+)->(\w+)$/.exec(action)
  return change ? (taskStates.get(change[1]) || change[1]) + ' → ' + (taskStates.get(change[2]) || change[2]) : actions.get(action) || action
}

export function selectActivity(items: readonly Activity[], source: FluxFilters['source'], needle: string) {
  return items.filter(item => (source === 'all' || source === item.type) &&
    (!needle || [item.targetName, actionLabel(item.action), item.action, sourceLabels[item.type]].join(' ').toLocaleLowerCase().includes(needle)))
    .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
}

type Catalog = {
  tasks: { id: string }[]
  reminders: { id: string }[]
  codes: { id: string; name: string }[]
  notes: { id: string; title: string }[]
}

/** Legacy note and code activities sometimes carry only a name. Never use
 * the name to replace a deleted ID or guess between multiple matches. */
export function activityTarget(entry: Activity, catalog: Catalog) {
  const { type: kind, targetId, targetName } = entry
  if (kind === 'system') return null
  if (kind === 'task' || kind === 'reminder') {
    const records = kind === 'task' ? catalog.tasks : catalog.reminders
    return targetId && records.some(record => record.id === targetId) ? { kind, id: targetId } : null
  }
  if (!targetId && !targetName?.trim()) return null
  const matches = kind === 'note'
    ? catalog.notes.filter(note => targetId ? note.id === targetId : note.title === targetName)
    : catalog.codes.filter(file => targetId ? file.id === targetId : file.name === targetName)
  return matches.length === 1 ? { kind, id: matches[0].id } : null
}
