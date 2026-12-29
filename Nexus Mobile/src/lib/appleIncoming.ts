import type { WorkspaceRuntimeState } from '../views/files/mobileFilesTypes'
import type { PlanningDocument } from '@nexus/core/planning/domain'

export type Incoming = { id: string; title: string; text: string; due?: string; zone?: string }
const dayOnly = /^\d{4}-\d{2}-\d{2}$/

// EventKit supplies a local day or an ISO instant. Do not normalize bad dates
// into the next month and then mark the original item as already imported.
function validDue(value: unknown) {
  if (value === undefined) return true
  if (typeof value !== 'string' || value.startsWith('0000')) return false
  if (!dayOnly.test(value) &&
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return false
  const day = value.slice(0, 10)
  return Number.isFinite(Date.parse(value)) && new Date(day).toISOString().slice(0, 10) === day
}

export function incomingId(row: Incoming) {
  return 'ios-inbox-' + row.id
}

// This channel has no authority to edit existing records or submit agent
// commands. Treat external text as plain text, including Markdown and Magic.
function literal(text: string) {
  return text.replace(/([\\`*_[\]<>#!~|])/g, '\\$1')
}

export function importIncoming(state: WorkspaceRuntimeState, planning: PlanningDocument, rows: Incoming[], now: string) {
  const notes = [...state.notes], tasks = [...state.tasks], reminders = [...state.reminders]
  const receipts = { ...planning.receipts }
  const known = new Set([...notes, ...tasks, ...reminders].map(item => item.id))
  const revision = planning.revision + 1
  let added = 0, skipped = 0
  for (const row of rows) {
    const id = incomingId(row)
    if (receipts[id] || known.has(id)) continue
    const match = /^(notiz|note|aufgabe|task|erinnerung|reminder)\s*[:–-]\s*/i.exec(row.title.trim())
    const title = row.title.trim().slice(match?.[0].length || 0).trim()
    const prefix = match?.[1].toLowerCase()
    const note = prefix === 'notiz' || prefix === 'note'
    const task = prefix === 'aufgabe' || prefix === 'task'
    const dated = row.due && dayOnly.test(row.due)
    if (!/^[a-f0-9]{64}$/.test(row.id) || !title || title.length > 250 ||
        typeof row.text !== 'string' || row.text.length > 16000 ||
        !validDue(row.due)) { skipped++; continue }
    if (note) {
      notes.unshift({ id, title, content: literal(row.text), dirty: false, tags: [], created: now, updated: now })
    } else if (!task && row.due && !dated) {
      reminders.unshift({ id, title, msg: literal(row.text), datetime: new Date(row.due).toISOString(), repeat: 'none', done: false })
    } else if (prefix === 'erinnerung' || prefix === 'reminder') {
      // A reminder needs an explicit time. A later correction in Apple can
      // still be imported because we have not written a receipt.
      skipped++
      continue
    } else {
      tasks.unshift({ id, title, desc: row.text, status: 'todo', priority: 'mid', tags: [], subtasks: [],
        ...(row.due ? { deadline: row.due } : {}),
        ...(dated ? { deadlineTimeZone: row.zone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } : {}),
        created: now, updated: now })
    }
    receipts[id] = { command: 'import-ios-inbox', ids: [id], revision, issues: [] }
    known.add(id)
    added++
  }
  return { added, skipped, state: { ...state, notes, tasks, reminders },
    planning: added ? { ...planning, revision, receipts } : planning }
}
