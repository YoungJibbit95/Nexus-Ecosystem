import { useCallback, useMemo } from 'react'
import { Activity, Bell, CheckSquare, Code, FileText, Zap } from 'lucide-react'

import type { WidgetId } from './dashboardLayout'

type Entity = Record<string, any>
type Input = { visible: ReadonlySet<WidgetId>; notes: Entity[]; tasks: Entity[]; reminders: Entity[]; activities: Entity[]; accent: string; accent2: string }
// Only four previews are rendered. Rank each date once and preserve input
// order on ties without sorting a full copy of the workspace.
function firstFour(entries: Entity[], rank: (entry: Entity) => number) {
  const result: { entry: Entity; score: number }[] = []
  for (const entry of entries) {
    const value = rank(entry)
    const score = Number.isFinite(value) ? value : Infinity
    if (result.length === 4 && score >= result[3].score) continue
    let index = result.length
    while (index > 0 && score < result[index - 1].score) index--
    result.splice(index, 0, { entry, score })
    if (result.length > 4) result.pop()
  }
  return result.map(item => item.entry)
}

// Kept solely for existing user widgets. Product orientation has one canonical projection.
function dailySeries(entries: Entity[]) {
  const dates = Array.from({ length: 7 }, (_, index) => { const date = new Date(); date.setDate(date.getDate() - 6 + index); return date.toLocaleDateString() })
  const counts = new Map(dates.map(day => [day, 0]))
  for (const entry of entries) { const day = new Date(entry.updated || entry.created).toLocaleDateString(); if (counts.has(day)) counts.set(day, counts.get(day)! + 1) }
  return dates.map(day => counts.get(day)!)
}
export function useDashboardDerivedData({ notes, tasks, reminders, activities, visible, accent, accent2 }: Input) {
  const showTrends = visible.has('stats') || visible.has('chart')
  const doneTasks = useMemo(() => tasks.filter(task => task.status === 'done').length, [tasks])
  const pendingTasks = tasks.length - doneTasks
  const openReminders = useMemo(() => reminders.filter(reminder => !reminder.done), [reminders])
  const now = Date.now()
  const overdueReminders = visible.has('stats')
    ? openReminders.reduce((count, reminder) => count + Number(new Date(reminder.snoozeUntil || reminder.datetime).getTime() < now), 0)
    : 0
  const pinnedNotes = useMemo(() => notes.filter(note => note.pinned).length, [notes])
  const recentActivity = useMemo(() => activities.slice(0, 8), [activities])
  const showNotes = visible.has('notes')
  const showReminders = visible.has('reminders') || visible.has('calendar')
  const recentNotes = useMemo(() => showNotes ? firstFour(notes, note => -new Date(note.updated).getTime()) : [], [notes, showNotes])
  const urgentReminders = useMemo(() => showReminders ? firstFour(openReminders, reminder => new Date(reminder.snoozeUntil || reminder.datetime).getTime()) : [], [openReminders, showReminders])
  const noteSpark = useMemo(() => showTrends ? dailySeries(notes) : [], [notes, showTrends])
  const taskSpark = useMemo(() => showTrends ? dailySeries(tasks.filter(task => task.status === 'done')) : [], [tasks, showTrends])
  const tasksByStatus = useMemo(() => { const counts: Record<string, number> = {}; tasks.forEach(task => { counts[task.status] = (counts[task.status] || 0) + 1 }); return counts }, [tasks])
  const actIcon = useCallback((type: string) => ({ note: FileText, code: Code, task: CheckSquare, reminder: Bell, system: Zap })[type] || Activity, [])
  const actColor = useCallback((type: string) => type === 'system' ? accent2 : accent, [accent, accent2])
  return { doneTasks, pendingTasks, openReminderCount: openReminders.length, overdueReminders, pinnedNotes, recentActivity, recentNotes, urgentReminders, noteSpark, taskSpark, tasksByStatus, actIcon, actColor }
}
