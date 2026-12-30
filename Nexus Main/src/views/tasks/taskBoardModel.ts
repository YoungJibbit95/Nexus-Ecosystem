import type { Task } from '../../store/appStore'

export const TASK_WORK_MODES = ['board', 'focus', 'due-soon', 'high-priority', 'blocked'] as const
export type TaskWorkMode = typeof TASK_WORK_MODES[number]
export type TaskBoardRow = {
  task: Task
  dependencyCount: number
  blocked: boolean
  dueSoon: boolean
  overdue: boolean
  score: number
}

const dueWindow = 48 * 60 * 60 * 1000

// One timestamp for cards, counts and filters. No periodic polling: the next
// change is either a task entering the 48-hour window or its deadline.
export function buildTaskBoard(tasks: Task[], now = Date.now()) {
  const taskMap = new Map<string, Task>()
  for (const task of tasks) taskMap.set(task.id, task)
  const counts = { board: tasks.length, focus: 0, 'due-soon': 0, 'high-priority': 0, blocked: 0 }
  const stats = { total: tasks.length, done: 0, doing: 0, overdue: 0 }
  const tags = new Set<string>()
  let nextChange = Infinity
  const rows = tasks.map(task => {
    const done = task.status === 'done'
    let dependencyCount = 0
    for (const id of task.dependsOnTaskIds ?? []) {
      const dependency = taskMap.get(id)
      if (dependency && dependency.status !== 'done') dependencyCount++
    }
    const blocked = Boolean(task.blocked) || dependencyCount > 0
    const deadline = !done && task.deadline ? Date.parse(task.deadline) : NaN
    const dueSoon = deadline > now && deadline - now <= dueWindow
    const overdue = deadline < now
    if (deadline >= now) {
      nextChange = Math.min(nextChange, deadline - now > dueWindow ? deadline - dueWindow : deadline + 1)
    }
    for (const tag of task.tags ?? []) tags.add(tag)
    let score = 0
    if (done) stats.done++
    else {
      if (task.status === 'doing') { stats.doing++; score += 4 }
      if (task.priority === 'high') { counts['high-priority']++; score += 3 }
      if (dueSoon) { counts['due-soon']++; score += 3 }
      if (overdue) { stats.overdue++; score += 4 }
      if (blocked) { counts.blocked++; score += 2 }
      if (task.tags?.includes('focus')) score += 2
      if (task.tags?.includes('today')) score++
      if (score > 0) counts.focus++
    }
    return { task, dependencyCount, blocked, dueSoon, overdue, score }
  })
  return { taskMap, rows, counts, stats, allTags: Array.from(tags), nextChange }
}

// Normalize large descriptions only if a search actually needs them. Edited
// tasks are immutable replacements and obsolete entries are garbage collected.
const searchText = new WeakMap<Task, string>()
function matches(task: Task, query: string) {
  let text = searchText.get(task)
  if (text === undefined) {
    text = `${task.title}\n${task.desc || ''}`.toLowerCase()
    searchText.set(task, text)
  }
  return text.includes(query)
}

export function filterTaskBoard(rows: TaskBoardRow[], mode: TaskWorkMode, search: string,
  priorities: string[], tag: string, showDone: boolean) {
  const query = search.trim().toLowerCase()
  const columns: Record<Task['status'], TaskBoardRow[]> = { todo: [], doing: [], done: [] }
  let visible = 0
  for (const row of rows) {
    const { task } = row
    if (task.status === 'done' && (!showDone || mode !== 'board')) continue
    if (mode === 'focus' && !row.score) continue
    if (mode === 'due-soon' && !row.dueSoon) continue
    if (mode === 'blocked' && !row.blocked) continue
    if (mode === 'high-priority' && task.priority !== 'high') continue
    if (priorities.length && !priorities.includes(task.priority)) continue
    if (tag && !task.tags?.includes(tag)) continue
    if (query && !matches(task, query)) continue
    if (task.status !== 'todo' && task.status !== 'doing' && task.status !== 'done') continue
    columns[task.status].push(row)
    visible++
  }
  if (mode === 'focus') {
    for (const column of Object.values(columns)) column.sort((a, b) => b.score - a.score)
  }
  return { columns, visible }
}

// Derive every bulk action from the same filtered rows as the board.
export function selectedOnBoard(ids: readonly string[], columns: Record<Task['status'], TaskBoardRow[]>) {
  if (!ids.length) return new Set<string>()
  const wanted = new Set(ids)
  const selected = new Set<string>()
  for (const column of Object.values(columns)) {
    for (const { task } of column) if (wanted.has(task.id)) selected.add(task.id)
  }
  return selected
}
