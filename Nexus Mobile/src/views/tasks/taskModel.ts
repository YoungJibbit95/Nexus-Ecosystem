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
export function normalizeTags(value: string) {
  return Array.from(new Set(value.split(',').map(tag => tag.trim().replace(/^#/, '')).filter(Boolean)))
}

export function taskLanes(tasks: Task[], showDone: boolean) {
  const lanes: Record<'all' | Task['status'], Task[]> = { all: [], todo: [], doing: [], done: [] }
  for (const task of tasks) {
    if (showDone || task.status !== 'done') lanes.all.push(task)
    lanes[task.status].push(task)
  }
  return lanes
}

/** Limit batch actions to the rendered page, including collapsed sections and pagination. */
export function taskSelection(page: readonly Pick<Task, 'id'>[], selected: string[], pending: string[] | null) {
  const visible = new Set(page.map(item => item.id))
  const selection = selected.filter(id => visible.has(id))
  const confirmDelete = selection.length > 0 && pending?.length === selection.length &&
    selection.every((id, index) => pending[index] === id)
  return { selection, confirmDelete }
}
