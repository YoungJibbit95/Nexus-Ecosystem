import { ASSISTANT_DRAFT_MAX_BYTES } from '@nexus/core/assistant-planning/draft'
import type { TaskRecord } from '@nexus/core/planning/domain'
import type { Note, Reminder } from '../store/appStore'
import type { Canvas } from '../store/canvasStore'
import type { WorkspaceBackupSnapshot } from './workspaceBackup'

type ContextKind = 'notes' | 'tasks' | 'reminders' | 'events' | 'blocks' | 'canvases'
export type AssistantContextChoice = { id: string; caption: string; payload: { title: string } & Record<string, unknown> }
export type AssistantContext = Record<ContextKind, AssistantContextChoice[]>

export function assistantContextChoices(data: WorkspaceBackupSnapshot['data']): AssistantContext {
  const tasks = data.app.tasks as TaskRecord[]
  const taskTitles = new Map(tasks.map(task => [task.id, task.title]))
  const choice = (id: string, payload: AssistantContextChoice['payload'], caption = payload.title): AssistantContextChoice => ({ id, payload, caption })
  return {
    notes: (data.app.notes as Note[]).map(note => choice(note.id, { title: note.title, markdown: note.content, tags: note.tags })),
    tasks: tasks.map(task => choice(task.id, {
      title: task.title, description: task.desc, status: task.status, priority: task.priority, deadline: task.deadline,
      deadlineTimeZone: task.deadlineTimeZone, durationMinutes: task.durationMinutes, tags: task.tags, blocked: task.blocked,
    })),
    reminders: (data.app.reminders as Reminder[]).map(reminder => choice(reminder.id, {
      title: reminder.title, message: reminder.msg, datetime: reminder.snoozeUntil ?? reminder.datetime, repeat: reminder.repeat, done: reminder.done,
    }, `${reminder.title} · ${reminder.snoozeUntil ?? reminder.datetime}`)),
    events: (data.planning?.events ?? []).map(event => choice(event.id, {
      title: event.title, start: event.start, end: event.end, allDay: event.allDay, timeZone: event.timeZone,
    }, `${event.title} · ${event.start}`)),
    blocks: (data.planning?.blocks ?? []).filter(block => block.state === 'active').map(block => {
      const title = taskTitles.get(block.taskId) ?? 'Arbeitsblock'
      return choice(block.id, { title, start: block.start, end: block.end, timeZone: block.timeZone }, `${title} · ${block.start}`)
    }),
    canvases: (data.canvas.canvases as Canvas[]).map(canvas => {
      const nodeKeys = new Map(canvas.nodes.map((node, index) => [node.id, `node-${index + 1}`]))
      return choice(canvas.id, {
        title: canvas.name,
        nodes: canvas.nodes.map(node => ({
          key: nodeKeys.get(node.id), type: node.type, title: node.title, status: node.status,
          priority: node.priority, dueDate: node.dueDate, owner: node.owner, tags: node.tags,
          ...(node.type !== 'image' && node.type !== 'code' && node.type !== 'codefile' ? { content: node.content } : {}),
          items: node.items?.map(({ text, done }) => ({ text, done })),
        })),
        connections: canvas.connections
          .filter(edge => nodeKeys.has(edge.fromId) && nodeKeys.has(edge.toId))
          .map(edge => ({ from: nodeKeys.get(edge.fromId), to: nodeKeys.get(edge.toId), label: edge.label })),
      })
    }),
  }
}

export function serializeAssistantContext(context: AssistantContext, selected: ReadonlySet<string>) {
  const sections = Object.entries(context).map(([kind, choices]) => [
    kind, choices.filter(item => selected.has(`${kind}:${item.id}`)).map(item => item.payload),
  ] as const).filter(([, items]) => items.length)
  if (!sections.length) throw new Error('Wähle mindestens einen Eintrag aus.')
  const json = JSON.stringify({
    format: 'nexus-assistant-context', version: 1, calendarCoverage: 'partial',
    ...Object.fromEntries(sections),
  }, null, 2)
  if (new TextEncoder().encode(json).length > ASSISTANT_DRAFT_MAX_BYTES) throw new Error('Die Auswahl ist größer als 256 KiB. Wähle weniger Einträge.')
  return json
}
