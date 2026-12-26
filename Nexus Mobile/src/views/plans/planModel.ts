import { buildNotesMagicSnippet } from '@nexus/core/notes/magicRegistry'
import {
  canonicalContent, planningIssues, type PlanningBlock, type PlanningDocument,
  type PlanningEvent, type PlanningIssue, type TaskRecord,
} from '@nexus/core/planning/domain'
import { serializeNotesReminderMagic, serializeNotesTaskMagic } from '../../../../Nexus Main/src/views/notes/notesMagicPlanning'
import type { WorkspaceRuntimeState } from '../files/mobileFilesTypes'
import type { Canvas, CanvasNode } from '../../store/canvasStore'
import { check, type Plan } from './planSchema'

export type PlanSources = Pick<WorkspaceRuntimeState, 'notes' | 'tasks' | 'reminders' | 'canvases' | 'workspaces' | 'activeWorkspaceId'>
export type Entry = { title: string; detail: string; text?: string }
export type Group = { name: string; entries: Entry[] }
const issueLabels: Record<PlanningIssue['code'], string> = {
  overlap: 'Zeitüberschneidung', 'unknown-coverage': 'Freie Zeit nicht bestätigt',
  'outside-availability': 'Außerhalb der Arbeitszeit', blocked: 'Aufgabe blockiert',
  dependency: 'Offene Voraussetzung', deadline: 'Frist überschritten oder unklar', 'unresolved-task': 'Aufgabe fehlt',
}
const status = { todo: 'Offen', doing: 'Aktiv', done: 'Erledigt' }
const repeat = { none: 'Einmalig', daily: 'Täglich (UTC)', weekly: 'Wöchentlich (UTC)', monthly: 'Monatlich (UTC)' }
const priority = { low: 'Niedrig', mid: 'Mittel', high: 'Hoch' }
const magicTitle = (title: string) => title.replace(/[\r\n]/g, ' ').replace(/\|/g, '¦').replace(/```/g, '‛‛‛')
const fence = (kind: string, value: string) => '\n\n```nexus-' + kind + '\n' + value + '\n```'

export async function planIdentity(plan: Plan, workspaceId: string | null) {
  const serialized = new TextEncoder().encode(canonicalContent({ draft: plan, workspaceId }))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', serialized))
  return 'nexus-assistant-draft:' + Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

export function projectPlan<S extends PlanSources>(plan: Plan, state: S, planning: PlanningDocument, identity: string, now: string) {
  const zone = plan.timeZone
  const prefix = 'plan-' + plan.bundleId + '-'
  const id = (key: string) => prefix + key
  const receiptKey = id('import-receipt')
  const previous = planning.receipts[receiptKey]
  check(!previous, previous?.command === identity ? 'Dieser Plan wurde bereits übernommen.' : 'Diese Plan-ID wurde bereits verwendet. Für einen neuen Plan brauchst du eine neue bundleId.')
  const target = state.activeWorkspaceId
  const current = state.workspaces.find(space => space.id === target)
  check(target === null || current, 'Die aktive Sammlung fehlt. Bitte wähle sie erneut aus.')
  const existing = [state.notes, state.tasks, state.reminders, state.canvases, planning.events, planning.blocks]
  check(!existing.some(rows => rows.some(row => row.id.startsWith(prefix))), 'Einträge dieses Plans sind bereits vorhanden.')
  const warnings: string[] = []
  const groups: Group[] = []
  const formatter = new Intl.DateTimeFormat('de-DE', { timeZone: zone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
  const stamp = (value: string) => value.length === 10 ? value.split('-').reverse().join('.') : formatter.format(new Date(value))
  const notes = (plan.notes || []).map(note => ({
    id: id(note.key), title: note.title.trim(), tags: note.tags ?? [], created: now, updated: now, dirty: false,
    content: [note.markdown ?? '', ...note.magic?.map(block => buildNotesMagicSnippet(block.template, block.values)) || []].join('\n\n'),
  }))
  const noteById = new Map(notes.map(note => [note.id, note]))
  const nodeLinks = new Map<string, { kind: 'canvas-node'; id: string; canvasId: string }[]>()
  const canvases: Canvas[] = (plan.canvases || []).map(board => {
    const columns = Math.ceil(Math.sqrt(board.nodes.length))
    const nodes = board.nodes.map((node, index): CanvasNode => {
      const { owner, priority, progress, status, dueDate, tags } = node
      if (node.type === 'task' && node.ref) {
        const links = nodeLinks.get(node.ref) || []
        links.push({ kind: 'canvas-node', id: id(node.key), canvasId: id(board.key) })
        nodeLinks.set(node.ref, links)
      }
      return {
        id: id(node.key), type: node.type, title: node.title.trim(), content: node.content ?? '',
        x: 28 + index % columns * 310, y: 28 + Math.floor(index / columns) * 260, width: 272, height: 222,
        pm: { owner, priority, progress, status, dueDate, tags },
        ...(node.items && { items: node.items.map((text, i) => ({ id: id(node.key) + ':item:' + i, text, done: false })) }),
        ...(node.type === 'task' && { linkedTaskId: id(node.ref!) }),
        ...(node.type === 'note' && { linkedNoteId: id(node.ref!) }),
        ...(node.type === 'reminder' && { linkedReminderId: id(node.ref!) }),
      }
    })
    return {
      id: id(board.key), name: board.title.trim(), nodes, created: now, updated: now,
      connections: (board.connections || []).map((link, index) => ({
        id: id(board.key) + ':edge:' + index, fromId: id(link.from), toId: id(link.to), label: link.label,
      })),
    }
  })
  const durations = { ...planning.durations }
  const tasks = (plan.tasks || []).map(task => {
    const linkedNote = task.noteKey ? noteById.get(id(task.noteKey)) : null
    const article = {
      id: id(task.key), title: task.title.trim(), desc: task.description || '', tags: task.tags || [],
      priority: task.priority ?? 'mid', status: task.status ?? 'todo', created: now, updated: now,
      deadline: task.deadline, deadlineTimeZone: task.deadline?.length === 10 ? zone : undefined,
      durationMinutes: task.durationMinutes, dependsOnTaskIds: task.dependsOn?.map(id),
      subtasks: (task.subtasks || []).map((title, i) => ({ id: id(task.key) + ':sub:' + i, title, done: false })),
      linkedNoteId: linkedNote?.id,
      entityLinks: [...(linkedNote ? [{ kind: 'note', id: linkedNote.id }] : []), ...(nodeLinks.get(task.key) || [])],
    }
    if (task.durationMinutes) durations[article.id] = task.durationMinutes
    if (linkedNote) linkedNote.content += fence('task', serializeNotesTaskMagic({
      ...article, title: magicTitle(article.title), desc: '', linkedTaskId: article.id,
    }))
    return article
  })
  const taskMap = new Map(tasks.map(task => [task.id, task]))
  const reminders = (plan.reminders || []).map(entry => {
    const linkedNote = entry.noteKey ? noteById.get(id(entry.noteKey)) : null
    const reminder = {
      id: id(entry.key), title: entry.title.trim(), msg: entry.message ?? '', datetime: entry.datetime,
      repeat: entry.repeat ?? 'none', created: now, done: false,
      linkedTaskId: entry.taskKey ? id(entry.taskKey) : undefined, linkedNoteId: linkedNote?.id,
    }
    if (linkedNote) linkedNote.content += fence('reminder', serializeNotesReminderMagic({
      ...reminder, title: magicTitle(reminder.title), msg: '', linkedReminderId: reminder.id,
    }))
    if (Date.parse(entry.datetime) <= Date.parse(now)) warnings.push(entry.title + ' · Diese Erinnerung kann sofort erscheinen.')
    return reminder
  })
  const events = (plan.events || []).map((entry): PlanningEvent => ({
    id: id(entry.key), title: entry.title.trim(), start: entry.start, end: entry.end,
    timeZone: zone, allDay: !!entry.allDay, source: { kind: 'manual' }, revision: 0,
  }))
  const blocks = (plan.blocks || []).map((entry): PlanningBlock => ({
    id: id(entry.key), taskId: id(entry.taskKey), start: entry.start, end: entry.end, timeZone: zone,
    locked: !!entry.locked, state: 'active', provenance: 'manual', acceptedIssues: [], revision: 0,
  }))

  const next: PlanningDocument = {
    ...planning, revision: planning.revision + 1, durations,
    events: [...planning.events, ...events], blocks: [...planning.blocks, ...blocks],
  }
  const issues: PlanningIssue[] = []
  const report = (entry: PlanningEvent | PlanningBlock, name: string, task?: TaskRecord) => {
    const all = planningIssues({ tasks: tasks as TaskRecord[], planning: next }, entry, zone, task, entry.id)
    const relevant = task ? all : all.filter(issue => issue.code === 'overlap')
    for (const reason of new Set(relevant.map(issue => issue.code))) {
      warnings.push(name + ' · ' + stamp(entry.start) + ' · ' + issueLabels[reason])
    }
    issues.push(...relevant)
    return relevant
  }
  events.forEach(event => report(event, event.title))
  for (const block of blocks) {
    const task = taskMap.get(block.taskId)!
    block.acceptedIssues = report(block, task.title, task)
  }
  const ids = [...notes, ...tasks, ...reminders, ...events, ...blocks, ...canvases].map(entry => entry.id)
  next.receipts = { ...planning.receipts, [receiptKey]: { ids, revision: next.revision, command: identity, issues } }
  const updated = {
    ...state, notes: [...state.notes, ...notes], tasks: [...state.tasks, ...tasks],
    reminders: [...state.reminders, ...reminders], canvases: [...state.canvases, ...canvases],
    workspaces: state.workspaces.map(space => space.id !== target ? space : {
      ...space, noteIds: [...space.noteIds, ...notes.map(note => note.id)],
      taskIds: [...space.taskIds, ...tasks.map(task => task.id)],
      reminderIds: [...space.reminderIds, ...reminders.map(reminder => reminder.id)],
      canvasIds: [...space.canvasIds, ...canvases.map(board => board.id)],
    }),
  }

  const describeTime = (item: PlanningEvent | PlanningBlock) => stamp(item.start) + ' – ' + stamp(item.end)
  function group(name: string, entries: Entry[], existing: string[]) {
    if (!entries.length) return
    const seen = new Set(existing.map(value => value.trim().toLocaleLowerCase()))
    for (const row of entries) {
      const key = row.title.trim().toLocaleLowerCase()
      if (seen.has(key)) warnings.push(name + ' · „' + row.title + '“ hat denselben Titel wie ein anderer Eintrag.')
      seen.add(key)
    }
    groups.push({ name, entries })
  }
  group('Notizen', notes.map(note => ({ title: note.title, detail: note.tags.join(' · '), text: note.content })), state.notes.map(item => item.title))
  group('Aufgaben', tasks.map(task => ({
    title: task.title, detail: [status[task.status], priority[task.priority], task.deadline && stamp(task.deadline),
      task.durationMinutes && task.durationMinutes + ' Min.', noteById.get(task.linkedNoteId!)?.title,
      ...(task.dependsOnTaskIds || []).map(key => 'nach ' + taskMap.get(key)!.title)].filter(Boolean).join(' · '),
    text: [task.desc, ...task.subtasks.map(sub => '• ' + sub.title)].filter(Boolean).join('\n'),
  })), state.tasks.map(item => item.title))
  group('Erinnerungen', reminders.map(item => ({
    title: item.title, detail: [stamp(item.datetime), repeat[item.repeat], taskMap.get(item.linkedTaskId!)?.title, noteById.get(item.linkedNoteId!)?.title].filter(Boolean).join(' · '), text: item.msg,
  })), state.reminders.map(item => item.title))
  group('Termine', events.map(item => ({ title: item.title, detail: (item.allDay ? 'Ganztags · ' : '') + describeTime(item) })), planning.events.map(item => item.title))
  if (blocks.length) groups.push({ name: 'Arbeitsblöcke', entries: blocks.map(item => ({
    title: taskMap.get(item.taskId)!.title, detail: describeTime(item) + (item.locked ? ' · Fixiert' : ''),
  })) })
  group('Canvas', canvases.map(board => ({
    title: board.name, detail: board.nodes.length + ' Karten · ' + board.connections.length + ' Verbindungen',
    text: board.nodes.map(node => node.title).join('\n'),
  })), state.canvases.map(item => item.name))
  const binding = canonicalContent({ identity, target, name: current?.name, generation: planning.generation, revision: planning.revision, warnings, issues })
  return { state: updated, planning: next, preview: { binding, groups, warnings, count: ids.length, collection: current?.name } }
}
