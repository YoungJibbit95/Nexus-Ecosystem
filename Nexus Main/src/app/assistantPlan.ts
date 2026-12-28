import { type AssistantDraft } from '@nexus/core/assistant-planning/draft'
import { ensureFolder, type Folder } from '@nexus/core/workspace/documents'
import { createWorkspaceBackupSnapshot } from './workspaceBackup'
import { captureWorkspaceBackup, mutateMainWorkspaceSources } from './workspaceRestore'
import { assistantPlanIdentity, prepareAssistantPlan } from './assistantPlanModel'

export async function previewAssistantPlan(draft: AssistantDraft, target: string | null) {
  const identity = await assistantPlanIdentity(draft, target)
  const { data } = await captureWorkspaceBackup('Nexus-Entwurf prüfen', 'Nexus-Entwurf wird geprüft …')
  const plan = prepareAssistantPlan(data, draft, target, identity, new Date().toISOString())
  if (plan.status === 'imported') return plan
  const { destination, entries, notices, review } = plan
  return { status: plan.status, destination, entries, notices, review }
}

export async function commitAssistantPlan(draft: AssistantDraft, target: string | null, review: string, acceptedNotices: boolean, folderPath?: string) {
  const identity = await assistantPlanIdentity(draft, target)
  const alreadyImported = new Error()
  try {
    await mutateMainWorkspaceSources(before => {
      const plan = prepareAssistantPlan(before.data, draft, target, identity, new Date().toISOString())
      if (plan.status === 'imported') throw alreadyImported
      if (plan.review !== review) throw new Error('Ziel oder Planungshinweise haben sich geändert. Prüfe den Entwurf erneut.')
      if (plan.notices.length && !acceptedNotices) throw new Error('Bestätige die angezeigten Planungshinweise.')
      if (folderPath) {
        const folders = plan.after.app.folders.slice() as Folder[]
        const folderId = ensureFolder(folders, folderPath, new Date().toISOString())
        plan.after.app.folders = folders
        for (const items of Object.values(plan.entries)) for (const item of items) Object.assign(item, { folderId })
      }
      return createWorkspaceBackupSnapshot({ ...plan.after, label: draft.title, reason: 'import-preview' })
    }, 'Nexus-Entwurf wird gespeichert …')
    return 'saved'
  } catch (error) {
    if (error === alreadyImported) return 'imported'
    throw error
  }
}
