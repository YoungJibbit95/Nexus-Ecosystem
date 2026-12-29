import { cloudWorkspace } from './cloudProfile'
import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { LayoutGrid } from 'lucide-react'
import { PersistenceNotice } from '@nexus/core/storage/PersistenceNotice'
import { WorkspaceMutationGuard } from '@nexus/core/storage/WorkspaceMutationGuard'
import { persistenceRegistry } from '@nexus/core/storage/browserPersistence'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import App from '../App'
import { reminderController } from '../lib/reminderService'
import { runtimeDiskPath } from '../lib/workspaceFsRuntime'
import { planningStore } from '../store/planningStore'
import { useWorkspaceFs } from '../store/workspaceFsStore'
import { WorkspaceSessionContext } from './WorkspaceSessionContext'
import { importWorkspaceExchange, importWorkspaceState } from './workspaceImport'
import { recoverWorkspaceRestore } from './workspaceRestore'
import type { WorkspaceEntry } from './workspaceCatalog'
import type { HomeWorkspaceImport } from './workspaceHomeFiles'
import { createWorkspaceDiskSession } from './workspaceDiskSession'
import { useAgent } from './useAgent'
import { agentAction } from './agentActions'

// Save progress only concerns session consumers (title bar and files).
const WorkspaceApp = memo(App)

export async function prepareWorkspaceSession(entry: WorkspaceEntry, incoming?: HomeWorkspaceImport) {
  const recovered = await recoverWorkspaceRestore()
  if (incoming?.kind === 'runtime') await importWorkspaceExchange(incoming.runtime)
  if (incoming?.kind === 'directory') await importWorkspaceState(incoming.applyTo)
  if (incoming && entry.directory) {
    const workspace = useWorkspaceFs.getState()
    workspace.setRootPath(entry.directory)
    if (incoming.kind !== 'folder') workspace.markSync(incoming.kind === 'runtime' ? 'runtime-import' : 'import')
  }
  return recovered
}

export function WorkspaceSession({ entry, recovered }: { entry: WorkspaceEntry; recovered: boolean }) {
  const [leavingError, setLeavingError] = useState('')
  const [canLeaveWithLocalCopy, setCanLeaveWithLocalCopy] = useState(false)
  const [disk] = useState(() => createWorkspaceDiskSession(entry, window.api?.fs))
  const diskStatus = useSyncExternalStore(disk.subscribe, disk.getStatus, disk.getStatus)
  const exitChecks = useRef(new Set<() => Promise<void>>())
  useEffect(disk.start, [disk])
  function beforeLeave(callback: () => Promise<void>) {
    exitChecks.current.add(callback)
    return () => { exitChecks.current.delete(callback) }
  }
  const agent = useAgent(false, request => agentAction(request, entry, disk, () => leaveWorkspace(false, true)))
  async function leaveWorkspace(localCopyOnly = false, byAgent = false) {
    if (workspaceOperation.isActive()) {
      if (byAgent) throw Error('Workspace ist beschäftigt.')
      return
    }
    setLeavingError('')
    setCanLeaveWithLocalCopy(false)
    try {
      await workspaceOperation.run(async () => {
        for (const check of exitChecks.current) await check()
        draftRegistry.flush()
        await planningStore.commandOwner.drain()
        await reminderController.drain()
        if (!await persistenceRegistry.flush()) throw new Error('Der Workspace konnte nicht vollständig gespeichert werden.')
        if (!localCopyOnly) {
          try { await disk.flush() }
          catch (error) { setCanLeaveWithLocalCopy(true); throw error }
        }
        if (!byAgent) await window.api?.agent?.stop()
        await window.api?.fs.releaseWorkspace()
        // The next renderer selects its scope before any persisted store is created.
        if (!byAgent) {
          if (cloudWorkspace) window.setTimeout(() => window.dispatchEvent(new Event('nexus-cloud-switch')), 0)
          else window.location.reload()
        }
      }, 'Workspace wird gespeichert …')
    } catch (error) {
      setLeavingError(error instanceof Error ? error.message : 'Workspace konnte nicht geschlossen werden.')
      if (byAgent) throw error
    }
  }
  const returnHome = () => { void leaveWorkspace() }
  const runtimeFile = entry.directory && entry.disk ? runtimeDiskPath(entry.directory, entry.disk) : undefined
  return <WorkspaceSessionContext.Provider value={{ name: entry.name, directory: entry.directory, runtimeFile, diskStatus,
    saveDisk: disk.flush, beforeLeave, returnHome, agent, syncDocuments: disk.syncDocuments, documentsEnabled: disk.documentsEnabled() }}>
    <button type="button" className="nx-workspace-session-home" onClick={returnHome}>
      <LayoutGrid size={15} aria-hidden="true" /> Workspace wechseln
    </button>
    {recovered && <div role="status">Die unterbrochene Wiederherstellung wurde auf den vorherigen Stand zurückgesetzt.</div>}
    {leavingError && <div className="nx-workspace-session-error" role="alert">
      <p>{leavingError}</p>
      {canLeaveWithLocalCopy && <button type="button" className="nx-workspace-session-error-action"
        onClick={() => void leaveWorkspace(true)}>Mit lokalem Stand zur Auswahl</button>}
    </div>}
    <WorkspaceApp />
    <WorkspaceMutationGuard />
    <PersistenceNotice />
  </WorkspaceSessionContext.Provider>
}
