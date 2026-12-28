import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { normalizeRuntimeSelection } from '@nexus/core/workspace/runtimeHandoff'
import { validateRuntimeSnapshot } from '@nexus/core/workspace/runtimeSnapshot'
import { createRuntimeExchange, validateRuntimeExchange } from '@nexus/core/workspace/runtimeExchange'
import { planningStore } from '../store/planningStore'
import { renewPlanningGeneration } from '@nexus/core/planning/formats'
import { buildWorkspaceRuntimeSnapshot, type WorkspaceRuntimeSnapshot, type WorkspaceRuntimeState } from '../lib/workspaceFsRuntime'
import { buildImportBackup } from './importBackup'
import { copyParsedJson } from './copyParsedJson'
import { captureWorkspaceSources, hydrateWorkspaceSources, restoreWorkspaceBackup } from './workspaceRestore'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { reminderController } from '../lib/reminderService'
import type { ReminderPortableState } from '@nexus/core/reminders/reminderDomain'
import { useApp } from '../store/appStore'
import { useCanvas } from '../store/canvasStore'
import { useWorkspaces } from '../store/workspaceStore'
import type { DiskState } from './workspaceDiskEncoding'

/** Synchronous read of immutable store slices. A disk write needs only bytes,
 * unlike a portable export that must own an independent copy of the object. */
export function captureDiskState(occurrences: ReminderPortableState): DiskState {
  draftRegistry.flush()
  return {
    ...selectState(useApp.getState(), useCanvas.getState(), useWorkspaces.getState()),
    planning: planningStore.capturePlanning(),
    reminderOccurrences: occurrences,
  }
}

export function captureWorkspaceRuntime(reminderOccurrences?: ReminderPortableState): WorkspaceRuntimeSnapshot {
  draftRegistry.flush()
  const { app, canvas, workspaces } = captureWorkspaceSources()
  return createRuntimeExchange('Nexus Main', selectState(app, canvas, workspaces), planningStore.capturePlanning(), reminderOccurrences)
}
export async function captureWorkspaceExchange(): Promise<WorkspaceRuntimeSnapshot> {
  return workspaceOperation.run(async () => {
    await hydrateWorkspaceSources()
    draftRegistry.flush()
    const occurrences = await reminderController.capturePortable()
    const { app, canvas, workspaces } = captureWorkspaceSources()
    return createRuntimeExchange('Nexus Main', selectState(app, canvas, workspaces), planningStore.capturePlanning(), occurrences)
  }, 'Workspace-Export wird vorbereitet …')
}

type RuntimeState = WorkspaceRuntimeState
const selectState = (app: any, canvas: any, workspaces: any): RuntimeState => ({
  notes: app.notes, openNoteIds: app.openNoteIds, activeNoteId: app.activeNoteId,
  codes: app.codes, openCodeIds: app.openCodeIds, activeCodeId: app.activeCodeId,
  tasks: app.tasks, reminders: app.reminders, folders: app.folders,
  canvases: canvas.canvases, activeCanvasId: canvas.activeCanvasId,
  workspaces: workspaces.workspaces, activeWorkspaceId: workspaces.activeWorkspaceId,
})
export async function importWorkspaceState(incoming: RuntimeState | ((current: RuntimeState) => RuntimeState), planning?: ReturnType<typeof planningStore.capturePlanning>, reminderOccurrences?: ReminderPortableState) {
  const prepared = typeof incoming === 'function' ? incoming : buildWorkspaceRuntimeSnapshot(incoming).state
  await importPreparedState(prepared, planning, reminderOccurrences)
}

async function importPreparedState(prepared: RuntimeState | ((current: RuntimeState) => RuntimeState), planning?: ReturnType<typeof planningStore.capturePlanning>, reminderOccurrences?: ReminderPortableState) {
  await restoreWorkspaceBackup(before => {
    const state = normalizeRuntimeSelection(typeof prepared === 'function'
      ? prepared(buildWorkspaceRuntimeSnapshot(selectState(before.data.app, before.data.canvas, before.data.workspaces)).state)
      : prepared)
    validateRuntimeSnapshot({ version: 1, app: 'Nexus Main import', exportedAt: new Date().toISOString(), state })
    return buildImportBackup({
      ...before.data,
      planning: renewPlanningGeneration(planning ?? before.data.planning!, crypto.randomUUID()),
      reminderOccurrences,
      app: { ...before.data.app, notes: state.notes, openNoteIds: state.openNoteIds, activeNoteId: state.activeNoteId, codes: state.codes, openCodeIds: state.openCodeIds, activeCodeId: state.activeCodeId, tasks: state.tasks, reminders: state.reminders, folders: state.folders },
      canvas: { ...before.data.canvas, canvases: state.canvases, activeCanvasId: state.activeCanvasId },
      workspaces: { workspaces: state.workspaces, activeWorkspaceId: state.activeWorkspaceId },
      label: 'Disk workspace import', reason: 'import-preview',
    })
  })
}
export async function importWorkspaceExchange(snapshot: WorkspaceRuntimeSnapshot) {
  validateRuntimeExchange(snapshot)
  // Capture the parsed file before the first await. Only containers need to
  // be detached, even when a note contains several megabytes of text.
  if (snapshot.version === 1) return importPreparedState(copyParsedJson(snapshot.state))
  const { planning, reminderOccurrences, ...state } = copyParsedJson(snapshot.state)
  await importPreparedState(state, planning, reminderOccurrences)
}
