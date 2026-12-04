import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { reminderController } from '../lib/reminderService'
import { runtimeDiskPath } from '../lib/workspaceFsRuntime'
import { useApp } from '../store/appStore'
import { useCanvas } from '../store/canvasStore'
import { planningStore } from '../store/planningStore'
import { useWorkspaces } from '../store/workspaceStore'
import { saveWorkspaceEntry, type WorkspaceEntry } from './workspaceCatalog'
import { captureWorkspaceRuntime } from './workspaceImport'

export type WorkspaceDiskStatus = { kind: 'local' | 'pending' | 'saved' | 'error'; message?: string }
type DiskFiles = NonNullable<Window['api']>['fs']

export function createWorkspaceDiskSession(entry: WorkspaceEntry, fs: DiskFiles | undefined) {
  let binding = entry.disk
  const file = entry.directory && binding ? runtimeDiskPath(entry.directory, binding) : undefined
  let status: WorkspaceDiskStatus = file ? { kind: 'pending' } : { kind: 'local' }
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight: Promise<void> | undefined
  let lastState: string | undefined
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
    const snapshot = captureWorkspaceRuntime(portable)
    const state = JSON.stringify(snapshot.state)
    if (state === lastState) return
    const result = await fs.writeWorkspaceFile(file, JSON.stringify(snapshot, null, 2), binding.revision)
    if (!result.ok || !result.revision) {
      throw new Error(result.error || 'Der Workspace konnte nicht im Ordner gespeichert werden.')
    }
    binding = { ...binding, revision: result.revision }
    saveWorkspaceEntry(window.localStorage, { ...entry, disk: binding, pendingImport: undefined })
    lastState = state
  }

  async function flush() {
    clearTimer()
    if (!file) return
    if (inFlight) {
      await inFlight
      if (queued) await flush()
      return
    }
    queued = false
    update({ kind: 'pending' })
    const operation = write()
    inFlight = operation
    try {
      await operation
      update({ kind: 'saved' })
    } catch (error) {
      update({ kind: 'error', message: error instanceof Error ? error.message : 'Speichern fehlgeschlagen.' })
      throw error
    } finally {
      if (inFlight === operation) inFlight = undefined
      if (queued) schedule()
    }
  }

  function schedule() {
    queued = true
    if (workspaceOperation.isActive()) return
    clearTimer()
    timer = setTimeout(() => {
      timer = undefined
      if (!workspaceOperation.isActive()) void flush().catch(() => undefined)
    }, 1400)
  }

  function start() {
    if (!file) return () => undefined
    const unsubscribers = [
      useApp.subscribe(schedule), useCanvas.subscribe(schedule), useWorkspaces.subscribe(schedule),
      planningStore.subscribe(schedule), reminderController.subscribe(schedule),
      workspaceOperation.subscribe(() => { if (queued && !workspaceOperation.isActive()) schedule() }),
    ]
    schedule()
    return () => { unsubscribers.forEach(unsubscribe => unsubscribe()); clearTimer() }
  }

  return {
    start,
    flush,
    getStatus: () => status,
    subscribe(callback: () => void) { listeners.add(callback); return () => { listeners.delete(callback) } },
  }
}
