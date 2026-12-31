import type { Folder } from '../../store/appStore'
import type { Workspace } from '../../store/workspaceStore'
import type { FileItem, ItemType, SmartViewMode, WorkspaceRuntimeSnapshot } from './mobileFilesTypes'

export type FileOrder = 'updated' | 'title' | 'type'
export type LibraryFilter = {
  query: string; type: ItemType | 'all'; scope: SmartViewMode; order: FileOrder
  folder: string | null | undefined // undefined = all folders, null = root
}

export const inCollection = (collection: Workspace, item: FileItem) =>
  collection[item.type + 'Ids']?.includes(item.id) ?? false

// Count direct contents, including child folders. Only live, correctly typed
// memberships count towards a collection, even in older imported libraries.
export function libraryIndex(items: FileItem[], folders: Folder[], collections: Workspace[]) {
  const contents = new Map<string | null, number>()
  const counts = new Map<string, number>()
  const membership = new Map<string, Workspace[]>()
  const present = new Set<string>()
  const add = (id: string | null) => contents.set(id, (contents.get(id) || 0) + 1)
  let loose = 0
  for (const folder of folders) add(folder.parentId || null)
  for (const item of items) {
    present.add(item.type + ':' + item.id)
    if (item.folderId) add(item.folderId)
    else loose++
  }
  for (const collection of collections) {
    let count = 0
    for (const type of ['note', 'task', 'reminder', 'canvas', 'code'] as const) {
      for (const id of new Set(collection[`${type}Ids`] || [])) {
        const key = type + ':' + id
        if (!present.has(key)) continue
        const groups = membership.get(key) || []
        groups.push(collection)
        membership.set(key, groups)
        count++
      }
    }
    counts.set(collection.id, count)
  }
  return { counts, membership, contents, loose, folders: new Map(folders.map(folder => [folder.id, folder])) }
}

export function folderTrail(folders: Folder[], id: string | null | undefined) {
  const ancestors: Folder[] = []
  const byId = new Map(folders.map(item => [item.id, item]))
  const visited = new Set<string>()
  while (id && !visited.has(id)) {
    visited.add(id)
    const folder = byId.get(id)
    if (!folder) break
    ancestors.push(folder)
    id = folder.parentId
  }
  return ancestors.reverse()
}

export function canMoveFolder(folders: Folder[], source: string, destination: string | null) {
  if (!destination) return true
  const trail = folderTrail(folders, destination)
  return trail.length > 0 && !trail[0].parentId && trail.every(folder => folder.id !== source)
}

export function libraryResults(items: FileItem[], filter: LibraryFilter, collections: Workspace[], active?: Workspace, now = Date.now(),
  index?: ReturnType<typeof libraryIndex>) {
  const { type, query, scope, order, folder } = filter
  const needle = query.trim().toLocaleLowerCase()
  return items.filter(item => {
    if (type !== 'all' && item.type !== type) return false
    if (folder !== undefined && (item.folderId ?? null) !== folder) return false
    const groups = index?.membership.get(item.type + ':' + item.id)
    if (scope === 'workspace' && (!active || !(index ? groups?.includes(active) : inCollection(active, item)))) return false
    if (scope === 'unassigned' && (index ? groups?.length : collections.some(collection => inCollection(collection, item)))) return false
    if (scope === 'pinned' && !item.pinned) return false
    if (scope === 'recent' && !(Date.parse(item.updated) >= now - 7 * 86400000)) return false
    if (!needle) return true
    return [item.title, item.preview, item.searchText, ...(item.tags || [])].some(value => value?.toLocaleLowerCase().includes(needle))
  }).sort((a, b) => {
    const title = () => a.title.localeCompare(b.title, 'de', { numeric: true })
    if (order === 'title') return title()
    if (order === 'type') return a.type.localeCompare(b.type) || title()
    return (Date.parse(b.updated) || 0) - (Date.parse(a.updated) || 0) || title()
  })
}

export const sections = {
  notes: 'Notizen', codes: 'Code', tasks: 'Aufgaben', reminders: 'Erinnerungen', canvases: 'Canvas', workspaces: 'Sammlungen',
} as const

export function snapshotInfo(snapshot: WorkspaceRuntimeSnapshot, now = Date.now()) {
  const { notes, codes, tasks, reminders, canvases, workspaces } = snapshot.state
  const counts = {
    notes: notes.length, codes: codes.length, tasks: tasks.length,
    reminders: reminders.length, canvases: canvases.length, workspaces: workspaces.length,
  }
  const age = Math.max(0, Math.round((now - Date.parse(snapshot.exportedAt)) / 60000))
  const empty = !Object.values(counts).some(Boolean)
  const riskLevel = empty || !Number.isFinite(age) || age > 7 * 1440 ? 'high' : age > 1440 ? 'medium' : 'low'
  return { counts, riskLevel, snapshotAgeMinutes: Number.isFinite(age) ? age : null, sourceApp: snapshot.app, exportedAt: snapshot.exportedAt } as const
}
