import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { reminderController } from '../lib/reminderService'
import { runtimeDiskPath } from '../lib/workspaceFsRuntime'
import { useApp } from '../store/appStore'
import { useCanvas } from '../store/canvasStore'
import { planningStore } from '../store/planningStore'
import { useWorkspaces } from '../store/workspaceStore'
import { saveWorkspaceEntry, type WorkspaceEntry } from './workspaceCatalog'
import { captureDiskState } from './workspaceImport'
import { createWorkspaceDiskEncoder } from './workspaceDiskEncoder'

export type WorkspaceDiskStatus = { kind: 'local' | 'pending' | 'saved' | 'error'; message?: string }
type DiskFiles = NonNullable<Window['api']>['fs']

export function createWorkspaceDiskSession(entry: WorkspaceEntry, fs: DiskFiles | undefined) {
  let binding = entry.disk
  const file = entry.directory && binding ? runtimeDiskPath(entry.directory, binding) : undefined
  let status: WorkspaceDiskStatus = file ? { kind: 'pending' } : { kind: 'local' }
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight: Promise<void> | undefined
  let drainRequested = false
  const encoder = createWorkspaceDiskEncoder()
  let started = false
  let queued = false
  const update = (next: WorkspaceDiskStatus) => {
    if (status.kind === next.kind && status.message === next.message) return
    status = next
    listeners.forEach(callback => callback())
  }
  const clearTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined }

  async function write() {
    if (!file || !binding || !fs) return
    const portable = await reminderController.capturePortable()
    const state = captureDiskState(portable)
    const content = await encoder.encode(state)
    if (content !== null) {
      const result = await fs.writeWorkspaceFile(file, content, binding.revision)
      if (!result.ok || !result.revision) {
        throw new Error(result.error || 'Der Workspace konnte nicht im Ordner gespeichert werden.')
      }
      binding = { ...binding, revision: result.revision }
      saveWorkspaceEntry(window.localStorage, { ...entry, disk: binding, pendingImport: undefined })
      encoder.commit()
    }
  }

  async function writeQueued() {
    try {
      update({ kind: 'pending' })
      do {
        clearTimer()
        queued = false
        await write()
      } while (queued && drainRequested)
      if (!queued) update({ kind: 'saved' })
    } catch (error) {
      update({ kind: 'error', message: error instanceof Error ? error.message : 'Speichern fehlgeschlagen.' })
      throw error
    } finally {
      inFlight = undefined
      drainRequested = false
      if (!started) encoder.dispose()
      else if (queued) schedule()
    }
  }

  async function flush(drain = true) {
    clearTimer()
    if (!file) return
    // A close or explicit save joining an autosave must wait for the same
    // queue, including edits that arrive while the worker is encoding.
    if (drain) drainRequested = true
    inFlight ??= Promise.resolve().then(writeQueued)
    return inFlight
  }

  function schedule() {
    queued = true
    if (workspaceOperation.isActive()) return
    clearTimer()
    timer = setTimeout(() => {
      timer = undefined
      if (!workspaceOperation.isActive()) void flush(false).catch(() => undefined)
    }, 1400)
  }

  function start() {
    if (!file) return () => undefined
    started = true
    const unsubscribers = [
      useApp.subscribe((next, prev) => {
        if (next.notes !== prev.notes || next.codes !== prev.codes || next.tasks !== prev.tasks ||
          next.reminders !== prev.reminders || next.folders !== prev.folders ||
          next.openNoteIds !== prev.openNoteIds || next.activeNoteId !== prev.activeNoteId ||
          next.openCodeIds !== prev.openCodeIds || next.activeCodeId !== prev.activeCodeId) schedule()
      }),
      useCanvas.subscribe((next, prev) => {
        if (next.canvases !== prev.canvases || next.activeCanvasId !== prev.activeCanvasId) schedule()
      }),
      useWorkspaces.subscribe(schedule),
      planningStore.subscribe(schedule), reminderController.subscribe(schedule),
      workspaceOperation.subscribe(() => { if (queued && !workspaceOperation.isActive()) schedule() }),
    ]
    schedule()
    return () => {
      started = false
      unsubscribers.forEach(unsubscribe => unsubscribe())
      clearTimer()
      if (!inFlight) encoder.dispose()
    }
  }

  return {
    start,
    flush,
    getStatus: () => status,
    subscribe(callback: () => void) { listeners.add(callback); return () => { listeners.delete(callback) } },
  }
}
