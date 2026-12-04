import { emptyPlanningDocument } from '@nexus/core/planning/domain'
import { createRuntimeExchange } from '@nexus/core/workspace/runtimeExchange'
import { readWorkspaceRuntimeFile, readWorkspaceRuntimeSnapshot, resolveWorkspaceRuntimePath, workspaceFileRevision, type WorkspaceDiskState, type WorkspaceRuntimeState } from '../lib/workspaceFsRuntime'
import { readLooseWorkspace } from './workspaceDirectory'

type DirectoryApi = NonNullable<Window['api']>['fs']

export async function readHomeWorkspace(directory: string, fs: DirectoryApi) {
  const stored = await readWorkspaceRuntimeFile(directory, fs)
  if (stored) return { kind: 'runtime', runtime: stored.snapshot, disk: stored.disk } as const
  const loose = await readLooseWorkspace(directory, fs)
  if (loose) return { kind: 'directory', applyTo: loose.applyTo, disk: { layout: 'nested', revision: null } satisfies WorkspaceDiskState } as const
  return { kind: 'folder', disk: { layout: 'nested', revision: null } satisfies WorkspaceDiskState } as const
}

export type HomeWorkspaceImport = Awaited<ReturnType<typeof readHomeWorkspace>>

export async function createHomeWorkspace(directory: string, name: string, fs: DirectoryApi): Promise<HomeWorkspaceImport> {
  const existing = await readWorkspaceRuntimeSnapshot(directory, fs)
  if (existing || await readLooseWorkspace(directory, fs)) {
    throw new Error('In diesem Ordner gibt es bereits Workspace-Daten. Öffne den vorhandenen Workspace oder wähle einen anderen Ordner.')
  }
  const now = new Date().toISOString()
  const state: WorkspaceRuntimeState = {
    notes: [], openNoteIds: [], activeNoteId: null,
    codes: [], openCodeIds: [], activeCodeId: null,
    tasks: [], reminders: [], folders: [],
    canvases: [], activeCanvasId: null,
    workspaces: [{
      id: 'default', name, icon: '📁', color: '#007AFF', created: now, lastAccessed: now,
      noteIds: [], codeIds: [], taskIds: [], reminderIds: [], canvasIds: [],
    }],
    activeWorkspaceId: 'default',
  }
  const runtime = createRuntimeExchange('Nexus Main', state, emptyPlanningDocument(crypto.randomUUID()))
  const file = resolveWorkspaceRuntimePath(directory)
  const bytes = JSON.stringify(runtime, null, 2)
  const result = await fs.write(file, bytes, true)
  if (!result.ok) {
    if (result.code === 'EEXIST') throw new Error('Der Ordner enthält bereits einen Workspace. Öffne ihn über die Ordnerauswahl.')
    throw new Error(result.error || 'Der Workspace konnte nicht im Ordner gespeichert werden.')
  }
  return { kind: 'runtime', runtime, disk: { layout: 'nested', revision: await workspaceFileRevision(bytes) } }
}
