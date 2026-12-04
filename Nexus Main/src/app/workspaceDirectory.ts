import type { CodeFile, Note, Reminder, Task } from '../store/appStore'
import type { Canvas } from '../store/canvasStore'
import type { Workspace } from '../store/workspaceStore'
import { joinFsPath, type WorkspaceRuntimeState } from '../lib/workspaceFsRuntime'
import { WORKSPACE_EXPORT_DIRNAME } from '../lib/workspacePaths'

type DirectoryApi = NonNullable<Window['api']>['fs']

const getCodeLangFromPath = (filePath: string) => {
  const ext = (filePath.split('.').pop() || '').toLowerCase()
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    py: 'python',
    md: 'markdown',
    json: 'json',
    html: 'html',
    css: 'css',
    sh: 'shell',
    yml: 'yaml',
    yaml: 'yaml',
  }
  return map[ext] || ext || 'plaintext'
}
const toSafeId = () =>
  (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const toRelPath = (baseDir: string, fullPath: string) => {
  const base = baseDir.replace(/\\/g, '/').replace(/\/+$/, '') + '/'
  const file = fullPath.replace(/\\/g, '/')
  if (!file.startsWith(base)) return ''
  return file.slice(base.length)
}
const parseMarkdownTitle = (content: string, fallback = 'Untitled') => {
  const hit = content.match(/^#\s+(.+?)\s*$/m)
  return hit?.[1]?.trim() || fallback
}
const ensureStringArray = (value: unknown) =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
const normalizeWorkspaceDefinition = (workspace: any): Workspace | null => {
  if (!workspace || typeof workspace !== 'object' || typeof workspace.id !== 'string') return null
  const fallbackTimestamp = new Date().toISOString()
  const createdAt = typeof workspace.created === 'string' && workspace.created ? workspace.created : fallbackTimestamp
  const lastAccessedAt =
    typeof workspace.lastAccessed === 'string' && workspace.lastAccessed ? workspace.lastAccessed : fallbackTimestamp
  return {
    ...workspace,
    id: workspace.id,
    name: typeof workspace.name === 'string' && workspace.name ? workspace.name : 'Workspace',
    icon: typeof workspace.icon === 'string' && workspace.icon ? workspace.icon : '🗂️',
    color: typeof workspace.color === 'string' && workspace.color ? workspace.color : '#007AFF',
    description: typeof workspace.description === 'string' ? workspace.description : undefined,
    created: createdAt,
    lastAccessed: lastAccessedAt,
    noteIds: ensureStringArray(workspace.noteIds),
    codeIds: ensureStringArray(workspace.codeIds),
    taskIds: ensureStringArray(workspace.taskIds),
    reminderIds: ensureStringArray(workspace.reminderIds),
    canvasIds: ensureStringArray(workspace.canvasIds),
  }
}

const readWorkspaceDirectory = async (root: string, fsApi: DirectoryApi) => {
  if (!fsApi?.readDir) return null
  const primaryRoot = joinFsPath(root, WORKSPACE_EXPORT_DIRNAME)
  const primaryResult = await fsApi.readDir(primaryRoot, true)
  if (primaryResult.ok && primaryResult.entries) {
    return { baseRoot: primaryRoot, entries: primaryResult.entries }
  }
  const fallbackResult = await fsApi.readDir(root, true)
  if (!fallbackResult.ok || !fallbackResult.entries) return null
  return { baseRoot: root, entries: fallbackResult.entries }
}
/** Read the older section-based layout without mutating application state. */
export async function readLooseWorkspace(root: string, fsApi: DirectoryApi) {
  const readResult = await readWorkspaceDirectory(root, fsApi)
  if (!readResult) {
    throw new Error('Workspace-Ordner konnte nicht gelesen werden.')
  }

  const { baseRoot, entries } = readResult
  const files = entries
    .filter((entry) => !entry.isDirectory)
    .map((entry) => ({ ...entry, relPath: toRelPath(baseRoot, entry.path) }))

  const importedNotes: Note[] = []
  const importedCodes: CodeFile[] = []
  const importedTasks: Task[] = []
  const importedReminders: Reminder[] = []
  const importedCanvases: Canvas[] = []
  let importedWorkspaceDefs: Workspace[] | null = null

  for (const file of files) {
    const rel = file.relPath.replace(/\\/g, '/')
    const lower = `/${rel.toLowerCase().replace(/^\/+/, '')}`
    if (lower.endsWith('workspace-export.txt') || lower.endsWith('manifest.json')) continue
    const recognized = lower.endsWith('/workspaces/workspaces.json')
      || (lower.includes('/notes/') && lower.endsWith('.md'))
      || lower.includes('/code/')
      || (['/tasks/', '/reminders/', '/canvas/'].some(section => lower.includes(section)) && lower.endsWith('.json'))
    if (!recognized) continue
    const fileRead = await fsApi.read(file.path)
    if (!fileRead.ok || typeof fileRead.data !== 'string') throw new Error(`Workspace file could not be read: ${rel}`)
    const content = fileRead.data

    if (lower.endsWith('/workspaces/workspaces.json')) {
      try {
        const parsed = JSON.parse(content)
        if (!Array.isArray(parsed)) throw new Error('Workspace definitions must be an array')
        {
          importedWorkspaceDefs = parsed
            .map((item) => normalizeWorkspaceDefinition(item))
            .filter((item): item is Workspace => Boolean(item))
          if (importedWorkspaceDefs.length !== parsed.length) throw new Error('Invalid workspace definition')
        }
      } catch { throw new Error(`Invalid workspace definitions: ${rel}`) }
      continue
    }

    if (lower.includes('/notes/') && lower.endsWith('.md')) {
      const titleFromPath = rel.split('/').pop()?.replace(/\.md$/i, '') || 'Imported Note'
      const noteTitle = parseMarkdownTitle(content, titleFromPath)
      importedNotes.push({
        id: toSafeId(),
        title: noteTitle,
        content,
        tags: [],
        created: new Date(file.mtimeMs || Date.now()).toISOString(),
        updated: new Date(file.mtimeMs || Date.now()).toISOString(),
        dirty: false,
      })
      continue
    }

    if (lower.includes('/code/')) {
      const fileName = rel.split('/').pop() || `imported-${toSafeId()}.txt`
      importedCodes.push({
        id: toSafeId(),
        name: fileName,
        lang: getCodeLangFromPath(fileName),
        content,
        dirty: false,
        created: new Date(file.mtimeMs || Date.now()).toISOString(),
        updated: new Date(file.mtimeMs || Date.now()).toISOString(),
        lastSaved: new Date(file.mtimeMs || Date.now()).toISOString(),
      })
      continue
    }

    if (lower.includes('/tasks/') && lower.endsWith('.json')) {
      try {
        const parsed = JSON.parse(content)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid task object')
        {
          importedTasks.push({
            ...parsed,
            id: toSafeId(),
            title: String(parsed.title || 'Imported Task'),
            desc: String(parsed.desc || parsed.description || ''),
            status: parsed.status === 'done' || parsed.status === 'doing' ? parsed.status : 'todo',
            priority: parsed.priority === 'high' || parsed.priority === 'low' ? parsed.priority : 'mid',
            deadline: parsed.deadline ? String(parsed.deadline) : undefined,
            tags: Array.isArray(parsed.tags) ? parsed.tags.map((tag: any) => String(tag)) : [],
            color: parsed.color ? String(parsed.color) : undefined,
            blocked: Boolean(parsed.blocked),
            blockedReason: parsed.blockedReason ? String(parsed.blockedReason) : undefined,
            dependsOnTaskIds: Array.isArray(parsed.dependsOnTaskIds)
              ? parsed.dependsOnTaskIds.map((entry: any) => String(entry)).filter(Boolean)
              : [],
            linkedCanvasNodeId: parsed.linkedCanvasNodeId ? String(parsed.linkedCanvasNodeId) : undefined,
            subtasks: Array.isArray(parsed.subtasks)
              ? parsed.subtasks.map((sub: any) => ({
                ...sub,
                id: String(sub?.id || toSafeId()),
                title: String(sub?.title || 'Subtask'),
                done: Boolean(sub?.done),
              }))
              : [],
            created: parsed.created ? String(parsed.created) : new Date(file.mtimeMs || Date.now()).toISOString(),
            updated: parsed.updated ? String(parsed.updated) : new Date(file.mtimeMs || Date.now()).toISOString(),
            linkedNoteId: parsed.linkedNoteId ? String(parsed.linkedNoteId) : undefined,
            folderId: parsed.folderId ? String(parsed.folderId) : null,
            notes: parsed.notes ? String(parsed.notes) : undefined,
          })
        }
      } catch { throw new Error(`Invalid task file: ${rel}`) }
      continue
    }

    if (lower.includes('/reminders/') && lower.endsWith('.json')) {
      try {
        const parsed = JSON.parse(content)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid reminder object')
        {
          importedReminders.push({
            ...parsed,
            id: toSafeId(),
            title: String(parsed.title || 'Imported Reminder'),
            msg: String(parsed.msg || parsed.message || ''),
            datetime: String(parsed.datetime || new Date(file.mtimeMs || Date.now()).toISOString()),
            repeat: parsed.repeat === 'daily' || parsed.repeat === 'weekly' || parsed.repeat === 'monthly' ? parsed.repeat : 'none',
            done: Boolean(parsed.done),
            snoozeUntil: parsed.snoozeUntil ? String(parsed.snoozeUntil) : undefined,
            linkedNoteId: parsed.linkedNoteId ? String(parsed.linkedNoteId) : undefined,
            linkedTaskId: parsed.linkedTaskId ? String(parsed.linkedTaskId) : undefined,
            folderId: parsed.folderId ? String(parsed.folderId) : null,
            notes: parsed.notes ? String(parsed.notes) : undefined,
          })
        }
      } catch { throw new Error(`Invalid reminder file: ${rel}`) }
    }

    if (lower.includes('/canvas/') && lower.endsWith('.json')) {
      try {
        const parsed = JSON.parse(content)
        if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string'
          || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.connections)) throw new Error('Invalid Canvas object')
        {
          const name = typeof parsed.name === 'string' && parsed.name ? parsed.name : 'Imported Canvas'
          const nodes = Array.isArray(parsed.nodes) ? parsed.nodes : []
          const connections = Array.isArray(parsed.connections) ? parsed.connections : []
          importedCanvases.push({
            ...parsed,
            id: String(parsed.id),
            name,
            nodes,
            connections,
            created: typeof parsed.created === 'string' ? parsed.created : new Date(file.mtimeMs || Date.now()).toISOString(),
            updated: typeof parsed.updated === 'string' ? parsed.updated : new Date(file.mtimeMs || Date.now()).toISOString(),
          })
        }
      } catch { throw new Error(`Invalid Canvas file: ${rel}`) }
    }
  }

  const counts = {
    notes: importedNotes.length, codes: importedCodes.length, tasks: importedTasks.length,
    reminders: importedReminders.length, canvases: importedCanvases.length,
  }
  if (!Object.values(counts).some(Boolean) && !importedWorkspaceDefs?.length) return null

  return { counts, applyTo(current: WorkspaceRuntimeState): WorkspaceRuntimeState {
    const nextNotes = importedNotes.length > 0 ? importedNotes : current.notes
    const nextCodes = importedCodes.length > 0 ? importedCodes : current.codes
    return {
      ...current,
      notes: nextNotes, openNoteIds: importedNotes.length ? [nextNotes[0].id] : current.openNoteIds, activeNoteId: importedNotes.length ? nextNotes[0].id : current.activeNoteId,
      codes: nextCodes, openCodeIds: importedCodes.length ? [nextCodes[0].id] : current.openCodeIds, activeCodeId: importedCodes.length ? nextCodes[0].id : current.activeCodeId,
      tasks: importedTasks.length > 0 ? importedTasks : current.tasks,
      reminders: importedReminders.length > 0 ? importedReminders : current.reminders,
      canvases: importedCanvases.length > 0 ? importedCanvases : current.canvases,
      activeCanvasId: importedCanvases.length > 0 ? importedCanvases[0].id : current.activeCanvasId,
      workspaces: importedWorkspaceDefs?.length ? importedWorkspaceDefs : current.workspaces,
      activeWorkspaceId: importedWorkspaceDefs?.length ? importedWorkspaceDefs[0].id : current.activeWorkspaceId,
    }
  } }
}
