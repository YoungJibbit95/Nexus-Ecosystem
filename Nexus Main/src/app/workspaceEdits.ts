import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { ensureFolder, keyFor, patchItem, sections, type Records, type Section, type Item } from '@nexus/core/workspace/documents'
import { useApp } from '../store/appStore'
import { useCanvas } from '../store/canvasStore'
import { planningStore } from '../store/planningStore'
import { workspaceFileRevision } from '../lib/workspaceFsRuntime'
import { createWorkspaceBackupSnapshot, type WorkspaceBackupSnapshot } from './workspaceBackup'
import { mutateMainWorkspaceSources } from './workspaceRestore'

export type Edit = { section: Section; id: string; revision: string; fields?: Record<string, unknown>; folderId?: string | null }
type Data = WorkspaceBackupSnapshot['data']
export const itemRevision = (item: Item) => workspaceFileRevision(JSON.stringify(item))

export function workspaceRecords(data?: Data): Records {
  const app = data?.app ?? useApp.getState()
  const canvas = data?.canvas ?? useCanvas.getState()
  const planning = data?.planning ?? planningStore.capturePlanning()
  return { notes: app.notes, tasks: app.tasks, reminders: app.reminders, canvases: canvas.canvases, folders: app.folders,
    events: planning.events, blocks: planning.blocks } as Records
}

// Compare the captured bytes a second time inside the journal transaction.
// A human edit during hashing or a queued write must never be overwritten.
export async function editWorkspace(edits: Edit[], folderPath?: string) {
  if (!Array.isArray(edits) || edits.length > 200 || (!edits.length && !folderPath)) throw Error('1 bis 200 Änderungen oder einen Ordner angeben.')
  draftRegistry.flush()
  const captured = workspaceRecords()
  const expected = new Map<string, string>()
  await Promise.all(edits.map(async edit => {
    if (!sections.includes(edit?.section) || typeof edit.id !== 'string' || typeof edit.revision !== 'string') throw Error('Bereich, ID und Revision angeben.')
    const key = keyFor(edit.section, edit.id)
    const current = captured[edit.section].find(item => item.id === edit.id)
    if (!current || expected.has(key)) throw Error('Fehlender oder doppelter Eintrag.')
    expected.set(key, JSON.stringify(current))
    if (await itemRevision(current) !== edit.revision) throw Error('Konflikt. Eintrag neu lesen und Änderungen zusammenführen.')
  }))
  let folderId: string | null | undefined
  await mutateMainWorkspaceSources(before => {
    const data = before.data
    const records = workspaceRecords(data)
    const now = new Date().toISOString()
    const folders = records.folders.slice()
    if (folderPath !== undefined) folderId = ensureFolder(folders, folderPath, now)
    const changed = new Set<Section>()
    const completed = new Set<string>()
    for (const edit of edits) {
      const { section, id, fields } = edit
      if (!changed.has(section)) records[section] = records[section].slice()
      changed.add(section)
      const index = records[section].findIndex(candidate => candidate.id === id)
      const current = records[section][index]
      if (!current || expected.get(keyFor(section, id)) !== JSON.stringify(current)) throw Error('Konflikt während der Bearbeitung.')
      const next = patchItem(section, current, fields ?? {}, now)
      if (section === 'tasks' && next.status === 'done' && current.status !== 'done') completed.add(id)
      const parent = edit.folderId === undefined ? folderId : edit.folderId
      if (parent !== undefined) {
        if (parent === null) delete next.folderId
        else {
          if (!folders.some(item => item.id === parent)) throw Error('Zielordner ist nicht mehr vorhanden.')
          next.folderId = parent
        }
      }
      records[section][index] = next
    }
    const planning = data.planning!
    if (completed.size) {
      records.blocks = records.blocks.map(block => {
        if (!completed.has(block.taskId) || Date.parse(block.end) <= Date.parse(now)) return block
        changed.add('blocks')
        return { ...block, state: 'inactive', inactiveReason: 'task-completed', completedAt: now, revision: block.revision + 1 }
      })
    }
    const agenda = changed.has('events') || changed.has('blocks')
    return createWorkspaceBackupSnapshot({ ...data, reason: 'import-preview', label: 'Workspace bearbeiten',
      app: { ...data.app, folders, notes: records.notes, tasks: records.tasks, reminders: records.reminders },
      canvas: { ...data.canvas, canvases: records.canvases },
      reminderOccurrences: changed.has('reminders') ? undefined : data.reminderOccurrences,
      planning: agenda ? { ...planning, revision: planning.revision + 1,
        events: records.events as typeof planning.events, blocks: records.blocks as typeof planning.blocks } : planning,
    })
  }, 'Änderungen werden gespeichert …')
  return { changed: edits.length, folderId }
}
