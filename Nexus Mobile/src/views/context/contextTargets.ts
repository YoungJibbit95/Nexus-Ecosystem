import type { EntityRef } from '@nexus/core/planning/entityLinks'
import type { Note, Reminder } from '../../store/appStore'
import type { Canvas } from '../../store/canvasStore'

export type Destination = { ref: EntityRef; title: string; detail: string }

// A project scopes node IDs. Do not repair a link by silently taking the
// first matching item in a damaged or partially restored catalog.
function unique<T extends { id: string }>(items: T[]) {
  const seen = new Set<string>()
  const duplicate = new Set<string>()
  for (const item of items) {
    if (seen.has(item.id)) duplicate.add(item.id)
    seen.add(item.id)
  }
  return items.filter(item => item.id && !duplicate.has(item.id))
}

export function contextTargets(notes: Note[], canvases: Canvas[], linkedNoteId?: string): Destination[] {
  const targets: Destination[] = []
  if (!linkedNoteId) for (const note of unique(notes)) {
    targets.push({ ref: { kind: 'note', id: note.id }, title: note.title || 'Ohne Titel', detail: 'Notiz' })
  }
  for (const canvas of unique(canvases)) {
    for (const node of unique(canvas.nodes)) {
      if (linkedNoteId && node.linkedNoteId !== linkedNoteId) continue
      targets.push({
        ref: { kind: 'canvas-node', canvasId: canvas.id, id: node.id },
        title: node.title || 'Karte', detail: 'Canvas · ' + (canvas.name || 'Ohne Titel'),
      })
    }
  }
  return targets
}

export function noteReminders(reminders: Reminder[], linkedNoteId: string) {
  return unique(reminders).filter(item => item.linkedNoteId === linkedNoteId)
    .sort((a, b) => Number(a.done) - Number(b.done))
}

export function searchTargets(targets: Destination[], query: string) {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!terms.length) return targets
  return targets.filter(item => {
    const text = (item.title + ' ' + item.detail).toLocaleLowerCase()
    return terms.every(term => text.includes(term))
  })
}
