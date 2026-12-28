import { LOCAL_WORKSPACE_ID, type WorkspaceScope } from './workspaceScope'
import type { WorkspaceDiskState } from '../lib/workspaceFsRuntime'

export type WorkspaceEntry = WorkspaceScope & {
  directory?: string
  openedAt: string
  pendingImport?: boolean
  documentFiles?: boolean
  disk?: WorkspaceDiskState
}

const catalogKey = 'nx-main-workspace-catalog-v1'
export const localWorkspace: WorkspaceEntry = { id: LOCAL_WORKSPACE_ID, name: 'Lokaler Workspace', openedAt: '' }
const workspaceId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
type CatalogStorage = Pick<Storage, 'getItem' | 'setItem'>

export function readWorkspaceCatalog(storage: CatalogStorage): WorkspaceEntry[] {
  const raw = storage.getItem(catalogKey)
  if (raw === null) return []
  const entries: unknown = JSON.parse(raw)
  if (!Array.isArray(entries)) throw new Error('Die Workspace-Liste konnte nicht gelesen werden.')
  const ids = new Set<string>()
  return entries.filter((entry): entry is WorkspaceEntry => {
    if (!entry || !workspaceId.test(entry.id) || ids.has(entry.id) || typeof entry.name !== 'string'
      || !entry.name.trim() || typeof entry.openedAt !== 'string'
      || (entry.directory !== undefined && typeof entry.directory !== 'string')
      || (entry.pendingImport && !entry.directory)
      || (entry.disk && (!['root', 'nested'].includes(entry.disk.layout)
        || (entry.disk.revision !== null && !/^[a-f0-9]{64}$/.test(entry.disk.revision))))) return false
    ids.add(entry.id)
    return true
  }).sort((a, b) => b.openedAt.localeCompare(a.openedAt))
}

export function saveWorkspaceEntry(storage: CatalogStorage, workspace: WorkspaceEntry) {
  if (workspace.id === LOCAL_WORKSPACE_ID) return
  const next = [workspace, ...readWorkspaceCatalog(storage).filter(item => item.id !== workspace.id)]
  storage.setItem(catalogKey, JSON.stringify(next))
}

function directoryIdentity(path: string) {
  const normalized = path.replace(/[\\/]+$/, '')
  return /^[a-z]:[\\/]|^\\\\/i.test(normalized) ? normalized.replace(/\\/g, '/').toLowerCase() : normalized
}

export function findWorkspaceDirectory(entries: WorkspaceEntry[], directory: string) {
  const identity = directoryIdentity(directory)
  return entries.find(entry => entry.directory && directoryIdentity(entry.directory) === identity)
}

export function directoryWorkspaceName(directory: string) {
  return directory.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'Workspace-Ordner'
}
