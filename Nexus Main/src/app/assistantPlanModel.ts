import { renderAssistantNote, type AssistantDraft } from '@nexus/core/assistant-planning/draft'
import { createCanvas, createCanvasNode } from '@nexus/core/canvas/model/canvasDefaults'
import { canonicalContent, instantEpoch, planningIssues, type PlanningBlock, type PlanningEvent, type PlanningIssue, type TaskRecord } from '@nexus/core/planning/domain'
import type { EntityRef } from '@nexus/core/planning/entityLinks'
import type { Note, Reminder, Task } from '../store/appStore'
import type { Canvas } from '../store/canvasStore'
import type { Workspace } from '../store/workspaceStore'
import { agendaMessage } from '../views/planning/agendaMessages'
import { serializeNotesReminderMagic, serializeNotesTaskMagic } from '../views/notes/notesMagicPlanning'
import type { WorkspaceBackupSnapshot } from './workspaceBackup'

type Data = WorkspaceBackupSnapshot['data']
type Notice = { id: string; label: string; message: string }

// Linked Note Magic summaries have a pipe-delimited, single-line header.
const magicTitle = (value: string) => value.replace(/[|\r\n]/g, character => character === '|' ? '¦' : ' ').replace(/```/g, 'ʼʼʼ')
const magicFence = (name: string, value: string) => '\n\n```' + name + '\n' + value + '\n```'

export async function assistantPlanIdentity(draft: AssistantDraft, workspaceId: string | null) {
  const bytes = new TextEncoder().encode(canonicalContent({ draft, workspaceId }))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return 'nexus-assistant-draft:' + Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

export function prepareAssistantPlan(
  before: Data,
  draft: AssistantDraft,
  target: string | null,
  identity: string,
  now: string,
) {
  const planning = before.planning
  if (!planning) throw new Error('Das Planungssystem ist noch nicht bereit.')
  const id = (key: string) => `plan-${draft.bundleId}-${key}`
  const receiptKey = id('import-receipt')
  const workspaces = before.workspaces.workspaces as Workspace[]
  const workspace = target === null ? null : workspaces.find(item => item.id === target)
  if (target !== null && !workspace) throw new Error('Der ausgewählte Workspace existiert nicht mehr.')
  const destination = workspace?.name ?? 'Bibliothek'
  const previous = planning.receipts[receiptKey]
  if (previous?.command === identity) return { status: 'imported' as const, destination }
  if (previous) throw new Error('Unter dieser Entwurfs-ID wurde bereits eine andere Fassung oder ein anderes Ziel gespeichert.')

  const notes: Note[] = (draft.notes ?? []).map(note => ({
    id: id(note.key), title: note.title.trim(), content: renderAssistantNote(note),
    tags: note.tags ?? [], created: now, updated: now, dirty: false,
  }))
  const noteById = new Map(notes.map(note => [note.id, note]))
  const taskRefs = new Map<string, EntityRef[]>()
  const canvases: Canvas[] = (draft.canvases ?? []).map(board => {
    const boardId = id(board.key)
    const nodeIds = new Map(board.nodes.map((node, index) => [node.key, `${boardId}-n${index + 1}`]))
    const nodes = board.nodes.map((node, index) => {
      const { key, title, type, content, items, ref, ...fields } = node
      const linkedId = ref ? id(ref) : undefined
      if (type === 'task' && linkedId) {
        const refs = taskRefs.get(linkedId) ?? []
        refs.push({ kind: 'canvas-node', canvasId: boardId, id: nodeIds.get(key)! })
        taskRefs.set(linkedId, refs)
      }
      return createCanvasNode(nodeIds.get(key)!, type, index % 4 * 440, Math.floor(index / 4) * 320, {
        ...fields, title: title.trim(), content: content ?? '',
        ...(items ? { items: items.map((text, index) => ({ id: `item-${index + 1}`, text: text.trim(), done: false })) } : {}),
        ...(type === 'note' ? { linkedNoteId: linkedId } : {}),
        ...(type === 'task' ? { linkedTaskId: linkedId } : {}),
        ...(type === 'reminder' ? { linkedReminderId: linkedId } : {}),
      })
    })
    const connections = (board.connections ?? []).map((edge, index) => ({
      id: `${boardId}-connection-${index + 1}`, fromId: nodeIds.get(edge.from)!, toId: nodeIds.get(edge.to)!, label: edge.label,
    }))
    return createCanvas(boardId, board.title.trim(), { nodes, connections, created: now, updated: now })
  })
  const tasks: (Task & TaskRecord)[] = (draft.tasks ?? []).map(item => {
    const taskId = id(item.key)
    const linkedNote = item.noteKey ? noteById.get(id(item.noteKey)) : undefined
    const canvasRefs = taskRefs.get(taskId) ?? []
    const entityLinks: EntityRef[] = linkedNote ? [{ kind: 'note', id: linkedNote.id }, ...canvasRefs] : canvasRefs
    const task = {
      id: taskId, title: item.title.trim(), desc: item.description ?? '', status: item.status ?? 'todo',
      priority: item.priority ?? 'mid', tags: item.tags ?? [],
      subtasks: (item.subtasks ?? []).map((title, index) => ({ id: `subtask-${index + 1}`, title: title.trim(), done: false })),
      ...(item.deadline ? { deadline: item.deadline, deadlineTimeZone: draft.timeZone } : {}),
      ...(item.durationMinutes ? { durationMinutes: item.durationMinutes } : {}),
      ...(item.dependsOn ? { dependsOnTaskIds: item.dependsOn.map(id) } : {}),
      ...(linkedNote ? { linkedNoteId: linkedNote.id } : {}),
      ...(canvasRefs.length ? { linkedCanvasNodeId: canvasRefs[0].id } : {}),
      ...(entityLinks.length ? { entityLinks } : {}),
      created: now, updated: now,
    } satisfies Task & TaskRecord
    if (linkedNote) linkedNote.content += magicFence('nexus-task', serializeNotesTaskMagic({
      title: magicTitle(task.title), status: task.status, priority: task.priority,
      deadline: item.deadline, desc: '', linkedTaskId: task.id,
    }))
    return task
  })
  const reminders: Reminder[] = (draft.reminders ?? []).map(item => {
    const linkedNote = item.noteKey ? noteById.get(id(item.noteKey)) : undefined
    const reminder = {
      id: id(item.key), title: item.title.trim(), msg: item.message ?? '',
      datetime: item.datetime, repeat: item.repeat ?? 'none', done: false,
      ...(linkedNote ? { linkedNoteId: linkedNote.id } : {}),
      ...(item.taskKey ? { linkedTaskId: id(item.taskKey) } : {}),
    } satisfies Reminder
    if (linkedNote) linkedNote.content += magicFence('nexus-reminder', serializeNotesReminderMagic({
      title: magicTitle(reminder.title), datetime: reminder.datetime,
      repeat: reminder.repeat, msg: '', linkedReminderId: reminder.id, linkedTaskId: reminder.linkedTaskId,
    }))
    return reminder
  })
  const events: PlanningEvent[] = (draft.events ?? []).map(item => ({
    id: id(item.key), title: item.title.trim(), start: item.start, end: item.end, timeZone: draft.timeZone,
    allDay: item.allDay ?? false, revision: 1, source: { kind: 'manual' },
  }))
  const blocks: PlanningBlock[] = (draft.blocks ?? []).map(item => ({
    id: id(item.key), taskId: id(item.taskKey), start: item.start, end: item.end, timeZone: draft.timeZone,
    revision: 1, provenance: 'manual', locked: item.locked ?? false, state: 'active', acceptedIssues: [],
  }))
  const ids = [...notes, ...tasks, ...reminders, ...events, ...blocks, ...canvases].map(item => item.id)
  const reserved = new Set(([
    ...before.app.notes, ...before.app.tasks, ...before.app.reminders, ...before.canvas.canvases,
    ...planning.events, ...planning.blocks,
  ] as { id: string }[]).map(item => item.id))
  if (ids.some(value => reserved.has(value))) throw new Error('Dieser Entwurf enthält IDs, die bereits in Nexus vergeben sind.')
  const allTasks = [...before.app.tasks as TaskRecord[], ...tasks]
  const taskById = new Map(tasks.map(task => [task.id, task]))
  const afterPlanning = { ...planning, revision: planning.revision + 1, events: [...planning.events, ...events], blocks: [...planning.blocks, ...blocks] }
  const planningSnapshot = { planning: afterPlanning, tasks: allTasks }
  const notices: Notice[] = []
  const issues: PlanningIssue[] = []
  const report = (entryId: string, label: string, found: PlanningIssue[]) => {
    issues.push(...found)
    notices.push(...found.map(issue => ({
      id: `${entryId}/${issue.code}/${issue.entityId ?? ''}`, label,
      message: agendaMessage(issue.message, afterPlanning, allTasks),
    })))
  }
  for (const event of events) {
    report(event.id, event.title, planningIssues(planningSnapshot, event, draft.timeZone, undefined, event.id).filter(issue => issue.code === 'overlap'))
  }
  for (const block of blocks) {
    const task = taskById.get(block.taskId)!
    block.acceptedIssues = planningIssues(planningSnapshot, block, draft.timeZone, task, block.id)
    report(block.id, task.title, block.acceptedIssues)
  }
  for (const reminder of reminders) {
    if (instantEpoch(reminder.datetime) <= instantEpoch(now)) notices.push({
      id: reminder.id, label: reminder.title, message: 'Der Zeitpunkt ist bereits erreicht. Nexus kann die Erinnerung nach der Übernahme sofort anzeigen.',
    })
  }
  afterPlanning.receipts = { ...planning.receipts, [receiptKey]: { command: identity, ids, revision: afterPlanning.revision, issues } }
  const after: Data = {
    ...before, reminderOccurrences: undefined, planning: afterPlanning,
    app: {
      ...before.app, notes: [...notes, ...before.app.notes], tasks: [...tasks, ...before.app.tasks],
      reminders: [...reminders, ...before.app.reminders],
    },
    canvas: { ...before.canvas, canvases: [...canvases, ...before.canvas.canvases] },
    workspaces: workspace ? {
      ...before.workspaces,
      workspaces: workspaces.map(item => item.id === workspace.id ? {
        ...item,
        noteIds: [...item.noteIds, ...notes.map(note => note.id)],
        taskIds: [...item.taskIds, ...tasks.map(task => task.id)],
        reminderIds: [...item.reminderIds, ...reminders.map(reminder => reminder.id)],
        canvasIds: [...item.canvasIds, ...canvases.map(canvas => canvas.id)],
      } : item),
    } : before.workspaces,
  }
  return {
    status: 'ready' as const, destination, after, notices,
    review: canonicalContent({ generation: planning.generation, target, destination, identity, notices }),
    entries: { notes, tasks, reminders, events, blocks, canvases },
  }
}
