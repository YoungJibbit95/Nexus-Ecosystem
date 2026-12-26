import type { Task } from '../../store/appStore'
import type { AttentionReason } from '../product/productAttention'

export type ScheduledTask = Task & { durationMinutes?: number; deadlineTimeZone?: string }
export const statuses = { todo: 'Offen', doing: 'Aktiv', done: 'Erledigt' } as const
export const priorities = { high: 'Hoch', mid: 'Mittel', low: 'Niedrig' } as const
export const modes = ['board','focus','due-soon','high-priority','blocked','overdue'] as const
export type Mode = typeof modes[number]
export const modeLabels: Record<Mode,string> = {
  board:'Alle Aufgaben', focus:'Mein Fokus', 'due-soon':'Bald fällig', 'high-priority':'Hohe Priorität', blocked:'Blockiert', overdue:'Überfällig',
}
export const templates = {
  today: { title: 'Wichtigste Aufgabe', desc: 'Tagesfokus', status: 'todo', priority:'mid', tags:['today'] },
  bug: { title:'Fehler beheben', desc:'Reproduzieren, beheben und testen', status:'todo', priority:'high', tags:['bug'] },
  focus: { title:'Fokuszeit', desc:'90 Minuten ohne Unterbrechungen', status:'doing', priority:'mid', durationMinutes:90, tags:['focus'] },
} as const
export function taskFilter(tasks: Task[], facts: Map<string,AttentionReason[]>, mode: Mode, query: string, priority: Task['priority'][], tag: string) {
  const match = query.trim().toLocaleLowerCase()
  const rank = new Map(Array.from(facts.keys()).map((id,index) => [id, index]))
  const result = tasks.filter(task => {
    const reasons = facts.get(task.id) || []
    if (mode !== 'board' && task.status === 'done') return false
    if (mode === 'focus') {
      if (reasons.includes('blocked') || reasons.includes('unresolved')) return false
      if (!reasons.length && task.status !== 'doing' && !task.tags?.some(item => item === 'focus' || item === 'today')) return false
    } else if (mode !== 'board' && !reasons.includes(mode)) return false
    if (priority.length && !priority.includes(task.priority) || tag && !task.tags?.includes(tag)) return false
    return !match || [task.title,task.desc,...(task.tags || [])].some(value => value?.toLocaleLowerCase().includes(match))
  })
  return mode === 'focus' ? result.sort((a,b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity)) : result
}
export function localDeadline(instant?: string) {
  if (!instant) return ''
  if (instant.length === 10) return instant
  const date = new Date(instant)
  if (Number.isNaN(+date)) return ''
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0,10)
}
export function deadlineChange(original: ScheduledTask | undefined, day: string, zone: string) {
  if (day === localDeadline(original?.deadline) && (original?.deadline?.length !== 10 || original.deadlineTimeZone)) return {}
  return { deadline:day || undefined, deadlineTimeZone:day ? zone : undefined }
}
export function normalizeTags(value: string) {
  return Array.from(new Set(value.split(',').map(tag => tag.trim().replace(/^#/, '')).filter(Boolean)))
}
