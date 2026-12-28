import { parseAssistantDraft } from '@nexus/core/assistant-planning/draft'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { persistenceRegistry } from '@nexus/core/storage/browserPersistence'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { folderPaths, sections, titleFor, type Section } from '@nexus/core/workspace/documents'
import { workspaceFileRevision } from '../lib/workspaceFsRuntime'
import { useWorkspaces } from '../store/workspaceStore'
import { editWorkspace, itemRevision, workspaceRecords } from './workspaceEdits'
import { commitAssistantPlan, previewAssistantPlan } from './assistantPlan'
import type { createWorkspaceDiskSession } from './workspaceDiskSession'
import type { WorkspaceEntry } from './workspaceCatalog'
import type { AgentRequest } from './useAgent'
import { agentView, showInNexus } from './agentNavigation'

export async function agentAction(request: AgentRequest, entry: WorkspaceEntry,
  disk: ReturnType<typeof createWorkspaceDiskSession>, leave: () => Promise<void>): Promise<object> {
  const { action, workspace, folder, query, id } = request
  const section = request.section as Section | undefined
  if (action !== 'status' && workspace !== entry.id) throw Error('Falscher Workspace. Zuerst status abrufen.')
  if (workspaceOperation.isActive()) throw Error('Workspace ist beschäftigt. Bitte erneut versuchen.')
  const { activeWorkspaceId, workspaces } = useWorkspaces.getState()
  if (action === 'status') {
    const data = workspaceRecords()
    return { screen: 'workspace', workspace: entry.id, name: entry.name, disk: disk.getStatus(), documents: disk.documentsEnabled(),
      view: agentView(), counts: Object.fromEntries(sections.map(key => [key, data[key].length])), activeTarget: activeWorkspaceId,
      targets: workspaces.map(({ id, name }) => ({ id, name })) }
  }
  if (action === 'home') { await leave(); return { screen: 'home' } }
  draftRegistry.flush()
  if (action === 'show') return showInNexus(request.view, section, id)
  if (action === 'list' || action === 'read') {
    if (section !== undefined && !sections.includes(section)) throw Error('Unbekannter Bereich.')
    const data = workspaceRecords()
    if (action === 'read') {
      const item = section && data[section].find(item => item.id === id)
      if (!item) throw Error('Eintrag fehlt. Bereich und ID prüfen.')
      return { section, item, revision: await itemRevision(item) }
    }
    const offset = request.offset ?? 0
    if (!Number.isSafeInteger(offset) || offset < 0) throw Error('Ungültiger Offset.')
    const paths = folderPaths(data.folders)
    const search = String(query || '').toLowerCase()
    const matches = (section ? [section] : sections).flatMap(key => data[key]
      .filter(item => !search || [titleFor(item), item.desc, item.msg, item.content, item.tags, paths.get(item.folderId ?? '')]
        .some(value => String(value ?? '').toLowerCase().includes(search)))
      .map(item => ({ section: key, item })))
    const items = await Promise.all(matches.slice(offset, offset + 50).map(async ({ section, item }) => ({
      section, id: item.id, title: titleFor(item), folderId: item.folderId, revision: await itemRevision(item),
    })))
    return { items, total: matches.length, nextOffset: offset + 50 < matches.length ? offset + 50 : undefined,
      folders: offset === 0 ? Object.fromEntries(paths) : undefined }
  }
  if (action === 'sync') return disk.syncDocuments()
  let result: object
  if (action === 'preview' || action === 'apply') {
    const draft = parseAssistantDraft(JSON.stringify(request.draft))
    const target = request.target === undefined ? activeWorkspaceId : request.target
    const preview = await previewAssistantPlan(draft, target)
    if (preview.status === 'imported') result = preview
    else {
      const review = await workspaceFileRevision(JSON.stringify([entry.id, preview.review, folder ?? '']))
      const { entries, notices, destination } = preview
      const summary = Object.fromEntries(sections.map(key => [key, entries[key].map(item => item.id)]))
      if (action === 'preview') return { status: 'ready', destination, folder, entries: summary, notices, review }
      if (request.review !== review) throw Error('Vorschau fehlt oder ist veraltet. Erneut prüfen.')
      const status = await commitAssistantPlan(draft, target, preview.review, request.acceptNotices === true, folder)
      result = { status, entries: summary }
    }
  } else if (action === 'edit' || action === 'folder') {
    if (action === 'edit') await disk.checkEdits(request.edits)
    result = await editWorkspace(action === 'folder' ? [] : request.edits, folder)
  } else if (action === 'save') result = {}
  else throw Error('Diese Aktion ist nur in der Workspace-Auswahl möglich.')
  if (!await persistenceRegistry.flush()) throw Error('Lokales Speichern fehlgeschlagen. Stand prüfen.')
  try { await disk.flush() }
  catch (error) { throw Error('Lokal übernommen. Ordner prüfen und erneut speichern. ' + (error as Error).message) }
  return { ...result, disk: disk.getStatus() }
}
